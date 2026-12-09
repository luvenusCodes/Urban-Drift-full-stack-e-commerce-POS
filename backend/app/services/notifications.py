import logging
import os
import smtplib
from email.message import EmailMessage
import httpx

logger = logging.getLogger("urbandrift.notifications")

SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
EMAIL_FROM = os.getenv("EMAIL_FROM", "orders@urbandrift.ke")

AT_USERNAME = os.getenv("AT_USERNAME", "sandbox")
AT_API_KEY = os.getenv("AT_API_KEY", "")
AT_SENDER_ID = os.getenv("AT_SENDER_ID", "")

def _format_kes(amount: float | int | str) -> str:
    return f"KES {int(round(float(amount))):,}"

def send_email(to_email: str, subject: str, body: str) -> None:
    if not to_email:
        return

    if not SMTP_HOST or not SMTP_PASSWORD:
        logger.info("[DEV EMAIL] To=%s | Subject=%s | Body=%s", to_email, subject, body)
        return

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = EMAIL_FROM
    msg["To"] = to_email
    msg.set_content(body)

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
        order_number: str,
        total_amount: float | int | str,
) -> None:
    total_str = _format_kes(total_amount)
    subject = f"Urban Drift Order {order_number} Received"
    body = (
        f"Thanks for shopping with Urban Drift.\n\n"
        f"Order Number: {order_number}\n"
        f"Amount Due: {total_str}\n\n"
        f"Complete your M-Pesa prompt to confirm dispatch."
    )
    send_email(customer_email, subject, body)
    if customer_phone:
        send_sms(
            customer_phone,
            f"Urban Drift: Order {order_number} ({total_str}) received. Complete your M-Pesa PIN prompt to confirm.",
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