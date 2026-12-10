import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    AlertCircle,
    CheckCircle2,
    Loader2,
    Phone,
    RefreshCw,
    Tag,
    X,
} from "lucide-react";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { formatKES } from "../../api/catalogue";
import {
    createOrder,
    fetchOrderById,
    initiateMpesaStkPush,
    normalizeKenyanPhone,
    validatePromoCode,
} from "../../api/orders";
import type { Order, PromotionValidateResponse } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

const PAID_STATUSES = new Set(["paid", "processing", "shipped", "delivered"]);

export function CheckoutPage() {
    const { items, subtotal, clearCart } = useCart();
    const { user } = useAuth();
    const navigate = useNavigate();

    const [customerName, setCustomerName] = useState(user?.full_name ?? "");
    const [customerEmail, setCustomerEmail] = useState(user?.email ?? "");
    const [handoffMethod, setHandoffMethod] = useState<"delivery" | "shop_pickup">(
        "delivery"
    );
    const [shippingAddress, setShippingAddress] = useState("");
    const [notes, setNotes] = useState("");
    const [phoneInput, setPhoneInput] = useState(user?.phone_number ?? "");

    // Promo state
    const [promoInput, setPromoInput] = useState("");
    const [appliedPromo, setAppliedPromo] =
        useState<PromotionValidateResponse | null>(null);
    const [promoLoading, setPromoLoading] = useState(false);
    const [promoError, setPromoError] = useState<string | null>(null);

    // Order & STK Push state
    const [activeOrder, setActiveOrder] = useState<Order | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [checkoutError, setCheckoutError] = useState<string | null>(null);
    const [stkMessage, setStkMessage] = useState<string | null>(null);
    const [polling, setPolling] = useState(false);
    const [pollTimedOut, setPollTimedOut] = useState(false);

    const pollTimerRef = useRef<number | null>(null);

    const discountAmount = appliedPromo
        ? Number(appliedPromo.discount_applied ?? 0)
        : 0;
    const finalTotal = Math.max(0, subtotal - discountAmount);

    useEffect(() => {
        if (user) {
            setCustomerName((prev) => prev || user.full_name || "");
            setCustomerEmail((prev) => prev || user.email || "");
            setPhoneInput((prev) => prev || user.phone_number || "");
        }
    }, [user]);

    useEffect(() => {
        return () => {
            if (pollTimerRef.current) {
                window.clearInterval(pollTimerRef.current);
            }
        };
    }, []);

    async function handleApplyPromo() {
        if (!promoInput.trim()) return;
        setPromoLoading(true);
        setPromoError(null);
        try {
            const result = await validatePromoCode(promoInput, subtotal);
            if (!result.valid) {
                setPromoError("Promo code is not valid for this order.");
                setAppliedPromo(null);
            } else {
                setAppliedPromo(result);
            }
        } catch (err) {
            setAppliedPromo(null);
            setPromoError(
                err instanceof Error ? err.message : "Could not apply promo code."
            );
        } finally {
            setPromoLoading(false);
        }
    }

    function handleRemovePromo() {
        setAppliedPromo(null);
        setPromoInput("");
        setPromoError(null);
    }

    function startPaymentPolling(orderId: string) {
        if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
        }
        setPolling(true);
        setPollTimedOut(false);

        let attempts = 0;
        const maxAttempts = 20; // 20 * 3s = 60 seconds

        pollTimerRef.current = window.setInterval(async () => {
            attempts += 1;
            try {
                const latest = await fetchOrderById(orderId);
                setActiveOrder(latest);

                if (PAID_STATUSES.has(latest.status)) {
                    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
                    setPolling(false);
                    clearCart();
                } else if (latest.status === "cancelled" || latest.status === "failed") {
                    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
                    setPolling(false);
                } else if (attempts >= maxAttempts) {
                    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
                    setPolling(false);
                    setPollTimedOut(true);
                }
            } catch {
                if (attempts >= maxAttempts) {
                    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
                    setPolling(false);
                    setPollTimedOut(true);
                }
            }
        }, 3000);
    }

    async function handleManualRefreshStatus() {
        if (!activeOrder) return;
        setPolling(true);
        try {
            const latest = await fetchOrderById(activeOrder.order_id);
            setActiveOrder(latest);
            if (PAID_STATUSES.has(latest.status)) {
                clearCart();
                setPollTimedOut(false);
            }
        } finally {
            setPolling(false);
        }
    }

    async function handlePlaceOrderAndPay(e: FormEvent) {
        e.preventDefault();
        setCheckoutError(null);

        if (!customerName.trim()) {
            setCheckoutError("Please enter your full name.");
            return;
        }

        const normalizedPhone = normalizeKenyanPhone(phoneInput);
        if (!/^254(7|1)\d{8}$/.test(normalizedPhone)) {
            setCheckoutError(
                "Enter a valid Kenyan mobile number (e.g., 0712345678 or 254712345678)."
            );
            return;
        }

        if (handoffMethod === "delivery" && !shippingAddress.trim()) {
            setCheckoutError("Please enter a delivery town or address.");
            return;
        }

        setSubmitting(true);
        try {
            const order =
                activeOrder ??
                (await createOrder({
                    channel: "online",
                    customer_name: customerName.trim(),
                    customer_email: customerEmail.trim() || undefined,
                    customer_phone: normalizedPhone,
                    delivery_town_or_county:
                        handoffMethod === "delivery"
                            ? shippingAddress.trim()
                            : "Nairobi (Shop Pickup)",
                    delivery_notes: notes.trim() || undefined,
                    promo_code: appliedPromo?.code,
                    discount_amount: discountAmount,
                    delivery_fee: 0,
                    handoff_method: handoffMethod,
                    notes: notes.trim() || undefined,
                    items: items.map((i) => ({
                        variant_id: i.variant_id,
                        quantity: i.quantity,
                    })),
                }));

            setActiveOrder(order);

            const amountToCharge = Math.max(
                1,
                Math.round(Number(order.total_amount ?? finalTotal))
            );

            const stkRes = await initiateMpesaStkPush({
                order_id: order.order_id,
                phone_number: normalizedPhone,
                amount: amountToCharge,
            });

            setStkMessage(
                stkRes.customer_message ||
                "M-Pesa prompt sent to your phone. Enter your PIN to complete payment."
            );
            startPaymentPolling(order.order_id);
        } catch (err) {
            setCheckoutError(
                err instanceof Error ? err.message : "Failed to initiate checkout."
            );
        } finally {
            setSubmitting(false);
        }
    }

    const isPaid = activeOrder ? PAID_STATUSES.has(activeOrder.status) : false;

    if (items.length === 0 && !activeOrder) {
        return (
            <div className="min-h-screen bg-zinc-950 text-zinc-100">
                <StorefrontNavbar />
                <main className="mx-auto max-w-3xl px-4 py-16 text-center">
                    <h1 className="text-xl font-bold text-white">Nothing to check out</h1>
                    <p className="mt-2 text-sm text-zinc-400">
                        Add items to your cart before proceeding to checkout.
                    </p>
                    <Link
                        to="/"
                        className="mt-5 inline-block rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-zinc-950"
                    >
                        Back to Shop
                    </Link>
                </main>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100">
            <StorefrontNavbar />

            <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
                <h1 className="text-2xl font-bold text-white">Checkout</h1>

                {isPaid && activeOrder ? (
                    <div className="mt-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-8 text-center">
                        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
                        <h2 className="mt-3 text-2xl font-bold text-white">
                            Payment Confirmed
                        </h2>
                        <p className="mt-1 text-sm text-zinc-300">
                            Order{" "}
                            <span className="font-mono font-semibold text-amber-400">
                                {activeOrder.order_number}
                            </span>{" "}
                            ({formatKES(activeOrder.total_amount)}) is confirmed and being
                            prepared.
                        </p>
                        <div className="mt-6 flex justify-center gap-3">
                            <button
                                type="button"
                                onClick={() => navigate("/orders")}
                                className="rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-amber-300"
                            >
                                View My Orders
                            </button>
                            <Link
                                to="/"
                                className="rounded-lg border border-zinc-700 px-5 py-2.5 text-sm text-zinc-200 hover:bg-zinc-900"
                            >
                                Continue Shopping
                            </Link>
                        </div>
                    </div>
                ) : (
                    <div className="mt-6 grid gap-8 lg:grid-cols-3">
                        <form
                            onSubmit={handlePlaceOrderAndPay}
                            className="space-y-6 lg:col-span-2"
                        >
                            {checkoutError && (
                                <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300">
                                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                                    <span>{checkoutError}</span>
                                </div>
                            )}

                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-6">
                                <h2 className="text-base font-bold text-white">
                                    1. Customer & Delivery Details
                                </h2>
                                <div className="mt-4 space-y-4">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div>
                                            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
                                                Full Name
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                disabled={Boolean(activeOrder)}
                                                value={customerName}
                                                onChange={(e) => setCustomerName(e.target.value)}
                                                placeholder="e.g., Jane Doe"
                                                className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
                                                Email (Optional)
                                            </label>
                                            <input
                                                type="email"
                                                disabled={Boolean(activeOrder)}
                                                value={customerEmail}
                                                onChange={(e) => setCustomerEmail(e.target.value)}
                                                placeholder="jane@example.com"
                                                className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
                                            Handoff Method
                                        </label>
                                        <div className="mt-1.5 flex gap-3">
                                            <button
                                                type="button"
                                                disabled={Boolean(activeOrder)}
                                                onClick={() => setHandoffMethod("delivery")}
                                                className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition ${handoffMethod === "delivery"
                                                        ? "border-amber-400 bg-amber-400/15 text-amber-300"
                                                        : "border-zinc-700 bg-zinc-950 text-zinc-400 hover:border-zinc-600"
                                                    }`}
                                            >
                                                Rider / Courier Delivery
                                            </button>
                                            <button
                                                type="button"
                                                disabled={Boolean(activeOrder)}
                                                onClick={() => setHandoffMethod("shop_pickup")}
                                                className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition ${handoffMethod === "shop_pickup"
                                                        ? "border-amber-400 bg-amber-400/15 text-amber-300"
                                                        : "border-zinc-700 bg-zinc-950 text-zinc-400 hover:border-zinc-600"
                                                    }`}
                                            >
                                                Shop Pickup
                                            </button>
                                        </div>
                                    </div>

                                    {handoffMethod === "delivery" && (
                                        <div>
                                            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
                                                Town / County & Delivery Address
                                            </label>
                                            <textarea
                                                rows={2}
                                                required
                                                disabled={Boolean(activeOrder)}
                                                value={shippingAddress}
                                                onChange={(e) => setShippingAddress(e.target.value)}
                                                placeholder="e.g., Kilimani, Wood Avenue, Apt 4B, Nairobi"
                                                className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
                                            />
                                        </div>
                                    )}

                                    <div>
                                        <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
                                            Delivery Notes (Optional)
                                        </label>
                                        <input
                                            type="text"
                                            disabled={Boolean(activeOrder)}
                                            value={notes}
                                            onChange={(e) => setNotes(e.target.value)}
                                            placeholder="Landmark or rider instructions"
                                            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-6">
                                <h2 className="text-base font-bold text-white">
                                    2. M-Pesa Express Payment
                                </h2>
                                <p className="mt-1 text-xs text-zinc-400">
                                    We will send an STK Push prompt to your Safaricom number.
                                </p>

                                <div className="mt-4">
                                    <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
                                        M-Pesa Phone Number
                                    </label>
                                    <div className="relative mt-1.5 max-w-sm">
                                        <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                                        <input
                                            type="tel"
                                            required
                                            value={phoneInput}
                                            onChange={(e) => setPhoneInput(e.target.value)}
                                            placeholder="0712 345 678"
                                            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
                                        />
                                    </div>
                                </div>

                                {stkMessage && (
                                    <div className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-200">
                                        <div className="flex items-center gap-2 font-semibold">
                                            {polling ? (
                                                <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                                            ) : (
                                                <Phone className="h-4 w-4 text-amber-400" />
                                            )}
                                            <span>
                                                {polling
                                                    ? "Waiting for M-Pesa PIN confirmation..."
                                                    : "Prompt Dispatched"}
                                            </span>
                                        </div>
                                        <p className="mt-1 text-xs text-amber-100/80">
                                            {stkMessage}
                                        </p>

                                        {activeOrder && (
                                            <div className="mt-3 flex flex-wrap items-center gap-3">
                                                <span className="text-xs text-zinc-300">
                                                    Order:{" "}
                                                    <strong className="font-mono">
                                                        {activeOrder.order_number}
                                                    </strong>{" "}
                                                    ({activeOrder.status})
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={handleManualRefreshStatus}
                                                    className="inline-flex items-center gap-1 rounded border border-amber-400/40 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-400/10"
                                                >
                                                    <RefreshCw className="h-3 w-3" />
                                                    Check Status
                                                </button>
                                            </div>
                                        )}

                                        {pollTimedOut && (
                                            <p className="mt-2 text-xs text-zinc-300">
                                                Still awaiting confirmation. If you already entered your
                                                PIN, click <strong>Check Status</strong> or resend the
                                                prompt below.
                                            </p>
                                        )}
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    disabled={submitting || polling}
                                    className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-5 py-3 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {submitting
                                        ? "Sending M-Pesa Prompt..."
                                        : activeOrder
                                            ? `Resend M-Pesa Prompt (${formatKES(
                                                activeOrder.total_amount
                                            )})`
                                            : `Pay ${formatKES(finalTotal)} with M-Pesa`}
                                </button>
                            </div>
                        </form>

                        {/* Right column: Promo Code + Summary */}
                        <div className="h-fit space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/80 p-6">
                            <h2 className="text-base font-bold text-white">Order Summary</h2>

                            <div className="space-y-2 border-b border-zinc-800 pb-4 text-xs text-zinc-300">
                                {items.map((item) => (
                                    <div
                                        key={item.variant_id}
                                        className="flex items-start justify-between gap-2"
                                    >
                                        <span>
                                            {item.quantity} × {item.product_name}
                                        </span>
                                        <span className="font-medium text-white">
                                            {formatKES(item.unit_price * item.quantity)}
                                        </span>
                                    </div>
                                ))}
                            </div>

                            {!activeOrder && (
                                <div className="border-b border-zinc-800 pb-4">
                                    <label className="block text-xs font-medium text-zinc-400">
                                        Promo Code
                                    </label>
                                    {appliedPromo ? (
                                        <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                                            <span className="inline-flex items-center gap-1.5 font-semibold">
                                                <Tag className="h-3.5 w-3.5" />
                                                {appliedPromo.code} (−{formatKES(discountAmount)})
                                            </span>
                                            <button
                                                type="button"
                                                onClick={handleRemovePromo}
                                                className="text-emerald-200 hover:text-white"
                                            >
                                                <X className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="mt-1.5 flex gap-2">
                                            <input
                                                type="text"
                                                value={promoInput}
                                                onChange={(e) =>
                                                    setPromoInput(e.target.value.toUpperCase())
                                                }
                                                placeholder="DRIFT10"
                                                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs uppercase text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
                                            />
                                            <button
                                                type="button"
                                                disabled={promoLoading || !promoInput.trim()}
                                                onClick={handleApplyPromo}
                                                className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-700 disabled:opacity-50"
                                            >
                                                {promoLoading ? "..." : "Apply"}
                                            </button>
                                        </div>
                                    )}
                                    {promoError && (
                                        <p className="mt-1.5 text-xs text-red-400">{promoError}</p>
                                    )}
                                </div>
                            )}

                            <div className="space-y-1.5 text-sm">
                                <div className="flex justify-between text-zinc-400">
                                    <span>Subtotal</span>
                                    <span className="text-white">{formatKES(subtotal)}</span>
                                </div>
                                {discountAmount > 0 && (
                                    <div className="flex justify-between text-emerald-400">
                                        <span>Discount ({appliedPromo?.code})</span>
                                        <span>−{formatKES(discountAmount)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between border-t border-zinc-800 pt-2.5 text-base font-bold text-white">
                                    <span>Total</span>
                                    <span className="text-amber-400">
                                        {formatKES(
                                            activeOrder ? activeOrder.total_amount : finalTotal
                                        )}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}