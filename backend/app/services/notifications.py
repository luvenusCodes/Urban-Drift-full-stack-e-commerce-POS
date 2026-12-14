import logging
import smtplib
import sys
from email.message import EmailMessage
from typing import Any
from uuid import UUID

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings

logger = logging.getLogger("urbandrift.notifications")
if not logger.handlers:
    _handler = logging.StreamHandler(sys.stdout)
    _handler.setFormatter(
        logging.Formatter("%(levelname)s:     [notifications] %(message)s")
    )
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False


def _format_kes(amount: float | int | str) -> str:
    return f"KES {int(round(float(amount))):,}"


def _owner_alert_recipient() -> str:
    return (settings.OWNER_ALERT_EMAIL or settings.EMAIL_FROM or "").strip()


async def ensure_customer_notifications_schema(db: AsyncSession) -> None:
    await db.execute(
        text("""
            CREATE TABLE IF NOT EXISTS customer_notifications (
                notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NULL,
                customer_email VARCHAR(255) NULL,
                category VARCHAR(40) NOT NULL DEFAULT 'order',
                title VARCHAR(180) NOT NULL,
                message TEXT NOT NULL,
                link_path VARCHAR(255) NOT NULL DEFAULT '/orders',
                order_number VARCHAR(60) NULL,
                is_read BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
    )
    await db.execute(
        text("""
            CREATE INDEX IF NOT EXISTS idx_cust_notif_user_id
            ON customer_notifications (user_id, created_at DESC)
        """)
    )
    await db.execute(
        text("""
            CREATE INDEX IF NOT EXISTS idx_cust_notif_email
            ON customer_notifications (LOWER(customer_email), created_at DESC)
        """)
    )


async def create_customer_notification(
    db: AsyncSession,
    *,
    user_id: UUID | None = None,
    customer_email: str | None = None,
    category: str = "order",
    title: str,
    message: str,
    link_path: str = "/orders",
    order_number: str | None = None,
) -> None:
    clean_email = (customer_email or "").strip().lower() or None
    if not user_id and not clean_email:
        return

    await ensure_customer_notifications_schema(db)
    await db.execute(
        text("""
            INSERT INTO customer_notifications (
                user_id, customer_email, category, title, message, link_path, order_number
            )
            VALUES (
                :user_id, :customer_email, :category, :title, :message, :link_path, :order_number
            )
        """),
        {
            "user_id": user_id,
            "customer_email": clean_email,
            "category": category,
            "title": title[:180],
            "message": message,
            "link_path": link_path,
            "order_number": order_number,
        },
    )


def send_email(
    to_email: str,
    subject: str,
    body: str,
    html_body: str | None = None,
) -> None:
    recipient = (to_email or "").strip()
    if not recipient:
        return

    sender_email = (settings.EMAIL_FROM or "").strip()
    if not sender_email:
        logger.warning("[EMAIL SKIPPED] EMAIL_FROM is empty. To=%s", recipient)
        return

    # 1. Brevo HTTP API (No custom domain required — works with verified Gmail/personal email on Railway)
    brevo_key = (settings.BREVO_API_KEY or "").strip()
    if brevo_key:
        brevo_payload: dict[str, Any] = {
            "sender": {"name": "Urban Drift", "email": sender_email},
            "to": [{"email": recipient}],
            "subject": subject,
            "textContent": body,
        }
        if html_body:
            brevo_payload["htmlContent"] = html_body

        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    "https://api.brevo.com/v3/smtp/email",
                    json=brevo_payload,
                    headers={
                        "api-key": brevo_key,
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                )
                if resp.status_code >= 400:
                    logger.error(
                        "Brevo email rejected (%s) for %s: %s",
                        resp.status_code,
                        recipient,
                        resp.text,
                    )
                    return
                logger.info(
                    "Email sent via Brevo to %s (messageId=%s)",
                    recipient,
                    resp.json().get("messageId"),
                )
                return
        except Exception as exc:
            logger.error("Brevo HTTP request failed for %s: %s", recipient, exc)
            return

    # 2. Resend HTTP API (Requires verified custom domain for external recipients)
    resend_key = (settings.RESEND_API_KEY or "").strip()
    if resend_key:
        formatted_from = (
            sender_email
            if "<" in sender_email
            else f"Urban Drift <{sender_email}>"
        )
        payload: dict[str, Any] = {
            "from": formatted_from,
            "to": [recipient],
            "subject": subject,
            "text": body,
        }
        if html_body:
            payload["html"] = html_body

        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    "https://api.resend.com/emails",
                    json=payload,
                    headers={
                        "Authorization": f"Bearer {resend_key}",
                        "Content-Type": "application/json",
                    },
                )
                if resp.status_code >= 400:
                    logger.error(
                        "Resend email rejected (%s) for %s: %s",
                        resp.status_code,
                        recipient,
                        resp.text,
                    )
                    return
                logger.info(
                    "Email sent via Resend to %s (id=%s)",
                    recipient,
                    resp.json().get("id"),
                )
                return
        except Exception as exc:
            logger.error("Resend HTTP request failed for %s: %s", recipient, exc)
            return

    # 3. Direct SMTP fallback
    smtp_host = (settings.SMTP_HOST or "").strip()
    smtp_password = (settings.SMTP_PASSWORD or "").strip()
    smtp_user = (settings.SMTP_USER or "").strip()
    smtp_port = int(settings.SMTP_PORT or 587)

    if not smtp_host or not smtp_password:
        logger.warning(
            "[EMAIL SKIPPED - NO PROVIDER CONFIGURED] Set BREVO_API_KEY, RESEND_API_KEY, or SMTP credentials. To=%s",
            recipient,
        )
        return

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"Urban Drift <{sender_email}>"
    msg["To"] = recipient
    msg.set_content(body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")

    try:
        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15) as server:
                if smtp_user:
                    server.login(smtp_user, smtp_password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                if smtp_user:
                    server.login(smtp_user, smtp_password)
                server.send_message(msg)
        logger.info("Email sent via SMTP (%s:%s) to %s", smtp_host, smtp_port, recipient)
    except Exception as exc:
        logger.error(
            "Failed to send SMTP email to %s via %s:%s: %s",
            recipient,
            smtp_host,
            smtp_port,
            exc,
        )


def send_sms(phone_number: str, message: str) -> None:
    if not phone_number:
        return

    normalized = phone_number.strip()
    if not normalized.startswith("+"):
        normalized = f"+{normalized}"

    at_api_key = (settings.AT_API_KEY or "").strip()
    at_username = (settings.AT_USERNAME or "sandbox").strip()
    at_sender_id = (settings.AT_SENDER_ID or "").strip()

    if not at_api_key:
        logger.info("[DEV SMS] To=%s | Message=%s", normalized, message)
        return

    url = (
        "https://api.sandbox.africastalking.com/version1/messaging"
        if at_username == "sandbox"
        else "https://api.africastalking.com/version1/messaging"
    )

    payload: dict[str, str] = {
        "username": at_username,
        "to": normalized,
        "message": message,
    }
    if at_sender_id:
        payload["from"] = at_sender_id

    try:
        with httpx.Client(timeout=10) as client:
            resp = client.post(
                url,
                data=payload,
                headers={
                    "apiKey": at_api_key,
                    "Accept": "application/json",
                },
            )
            resp.raise_for_status()
    except Exception as exc:
        logger.error("Failed to send SMS to %s: %s", normalized, exc)


def send_password_reset_code(
    to_email: str,
    full_name: str,
    code: str,
) -> None:
    subject = "Urban Drift - Password Reset Code"
    body = (
        f"Hi {full_name or 'there'},\n\n"
        f"Your Urban Drift password reset code is: {code}\n"
        f"This code expires in 15 minutes.\n\n"
        f"If you did not request a password reset, you can safely ignore this email."
    )
    html_body = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; color: #18181b;">
        <h2 style="margin-bottom: 8px;">Reset Your Urban Drift Password</h2>
        <p style="font-size: 14px; color: #3f3f46;">Hi <strong>{full_name or 'there'}</strong>,</p>
        <p style="font-size: 14px; color: #3f3f46;">Use the 6-digit verification code below to reset your password. This code expires in <strong>15 minutes</strong>.</p>
        <div style="background: #F6F5F2; border: 1px solid #e4e4e7; border-radius: 12px; padding: 16px; text-align: center; margin: 20px 0;">
            <span style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #09090b; font-family: monospace;">{code}</span>
        </div>
        <p style="font-size: 12px; color: #71717a;">If you did not request a password reset, you can safely ignore this email.</p>
    </div>
    """
    send_email(to_email, subject, body, html_body=html_body)


# -- Domain Event Helpers --
def notify_order_created(
    *,
    customer_email: str,
    customer_phone: str | None,
    customer_name: str = "Customer",
    order_number: str,
    total_amount: float | int | str,
    subtotal_amount: float | int | str | None = None,
    discount_amount: float | int | str = 0,
    delivery_fee: float | int | str = 0,
    handoff_method: str = "shop_pickup",
    delivery_address: str | None = None,
    items: list[dict[str, Any]] | None = None,
) -> None:
    total_str = _format_kes(total_amount)
    subtotal_val = subtotal_amount if subtotal_amount is not None else total_amount
    subtotal_str = _format_kes(subtotal_val)
    discount_val = float(discount_amount or 0)
    delivery_val = float(delivery_fee or 0)

    handoff_label = (
        "In-Store Pickup (Emali)"
        if handoff_method == "shop_pickup"
        else f"Delivery{f' - {delivery_address}' if delivery_address else ''}"
    )

    item_lines_txt: list[str] = []
    item_rows_html: list[str] = []
    for it in items or []:
        name = str(it.get("product_name_snapshot") or it.get("product_name") or "Item")
        variant = str(it.get("variant_name_snapshot") or "")
        sku = str(it.get("sku_snapshot") or "")
        qty = int(it.get("quantity") or 1)
        line_total = _format_kes(it.get("line_total") or 0)
        label = f"{name}{f' ({variant})' if variant else ''}"
        item_lines_txt.append(f" - {label} [{sku}] x{qty}: {line_total}")
        item_rows_html.append(
            f"""
            <tr>
              <td style="padding:10px 0;border-bottom:1px solid #e4e4e7;font-size:13px;color:#18181b;">
                <strong>{name}</strong>{f' <span style="color:#71717a;">({variant})</span>' if variant else ''}
                <div style="font-size:11px;color:#71717a;font-family:monospace;">SKU: {sku}</div>
              </td>
              <td style="padding:10px 8px;border-bottom:1px solid #e4e4e7;text-align:center;font-size:13px;color:#3f3f46;">{qty}</td>
              <td style="padding:10px 0;border-bottom:1px solid #e4e4e7;text-align:right;font-size:13px;font-weight:700;color:#18181b;">{line_total}</td>
            </tr>
            """
        )

    items_section_txt = (
        "\nOrder Items:\n" + "\n".join(item_lines_txt) + "\n"
        if item_lines_txt
        else ""
    )
    discount_txt = (
        f"Promo Discount: -{_format_kes(discount_val)}\n" if discount_val > 0 else ""
    )

    subject = f"Urban Drift Order Successful - {order_number}"
    body = (
        f"Hi {customer_name},\n\n"
        f"Thank you for shopping with Urban Drift! Your order has been placed successfully.\n\n"
        f"Order Number: {order_number}\n"
        f"Fulfillment: {handoff_label}\n"
        f"{items_section_txt}\n"
        f"Subtotal: {subtotal_str}\n"
        f"{discount_txt}"
        f"Delivery Fee: {_format_kes(delivery_val)}\n"
        f"Total Amount: {total_str}\n\n"
        f"If paying via M-Pesa Express, enter your M-Pesa PIN on your phone to confirm dispatch. "
        f"You can view your receipt and track delivery anytime on our website using Order #{order_number}."
    )

    discount_row_html = (
        f"""
        <tr>
          <td colspan="2" style="padding:4px 0;font-size:12px;color:#047857;">Promo Discount</td>
          <td style="padding:4px 0;text-align:right;font-size:12px;font-weight:600;color:#047857;">-{_format_kes(discount_val)}</td>
        </tr>
        """
        if discount_val > 0
        else ""
    )

    html_body = f"""
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f6f5f2;padding:32px 16px;color:#18181b;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden;">
        <div style="background:#09090b;color:#ffffff;padding:24px 28px;">
          <div style="font-family:Georgia,serif;letter-spacing:0.22em;font-size:18px;font-weight:700;">URBAN DRIFT</div>
          <div style="margin-top:6px;font-size:12px;color:#a1a1aa;">ORDER CONFIRMATION &amp; DIGITAL RECEIPT</div>
        </div>
        <div style="padding:24px 28px;">
          <p style="margin:0;font-size:14px;color:#3f3f46;">Hi <strong>{customer_name}</strong>, your order was placed successfully!</p>
          <div style="margin-top:16px;padding:14px 16px;background:#f6f5f2;border-radius:12px;font-size:12px;">
            <div><strong>Order Number:</strong> <span style="font-family:monospace;font-size:13px;">{order_number}</span></div>
            <div style="margin-top:4px;"><strong>Fulfillment:</strong> {handoff_label}</div>
          </div>

          <table style="width:100%;border-collapse:collapse;margin-top:18px;">
            <thead>
              <tr>
                <th style="text-align:left;font-size:11px;text-transform:uppercase;color:#71717a;padding-bottom:8px;border-bottom:1px solid #e4e4e7;">Item</th>
                <th style="text-align:center;font-size:11px;text-transform:uppercase;color:#71717a;padding-bottom:8px;border-bottom:1px solid #e4e4e7;">Qty</th>
                <th style="text-align:right;font-size:11px;text-transform:uppercase;color:#71717a;padding-bottom:8px;border-bottom:1px solid #e4e4e7;">Total</th>
              </tr>
            </thead>
            <tbody>
              {''.join(item_rows_html)}
            </tbody>
          </table>

          <table style="width:100%;border-collapse:collapse;margin-top:16px;">
            <tr>
              <td colspan="2" style="padding:4px 0;font-size:12px;color:#52525b;">Subtotal</td>
              <td style="padding:4px 0;text-align:right;font-size:12px;color:#18181b;">{subtotal_str}</td>
            </tr>
            {discount_row_html}
            <tr>
              <td colspan="2" style="padding:4px 0;font-size:12px;color:#52525b;">Delivery Fee</td>
              <td style="padding:4px 0;text-align:right;font-size:12px;color:#18181b;">{_format_kes(delivery_val)}</td>
            </tr>
            <tr>
              <td colspan="2" style="padding-top:10px;border-top:1px solid #e4e4e7;font-size:15px;font-weight:800;color:#09090b;">Total Payable</td>
              <td style="padding-top:10px;border-top:1px solid #e4e4e7;text-align:right;font-size:15px;font-weight:800;color:#09090b;">{total_str}</td>
            </tr>
          </table>

          <p style="margin-top:20px;font-size:12px;line-height:1.5;color:#71717a;">
            Complete your M-Pesa PIN prompt if requested. Keep this receipt for order tracking and 7-day returns.
          </p>
        </div>
      </div>
    </div>
    """

    send_email(customer_email, subject, body, html_body=html_body)
    if customer_phone:
        send_sms(
            customer_phone,
            f"Urban Drift: Order {order_number} ({total_str}) confirmed. Complete your M-Pesa PIN prompt if prompted.",
        )


def notify_mpesa_receipt(
    *,
    customer_email: str,
    customer_phone: str | None,
    order_number: str,
    amount_paid: float | int | str,
    mpesa_receipt: str,
) -> None:
    amount_str = _format_kes(amount_paid)
    subject = f"Payment Confirmed - Order {order_number} ({mpesa_receipt})"
    body = (
        f"Your M-Pesa payment has been confirmed and your order is now successful!\n\n"
        f"Order Number: {order_number}\n"
        f"M-Pesa Receipt: {mpesa_receipt}\n"
        f"Amount Paid: {amount_str}\n\n"
        f"We are packing your items now and will notify you once dispatched."
    )
    send_email(customer_email, subject, body)
    if customer_phone:
        send_sms(
            customer_phone,
            f"Urban Drift: Payment of {amount_str} confirmed (Ref: {mpesa_receipt}) for Order {order_number}.",
        )


def notify_order_status_update(
    *,
    customer_email: str,
    customer_phone: str | None,
    order_number: str,
    new_status: str,
) -> None:
    if new_status not in {
        "processing",
        "ready_for_pickup",
        "shipped",
        "out_for_delivery",
        "delivered",
        "completed",
    }:
        return

    status_messages = {
        "processing": f"Order {order_number} is now being packed at our shop.",
        "ready_for_pickup": f"Order {order_number} is ready for pickup at Urban Drift.",
        "shipped": f"Order {order_number} has been handed to our rider and is out for delivery.",
        "out_for_delivery": f"Order {order_number} has been handed to our rider and is out for delivery.",
        "delivered": f"Order {order_number} has been delivered. Thanks for rocking Urban Drift!",
        "completed": f"Order {order_number} has been delivered and completed. Thanks for shopping with Urban Drift!",
    }
    msg = status_messages[new_status]
    label = new_status.replace("_", " ").title()

    send_email(
        customer_email,
        f"Urban Drift Order {order_number} - {label}",
        msg,
    )
    if customer_phone:
        send_sms(customer_phone, f"Urban Drift: {msg}")


def notify_return_submitted(
    *,
    customer_email: str | None,
    customer_phone: str | None,
    order_number: str,
    reason: str,
    resolution_type: str,
) -> None:
    pref_label = "Refund" if resolution_type == "refund" else "Exchange / Right Purchase"
    if customer_email:
        send_email(
            customer_email,
            f"Urban Drift Return Request Received - {order_number}",
            (
                f"We have received your return request for Order {order_number}.\n\n"
                f"Reason: {reason}\n"
                f"Preferred Resolution: {pref_label}\n\n"
                f"The shop owner is currently reviewing your request and photo evidence. "
                f"We will notify you by email and in-app as soon as a decision is made."
            ),
        )
    if customer_phone:
        send_sms(
            customer_phone,
            f"Urban Drift: Return request for Order {order_number} ({reason}) received. The owner is reviewing your request.",
        )

    owner_email = _owner_alert_recipient()
    if owner_email:
        send_email(
            owner_email,
            f"[Action Required] New Return Request - Order {order_number}",
            (
                f"A customer submitted a return request for Order {order_number}.\n"
                f"Reason: {reason}\n"
                f"Preferred Resolution: {pref_label}\n"
                f"Open Admin Console -> Orders & Returns to inspect the uploaded photo and approve or reject."
            ),
        )


def notify_return_decision(
    *,
    customer_email: str | None,
    customer_phone: str | None,
    order_number: str,
    status: str,
    rejection_reason: str | None = None,
) -> None:
    if status == "rejected":
        detail = rejection_reason or "Did not meet return policy criteria."
        if customer_email:
            send_email(
                customer_email,
                f"Urban Drift Return Reviewed - Order {order_number} (Rejected)",
                (
                    f"Your return request for Order {order_number} has been reviewed and rejected.\n\n"
                    f"Reason: {detail}\n\n"
                    f"If you have questions, please visit our shop with your order details."
                ),
            )
        if customer_phone:
            send_sms(
                customer_phone,
                f"Urban Drift: Your return request for Order {order_number} was rejected. Reason: {detail}",
            )
    elif status in {"approved", "completed"}:
        note = f"\nReviewer Note: {rejection_reason}" if rejection_reason else ""
        if customer_email:
            send_email(
                customer_email,
                f"Urban Drift Return Reviewed - Order {order_number} (Approved)",
                (
                    f"Good news! Your return request for Order {order_number} has been reviewed and approved.{note}\n\n"
                    f"Our team is processing your refund or replacement item."
                ),
            )
        if customer_phone:
            send_sms(
                customer_phone,
                f"Urban Drift: Your return request for Order {order_number} has been approved.",
            )


def notify_owner_expired_return_attempt(
    *,
    order_number: str,
    customer_name: str,
    customer_contact: str,
    days_since_purchase: int,
) -> None:
    owner_email = _owner_alert_recipient()
    if owner_email:
        send_email(
            owner_email,
            f"[7-Day Window Exceeded] Return Attempt - Order {order_number}",
            (
                f"Tag: 7-Day Window Exceeded\n"
                f"Order Number: {order_number}\n"
                f"Customer: {customer_name} ({customer_contact})\n"
                f"Days Since Purchase: {days_since_purchase} days\n\n"
                f"The customer attempted an online return past the 7-day window and was informed that only in-shop processing can be done."
            ),
        )