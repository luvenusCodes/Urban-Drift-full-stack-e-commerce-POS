import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, ShoppingBag, AlertCircle } from "lucide-react";
import { fetchProductById, formatKES } from "../../api/catalogue";
import type { Product, ProductVariant } from "../../types/api";
import { useCart } from "../../context/CartContext";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

export function ProductDetailPage() {
    const { productId } = useParams<{ productId: string }>();
    const { addItem, items } = useCart();

    const [product, setProduct] = useState<Product | null>(null);
    const [selectedVariantId, setSelectedVariantId] = useState<string>("");
    const [quantity, setQuantity] = useState<number>(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [addedBanner, setAddedBanner] = useState(false);

    useEffect(() => {
        let active = true;

        async function loadProduct() {
            if (!productId) return;
            setLoading(true);
            setError(null);
            try {
                const data = await fetchProductById(productId);
                if (!active) return;
                setProduct(data);
                const firstInStock =
                    data.variants.find((v) => v.is_active && v.available_quantity > 0) ??
                    data.variants.find((v) => v.is_active);
                if (firstInStock) {
                    setSelectedVariantId(firstInStock.variant_id);
                }
            } catch (err) {
                if (!active) return;
                setError(err instanceof Error ? err.message : "Product not found.");
            } finally {
                if (active) setLoading(false);
            }
        }

        loadProduct();
        return () => {
            active = false;
        };
    }, [productId]);

    const selectedVariant: ProductVariant | undefined = useMemo(
        () => product?.variants.find((v) => v.variant_id === selectedVariantId),
        [product, selectedVariantId]
    );

    const alreadyInCart = useMemo(() => {
        if (!selectedVariant) return 0;
        return (
            items.find((i) => i.variant_id === selectedVariant.variant_id)?.quantity ??
            0
        );
    }, [items, selectedVariant]);

    const remainingAddable = selectedVariant
        ? Math.max(0, selectedVariant.available_quantity - alreadyInCart)
        : 0;

    function handleSelectVariant(variant: ProductVariant) {
        setSelectedVariantId(variant.variant_id);
        setQuantity(1);
        setAddedBanner(false);
    }

    function handleAddToCart() {
        if (!product || !selectedVariant || remainingAddable <= 0) return;
        addItem(
            {
                variant_id: selectedVariant.variant_id,
                product_id: product.product_id,
                product_name: product.name,
                sku: selectedVariant.sku,
                size: selectedVariant.size,
                color: selectedVariant.color ?? null,
                unit_price: Number(selectedVariant.unit_price),
                image_url: product.image_url,
                max_stock: selectedVariant.available_quantity,
            },
            Math.min(quantity, remainingAddable)
        );
        setQuantity(1);
        setAddedBanner(true);
    }

    return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100">
            <StorefrontNavbar />

            <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
                <Link
                    to="/"
                    className="inline-flex items-center gap-1.5 text-sm text-zinc-400 transition hover:text-white"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to catalogue
                </Link>

                {loading ? (
                    <div className="mt-6 h-96 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/60" />
                ) : error || !product ? (
                    <div className="mt-6 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                        <span>{error || "Product not found."}</span>
                    </div>
                ) : (
                    <div className="mt-6 grid gap-8 md:grid-cols-2">
                        <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
                            {product.image_url ? (
                                <img
                                    src={product.image_url}
                                    alt={product.name}
                                    className="h-full max-h-120 w-full object-cover"
                                />
                            ) : (
                                <div className="flex aspect-square items-center justify-center text-sm uppercase tracking-widest text-zinc-500">
                                    Urban Drift
                                </div>
                            )}
                        </div>

                        <div className="flex flex-col justify-between">
                            <div>
                                {product.category_name && (
                                    <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                                        {product.category_name}
                                    </span>
                                )}
                                <h1 className="mt-1 text-3xl font-bold text-white">
                                    {product.name}
                                </h1>
                                <p className="mt-3 text-2xl font-extrabold text-amber-400">
                                    {selectedVariant
                                        ? formatKES(selectedVariant.unit_price)
                                        : "Unavailable"}
                                </p>

                                {product.description && (
                                    <p className="mt-4 text-sm leading-relaxed text-zinc-300">
                                        {product.description}
                                    </p>
                                )}

                                <div className="mt-6">
                                    <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                                        Select Variant (Size / Color)
                                    </label>
                                    <div className="mt-2.5 flex flex-wrap gap-2.5">
                                        {product.variants
                                            .filter((v) => v.is_active)
                                            .map((variant) => {
                                                const isSelected =
                                                    variant.variant_id === selectedVariantId;
                                                const label =
                                                    [variant.size, variant.color]
                                                        .filter(Boolean)
                                                        .join(" • ") || variant.sku;

                                                return (
                                                    <button
                                                        key={variant.variant_id}
                                                        type="button"
                                                        onClick={() => handleSelectVariant(variant)}
                                                        className={`rounded-lg border px-3.5 py-2 text-sm font-medium transition ${isSelected
                                                            ? "border-amber-400 bg-amber-400/15 text-amber-300"
                                                            : variant.available_quantity > 0
                                                                ? "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500"
                                                                : "border-zinc-800 bg-zinc-900/40 text-zinc-500 line-through"
                                                            }`}
                                                    >
                                                        {label}
                                                    </button>
                                                );
                                            })}
                                    </div>
                                </div>

                                {selectedVariant && (
                                    <div className="mt-4 flex items-center gap-3 text-xs text-zinc-400">
                                        <span>SKU: {selectedVariant.sku}</span>
                                        <span>•</span>
                                        <span
                                            className={
                                                selectedVariant.available_quantity > 0
                                                    ? "text-emerald-400"
                                                    : "text-red-400"
                                            }
                                        >
                                            {selectedVariant.available_quantity > 0
                                                ? `${selectedVariant.available_quantity} units available`
                                                : "Out of stock"}
                                        </span>
                                        {alreadyInCart > 0 && (
                                            <>
                                                <span>•</span>
                                                <span className="text-amber-400">
                                                    {alreadyInCart} already in cart
                                                </span>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="mt-8 border-t border-zinc-800 pt-6">
                                <div className="flex items-center gap-4">
                                    <div className="flex items-center rounded-lg border border-zinc-700 bg-zinc-900">
                                        <button
                                            type="button"
                                            disabled={quantity <= 1}
                                            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                                            className="px-3.5 py-2 text-zinc-300 hover:text-white disabled:opacity-40"
                                        >
                                            −
                                        </button>
                                        <span className="w-10 text-center text-sm font-semibold">
                                            {quantity}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={quantity >= remainingAddable}
                                            onClick={() =>
                                                setQuantity((q) => Math.min(remainingAddable, q + 1))
                                            }
                                            className="px-3.5 py-2 text-zinc-300 hover:text-white disabled:opacity-40"
                                        >
                                            +
                                        </button>
                                    </div>

                                    <button
                                        type="button"
                                        disabled={remainingAddable <= 0}
                                        onClick={handleAddToCart}
                                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-amber-400 px-6 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        <ShoppingBag className="h-4 w-4" />
                                        {remainingAddable <= 0
                                            ? "Max Stock Reached"
                                            : "Add to Cart"}
                                    </button>
                                </div>

                                {addedBanner && (
                                    <div className="mt-4 flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
                                        <span className="inline-flex items-center gap-1.5">
                                            <Check className="h-4 w-4" />
                                            Added to your cart.
                                        </span>
                                        <Link
                                            to="/cart"
                                            className="font-semibold underline hover:text-emerald-200"
                                        >
                                            View Cart →
                                        </Link>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}