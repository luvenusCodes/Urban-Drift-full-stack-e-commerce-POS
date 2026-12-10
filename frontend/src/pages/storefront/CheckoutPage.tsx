import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import {
    AlertCircle,
    CheckCircle2,
    CreditCard,
    Lock,
    Smartphone,
    Store,
    Tag,
    Truck,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import { formatKES } from "../../api/catalogue";
import {
    createOrder,
    initiateMpesaStkPush,
    normalizeKenyanPhone,
    validatePromoCode,
} from "../../api/orders";
import type { PromotionValidateResponse } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

type PaymentProvider = "mpesa" | "airtel_money" | "card";

const PAYMENT_OPTIONS: Array<{
    id: PaymentProvider;
    title: string;
    subtitle: string;
    badge: string;
}> = [
        {
            id: "mpesa",
            title: "M-Pesa Express Prompt",
            subtitle: "Instant STK push to your Safaricom phone",
            badge: "Instant",
        },
        {
            id: "airtel_money",
            title: "Airtel Money",
            subtitle: "Pay via Airtel Money mobile wallet",
            badge: "Mobile Money",
        },
        {
            id: "card",
            title: "Visa / Mastercard",
            subtitle: "Pay securely at pickup or via card link",
            badge: "Card",
        },
    ];

export function CheckoutPage() {
    const { user } = useAuth();
    const { items, subtotal, clearCart } = useCart();
    const navigate = useNavigate();

    const [customerName, setCustomerName] = useState(user?.full_name ?? "");
    const [phoneNumber, setPhoneNumber] = useState(user?.phone_number ?? "");
    const [handoffMethod, setHandoffMethod] = useState<
        "delivery" | "shop_pickup"
    >("delivery");
    const [deliveryTown, setDeliveryTown] = useState("");
    const [notes, setNotes] = useState("");
    const [paymentProvider, setPaymentProvider] =
        useState<PaymentProvider>("mpesa");

    const [promoInput, setPromoInput] = useState("");
    const [appliedPromo, setAppliedPromo] =
        useState<PromotionValidateResponse | null>(null);
    const [promoLoading, setPromoLoading] = useState(false);
    const [promoError, setPromoError] = useState<string | null>(null);

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (items.length === 0) {
        return <Navigate to="/cart" replace />;
    }

    const discountAmount = appliedPromo
        ? Number(appliedPromo.discount_applied ?? 0)
        : 0;
    const finalTotal = appliedPromo
        ? Math.max(0, Number(appliedPromo.final_subtotal ?? subtotal - discountAmount))
        : Math.max(0, subtotal);

    async function handleApplyPromo() {
        if (!promoInput.trim()) return;
        setPromoLoading(true);
        setPromoError(null);
        try {
            const res = await validatePromoCode(promoInput.trim(), subtotal);
            if (!res.valid) {
                setAppliedPromo(null);
                setPromoError("Promo code is not valid for this order.");
            } else {
                setAppliedPromo(res);
            }
        } catch (err) {
            setAppliedPromo(null);
            setPromoError(
                err instanceof Error ? err.message : "Invalid promo code."
            );
        } finally {
            setPromoLoading(false);
        }
    }

    async function handlePlaceOrder(e: FormEvent) {
        e.preventDefault();
        setError(null);

        const normalizedPhone = normalizeKenyanPhone(phoneNumber);
        if (!normalizedPhone || normalizedPhone.length < 12) {
            setError("Enter a valid Kenyan phone number (e.g., 0712345678).");
            return;
        }
        if (handoffMethod === "delivery" && !deliveryTown.trim()) {
            setError("Enter your delivery town, estate, or address.");
            return;
        }

        setSubmitting(true);
        try {
            const order = await createOrder({
                channel: "online",
                customer_name: customerName.trim() || user?.full_name || "Customer",
                customer_email: user?.email,
                customer_phone: normalizedPhone,
                handoff_method: handoffMethod,
                delivery_town_or_county:
                    handoffMethod === "delivery" ? deliveryTown.trim() : undefined,
                delivery_notes: notes.trim() || undefined,
                promo_code: appliedPromo?.code,
                discount_amount: discountAmount > 0 ? discountAmount : undefined,
                notes:
                    paymentProvider !== "mpesa"
                        ? `Preferred payment: ${paymentProvider}${notes.trim() ? ` | ${notes.trim()}` : ""}`
                        : notes.trim() || undefined,
                items: items.map((i) => ({
                    variant_id: i.variant_id,
                    quantity: i.quantity,
                })),
            });

            if (paymentProvider === "mpesa") {
                await initiateMpesaStkPush({
                    order_id: order.order_id,
                    phone_number: normalizedPhone,
                    amount: finalTotal,
                });
            }

            clearCart();
            navigate("/orders", {
                state: { justOrderedNumber: order.order_number },
            });
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Checkout failed. Please retry."
            );
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
                <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                    Checkout
                </h1>
                <p className="mt-1 text-xs text-zinc-500">
                    Confirm delivery details, review your order summary, and select a
                    payment method.
                </p>

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                <form
                    onSubmit={handlePlaceOrder}
                    className="mt-8 grid gap-8 lg:grid-cols-12"
                >
                    <div className="space-y-6 lg:col-span-7">
                        <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                            <h2 className="text-sm font-extrabold uppercase tracking-wider text-zinc-950">
                                Delivery & Contact Details
                            </h2>

                            <div className="mt-4 grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setHandoffMethod("delivery")}
                                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${handoffMethod === "delivery"
                                            ? "border-zinc-950 bg-zinc-950 text-white"
                                            : "border-zinc-200 bg-[#F6F5F2] text-zinc-700 hover:border-zinc-400"
                                        }`}
                                >
                                    <Truck className="h-4 w-4" />
                                    Rider / Courier Delivery
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setHandoffMethod("shop_pickup")}
                                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${handoffMethod === "shop_pickup"
                                            ? "border-zinc-950 bg-zinc-950 text-white"
                                            : "border-zinc-200 bg-[#F6F5F2] text-zinc-700 hover:border-zinc-400"
                                        }`}
                                >
                                    <Store className="h-4 w-4" />
                                    In-Store Pickup
                                </button>
                            </div>

                            <div className="mt-4 space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Full Name
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={customerName}
                                            onChange={(e) => setCustomerName(e.target.value)}
                                            placeholder="Your full name"
                                            className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2.5 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Phone Number (M-Pesa / Rider)
                                        </label>
                                        <input
                                            type="tel"
                                            required
                                            value={phoneNumber}
                                            onChange={(e) => setPhoneNumber(e.target.value)}
                                            placeholder="0712345678"
                                            className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2.5 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                </div>

                                {handoffMethod === "delivery" && (
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Delivery Town / Estate / Street
                                        </label>
                                        <textarea
                                            required
                                            rows={2}
                                            value={deliveryTown}
                                            onChange={(e) => setDeliveryTown(e.target.value)}
                                            placeholder="e.g., Kilimani, Argwings Kodhek Rd, Apt 4B"
                                            className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2.5 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                )}

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Delivery Instructions (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Gate code, preferred delivery window..."
                                        className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2.5 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                Promo Code
                            </label>
                            <div className="mt-3 flex gap-2">
                                <div className="relative flex-1">
                                    <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                    <input
                                        type="text"
                                        value={promoInput}
                                        onChange={(e) =>
                                            setPromoInput(e.target.value.toUpperCase())
                                        }
                                        placeholder="ENTER CODE (E.G. DRIFT10)"
                                        className="w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] py-2 pl-9 pr-3 text-sm uppercase text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                    />
                                </div>
                                <button
                                    type="button"
                                    disabled={promoLoading || !promoInput.trim()}
                                    onClick={handleApplyPromo}
                                    className="rounded-lg border border-zinc-950 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 hover:bg-zinc-950 hover:text-white disabled:opacity-40"
                                >
                                    {promoLoading ? "Checking..." : "Apply"}
                                </button>
                            </div>

                            {promoError && (
                                <p className="mt-2 text-xs text-red-600">{promoError}</p>
                            )}
                            {appliedPromo && (
                                <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Code {appliedPromo.code} applied (−
                                    {formatKES(discountAmount)})
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="space-y-6 lg:col-span-5">
                        <div className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-6">
                            <h2 className="text-sm font-extrabold uppercase tracking-wider text-zinc-950">
                                Order Summary
                            </h2>

                            <ul className="mt-4 divide-y divide-zinc-200 text-sm">
                                {items.map((item) => (
                                    <li
                                        key={item.variant_id}
                                        className="flex justify-between py-2.5"
                                    >
                                        <span className="text-zinc-700">
                                            {item.product_name}{" "}
                                            <span className="text-zinc-500">
                                                × {item.quantity}
                                            </span>
                                        </span>
                                        <span className="font-semibold text-zinc-950">
                                            {formatKES(item.unit_price * item.quantity)}
                                        </span>
                                    </li>
                                ))}
                            </ul>

                            <div className="mt-4 space-y-2 border-t border-zinc-200 pt-4 text-sm">
                                <div className="flex justify-between text-zinc-600">
                                    <span>Subtotal</span>
                                    <span>{formatKES(subtotal)}</span>
                                </div>
                                {discountAmount > 0 && (
                                    <div className="flex justify-between font-medium text-emerald-700">
                                        <span>Promo Discount</span>
                                        <span>−{formatKES(discountAmount)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-extrabold text-zinc-950">
                                    <span>Total Payable</span>
                                    <span>{formatKES(finalTotal)}</span>
                                </div>
                            </div>
                        </div>

                        <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                            <div className="flex items-center justify-between">
                                <h2 className="text-sm font-extrabold uppercase tracking-wider text-zinc-950">
                                    Payment Method
                                </h2>
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500">
                                    <Lock className="h-3 w-3 text-emerald-600" />
                                    Encrypted
                                </span>
                            </div>

                            <div className="mt-4 space-y-2.5">
                                {PAYMENT_OPTIONS.map((option) => {
                                    const selected = paymentProvider === option.id;
                                    const Icon =
                                        option.id === "card" ? CreditCard : Smartphone;

                                    return (
                                        <label
                                            key={option.id}
                                            className={`flex cursor-pointer items-center gap-3.5 rounded-xl border p-3.5 transition ${selected
                                                    ? "border-zinc-950 bg-[#F6F5F2]"
                                                    : "border-zinc-200 bg-white hover:border-zinc-400"
                                                }`}
                                        >
                                            <input
                                                type="radio"
                                                name="paymentProvider"
                                                value={option.id}
                                                checked={selected}
                                                onChange={() => setPaymentProvider(option.id)}
                                                className="h-4 w-4 accent-zinc-950"
                                            />
                                            <div
                                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${selected
                                                        ? "bg-zinc-950 text-white"
                                                        : "bg-zinc-100 text-zinc-600"
                                                    }`}
                                            >
                                                <Icon className="h-4 w-4" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-sm font-bold text-zinc-950">
                                                        {option.title}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${selected
                                                                ? "bg-zinc-950 text-white"
                                                                : "bg-zinc-100 text-zinc-500"
                                                            }`}
                                                    >
                                                        {option.badge}
                                                    </span>
                                                </div>
                                                <p className="mt-0.5 text-xs text-zinc-500">
                                                    {option.subtitle}
                                                </p>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>

                            <button
                                type="submit"
                                disabled={submitting}
                                className="mt-6 w-full rounded-lg bg-zinc-950 px-4 py-3 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800 disabled:opacity-50"
                            >
                                {submitting
                                    ? "Processing Order..."
                                    : paymentProvider === "mpesa"
                                        ? `Send M-Pesa Prompt (${formatKES(finalTotal)})`
                                        : `Place Order (${formatKES(finalTotal)})`}
                            </button>
                        </div>
                    </div>
                </form>
            </main>
        </div>
    );
}