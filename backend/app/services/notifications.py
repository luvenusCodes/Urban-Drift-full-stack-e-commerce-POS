import logging
import os
import smtplib
from email.message import EmailMessage
from typing import Any
import httpx

logger = logging.getLogger("urbandrift.notifications")

SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
EMAIL_FROM = os.getenv("EMAIL_FROM", "orders@urbandrift.ke")
OWNER_ALERT_EMAIL = os.getenv("OWNER_ALERT_EMAIL", EMAIL_FROM)

AT_USERNAME = os.getenv("AT_USERNAME", "sandbox")
AT_API_KEY = os.getenv("AT_API_KEY", "")
AT_SENDER_ID = os.getenv("AT_SENDER_ID", "")


def _format_kes(amount: float | int | str) -> str:
    return f"KES {int(round(float(amount))):,}"


def send_email(to_email: str, subject: str, body: str, html_body: str | None = None) -> None:
    if not to_email:
        return

    if not SMTP_HOST or not SMTP_PASSWORD:
        logger.info("[DEV EMAIL] To=%s | Subject=%s | Body=%s", to_email, subject, body)
        return

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"Urban Drift <{EMAIL_FROM}>"
    msg["To"] = to_email
    msg.set_content(body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            server.starttls()
            if SMTP_USER:
                server.login(SMTP_USER, SMTP_PASSWORD)
            server.send_message(msg)
    except Exception as exc:
        logger.error("Failed to send email to %s: %s", to_email, exc)


def send_sms(phone_number: str, message: str) -> None:
    if not phone_number:
        return

    normalized = phone_number.strip()
    if not normalized.startswith("+"):
        normalized = f"+{normalized}"

    if not AT_API_KEY:
        logger.info("[DEV SMS] To=%s | Message=%s", normalized, message)
        return

    url = (
        "https://api.sandbox.africastalking.com/version1/messaging"
        if AT_USERNAME == "sandbox"
        else "https://api.africastalking.com/version1/messaging"
    )

    payload: dict[str, str] = {
        "username": AT_USERNAME,
        "to": normalized,
        "message": message,
    }
    if AT_SENDER_ID:
        payload["from"] = AT_SENDER_ID

    try:
        with httpx.Client(timeout=10) as client:
            resp = client.post(
                url,
                data=payload,
                headers={
                    "apiKey": AT_API_KEY,
                    "Accept": "application/json",
                },
            )
            resp.raise_for_status()
    except Exception as exc:
        logger.error("Failed to send SMS to %s: %s", normalized, exc)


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

    subject = f"Urban Drift Confirmation - {order_number}"
    body = (
        f"Hi {customer_name},\n\n"
        f"Thank you for shopping with Urban Drift! Your order has been recorded.\n\n"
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
          <p style="margin:0;font-size:14px;color:#3f3f46;">Hi <strong>{customer_name}</strong>, thank you for your order.</p>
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
        send_email(
            customer_phone,
            f"Urban Drift: Order {order_number} ({total_str}) confirmed. Complete your M-pesa PIN prompt if prompted.",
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
        f"Your M-Pesa payment has been confirmed.\n\n"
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
    if new_status not in {"processing", "shipped", "delivered"}:
        return

    status_messages = {
        "processing": f"Order {order_number} is now being packed at our Nairobi hub.",
        "shipped": f"Order {order_number} has been handed to our rider and is out for delivery.",
        "delivered": f"Order {order_number} has been delivered. Thanks for rocking Urban Drift!",
    }
    msg = status_messages[new_status]

    send_email(
        customer_email,
        f"Urban Drift Order {order_number} - {new_status.capitalize()}",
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
                f"We will notify you as soon as a decision is made."
            ),
        )
    if customer_phone:
        send_sms(
            customer_phone,
            f"Urban Drift: Return request for Order {order_number} ({reason}) received. The owner is reviewing your request.",
        )

    if OWNER_ALERT_EMAIL:
        send_email(
            OWNER_ALERT_EMAIL,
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
                f"Urban Drift Return Update - Order {order_number} (Rejected)",
                (
                    f"Your return request for Order {order_number} was rejected after owner review.\n\n"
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
        note = f"\nNote: {rejection_reason}" if rejection_reason else ""
        if customer_email:
            send_email(
                customer_email,
                f"Urban Drift Return Approved - Order {order_number}",
                (
                    f"Good news! Your return request for Order {order_number} has been approved.{note}\n\n"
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
    if OWNER_ALERT_EMAIL:
        send_email(
            OWNER_ALERT_EMAIL,
            f"[7-Day Window Exceeded] Return Attempt - Order {order_number}",
            (
                f"Tag: 7-Day Window Exceeded\n"
                f"Order Number: {order_number}\n"
                f"Customer: {customer_name} ({customer_contact})\n"
                f"Days Since Purchase: {days_since_purchase} days\n\n"
                f"The customer attempted an online return past the 7-day window and was informed that only in-shop processing can be done."
            ),
        )