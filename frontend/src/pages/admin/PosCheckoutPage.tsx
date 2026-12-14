import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
    AlertCircle,
    Banknote,
    Building2,
    CheckCircle2,
    Minus,
    Package,
    Plus,
    Search,
    ShieldCheck,
    ShoppingBag,
    Smartphone,
    Trash2,
    X,
} from "lucide-react";
import {
    fetchAdminProducts,
    recordManualOrderPayment,
    updateOrderStatus,
    type PosPaymentMethod,
} from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import {
    createOrder,
    initiateMpesaStkPush,
    normalizeKenyanPhone,
    validatePromoCode,
} from "../../api/orders";
import type {
    Order,
    Product,
    ProductVariant,
    PromotionValidateResponse,
} from "../../types/api";
import { AdminLayout } from "../../components/layout/AdminLayout";

interface PosCartLine {
    variant_id: string;
    product_name: string;
    variant_name: string;
    sku: string;
    unit_price: number;
    available_stock: number;
    quantity: number;
}

interface ProductGroup {
    product: Product;
    activeVariants: ProductVariant[];
    totalStock: number;
    minPrice: number;
    maxPrice: number;
}

const MPESA_CODE_REGEX = /^[A-Z0-9]{10}$/;

export function PosCheckoutPage() {
    const [products, setProducts] = useState<Product[]>([]);
    const [loadingCatalog, setLoadingCatalog] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");

    // Variant Picker Modal state
    const [pickerProduct, setPickerProduct] = useState<Product | null>(null);
    const [selectedVariantId, setSelectedVariantId] = useState<string>("");
    const [pickerQty, setPickerQty] = useState<number>(1);
    const [pickerError, setPickerError] = useState<string | null>(null);

    const [cart, setCart] = useState<PosCartLine[]>([]);
    const [customerName, setCustomerName] = useState("Walk-in Customer");
    const [customerPhone, setCustomerPhone] = useState("");
    const [customerEmail, setCustomerEmail] = useState("");
    const [manualDiscount, setManualDiscount] = useState("0");

    const [promoInput, setPromoInput] = useState("");
    const [appliedPromo, setAppliedPromo] =
        useState<PromotionValidateResponse | null>(null);
    const [promoLoading, setPromoLoading] = useState(false);

    const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("cash");
    const [externalRef, setExternalRef] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [completedOrder, setCompletedOrder] = useState<{
        order: Order;
        method: PosPaymentMethod;
        reference?: string;
    } | null>(null);

    async function loadCatalog() {
        setLoadingCatalog(true);
        setError(null);
        try {
            const list = await fetchAdminProducts();
            setProducts(list.filter((p) => p.status === "active"));
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to load POS catalog."
            );
        } finally {
            setLoadingCatalog(false);
        }
    }

    useEffect(() => {
        loadCatalog();
    }, []);

    const groupedProducts = useMemo<ProductGroup[]>(() => {
        const q = searchQuery.trim().toLowerCase();
        const groups: ProductGroup[] = [];

        for (const p of products) {
            const activeVariants = (p.variants ?? []).filter((v) => v.is_active);
            if (activeVariants.length === 0) continue;

            const matchesQuery =
                !q ||
                p.name.toLowerCase().includes(q) ||
                (p.category_name && p.category_name.toLowerCase().includes(q)) ||
                activeVariants.some(
                    (v) =>
                        v.variant_name.toLowerCase().includes(q) ||
                        v.sku.toLowerCase().includes(q) ||
                        (v.size && v.size.toLowerCase().includes(q)) ||
                        (v.barcode && v.barcode.toLowerCase().includes(q))
                );

            if (!matchesQuery) continue;

            const totalStock = activeVariants.reduce(
                (sum, v) => sum + Math.max(0, Number(v.available_stock ?? 0)),
                0
            );
            const prices = activeVariants.map((v) =>
                Math.round(Number(v.effective_price ?? p.base_price ?? 0))
            );

            groups.push({
                product: p,
                activeVariants,
                totalStock,
                minPrice: Math.min(...prices),
                maxPrice: Math.max(...prices),
            });
        }

        return groups;
    }, [products, searchQuery]);

    function openVariantPicker(group: ProductGroup) {
        setError(null);
        setCompletedOrder(null);
        setPickerError(null);

        if (group.totalStock <= 0) {
            setError(`${group.product.name} is currently out of stock.`);
            return;
        }

        const firstAvailable =
            group.activeVariants.find((v) => {
                const inCart =
                    cart.find((c) => c.variant_id === v.variant_id)?.quantity ?? 0;
                return Number(v.available_stock ?? 0) - inCart > 0;
            }) ?? group.activeVariants[0];

        setPickerProduct(group.product);
        setSelectedVariantId(firstAvailable.variant_id);
        setPickerQty(1);
    }

    function closeVariantPicker() {
        setPickerProduct(null);
        setSelectedVariantId("");
        setPickerQty(1);
        setPickerError(null);
    }

    function handleAddToCart(
        product: Product,
        variant: ProductVariant,
        qtyToAdd = 1
    ): boolean {
        setError(null);
        setCompletedOrder(null);
        const maxStock = Number(variant.available_stock ?? 0);
        if (maxStock <= 0) {
            setPickerError(`${product.name} (${variant.sku}) is out of stock.`);
            return false;
        }

        const existingQty =
            cart.find((l) => l.variant_id === variant.variant_id)?.quantity ?? 0;
        if (existingQty + qtyToAdd > maxStock) {
            setPickerError(
                `Only ${maxStock} unit(s) available for ${variant.variant_name || variant.sku} (${existingQty} already in basket).`
            );
            return false;
        }

        const unitPrice = Math.round(
            Number(variant.effective_price ?? product.base_price ?? 0)
        );

        setCart((prev) => {
            const existing = prev.find((l) => l.variant_id === variant.variant_id);
            if (existing) {
                return prev.map((l) =>
                    l.variant_id === variant.variant_id
                        ? { ...l, quantity: l.quantity + qtyToAdd }
                        : l
                );
            }
            return [
                ...prev,
                {
                    variant_id: variant.variant_id,
                    product_name: product.name,
                    variant_name: variant.variant_name || "Standard",
                    sku: variant.sku,
                    unit_price: unitPrice,
                    available_stock: maxStock,
                    quantity: qtyToAdd,
                },
            ];
        });

        return true;
    }

    function handleConfirmVariantPicker() {
        if (!pickerProduct || !selectedVariantId) return;
        const variant = (pickerProduct.variants ?? []).find(
            (v) => v.variant_id === selectedVariantId
        );
        if (!variant) {
            setPickerError("Please select a valid variant.");
            return;
        }

        const added = handleAddToCart(pickerProduct, variant, pickerQty);
        if (added) {
            closeVariantPicker();
        }
    }

    function updateLineQty(variantId: string, delta: number) {
        setError(null);
        setCart((prev) =>
            prev
                .map((line) => {
                    if (line.variant_id !== variantId) return line;
                    const nextQty = line.quantity + delta;
                    if (nextQty > line.available_stock) {
                        setError(
                            `Only ${line.available_stock} unit(s) available for ${line.sku}.`
                        );
                        return line;
                    }
                    return { ...line, quantity: nextQty };
                })
                .filter((line) => line.quantity > 0)
        );
    }

    const subtotal = useMemo(
        () => cart.reduce((sum, l) => sum + l.unit_price * l.quantity, 0),
        [cart]
    );

    const promoDiscount = useMemo(() => {
        if (!appliedPromo?.valid) return 0;
        return Math.min(subtotal, Number(appliedPromo.discount_applied ?? 0));
    }, [appliedPromo, subtotal]);

    const extraDiscount = Math.max(0, Math.round(Number(manualDiscount || 0)));
    const totalDiscount = Math.min(subtotal, promoDiscount + extraDiscount);
    const totalPayable = Math.max(0, subtotal - totalDiscount);

    async function handleApplyPromo() {
        const code = promoInput.trim().toUpperCase();
        if (!code) return;
        if (subtotal <= 0) {
            setError("Add at least one item to the basket before applying a promo code.");
            return;
        }
        setPromoLoading(true);
        setError(null);
        try {
            const res = await validatePromoCode(code, subtotal);
            if (!res.valid) {
                setAppliedPromo(null);
                setError("Promo code is invalid.");
            } else {
                setAppliedPromo(res);
            }
        } catch (err) {
            setAppliedPromo(null);
            setError(
                err instanceof Error ? err.message : "Could not validate promo code."
            );
        } finally {
            setPromoLoading(false);
        }
    }

    async function handleCompleteSale(e: FormEvent) {
        e.preventDefault();
        if (cart.length === 0) return;

        if (
            paymentMethod === "bank_transfer" ||
            (paymentMethod as string) === "airtel_money"
        ) {
            setError("Service currently unavailable for the selected payment method.");
            return;
        }

        const cleanName = customerName.trim() || "Walk-in Customer";
        const normalizedPhone = customerPhone.trim()
            ? normalizeKenyanPhone(customerPhone)
            : "254700000000";
        const cleanedCode = externalRef.trim().toUpperCase();

        if (
            paymentMethod === "mpesa_stk" &&
            !/^254[17]\d{8}$/.test(normalizedPhone)
        ) {
            setError(
                "Enter a valid Safaricom M-Pesa phone number (e.g., 0712345678) for STK Push."
            );
            return;
        }

        if (paymentMethod === "mpesa_till") {
            if (!cleanedCode) {
                setError("M-Pesa Till transaction code is required.");
                return;
            }
            if (!MPESA_CODE_REGEX.test(cleanedCode)) {
                setError(
                    "Invalid M-Pesa code format. Enter the exact 10-character alphanumeric Safaricom code (e.g., SL89K2M1P0)."
                );
                return;
            }
        }

        setSubmitting(true);
        setError(null);
        setCompletedOrder(null);
        let createdOrder: Order | null = null;
        try {
            const order = await createOrder({
                channel: "in_store",
                customer_name: cleanName,
                customer_email: customerEmail.trim() || undefined,
                customer_phone: normalizedPhone,
                handoff_method: "shop_pickup",
                promo_code: appliedPromo?.valid ? appliedPromo.code : undefined,
                discount_amount:
                    !appliedPromo?.valid && extraDiscount > 0
                        ? extraDiscount
                        : undefined,
                delivery_fee: 0,
                notes: "In-store POS walk-in sale",
                items: cart.map((line) => ({
                    variant_id: line.variant_id,
                    quantity: line.quantity,
                })),
            });
            createdOrder = order;

            const backendTotal = Math.round(
                Number(order.total_amount ?? totalPayable)
            );

            if (paymentMethod === "mpesa_stk" && backendTotal > 0) {
                await initiateMpesaStkPush({
                    order_id: order.order_id,
                    phone_number: normalizedPhone,
                    amount: backendTotal,
                });
            } else if (backendTotal > 0) {
                await recordManualOrderPayment(order.order_id, {
                    payment_method: paymentMethod,
                    amount: backendTotal,
                    external_reference: cleanedCode || undefined,
                });
            }

            setCompletedOrder({
                order,
                method: paymentMethod,
                reference: cleanedCode || undefined,
            });
            setCart([]);
            setManualDiscount("0");
            setPromoInput("");
            setAppliedPromo(null);
            setExternalRef("");
            setCustomerName("Walk-in Customer");
            setCustomerPhone("");
            setCustomerEmail("");
            await loadCatalog();
        } catch (err) {
            if (createdOrder) {
                try {
                    await updateOrderStatus(createdOrder.order_id, "cancelled");
                } catch {
                    // Best-effort cleanup if payment verification rejected the transaction code
                }
            }
            setError(
                err instanceof Error ? err.message : "Failed to complete POS sale."
            );
        } finally {
            setSubmitting(false);
        }
    }

    const activePickerVariants = useMemo(
        () => (pickerProduct?.variants ?? []).filter((v) => v.is_active),
        [pickerProduct]
    );

    const selectedVariantObj = useMemo(
        () =>
            activePickerVariants.find((v) => v.variant_id === selectedVariantId) ??
            null,
        [activePickerVariants, selectedVariantId]
    );

    const selectedVariantRemaining = useMemo(() => {
        if (!selectedVariantObj) return 0;
        const total = Number(selectedVariantObj.available_stock ?? 0);
        const inCart =
            cart.find((c) => c.variant_id === selectedVariantObj.variant_id)
                ?.quantity ?? 0;
        return Math.max(0, total - inCart);
    }, [selectedVariantObj, cart]);

    return (
        <AdminLayout>
            <div className="mx-auto max-w-7xl">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            In-Store POS Checkout
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Select an item to choose size/variant, apply discounts, and settle
                            cash or M-Pesa payments with atomic FIFO stock deduction.
                        </p>
                    </div>
                </div>

                {completedOrder && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                        <div className="flex items-center gap-2.5">
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                            <div>
                                <p className="font-bold">
                                    Sale Completed — Order{" "}
                                    <span className="font-mono">
                                        {completedOrder.order.order_number}
                                    </span>{" "}
                                    ({formatKES(completedOrder.order.total_amount)})
                                </p>
                                <p className="text-xs text-emerald-700">
                                    {completedOrder.method === "mpesa_stk"
                                        ? "M-Pesa STK prompt sent to customer phone. Stock will deduct upon PIN confirmation."
                                        : `Settled via ${completedOrder.method
                                            .replace("_", " ")
                                            .toUpperCase()}${completedOrder.reference
                                                ? ` (Verified Ref: ${completedOrder.reference})`
                                                : ""
                                        } · FIFO inventory deducted.`}
                                </p>
                            </div>
                        </div>
                    </div>
                )}

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                <div className="mt-6 grid gap-6 lg:grid-cols-12">
                    {/* Left: Product Catalog Grid */}
                    <div className="space-y-4 lg:col-span-7">
                        <div className="rounded-2xl border border-zinc-200/70 bg-white p-4 shadow-2xs">
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Search by product name, size/variant, SKU, or barcode..."
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] py-2.5 pl-10 pr-4 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        {loadingCatalog ? (
                            <div className="rounded-2xl border border-zinc-200/70 bg-white p-10 text-center text-xs text-zinc-400">
                                Loading active inventory...
                            </div>
                        ) : groupedProducts.length === 0 ? (
                            <div className="rounded-2xl border border-zinc-200/70 bg-white p-10 text-center text-xs text-zinc-400">
                                No matching active products found.
                            </div>
                        ) : (
                            <div className="grid gap-3 sm:grid-cols-2">
                                {groupedProducts.map((group) => {
                                    const {
                                        product,
                                        activeVariants,
                                        totalStock,
                                        minPrice,
                                        maxPrice,
                                    } = group;

                                    const inCartQty = cart
                                        .filter((c) =>
                                            activeVariants.some(
                                                (v) => v.variant_id === c.variant_id
                                            )
                                        )
                                        .reduce((sum, c) => sum + c.quantity, 0);

                                    const priceLabel =
                                        minPrice === maxPrice
                                            ? formatKES(minPrice)
                                            : `${formatKES(minPrice)} – ${formatKES(maxPrice)}`;

                                    return (
                                        <button
                                            key={product.product_id}
                                            type="button"
                                            disabled={totalStock <= 0}
                                            onClick={() => openVariantPicker(group)}
                                            className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${totalStock <= 0
                                                ? "cursor-not-allowed border-zinc-200/60 bg-zinc-50 opacity-55"
                                                : "border-zinc-200/80 bg-white shadow-2xs hover:border-[#3B5BFD]"
                                                }`}
                                        >
                                            <div className="flex items-start gap-3">
                                                {product.image_url ? (
                                                    <img
                                                        src={product.image_url}
                                                        alt={product.name}
                                                        className="h-14 w-14 shrink-0 rounded-xl border border-zinc-200/80 object-cover"
                                                    />
                                                ) : (
                                                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-[#F4F5F9] text-zinc-400">
                                                        <Package className="h-5 w-5" />
                                                    </div>
                                                )}

                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="truncate text-[11px] font-semibold text-zinc-400">
                                                            {product.category_name ||
                                                                `${activeVariants.length} option${activeVariants.length === 1
                                                                    ? ""
                                                                    : "s"
                                                                }`}
                                                        </span>
                                                        <span
                                                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${totalStock <= 0
                                                                ? "bg-red-100 text-red-700"
                                                                : totalStock <= 3
                                                                    ? "bg-amber-100 text-amber-800"
                                                                    : "bg-emerald-100 text-emerald-700"
                                                                }`}
                                                        >
                                                            {totalStock <= 0
                                                                ? "Out of stock"
                                                                : `${totalStock} in stock`}
                                                        </span>
                                                    </div>

                                                    <p className="mt-1 line-clamp-1 text-sm font-bold text-zinc-950">
                                                        {product.name}
                                                    </p>

                                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                                        {activeVariants.slice(0, 4).map((v) => (
                                                            <span
                                                                key={v.variant_id}
                                                                className="rounded-md bg-[#F4F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600"
                                                            >
                                                                {v.size ||
                                                                    v.variant_name ||
                                                                    "Standard"}
                                                            </span>
                                                        ))}
                                                        {activeVariants.length > 4 && (
                                                            <span className="rounded-md bg-[#F4F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500">
                                                                +{activeVariants.length - 4}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-2.5">
                                                <span className="text-sm font-extrabold text-[#3B5BFD]">
                                                    {priceLabel}
                                                </span>
                                                <span className="inline-flex items-center gap-1 rounded-lg bg-[#F4F5F9] px-2.5 py-1 text-[11px] font-bold text-zinc-800">
                                                    <Plus className="h-3 w-3" />
                                                    {inCartQty > 0
                                                        ? `Select (${inCartQty} in bag)`
                                                        : "Select Options"}
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Right: POS Cart & Settlement */}
                    <form
                        onSubmit={handleCompleteSale}
                        className="space-y-4 lg:col-span-5"
                    >
                        <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                                <h2 className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-zinc-700">
                                    <ShoppingBag className="h-4 w-4 text-[#3B5BFD]" />
                                    Current Basket ({cart.reduce((s, c) => s + c.quantity, 0)})
                                </h2>
                                {cart.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setCart([])}
                                        className="text-[11px] font-semibold text-rose-600 hover:underline"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>

                            {cart.length === 0 ? (
                                <p className="py-8 text-center text-xs text-zinc-400">
                                    Tap any product card on the left to choose size &amp; variant.
                                </p>
                            ) : (
                                <ul className="divide-y divide-zinc-100">
                                    {cart.map((line) => (
                                        <li
                                            key={line.variant_id}
                                            className="flex items-center justify-between gap-3 py-3"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-xs font-bold text-zinc-900">
                                                    {line.product_name}
                                                </p>
                                                <p className="text-[11px] text-zinc-500">
                                                    {line.variant_name} ·{" "}
                                                    <span className="font-mono">{line.sku}</span> ·{" "}
                                                    {formatKES(line.unit_price)}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateLineQty(line.variant_id, -1)
                                                    }
                                                    className="rounded-lg border border-zinc-200 p-1 text-zinc-600 hover:bg-zinc-100"
                                                >
                                                    <Minus className="h-3 w-3" />
                                                </button>
                                                <span className="w-6 text-center text-xs font-bold">
                                                    {line.quantity}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateLineQty(line.variant_id, 1)
                                                    }
                                                    className="rounded-lg border border-zinc-200 p-1 text-zinc-600 hover:bg-zinc-100"
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateLineQty(
                                                            line.variant_id,
                                                            -line.quantity
                                                        )
                                                    }
                                                    className="ml-1 rounded-lg p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}

                            {/* Customer Info */}
                            <div className="mt-4 space-y-3 border-t border-zinc-100 pt-4">
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-600">
                                            Customer Name
                                        </label>
                                        <input
                                            type="text"
                                            value={customerName}
                                            onChange={(e) => setCustomerName(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-600">
                                            Phone {paymentMethod === "mpesa_stk" ? "*" : "(Optional)"}
                                        </label>
                                        <input
                                            type="tel"
                                            required={paymentMethod === "mpesa_stk"}
                                            value={customerPhone}
                                            onChange={(e) => setCustomerPhone(e.target.value)}
                                            placeholder="0712345678"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                </div>

                                {/* Promo + Manual Discount */}
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-600">
                                            Promo Code
                                        </label>
                                        <div className="mt-1 flex gap-1.5">
                                            <input
                                                type="text"
                                                value={promoInput}
                                                onChange={(e) => {
                                                    setPromoInput(e.target.value.toUpperCase());
                                                    if (appliedPromo) setAppliedPromo(null);
                                                }}
                                                placeholder="CODE"
                                                className="w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-1.5 font-mono text-xs uppercase text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                            />
                                            <button
                                                type="button"
                                                disabled={promoLoading || !promoInput.trim()}
                                                onClick={handleApplyPromo}
                                                className="shrink-0 rounded-xl bg-zinc-900 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-zinc-800 disabled:opacity-40"
                                            >
                                                {promoLoading ? "..." : "Apply"}
                                            </button>
                                        </div>
                                        {appliedPromo?.valid && (
                                            <p className="mt-1 text-[11px] font-semibold text-emerald-700">
                                                Applied {appliedPromo.code} (−
                                                {formatKES(promoDiscount)})
                                            </p>
                                        )}
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-600">
                                            Counter Discount (KES)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={1}
                                            value={manualDiscount}
                                            onChange={(e) => setManualDiscount(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Payment Method */}
                            <div className="mt-4 border-t border-zinc-100 pt-4">
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                                    Payment Method
                                </label>
                                <div className="mt-2 grid grid-cols-2 gap-2">
                                    {[
                                        {
                                            id: "cash",
                                            label: "Cash",
                                            icon: Banknote,
                                            disabled: false,
                                        },
                                        {
                                            id: "mpesa_till",
                                            label: "M-Pesa Till",
                                            icon: Smartphone,
                                            disabled: false,
                                        },
                                        {
                                            id: "mpesa_stk",
                                            label: "M-Pesa STK",
                                            icon: Smartphone,
                                            disabled: false,
                                        },
                                        {
                                            id: "airtel_money",
                                            label: "Airtel Money",
                                            icon: Smartphone,
                                            disabled: true,
                                        },
                                        {
                                            id: "bank_transfer",
                                            label: "Bank / Card",
                                            icon: Building2,
                                            disabled: true,
                                        },
                                    ].map((opt) => {
                                        const Icon = opt.icon;
                                        if (opt.disabled) {
                                            return (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    disabled
                                                    aria-disabled="true"
                                                    className="flex cursor-not-allowed select-none flex-col items-start gap-1 rounded-xl border border-zinc-200 bg-zinc-50/80 px-3 py-2 text-left opacity-65"
                                                >
                                                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-600">
                                                        <Icon className="h-3.5 w-3.5 shrink-0" />
                                                        {opt.label}
                                                    </span>
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold leading-tight text-red-600">
                                                        <AlertCircle className="h-3 w-3 shrink-0" />
                                                        Service currently unavailable
                                                    </span>
                                                </button>
                                            );
                                        }

                                        return (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() =>
                                                    setPaymentMethod(opt.id as PosPaymentMethod)
                                                }
                                                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${paymentMethod === opt.id
                                                    ? "border-[#3B5BFD] bg-[#3B5BFD] text-white"
                                                    : "border-zinc-200 bg-[#F4F5F9] text-zinc-700 hover:bg-zinc-100"
                                                    }`}
                                            >
                                                <Icon className="h-3.5 w-3.5" />
                                                {opt.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                {paymentMethod === "mpesa_till" && (
                                    <div className="mt-3 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-zinc-800">
                                                M-Pesa Till Transaction Code *
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                maxLength={10}
                                                value={externalRef}
                                                onChange={(e) =>
                                                    setExternalRef(
                                                        e.target.value
                                                            .replace(/[^a-zA-Z0-9]/g, "")
                                                            .toUpperCase()
                                                    )
                                                }
                                                placeholder="e.g., SL89K2M1P0 (10 chars)"
                                                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wider text-zinc-950 focus:border-[#3B5BFD] focus:outline-none"
                                            />
                                        </div>
                                        <p className="flex items-start gap-1.5 text-[11px] font-medium text-emerald-900">
                                            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                                            <span>
                                                System automatically validates the 10-character
                                                Safaricom transaction code, blocks duplicate receipts,
                                                and verifies payment for{" "}
                                                <strong>{formatKES(totalPayable)}</strong> before
                                                completing the sale.
                                            </span>
                                        </p>
                                    </div>
                                )}
                            </div>

                            {/* Totals & Submit */}
                            <div className="mt-4 space-y-1.5 border-t border-zinc-100 pt-4 text-xs">
                                <div className="flex justify-between text-zinc-500">
                                    <span>Subtotal</span>
                                    <span>{formatKES(subtotal)}</span>
                                </div>
                                {totalDiscount > 0 && (
                                    <div className="flex justify-between font-semibold text-emerald-700">
                                        <span>Discount</span>
                                        <span>−{formatKES(totalDiscount)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between pt-2 text-base font-extrabold text-zinc-950">
                                    <span>Total Due</span>
                                    <span className="text-[#3B5BFD]">
                                        {formatKES(totalPayable)}
                                    </span>
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={submitting || cart.length === 0}
                                className="mt-4 w-full rounded-xl bg-[#3B5BFD] py-3 text-xs font-extrabold uppercase tracking-wider text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                            >
                                {submitting
                                    ? paymentMethod === "mpesa_till"
                                        ? "Verifying M-Pesa Code..."
                                        : "Recording Sale..."
                                    : paymentMethod === "mpesa_till"
                                        ? `Verify Code & Complete Sale (${formatKES(totalPayable)})`
                                        : `Complete POS Sale (${formatKES(totalPayable)})`}
                            </button>
                        </div>
                    </form>
                </div>
            </div>

            {/* Variant & Quantity Picker Modal */}
            {pickerProduct && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4 backdrop-blur-xs"
                    onClick={closeVariantPicker}
                >
                    <div
                        className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Modal Header */}
                        <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
                            <div className="flex items-center gap-3">
                                {pickerProduct.image_url ? (
                                    <img
                                        src={pickerProduct.image_url}
                                        alt={pickerProduct.name}
                                        className="h-12 w-12 rounded-xl border border-zinc-200 object-cover"
                                    />
                                ) : (
                                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F4F5F9] text-zinc-400">
                                        <Package className="h-5 w-5" />
                                    </div>
                                )}
                                <div>
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                        Select Customer Variant
                                    </p>
                                    <h3 className="text-base font-extrabold text-zinc-950">
                                        {pickerProduct.name}
                                    </h3>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={closeVariantPicker}
                                aria-label="Close variant selector"
                                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="space-y-4 p-5">
                            {pickerError && (
                                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                                    <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                                    <span>{pickerError}</span>
                                </div>
                            )}

                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                                    Size / Variant Option
                                </label>
                                <div className="mt-2 grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
                                    {activePickerVariants.map((variant) => {
                                        const totalStock = Number(
                                            variant.available_stock ?? 0
                                        );
                                        const inCartQty =
                                            cart.find(
                                                (c) => c.variant_id === variant.variant_id
                                            )?.quantity ?? 0;
                                        const remaining = Math.max(
                                            0,
                                            totalStock - inCartQty
                                        );
                                        const price = Math.round(
                                            Number(
                                                variant.effective_price ??
                                                pickerProduct.base_price ??
                                                0
                                            )
                                        );
                                        const isSelected =
                                            selectedVariantId === variant.variant_id;

                                        return (
                                            <button
                                                key={variant.variant_id}
                                                type="button"
                                                disabled={remaining <= 0}
                                                onClick={() => {
                                                    setSelectedVariantId(
                                                        variant.variant_id
                                                    );
                                                    setPickerQty(1);
                                                    setPickerError(null);
                                                }}
                                                className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${remaining <= 0
                                                    ? "cursor-not-allowed border-zinc-200/70 bg-zinc-50 opacity-50"
                                                    : isSelected
                                                        ? "border-[#3B5BFD] bg-blue-50/40 ring-1 ring-[#3B5BFD]"
                                                        : "border-zinc-200 bg-white hover:border-zinc-400"
                                                    }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-extrabold text-zinc-950">
                                                        {variant.size
                                                            ? `${variant.size}${variant.variant_name &&
                                                                variant.variant_name !==
                                                                variant.size
                                                                ? ` · ${variant.variant_name}`
                                                                : ""
                                                            }`
                                                            : variant.variant_name ||
                                                            "Standard"}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${remaining <= 0
                                                            ? "bg-red-100 text-red-700"
                                                            : remaining <= 3
                                                                ? "bg-amber-100 text-amber-800"
                                                                : "bg-emerald-100 text-emerald-700"
                                                            }`}
                                                    >
                                                        {remaining <= 0
                                                            ? "None left"
                                                            : `${remaining} left`}
                                                    </span>
                                                </div>

                                                <div className="mt-2 flex items-center justify-between text-xs">
                                                    <span className="font-mono text-[10px] text-zinc-400">
                                                        {variant.sku}
                                                    </span>
                                                    <span className="font-extrabold text-[#3B5BFD]">
                                                        {formatKES(price)}
                                                    </span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Quantity Stepper */}
                            <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-[#F4F5F9] px-4 py-3">
                                <div>
                                    <p className="text-xs font-bold text-zinc-900">
                                        Quantity
                                    </p>
                                    <p className="text-[11px] text-zinc-500">
                                        Max available: {selectedVariantRemaining}
                                    </p>
                                </div>

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={pickerQty <= 1}
                                        onClick={() =>
                                            setPickerQty((q) => Math.max(1, q - 1))
                                        }
                                        className="rounded-lg border border-zinc-300 bg-white p-1.5 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40"
                                    >
                                        <Minus className="h-3.5 w-3.5" />
                                    </button>
                                    <span className="w-8 text-center text-sm font-extrabold text-zinc-950">
                                        {pickerQty}
                                    </span>
                                    <button
                                        type="button"
                                        disabled={
                                            pickerQty >= selectedVariantRemaining
                                        }
                                        onClick={() =>
                                            setPickerQty((q) =>
                                                Math.min(
                                                    selectedVariantRemaining,
                                                    q + 1
                                                )
                                            )
                                        }
                                        className="rounded-lg border border-zinc-300 bg-white p-1.5 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40"
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="flex items-center justify-end gap-2.5 border-t border-zinc-100 bg-[#F4F5F9]/60 px-5 py-3.5">
                            <button
                                type="button"
                                onClick={closeVariantPicker}
                                className="rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={
                                    !selectedVariantObj ||
                                    selectedVariantRemaining <= 0
                                }
                                onClick={handleConfirmVariantPicker}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B5BFD] px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
                            >
                                <ShoppingBag className="h-3.5 w-3.5" />
                                Add to Basket
                                {selectedVariantObj
                                    ? ` (${formatKES(
                                        Math.round(
                                            Number(
                                                selectedVariantObj.effective_price ??
                                                pickerProduct.base_price ??
                                                0
                                            )
                                        ) * pickerQty
                                    )})`
                                    : ""}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AdminLayout>
    );
}