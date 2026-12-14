import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    AlertCircle,
    ArrowLeft,
    CheckCircle2,
    CreditCard,
    Loader2,
    Lock,
    Smartphone,
    Store,
    Tag,
    Trash2,
    Truck,
    UserCheck,
    XCircle,
} from "lucide-react";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { formatKES } from "../../api/catalogue";
import {
    createOrder,
    getMpesaCheckoutStatus,
    initiateMpesaCheckoutStkPush,
    normalizeKenyanPhone,
    validatePromoCode,
    type CreateOrderPayload,
} from "../../api/orders";
import type { PromotionValidateResponse } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";

type DeliveryMethod = "delivery" | "shop_pickup";
type PaymentProvider = "mpesa" | "airtel_money" | "card";

function isValidKenyanPhone(raw: string): boolean {
    const normalized = normalizeKenyanPhone(raw);
    return /^254[17]\d{8}$/.test(normalized);
}

export function CheckoutPage() {
    const navigate = useNavigate();
    const { items, subtotal, removeItem, clearCart } = useCart();
    const { user } = useAuth();

    const [deliveryMethod, setDeliveryMethod] =
        useState<DeliveryMethod>("delivery");
    const [customerName, setCustomerName] = useState(user?.full_name ?? "");
    const [customerEmail, setCustomerEmail] = useState(user?.email ?? "");
    const [contactPhone, setContactPhone] = useState("");
    const [mpesaPhone, setMpesaPhone] = useState("");
    const [deliveryTownOrCounty, setDeliveryTownOrCounty] = useState("");
    const [deliveryNotes, setDeliveryNotes] = useState("");

    const [promoInput, setPromoInput] = useState("");
    const [appliedPromo, setAppliedPromo] =
        useState<PromotionValidateResponse | null>(null);
    const [promoLoading, setPromoLoading] = useState(false);
    const [promoError, setPromoError] = useState<string | null>(null);

    const [paymentProvider, setPaymentProvider] =
        useState<PaymentProvider>("mpesa");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

    // M-Pesa STK confirmation state — Order ID & receipt are generated ONLY after PIN success
    const [awaitingStkCheckoutId, setAwaitingStkCheckoutId] = useState<string | null>(
        null
    );
    const [stkStatusMessage, setStkStatusMessage] = useState<string>(
        "Check your phone and enter your M-Pesa PIN to complete payment..."
    );
    const [pendingGuestContact, setPendingGuestContact] = useState<string>("");

    const discountAmount = useMemo(() => {
        if (!appliedPromo?.valid) return 0;
        return Math.min(subtotal, Number(appliedPromo.discount_applied ?? 0));
    }, [appliedPromo, subtotal]);

    const finalTotal = Math.max(0, subtotal - discountAmount);

    // Poll Daraja confirmation status while customer enters their M-Pesa PIN
    useEffect(() => {
        if (!awaitingStkCheckoutId) return;

        let active = true;
        let attempts = 0;
        const maxAttempts = 36; // ~90 seconds total wait

        const interval = window.setInterval(async () => {
            attempts += 1;
            try {
                const statusRes = await getMpesaCheckoutStatus(awaitingStkCheckoutId);
                if (!active) return;

                if (statusRes.status === "paid" && statusRes.order_number) {
                    window.clearInterval(interval);
                    setAwaitingStkCheckoutId(null);
                    setSubmitting(false);

                    if (!user && pendingGuestContact) {
                        sessionStorage.setItem(
                            "urban_drift_guest_order",
                            JSON.stringify({
                                order_number: statusRes.order_number,
                                contact: pendingGuestContact,
                            })
                        );
                    }

                    clearCart();
                    navigate("/orders", {
                        replace: true,
                        state: {
                            justOrderedNumber: statusRes.order_number,
                            justOrderedContact: pendingGuestContact,
                            mpesaReceiptNumber: statusRes.mpesa_receipt_number,
                        },
                    });
                    return;
                }

                if (
                    statusRes.status === "cancelled" ||
                    statusRes.status === "failed"
                ) {
                    window.clearInterval(interval);
                    setAwaitingStkCheckoutId(null);
                    setSubmitting(false);
                    setError(
                        statusRes.result_desc ||
                        "M-Pesa payment was cancelled or failed. No order or receipt was created—you can retry below."
                    );
                    return;
                }

                if (attempts >= maxAttempts) {
                    window.clearInterval(interval);
                    setAwaitingStkCheckoutId(null);
                    setSubmitting(false);
                    setError(
                        "Timed out waiting for M-Pesa PIN confirmation. No order was created—please retry if you did not complete the prompt."
                    );
                }
            } catch {
                // Keep polling transiently on brief network blips
            }
        }, 2500);

        return () => {
            active = false;
            window.clearInterval(interval);
        };
    }, [
        awaitingStkCheckoutId,
        clearCart,
        navigate,
        pendingGuestContact,
        user,
    ]);

    async function handleRemoveSummaryItem(variantId: string) {
        const target = items.find((i) => i.variant_id === variantId);
        if (!target) return;

        const nextSubtotal = Math.max(
            0,
            subtotal - target.unit_price * target.quantity
        );
        removeItem(variantId);

        if (appliedPromo?.valid) {
            if (nextSubtotal <= 0) {
                setAppliedPromo(null);
                setPromoError(null);
                return;
            }
            try {
                const res = await validatePromoCode(appliedPromo.code, nextSubtotal);
                if (!res.valid) {
                    setAppliedPromo(null);
                    setPromoError("Promo code removed: order total no longer qualifies.");
                } else {
                    setAppliedPromo(res);
                    setPromoError(null);
                }
            } catch (err) {
                setAppliedPromo(null);
                setPromoError(
                    err instanceof Error
                        ? `Promo code removed: ${err.message}`
                        : "Promo code removed because the updated order no longer qualifies."
                );
            }
        }
    }

    async function handleApplyPromo() {
        const code = promoInput.trim().toUpperCase();
        if (!code) return;

        setPromoLoading(true);
        setPromoError(null);
        try {
            const res = await validatePromoCode(code, subtotal);
            if (!res.valid) {
                setAppliedPromo(null);
                setPromoError("Promo code is not valid.");
            } else {
                setAppliedPromo(res);
                setPromoError(null);
            }
        } catch (err) {
            setAppliedPromo(null);
            setPromoError(
                err instanceof Error ? err.message : "Could not validate promo code."
            );
        } finally {
            setPromoLoading(false);
        }
    }

    async function handleCheckoutSubmit(e: FormEvent) {
        e.preventDefault();
        if (items.length === 0) return;

        if (paymentProvider !== "mpesa") {
            setError("Selected payment method is currently unavailable. Please use M-Pesa Express.");
            return;
        }

        if (!customerName.trim()) {
            setError("Please enter your full name.");
            return;
        }

        if (deliveryMethod === "delivery" && !deliveryTownOrCounty.trim()) {
            setError("Please enter your delivery town, county, or street address.");
            return;
        }

        if (!isValidKenyanPhone(mpesaPhone)) {
            setError(
                "Enter a valid Safaricom M-Pesa phone number (e.g., 0712345678)."
            );
            return;
        }
        const formattedPhone = normalizeKenyanPhone(mpesaPhone);

        setSubmitting(true);
        setError(null);

        const orderPayload: CreateOrderPayload = {
            channel: "online",
            customer_name: customerName.trim(),
            customer_email: customerEmail.trim() || undefined,
            customer_phone: formattedPhone,
            handoff_method:
                deliveryMethod === "delivery" ? "local_rider" : "shop_pickup",
            delivery_town_or_county:
                deliveryMethod === "delivery"
                    ? deliveryTownOrCounty.trim()
                    : undefined,
            delivery_notes: deliveryNotes.trim() || undefined,
            promo_code: appliedPromo?.valid ? appliedPromo.code : undefined,
            discount_amount:
                !appliedPromo?.valid && discountAmount > 0
                    ? discountAmount
                    : undefined,
            delivery_fee: 0,
            items: items.map((item) => ({
                variant_id: item.variant_id,
                quantity: item.quantity,
            })),
        };

        const guestContact = formattedPhone || customerEmail.trim();
        setPendingGuestContact(guestContact);

        try {
            if (finalTotal > 0) {
                const stkInit = await initiateMpesaCheckoutStkPush(
                    formattedPhone,
                    orderPayload
                );
                setStkStatusMessage(
                    `STK Prompt sent to ${mpesaPhone}. Enter your M-Pesa PIN to generate your Order ID and receipt...`
                );
                setAwaitingStkCheckoutId(stkInit.checkout_request_id);
                return;
            }

            // Zero-total promo orders create immediately
            const order = await createOrder(orderPayload);

            if (!user && guestContact) {
                sessionStorage.setItem(
                    "urban_drift_guest_order",
                    JSON.stringify({
                        order_number: order.order_number,
                        contact: guestContact,
                    })
                );
            }

            clearCart();
            navigate("/orders", {
                replace: true,
                state: {
                    justOrderedNumber: order.order_number,
                    justOrderedContact: guestContact,
                },
            });
            setSubmitting(false);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Checkout failed. Please try again."
            );
            setSubmitting(false);
        }
    }

    if (items.length === 0) {
        return (
            <div className="min-h-screen bg-white text-zinc-900">
                <StorefrontNavbar />
                <div className="mx-auto max-w-xl px-4 py-20 text-center">
                    <h1 className="text-2xl font-extrabold text-zinc-950">
                        Your bag is empty
                    </h1>
                    <p className="mt-2 text-sm text-zinc-500">
                        Add items from the storefront before checking out.
                    </p>
                    <Link
                        to="/"
                        className="mt-6 inline-flex items-center gap-2 rounded-lg bg-zinc-950 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Return to Shop
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
                <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <Link
                            to="/cart"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-950"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to Shopping Bag
                        </Link>
                        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-zinc-950">
                            {user ? "Checkout" : "Guest Checkout"}
                        </h1>
                        <p className="text-xs text-zinc-500">
                            Confirm delivery details, review your order summary, and select a
                            payment method.
                        </p>
                    </div>

                    {!user && (
                        <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2 text-xs text-zinc-700">
                            <UserCheck className="h-4 w-4 text-zinc-900" />
                            <span>Checking out as Guest.</span>
                            <Link
                                to="/login"
                                state={{ from: "/checkout" }}
                                className="font-bold text-zinc-950 underline"
                            >
                                Sign in
                            </Link>
                        </div>
                    )}
                </div>

                {/* Live M-Pesa PIN Confirmation Banner */}
                {awaitingStkCheckoutId && (
                    <div className="mb-6 flex items-start gap-3.5 rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-950 shadow-sm">
                        <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-emerald-700" />
                        <div>
                            <p className="text-sm font-extrabold">
                                Confirm M-Pesa Prompt on Your Phone
                            </p>
                            <p className="mt-1 text-xs leading-relaxed text-emerald-800">
                                {stkStatusMessage} Your official Order ID and M-Pesa receipt
                                will be generated immediately once your PIN is confirmed.
                            </p>
                        </div>
                    </div>
                )}

                {error && (
                    <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                <form
                    onSubmit={handleCheckoutSubmit}
                    className="grid gap-8 lg:grid-cols-12"
                >
                    {/* Left Column: Delivery & Promo */}
                    <div className="space-y-6 lg:col-span-7">
                        <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                Delivery &amp; Contact Details
                            </h2>

                            <div className="mt-4 grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => setDeliveryMethod("delivery")}
                                    className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-bold transition ${deliveryMethod === "delivery"
                                            ? "border-zinc-950 bg-zinc-950 text-white"
                                            : "border-zinc-200 bg-[#F6F5F2] text-zinc-700 hover:border-zinc-400"
                                        }`}
                                >
                                    <Truck className="h-4 w-4" />
                                    Rider / Courier Delivery
                                </button>
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => setDeliveryMethod("shop_pickup")}
                                    className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-bold transition ${deliveryMethod === "shop_pickup"
                                            ? "border-zinc-950 bg-zinc-950 text-white"
                                            : "border-zinc-200 bg-[#F6F5F2] text-zinc-700 hover:border-zinc-400"
                                        }`}
                                >
                                    <Store className="h-4 w-4" />
                                    In-Store Pickup
                                </button>
                            </div>

                            <div className="mt-5 space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Full Name *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            disabled={submitting}
                                            value={customerName}
                                            onChange={(e) => setCustomerName(e.target.value)}
                                            placeholder="Recipient full name"
                                            className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3 py-2 text-sm text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none disabled:opacity-60"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Email Address (Optional)
                                        </label>
                                        <input
                                            type="email"
                                            disabled={submitting}
                                            value={customerEmail}
                                            onChange={(e) => setCustomerEmail(e.target.value)}
                                            placeholder="you@example.com"
                                            className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3 py-2 text-sm text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none disabled:opacity-60"
                                        />
                                    </div>
                                </div>

                                {paymentProvider !== "mpesa" && (
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Contact Phone Number *
                                        </label>
                                        <input
                                            type="tel"
                                            required
                                            disabled={submitting}
                                            value={contactPhone}
                                            onChange={(e) => setContactPhone(e.target.value)}
                                            placeholder="0712345678"
                                            className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3 py-2 text-sm text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none disabled:opacity-60"
                                        />
                                    </div>
                                )}

                                {deliveryMethod === "delivery" && (
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Delivery Town / County / Street *
                                        </label>
                                        <textarea
                                            rows={2}
                                            required
                                            disabled={submitting}
                                            value={deliveryTownOrCounty}
                                            onChange={(e) =>
                                                setDeliveryTownOrCounty(e.target.value)
                                            }
                                            placeholder="e.g., Town, Estate, Street / Landmark, House or Apt No."
                                            className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3 py-2 text-sm text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none disabled:opacity-60"
                                        />
                                    </div>
                                )}

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Delivery Instructions (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        disabled={submitting}
                                        value={deliveryNotes}
                                        onChange={(e) => setDeliveryNotes(e.target.value)}
                                        placeholder="Gate code, preferred delivery window..."
                                        className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3 py-2 text-sm text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none disabled:opacity-60"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Promo Code Card */}
                        <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                Promo Code
                            </h2>
                            <div className="mt-3 flex gap-2">
                                <div className="relative flex-1">
                                    <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                    <input
                                        type="text"
                                        disabled={submitting}
                                        value={promoInput}
                                        onChange={(e) =>
                                            setPromoInput(e.target.value.toUpperCase())
                                        }
                                        placeholder="ENTER CODE (E.G. DRIFT10)"
                                        className="w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] py-2 pl-9 pr-3 font-mono text-xs uppercase text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none disabled:opacity-60"
                                    />
                                </div>
                                <button
                                    type="button"
                                    disabled={submitting || promoLoading || !promoInput.trim()}
                                    onClick={handleApplyPromo}
                                    className="rounded-lg border border-zinc-950 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 transition hover:bg-zinc-950 hover:text-white disabled:opacity-40"
                                >
                                    {promoLoading ? "Checking..." : "Apply"}
                                </button>
                            </div>

                            {promoError && (
                                <p className="mt-2 text-xs font-medium text-red-600">
                                    {promoError}
                                </p>
                            )}
                            {appliedPromo?.valid && (
                                <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    <span>
                                        Code {appliedPromo.code} applied (−
                                        {formatKES(discountAmount)})
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right Column: Order Summary & Payment Stack */}
                    <div className="space-y-6 lg:col-span-5">
                        <div className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-6">
                            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                Order Summary
                            </h2>

                            <ul className="mt-4 divide-y divide-zinc-200/80 text-xs">
                                {items.map((item) => {
                                    const variantLabel = [item.size, item.color]
                                        .filter(Boolean)
                                        .join(" / ");
                                    return (
                                        <li
                                            key={item.variant_id}
                                            className="flex items-center justify-between gap-3 py-2.5"
                                        >
                                            <span className="min-w-0 flex-1 text-zinc-700">
                                                <strong className="font-semibold text-zinc-950">
                                                    {item.product_name}
                                                </strong>{" "}
                                                {variantLabel ? `(${variantLabel}) ` : ""}×{" "}
                                                {item.quantity}
                                            </span>
                                            <div className="flex shrink-0 items-center gap-2">
                                                <span className="font-bold text-zinc-950">
                                                    {formatKES(item.unit_price * item.quantity)}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={submitting}
                                                    onClick={() =>
                                                        void handleRemoveSummaryItem(item.variant_id)
                                                    }
                                                    title={`Remove ${item.product_name}`}
                                                    aria-label={`Remove ${item.product_name}`}
                                                    className="rounded-md p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>

                            <div className="mt-4 space-y-2 border-t border-zinc-200 pt-4 text-xs">
                                <div className="flex justify-between text-zinc-600">
                                    <span>Subtotal</span>
                                    <span>{formatKES(subtotal)}</span>
                                </div>
                                {discountAmount > 0 && (
                                    <div className="flex justify-between font-semibold text-emerald-700">
                                        <span>Promo Discount ({appliedPromo?.code})</span>
                                        <span>−{formatKES(discountAmount)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between border-t border-zinc-200 pt-3 text-base font-extrabold text-zinc-950">
                                    <span>Total Payable</span>
                                    <span>{formatKES(finalTotal)}</span>
                                </div>
                            </div>
                        </div>

                        {/* Payment Method Card Stack */}
                        <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                            <div className="flex items-center justify-between">
                                <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                    Payment Method
                                </h2>
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400">
                                    <Lock className="h-3 w-3" />
                                    Encrypted
                                </span>
                            </div>

                            <div className="mt-4 space-y-2.5">
                                {/* M-Pesa Express Option */}
                                <div
                                    onClick={() => !submitting && setPaymentProvider("mpesa")}
                                    className={`cursor-pointer rounded-xl border p-3.5 transition ${paymentProvider === "mpesa"
                                            ? "border-zinc-950 bg-[#F6F5F2]"
                                            : "border-zinc-200 hover:border-zinc-400"
                                        }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-3">
                                            <input
                                                type="radio"
                                                name="paymentProvider"
                                                disabled={submitting}
                                                checked={paymentProvider === "mpesa"}
                                                onChange={() => setPaymentProvider("mpesa")}
                                                className="h-4 w-4 accent-zinc-950"
                                            />
                                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
                                                <Smartphone className="h-4 w-4" />
                                            </div>
                                            <div>
                                                <p className="text-xs font-bold text-zinc-950">
                                                    M-Pesa Express Prompt
                                                </p>
                                                <p className="text-[11px] text-zinc-500">
                                                    Order ID &amp; receipt issued upon PIN
                                                    confirmation
                                                </p>
                                            </div>
                                        </div>
                                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                            Instant
                                        </span>
                                    </div>

                                    {paymentProvider === "mpesa" && (
                                        <div
                                            onClick={(e) => e.stopPropagation()}
                                            className="mt-3 border-t border-zinc-200/80 pt-3"
                                        >
                                            <label className="block text-[11px] font-semibold text-zinc-700">
                                                M-Pesa Safaricom Phone Number *
                                            </label>
                                            <input
                                                type="tel"
                                                required
                                                disabled={submitting}
                                                value={mpesaPhone}
                                                onChange={(e) => setMpesaPhone(e.target.value)}
                                                placeholder="0712345678"
                                                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none disabled:opacity-60"
                                            />
                                        </div>
                                    )}
                                </div>

                                {/* Airtel Money — Completely Disabled */}
                                <div
                                    aria-disabled="true"
                                    className="cursor-not-allowed select-none rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 opacity-65"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-3">
                                            <input
                                                type="radio"
                                                name="paymentProvider"
                                                disabled
                                                checked={false}
                                                readOnly
                                                className="h-4 w-4 cursor-not-allowed accent-zinc-400"
                                            />
                                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600/80 text-white">
                                                <Smartphone className="h-4 w-4" />
                                            </div>
                                            <div>
                                                <p className="text-xs font-bold text-zinc-700">
                                                    Airtel Money
                                                </p>
                                                <p className="text-[11px] text-zinc-500">
                                                    Pay via Airtel Money mobile wallet
                                                </p>
                                                <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                                    Service currently unavailable
                                                </p>
                                            </div>
                                        </div>
                                        <span className="shrink-0 rounded bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                            Mobile Money
                                        </span>
                                    </div>
                                </div>

                                {/* Visa / Mastercard — Completely Disabled */}
                                <div
                                    aria-disabled="true"
                                    className="cursor-not-allowed select-none rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 opacity-65"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-3">
                                            <input
                                                type="radio"
                                                name="paymentProvider"
                                                disabled
                                                checked={false}
                                                readOnly
                                                className="h-4 w-4 cursor-not-allowed accent-zinc-400"
                                            />
                                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-700 text-white">
                                                <CreditCard className="h-4 w-4" />
                                            </div>
                                            <div>
                                                <p className="text-xs font-bold text-zinc-700">
                                                    Visa / Mastercard
                                                </p>
                                                <p className="text-[11px] text-zinc-500">
                                                    Pay securely at pickup or via card link
                                                </p>
                                                <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                                    Service currently unavailable
                                                </p>
                                            </div>
                                        </div>
                                        <span className="shrink-0 rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-600">
                                            Card
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={submitting}
                                className="mt-5 w-full rounded-xl bg-zinc-950 py-3.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800 disabled:opacity-50"
                            >
                                {awaitingStkCheckoutId
                                    ? "Waiting for M-Pesa PIN..."
                                    : submitting
                                        ? "Sending M-Pesa Prompt..."
                                        : `Send M-Pesa Prompt (${formatKES(finalTotal)})`}
                            </button>

                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => setCancelConfirmOpen(true)}
                                className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white py-3 text-xs font-bold uppercase tracking-wider text-zinc-600 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                            >
                                <XCircle className="h-3.5 w-3.5" />
                                Cancel Order
                            </button>
                        </div>
                    </div>
                </form>
            </main>

            <ConfirmDialog
                open={cancelConfirmOpen}
                title="Cancel Placing Order?"
                message="Are you sure you want to cancel placing this order? Your items will remain in your shopping bag and you will return to your cart."
                confirmLabel="Yes, Return to Cart"
                cancelLabel="Continue Checkout"
                onCancel={() => setCancelConfirmOpen(false)}
                onConfirm={() => {
                    setCancelConfirmOpen(false);
                    navigate("/cart");
                }}
            />
        </div>
    );
}