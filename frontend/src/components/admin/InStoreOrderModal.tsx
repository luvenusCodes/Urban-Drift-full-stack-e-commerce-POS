import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
    AlertCircle,
    CheckCircle2,
    Plus,
    ShoppingBag,
    Trash2,
    X,
} from "lucide-react";
import { fetchAdminProducts } from "../../api/admin";
import {
    createOrder,
    initiateMpesaStkPush,
    normalizeKenyanPhone,
    validatePromoCode,
} from "../../api/orders";
import { apiClient } from "../../api/client";
import { formatKES } from "../../api/catalogue";
import type { Product, ProductVariant } from "../../types/api";

interface PosLine {
    variant_id: string;
    label: string;
    unit_price: number;
    max_stock: number;
    quantity: number;
}

interface InStoreOrderModalProps {
    open: boolean;
    onClose: () => void;
    onOrderCreated?: (orderNumber: string) => void;
}

type ModalPaymentChoice = "cash" | "mpesa_till" | "mpesa_stk" | "card";

export function InStoreOrderModal({
    open,
    onClose,
    onOrderCreated,
}: InStoreOrderModalProps) {
    const [products, setProducts] = useState<Product[]>([]);
    const [loadingCatalogue, setLoadingCatalogue] = useState(false);

    const [selectedVariantId, setSelectedVariantId] = useState("");
    const [lines, setLines] = useState<PosLine[]>([]);

    const [customerName, setCustomerName] = useState("Walk-in Customer");
    const [customerPhone, setCustomerPhone] = useState("");
    const [paymentMethod, setPaymentMethod] =
        useState<ModalPaymentChoice>("cash");
    const [mpesaCode, setMpesaCode] = useState("");
    const [markPaidNow, setMarkPaidNow] = useState(true);

    const [promoCode, setPromoCode] = useState("");
    const [discountAmount, setDiscountAmount] = useState(0);
    const [promoApplied, setPromoApplied] = useState<string | null>(null);

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        let active = true;
        setLoadingCatalogue(true);
        setError(null);
        fetchAdminProducts()
            .then((list) => {
                if (!active) return;
                setProducts(list.filter((p) => p.status === "active"));
            })
            .catch(() => {
                if (active) setError("Failed to load store products.");
            })
            .finally(() => {
                if (active) setLoadingCatalogue(false);
            });
        return () => {
            active = false;
        };
    }, [open]);

    const variantOptions = useMemo(() => {
        const opts: Array<{
            variant_id: string;
            label: string;
            unit_price: number;
            stock: number;
        }> = [];
        for (const p of products) {
            for (const v of p.variants ?? []) {
                const raw = v as ProductVariant & {
                    available_stock?: number;
                    stock_quantity?: number;
                    variant_name?: string;
                    color?: string | null;
                };
                const stock = Number(
                    raw.available_stock ?? raw.stock_quantity ?? 0
                );
                const price = Number(
                    raw.effective_price ?? raw.price_override ?? p.base_price ?? 0
                );
                const variantTitle =
                    raw.variant_name ??
                    [raw.size, raw.color].filter(Boolean).join(" / ");
                opts.push({
                    variant_id: raw.variant_id,
                    label: `${p.name}${variantTitle ? ` — ${variantTitle}` : ""} (${raw.sku}) [${stock} in stock]`,
                    unit_price: Math.round(price),
                    stock,
                });
            }
        }
        return opts;
    }, [products]);

    const subtotal = useMemo(
        () => lines.reduce((sum, l) => sum + l.unit_price * l.quantity, 0),
        [lines]
    );

    const finalTotal = Math.max(0, subtotal - discountAmount);

    function handleAddLine() {
        const found = variantOptions.find(
            (v) => v.variant_id === selectedVariantId
        );
        if (!found || found.stock <= 0) return;

        setLines((prev) => {
            const existing = prev.find((l) => l.variant_id === found.variant_id);
            if (existing) {
                return prev.map((l) =>
                    l.variant_id === found.variant_id
                        ? { ...l, quantity: Math.min(l.max_stock, l.quantity + 1) }
                        : l
                );
            }
            return [
                ...prev,
                {
                    variant_id: found.variant_id,
                    label: found.label,
                    unit_price: found.unit_price,
                    max_stock: found.stock,
                    quantity: 1,
                },
            ];
        });
        setSelectedVariantId("");
    }

    async function handleApplyPromo() {
        if (!promoCode.trim() || subtotal <= 0) return;
        setError(null);
        try {
            const res = await validatePromoCode(promoCode, subtotal);
            if (res.valid) {
                setDiscountAmount(Math.round(Number(res.discount_applied ?? 0)));
                setPromoApplied(res.code);
            } else {
                setDiscountAmount(0);
                setPromoApplied(null);
                setError("Promo code is invalid or below minimum order amount.");
            }
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Could not validate promo code."
            );
        }
    }

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (lines.length === 0) {
            setError("Add at least one item to the in-store order.");
            return;
        }

        const normalizedPhone = customerPhone.trim()
            ? normalizeKenyanPhone(customerPhone)
            : "254700000000";

        if (
            paymentMethod === "mpesa_stk" &&
            !/^254[17]\d{8}$/.test(normalizedPhone)
        ) {
            setError(
                "Enter a valid Safaricom M-Pesa phone number (e.g., 0712345678) for M-Pesa Express."
            );
            return;
        }

        setSubmitting(true);
        setError(null);
        try {
            const order = await createOrder({
                channel: "in_store",
                customer_name: customerName.trim() || "Walk-in Customer",
                customer_phone: normalizedPhone,
                handoff_method: "shop_pickup",
                promo_code: promoApplied ?? undefined,
                discount_amount: discountAmount > 0 ? discountAmount : undefined,
                delivery_fee: 0,
                notes:
                    paymentMethod === "card"
                        ? "In-store POS sale (Card / PDQ)"
                        : "In-store POS sale",
                items: lines.map((l) => ({
                    variant_id: l.variant_id,
                    quantity: l.quantity,
                })),
            });

            const payableAmount = Math.round(
                Number(order.total_amount ?? finalTotal)
            );

            if (payableAmount > 0) {
                if (paymentMethod === "mpesa_stk" && !mpesaCode.trim()) {
                    await initiateMpesaStkPush({
                        order_id: order.order_id,
                        phone_number: normalizedPhone,
                        amount: payableAmount,
                    });
                } else if (markPaidNow) {
                    const backendMethod =
                        paymentMethod === "card" ? "bank_transfer" : paymentMethod;
                    await apiClient.post(`/orders/${order.order_id}/payments`, {
                        payment_method: backendMethod,
                        amount: payableAmount,
                        status: "completed",
                        external_reference: mpesaCode.trim() || undefined,
                    });
                }
            }

            setLines([]);
            setCustomerName("Walk-in Customer");
            setCustomerPhone("");
            setMpesaCode("");
            setPromoCode("");
            setPromoApplied(null);
            setDiscountAmount(0);

            onOrderCreated?.(order.order_number);
            onClose();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create in-store order."
            );
        } finally {
            setSubmitting(false);
        }
    }

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs">
            <form
                onSubmit={handleSubmit}
                className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
            >
                <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3B5BFD] text-white">
                            <ShoppingBag className="h-4 w-4" />
                        </div>
                        <div>
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                New In-Store Sale (POS)
                            </h2>
                            <p className="text-xs text-zinc-500">
                                Deducts FIFO batch stock immediately and records shop pickup.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                {/* Add Product Variant Row */}
                <div className="mt-4">
                    <label className="block text-xs font-semibold text-zinc-700">
                        Select Product &amp; Variant
                    </label>
                    <div className="mt-1.5 flex gap-2">
                        <select
                            value={selectedVariantId}
                            onChange={(e) => setSelectedVariantId(e.target.value)}
                            disabled={loadingCatalogue}
                            className="flex-1 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                        >
                            <option value="">
                                {loadingCatalogue
                                    ? "Loading store inventory..."
                                    : "Choose item to add..."}
                            </option>
                            {variantOptions.map((opt) => (
                                <option
                                    key={opt.variant_id}
                                    value={opt.variant_id}
                                    disabled={opt.stock <= 0}
                                >
                                    {opt.label} — {formatKES(opt.unit_price)}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            onClick={handleAddLine}
                            disabled={!selectedVariantId}
                            className="inline-flex items-center gap-1 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-40"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                        </button>
                    </div>
                </div>

                {/* Line Items */}
                {lines.length > 0 && (
                    <div className="mt-4 divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-[#F4F5F9]/60 px-3.5">
                        {lines.map((line) => (
                            <div
                                key={line.variant_id}
                                className="flex items-center justify-between gap-3 py-2.5 text-xs"
                            >
                                <div className="min-w-0 flex-1">
                                    <p className="truncate font-semibold text-zinc-900">
                                        {line.label}
                                    </p>
                                    <p className="text-zinc-500">
                                        {formatKES(line.unit_price)} each
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="number"
                                        min={1}
                                        max={line.max_stock}
                                        value={line.quantity}
                                        onChange={(e) =>
                                            setLines((prev) =>
                                                prev.map((l) =>
                                                    l.variant_id === line.variant_id
                                                        ? {
                                                            ...l,
                                                            quantity: Math.min(
                                                                l.max_stock,
                                                                Math.max(1, Number(e.target.value))
                                                            ),
                                                        }
                                                        : l
                                                )
                                            )
                                        }
                                        className="w-14 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-center font-bold text-zinc-900"
                                    />
                                    <span className="w-24 text-right font-bold text-zinc-950">
                                        {formatKES(line.unit_price * line.quantity)}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setLines((prev) =>
                                                prev.filter((l) => l.variant_id !== line.variant_id)
                                            )
                                        }
                                        className="rounded p-1 text-zinc-400 hover:text-rose-600"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Customer & Payment Details */}
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                        <label className="block text-xs font-semibold text-zinc-700">
                            Customer Name
                        </label>
                        <input
                            type="text"
                            required
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-zinc-700">
                            Customer Phone {paymentMethod === "mpesa_stk" ? "*" : "(Optional)"}
                        </label>
                        <input
                            type="tel"
                            required={paymentMethod === "mpesa_stk"}
                            value={customerPhone}
                            onChange={(e) => setCustomerPhone(e.target.value)}
                            placeholder="0712345678"
                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900"
                        />
                    </div>
                </div>

                {/* Promo & Payment Method */}
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                        <label className="block text-xs font-semibold text-zinc-700">
                            Promo Code (Optional)
                        </label>
                        <div className="mt-1 flex gap-1.5">
                            <input
                                type="text"
                                value={promoCode}
                                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                                placeholder="DRIFT10"
                                className="flex-1 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-xs uppercase text-zinc-900"
                            />
                            <button
                                type="button"
                                onClick={handleApplyPromo}
                                className="rounded-xl border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
                            >
                                Apply
                            </button>
                        </div>
                        {promoApplied && (
                            <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                {promoApplied} (−{formatKES(discountAmount)})
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-zinc-700">
                            Payment Method
                        </label>
                        <select
                            value={paymentMethod}
                            onChange={(e) =>
                                setPaymentMethod(e.target.value as ModalPaymentChoice)
                            }
                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900"
                        >
                            <option value="cash">Cash</option>
                            <option value="mpesa_till">M-Pesa Till / Buy Goods</option>
                            <option value="mpesa_stk">M-Pesa Express</option>
                            <option value="card">Card / PDQ</option>
                        </select>
                    </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-700">
                        <input
                            type="checkbox"
                            checked={markPaidNow}
                            onChange={(e) => setMarkPaidNow(e.target.checked)}
                            className="h-4 w-4 accent-[#3B5BFD]"
                        />
                        Mark order as Paid immediately
                    </label>

                    {markPaidNow && paymentMethod !== "cash" && (
                        <input
                            type="text"
                            value={mpesaCode}
                            onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
                            placeholder="M-Pesa / PDQ Ref (e.g., SL89K2M1P0)"
                            className="w-56 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 font-mono text-xs uppercase text-zinc-900"
                        />
                    )}
                </div>

                {/* Footer Total & Submit */}
                <div className="mt-6 flex items-center justify-between border-t border-zinc-100 pt-4">
                    <div>
                        <span className="block text-[11px] font-medium text-zinc-500">
                            Total Payable
                        </span>
                        <span className="text-xl font-extrabold text-zinc-950">
                            {formatKES(finalTotal)}
                        </span>
                    </div>

                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-xl border border-zinc-200 px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting || lines.length === 0}
                            className="rounded-xl bg-[#3B5BFD] px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                            {submitting ? "Recording Sale..." : "Complete In-Store Sale"}
                        </button>
                    </div>
                </div>
            </form>
        </div>
    );
}