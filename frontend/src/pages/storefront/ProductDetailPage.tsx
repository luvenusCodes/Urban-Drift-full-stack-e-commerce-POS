import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, Check, ShoppingBag } from "lucide-react";
import { fetchProductById, formatKES } from "../../api/catalogue";
import type { Product, ProductVariant } from "../../types/api";
import { useCart } from "../../context/CartContext";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

export function ProductDetailPage() {
    const { productId } = useParams<{ productId: string }>();
    const { addItem, items } = useCart();

    const [product, setProduct] = useState<Product | null>(null);
    const [selectedVariantId, setSelectedVariantId] = useState<string>("");
    const [activeImageIndex, setActiveImageIndex] = useState<number>(0);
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
            setActiveImageIndex(0);
            try {
                const data = await fetchProductById(productId);
                if (!active) return;
                setProduct(data);
                const firstInStock =
                    data.variants.find((v) => v.is_active && v.available_stock > 0) ??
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

    const galleryImages = useMemo(() => {
        if (!product) return [];
        if (Array.isArray(product.image_urls) && product.image_urls.length > 0) {
            return product.image_urls.flat().map(String).slice(0, 3);
        }
        if (Array.isArray(product.image_url)) {
            return product.image_url.map(String).slice(0, 3);
        }
        return typeof product.image_url === "string" && product.image_url
            ? [product.image_url]
            : [];
    }, [product]);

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
        ? Math.max(0, selectedVariant.available_stock - alreadyInCart)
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
                size: selectedVariant.variant_name,
                color: null,
                unit_price: Number(selectedVariant.effective_price),
                image_url: galleryImages[0] ?? null,
                max_stock: selectedVariant.available_stock,
            },
            Math.min(quantity, remainingAddable)
        );
        setQuantity(1);
        setAddedBanner(true);
    }

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
                <Link
                    to="/"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500 transition hover:text-zinc-950"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to collection
                </Link>

                {loading ? (
                    <div className="mt-6 h-96 animate-pulse rounded-2xl bg-[#F6F5F2]" />
                ) : error || !product ? (
                    <div className="mt-6 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error || "Product not found."}</span>
                    </div>
                ) : (
                    <div className="mt-6 grid gap-10 md:grid-cols-2">
                        <div className="space-y-3">
                            <div className="overflow-hidden rounded-2xl bg-[#F6F5F2]">
                                {galleryImages[activeImageIndex] ? (
                                    <img
                                        src={galleryImages[activeImageIndex]}
                                        alt={product.name}
                                        className="aspect-3/4 w-full object-cover"
                                    />
                                ) : (
                                    <div className="flex aspect-3/4 flex-col items-center justify-center p-8 text-center">
                                        <span
                                            style={{ fontFamily: "'Cinzel', Georgia, serif" }}
                                            className="text-xl font-bold tracking-[0.2em] text-zinc-400"
                                        >
                                            URBAN DRIFT
                                        </span>
                                        <span className="mt-1 text-xs uppercase tracking-widest text-zinc-400">
                                            {product.category_name}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {galleryImages.length > 1 && (
                                <div className="grid grid-cols-3 gap-3">
                                    {galleryImages.map((imgSrc, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => setActiveImageIndex(idx)}
                                            className={`overflow-hidden rounded-xl border-2 transition ${activeImageIndex === idx
                                                ? "border-zinc-950"
                                                : "border-transparent opacity-70 hover:opacity-100"
                                                }`}
                                        >
                                            <img
                                                src={imgSrc}
                                                alt={`${product.name} view ${idx + 1}`}
                                                className="aspect-square w-full object-cover"
                                            />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="flex flex-col justify-between py-2">
                            <div>
                                {product.category_name && (
                                    <span className="text-xs font-bold uppercase tracking-[0.2em] text-zinc-400">
                                        {product.category_name}
                                    </span>
                                )}
                                <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-zinc-950">
                                    {product.name}
                                </h1>
                                <p className="mt-3 text-2xl font-extrabold text-zinc-900">
                                    {selectedVariant
                                        ? formatKES(selectedVariant.effective_price)
                                        : "Unavailable"}
                                </p>

                                {product.description && (
                                    <p className="mt-5 text-sm leading-relaxed text-zinc-600">
                                        {product.description}
                                    </p>
                                )}

                                <div className="mt-8">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-zinc-500">
                                        Select Size / Variant
                                    </label>
                                    <div className="mt-3 flex flex-wrap gap-2.5">
                                        {product.variants
                                            .filter((v) => v.is_active)
                                            .map((variant) => {
                                                const isSelected =
                                                    variant.variant_id === selectedVariantId;
                                                const label =
                                                    variant.variant_name || variant.sku;

                                                return (
                                                    <button
                                                        key={variant.variant_id}
                                                        type="button"
                                                        onClick={() => handleSelectVariant(variant)}
                                                        className={`rounded-lg border px-4 py-2 text-xs font-semibold transition ${isSelected
                                                            ? "border-zinc-950 bg-zinc-950 text-white"
                                                            : variant.available_stock > 0
                                                                ? "border-zinc-200 bg-white text-zinc-800 hover:border-zinc-900"
                                                                : "border-zinc-200 bg-zinc-50 text-zinc-400 line-through"
                                                            }`}
                                                    >
                                                        {label}
                                                    </button>
                                                );
                                            })}
                                    </div>
                                </div>

                                {selectedVariant && (
                                    <div className="mt-4 flex items-center gap-3 text-xs text-zinc-500">
                                        <span className="font-mono">
                                            SKU: {selectedVariant.sku}
                                        </span>
                                        <span>•</span>
                                        <span
                                            className={
                                                selectedVariant.available_stock > 0
                                                    ? "font-semibold text-emerald-700"
                                                    : "font-semibold text-red-600"
                                            }
                                        >
                                            {selectedVariant.available_stock > 0
                                                ? `${selectedVariant.available_stock} units available`
                                                : "Out of stock"}
                                        </span>
                                        {alreadyInCart > 0 && (
                                            <>
                                                <span>•</span>
                                                <span className="font-semibold text-zinc-900">
                                                    {alreadyInCart} in bag
                                                </span>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="mt-8 border-t border-zinc-200 pt-6">
                                <div className="flex items-center gap-4">
                                    <div className="flex items-center rounded-lg border border-zinc-200 bg-[#F6F5F2]">
                                        <button
                                            type="button"
                                            disabled={quantity <= 1}
                                            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                                            className="px-3.5 py-2.5 text-zinc-700 hover:text-zinc-950 disabled:opacity-40"
                                        >
                                            −
                                        </button>
                                        <span className="w-10 text-center text-sm font-bold text-zinc-950">
                                            {quantity}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={quantity >= remainingAddable}
                                            onClick={() =>
                                                setQuantity((q) => Math.min(remainingAddable, q + 1))
                                            }
                                            className="px-3.5 py-2.5 text-zinc-700 hover:text-zinc-950 disabled:opacity-40"
                                        >
                                            +
                                        </button>
                                    </div>

                                    <button
                                        type="button"
                                        disabled={remainingAddable <= 0}
                                        onClick={handleAddToCart}
                                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-950 px-6 py-3 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        <ShoppingBag className="h-4 w-4" />
                                        {remainingAddable <= 0
                                            ? "Max Stock Reached"
                                            : "Add to Bag"}
                                    </button>
                                </div>

                                {addedBanner && (
                                    <div className="mt-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                                        <span className="inline-flex items-center gap-1.5">
                                            <Check className="h-4 w-4 text-emerald-600" />
                                            Added to your shopping bag.
                                        </span>
                                        <Link
                                            to="/cart"
                                            className="font-bold underline hover:text-emerald-950"
                                        >
                                            View Bag →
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