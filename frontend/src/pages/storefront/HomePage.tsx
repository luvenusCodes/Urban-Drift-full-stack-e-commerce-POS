import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    AlertCircle,
    ArrowRight,
    CheckCircle2,
    Crown,
    RotateCcw,
    Search,
    ShieldCheck,
    SlidersHorizontal,
    Truck,
} from "lucide-react";
import {
    fetchCategories,
    fetchProducts,
    formatKES,
    type Category,
} from "../../api/catalogue";
import type { Product } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

type SortMode = "featured" | "price_asc" | "price_desc";

const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

function isNewDropActive(product: Product): boolean {
    if (!product.is_featured) return false;
    const createdAt = (product as { created_at?: string | null }).created_at;
    if (!createdAt) return true;
    const createdMs = new Date(createdAt).getTime();
    if (Number.isNaN(createdMs)) return true;
    return Date.now() - createdMs <= FIVE_DAYS_MS;
}

export function HomePage() {
    const [categories, setCategories] = useState<Category[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<string>("");
    const [selectedVariantFilter, setSelectedVariantFilter] = useState<string>("");
    const [maxPrice, setMaxPrice] = useState<number>(25000);
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [sortMode, setSortMode] = useState<SortMode>("featured");
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;

        async function loadCatalogue() {
            setLoading(true);
            setError(null);
            try {
                const [cats, prods] = await Promise.all([
                    fetchCategories(),
                    fetchProducts({
                        category_id: selectedCategory || undefined,
                        search: searchQuery.trim() || undefined,
                    }),
                ]);
                if (!active) return;
                setCategories(cats);
                setProducts(prods);
            } catch (err) {
                if (!active) return;
                setError(
                    err instanceof Error
                        ? err.message
                        : "Unable to load catalogue right now."
                );
            } finally {
                if (active) setLoading(false);
            }
        }

        const timer = window.setTimeout(loadCatalogue, 180);
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [selectedCategory, searchQuery]);

    // Extract unique variant labels (e.g., S, M, L, XL) across loaded products
    const availableSizes = useMemo(() => {
        const counts = new Map<string, number>();
        for (const p of products) {
            for (const v of p.variants) {
                if (!v.is_active) continue;
                const label = v.variant_name.trim();
                counts.set(label, (counts.get(label) ?? 0) + 1);
            }
        }
        return Array.from(counts.entries()).slice(0, 8);
    }, [products]);

    const filteredProducts = useMemo(() => {
        const list = products.filter((product) => {
            const activeVariants = product.variants.filter((v) => v.is_active);
            const lowestPrice =
                activeVariants.length > 0
                    ? Math.min(
                        ...activeVariants.map((v) => Number(v.effective_price))
                    )
                    : Number(product.base_price);

            if (lowestPrice > maxPrice) return false;

            if (
                selectedVariantFilter &&
                !activeVariants.some(
                    (v) =>
                        v.variant_name.toLowerCase() ===
                        selectedVariantFilter.toLowerCase()
                )
            ) {
                return false;
            }

            return true;
        });

        if (sortMode === "price_asc") {
            return [...list].sort(
                (a, b) => Number(a.base_price) - Number(b.base_price)
            );
        }
        if (sortMode === "price_desc") {
            return [...list].sort(
                (a, b) => Number(b.base_price) - Number(a.base_price)
            );
        }
        return [...list].sort(
            (a, b) => Number(isNewDropActive(b)) - Number(isNewDropActive(a))
        );
    }, [products, maxPrice, selectedVariantFilter, sortMode]);

    function clearAllFilters() {
        setSelectedCategory("");
        setSelectedVariantFilter("");
        setMaxPrice(25000);
        setSearchQuery("");
        setSortMode("featured");
    }

    const activeCategoryName =
        categories.find((c) => c.category_id === selectedCategory)?.name ??
        "All Drops";

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
            />

            <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-8">
                {/* Editorial Warm-Stone Hero Banner */}
                <section className="relative overflow-hidden rounded-2xl bg-[#EFECE6] px-6 py-10 sm:px-12 sm:py-14 lg:grid lg:grid-cols-12 lg:items-center lg:gap-8">
                    <div className="lg:col-span-6">
                        <span className="inline-block text-[11px] font-bold uppercase tracking-[0.24em] text-zinc-500">
                            Curated Streetwear
                        </span>
                        <h1
                            style={{ fontFamily: "'Cinzel', Georgia, serif" }}
                            className="mt-3 text-3xl font-bold leading-[1.12] tracking-tight text-zinc-950 sm:text-5xl"
                        >
                            URBAN VIBES
                            <br />
                            VINTAGE SOUL.
                        </h1>

                        {/* Crown Emblem Divider from Official Urban Drift Brand Card */}
                        <div className="mt-3.5 flex max-w-xs items-center gap-3">
                            <span className="h-[1.5px] flex-1 bg-gradient-to-r from-[#C89228] to-[#C89228]/35" />
                            <Crown
                                className="h-4 w-4 shrink-0 text-[#C89228]"
                                strokeWidth={2.2}
                            />
                            <span className="h-[1.5px] flex-1 bg-gradient-to-l from-[#C89228] to-[#C89228]/35" />
                        </div>

                        <p className="mt-4 max-w-md text-sm leading-relaxed text-zinc-600">
                            Curated everyday movement. Limited-run drops, heavyweight
                            washes, and timeless silhouettes built for the city.
                        </p>
                        <div className="mt-7 flex flex-wrap items-center gap-3">
                            <a
                                href="#catalog"
                                className="inline-flex items-center gap-2 rounded-lg bg-zinc-950 px-6 py-3 text-xs font-semibold uppercase tracking-wider text-white transition hover:bg-zinc-800"
                            >
                                <span>Explore Collection</span>
                                <ArrowRight className="h-3.5 w-3.5" />
                            </a>
                            <Link
                                to="/orders"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white/80 px-5 py-3 text-xs font-semibold text-zinc-800 transition hover:border-zinc-900 hover:bg-white"
                            >
                                Track My Order
                            </Link>
                        </div>
                    </div>

                    {/* Lookbook Rack Feature with Actual Product Photography */}
                    <div className="mt-8 grid grid-cols-3 gap-3 lg:col-span-6 lg:mt-0">
                        {/* 01 / Utility — Washed Cargos */}
                        <div className="group relative aspect-3/4 overflow-hidden rounded-xl border border-zinc-200/60 bg-[#E3DFD7]">
                            <img
                                src="/images/lookbook/washed-cargos.jpg"
                                alt="Washed Cargos"
                                className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                                onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                }}
                            />
                            <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/45 via-transparent to-black/65 p-3.5 text-white">
                                <span className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-100/95">
                                    01 / Utility
                                </span>
                                <div>
                                    <p className="text-xs font-extrabold tracking-tight text-white">
                                        Washed Cargos
                                    </p>
                                    <p className="text-[10px] font-medium text-zinc-200">
                                        Heavy Cotton
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* 02 / Core — Boxy Tees */}
                        <div className="group relative aspect-3/4 translate-y-3 overflow-hidden rounded-xl border border-zinc-200/60 bg-[#D8D3C8]">
                            <img
                                src="/images/lookbook/boxy-tees.jpg"
                                alt="Boxy Tees"
                                className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                                onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                }}
                            />
                            <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/45 via-transparent to-black/65 p-3.5 text-white">
                                <span className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-100/95">
                                    02 / Core
                                </span>
                                <div>
                                    <p className="text-xs font-extrabold tracking-tight text-white">
                                        Boxy Tees
                                    </p>
                                    <p className="text-[10px] font-medium text-zinc-200">
                                        280 GSM
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* 03 / Archive — Vintage Outerwear */}
                        <div className="group relative aspect-3/4 overflow-hidden rounded-xl border border-zinc-800 bg-[#222224]">
                            <img
                                src="/images/lookbook/vintage-outerwear.jpg"
                                alt="Vintage Outerwear"
                                className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                                onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                }}
                            />
                            <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/45 via-transparent to-black/70 p-3.5 text-white">
                                <span className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-100/95">
                                    03 / Archive
                                </span>
                                <div>
                                    <p className="text-xs font-extrabold tracking-tight text-white">
                                        Vintage Outerwear
                                    </p>
                                    <p className="text-[10px] font-medium text-zinc-200">
                                        Limited Stock
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                {/* Category Pill Tabs */}
                <div
                    id="catalog"
                    className="mt-8 flex items-center gap-2.5 overflow-x-auto pb-2"
                >
                    <button
                        type="button"
                        onClick={() => setSelectedCategory("")}
                        className={`shrink-0 rounded-full px-5 py-2 text-xs font-semibold transition ${selectedCategory === ""
                                ? "bg-zinc-950 text-white"
                                : "bg-[#F6F5F2] text-zinc-700 hover:bg-zinc-200/70"
                            }`}
                    >
                        All Drops
                    </button>
                    {categories.map((cat) => (
                        <button
                            key={cat.category_id}
                            type="button"
                            onClick={() => setSelectedCategory(cat.category_id)}
                            className={`shrink-0 rounded-full px-5 py-2 text-xs font-semibold transition ${selectedCategory === cat.category_id
                                    ? "bg-zinc-950 text-white"
                                    : "bg-[#F6F5F2] text-zinc-700 hover:bg-zinc-200/70"
                                }`}
                        >
                            {cat.name}
                        </button>
                    ))}
                </div>

                {/* Mobile Search & Filter Toggle */}
                <div className="mt-4 flex items-center gap-2 sm:hidden">
                    <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search garments..."
                            className="w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] py-2 pl-9 pr-3 text-xs text-zinc-900"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => setMobileFiltersOpen((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-800"
                    >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Filters
                    </button>
                </div>

                {/* Main Catalog Workspace: Left Filter Rail + 3-Column Lookbook Grid */}
                <div className="mt-8 grid gap-8 lg:grid-cols-12">
                    {/* Left Filter Sidebar */}
                    <aside
                        className={`${mobileFiltersOpen ? "block" : "hidden"
                            } lg:col-span-3 lg:block`}
                    >
                        <div className="sticky top-22 rounded-2xl border border-zinc-200/80 bg-white p-5">
                            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                                <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                    Filters
                                </span>
                                <button
                                    type="button"
                                    onClick={clearAllFilters}
                                    className="text-xs font-medium text-zinc-400 underline-offset-2 hover:text-zinc-900 hover:underline"
                                >
                                    Clear all
                                </button>
                            </div>

                            {/* Category Checkboxes */}
                            <div className="mt-5">
                                <h3 className="text-xs font-bold text-zinc-900">
                                    Category
                                </h3>
                                <div className="mt-3 space-y-2.5">
                                    <label className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-700">
                                        <input
                                            type="checkbox"
                                            checked={selectedCategory === ""}
                                            onChange={() => setSelectedCategory("")}
                                            className="h-3.5 w-3.5 rounded border-zinc-300 accent-zinc-950"
                                        />
                                        <span>All Categories</span>
                                    </label>
                                    {categories.map((cat) => (
                                        <label
                                            key={cat.category_id}
                                            className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-700"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={
                                                    selectedCategory === cat.category_id
                                                }
                                                onChange={() =>
                                                    setSelectedCategory(
                                                        selectedCategory === cat.category_id
                                                            ? ""
                                                            : cat.category_id
                                                    )
                                                }
                                                className="h-3.5 w-3.5 rounded border-zinc-300 accent-zinc-950"
                                            />
                                            <span>{cat.name}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* Size / Variant Filter */}
                            {availableSizes.length > 0 && (
                                <div className="mt-6 border-t border-zinc-100 pt-5">
                                    <h3 className="text-xs font-bold text-zinc-900">
                                        Variant / Size
                                    </h3>
                                    <div className="mt-3 space-y-2">
                                        {availableSizes.map(([label, count]) => (
                                            <label
                                                key={label}
                                                className="flex cursor-pointer items-center justify-between text-xs text-zinc-700"
                                            >
                                                <span className="inline-flex items-center gap-2.5">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            selectedVariantFilter === label
                                                        }
                                                        onChange={() =>
                                                            setSelectedVariantFilter(
                                                                selectedVariantFilter ===
                                                                    label
                                                                    ? ""
                                                                    : label
                                                            )
                                                        }
                                                        className="h-3.5 w-3.5 rounded border-zinc-300 accent-zinc-950"
                                                    />
                                                    <span>{label}</span>
                                                </span>
                                                <span className="text-[11px] text-zinc-400">
                                                    {count}
                                                </span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Max Price Slider */}
                            <div className="mt-6 border-t border-zinc-100 pt-5">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs font-bold text-zinc-900">
                                        Max Price
                                    </h3>
                                    <span className="text-xs font-semibold text-zinc-700">
                                        {formatKES(maxPrice)}
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min={500}
                                    max={25000}
                                    step={500}
                                    value={maxPrice}
                                    onChange={(e) => setMaxPrice(Number(e.target.value))}
                                    className="mt-3 w-full accent-zinc-950"
                                />
                                <div className="mt-1 flex justify-between text-[11px] text-zinc-400">
                                    <span>KES 500</span>
                                    <span>KES 25,000</span>
                                </div>
                            </div>
                        </div>
                    </aside>

                    {/* Right Product Grid */}
                    <div className="lg:col-span-9">
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                            <div className="flex items-baseline gap-2.5">
                                <h2 className="text-base font-bold text-zinc-950">
                                    {activeCategoryName}
                                </h2>
                                <span className="text-xs text-zinc-400">
                                    ({filteredProducts.length} items)
                                </span>
                            </div>

                            <select
                                value={sortMode}
                                onChange={(e) => setSortMode(e.target.value as SortMode)}
                                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 focus:border-zinc-900 focus:outline-none"
                            >
                                <option value="featured">Sort: Featured</option>
                                <option value="price_asc">Price: Low to High</option>
                                <option value="price_desc">Price: High to Low</option>
                            </select>
                        </div>

                        {error && (
                            <div className="mb-6 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                                <span>{error}</span>
                            </div>
                        )}

                        {loading ? (
                            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                                {[1, 2, 3, 4, 5, 6].map((n) => (
                                    <div key={n} className="space-y-3">
                                        <div className="aspect-3/4 animate-pulse rounded-xl bg-[#F6F5F2]" />
                                        <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                                        <div className="h-4 w-1/3 animate-pulse rounded bg-zinc-100" />
                                    </div>
                                ))}
                            </div>
                        ) : filteredProducts.length === 0 ? (
                            <div className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-12 text-center">
                                <p className="text-sm font-semibold text-zinc-900">
                                    No drops match your current filters.
                                </p>
                                <p className="mt-1 text-xs text-zinc-500">
                                    Try clearing your price or variant selection.
                                </p>
                                <button
                                    type="button"
                                    onClick={clearAllFilters}
                                    className="mt-4 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white"
                                >
                                    Reset Filters
                                </button>
                            </div>
                        ) : (
                            <div className="grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
                                {filteredProducts.map((product) => {
                                    const activeVariants = product.variants.filter(
                                        (v) => v.is_active
                                    );
                                    const totalStock = activeVariants.reduce(
                                        (sum, v) => sum + Number(v.available_stock ?? 0),
                                        0
                                    );
                                    const lowestPrice =
                                        activeVariants.length > 0
                                            ? Math.min(
                                                ...activeVariants.map((v) =>
                                                    Number(v.effective_price)
                                                )
                                            )
                                            : Number(product.base_price);

                                    return (
                                        <Link
                                            key={product.product_id}
                                            to={`/products/${product.product_id}`}
                                            className="group block"
                                        >
                                            <div className="relative aspect-3/4 w-full overflow-hidden rounded-xl bg-[#F6F5F2]">
                                                {product.image_url ? (
                                                    <img
                                                        src={product.image_url}
                                                        alt={product.name}
                                                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                                                    />
                                                ) : (
                                                    <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                                                        <span
                                                            style={{
                                                                fontFamily:
                                                                    "'Cinzel', Georgia, serif",
                                                            }}
                                                            className="text-sm font-bold tracking-widest text-zinc-400"
                                                        >
                                                            URBAN DRIFT
                                                        </span>
                                                        <span className="mt-1 text-[10px] uppercase tracking-widest text-zinc-400">
                                                            {product.category_name}
                                                        </span>
                                                    </div>
                                                )}

                                                {/* Minimal Editorial Badge */}
                                                <div className="absolute left-3 top-3">
                                                    {totalStock <= 0 ? (
                                                        <span className="rounded bg-zinc-900/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                                            Sold Out
                                                        </span>
                                                    ) : isNewDropActive(product) ? (
                                                        <span className="rounded bg-white/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-900 shadow-xs">
                                                            New Drop
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </div>

                                            <div className="mt-3">
                                                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                                                    {product.category_name}
                                                </p>
                                                <h3 className="mt-0.5 text-sm font-semibold text-zinc-900 group-hover:underline">
                                                    {product.name}
                                                </h3>
                                                <div className="mt-1 flex items-center justify-between">
                                                    <span className="text-sm font-bold text-zinc-950">
                                                        {formatKES(lowestPrice)}
                                                    </span>
                                                    <span className="text-[11px] text-zinc-500">
                                                        {totalStock > 0
                                                            ? `${totalStock} in stock`
                                                            : "Out of stock"}
                                                    </span>
                                                </div>

                                                {/* Variant Swatch Dots */}
                                                {activeVariants.length > 0 && (
                                                    <div className="mt-2 flex items-center gap-1.5">
                                                        {activeVariants
                                                            .slice(0, 4)
                                                            .map((v, idx) => {
                                                                const tones = [
                                                                    "bg-zinc-900",
                                                                    "bg-[#C8BFA8]",
                                                                    "bg-[#5A6354]",
                                                                    "bg-zinc-400",
                                                                ];
                                                                return (
                                                                    <span
                                                                        key={v.variant_id}
                                                                        title={v.variant_name}
                                                                        className={`h-2.5 w-2.5 rounded-full border border-zinc-300 ${tones[
                                                                            idx % tones.length
                                                                            ]
                                                                            }`}
                                                                    />
                                                                );
                                                            })}
                                                        {activeVariants.length > 4 && (
                                                            <span className="text-[10px] text-zinc-400">
                                                                +{activeVariants.length - 4}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </Link>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </main>

            {/* 4-Column Editorial Trust Strip Footer */}
            <footer className="border-t border-zinc-200 bg-[#F6F5F2]">
                <div className="mx-auto grid max-w-7xl gap-6 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
                    <div className="flex items-start gap-3">
                        <Truck className="mt-0.5 h-5 w-5 shrink-0 text-zinc-900" />
                        <div>
                            <p className="text-xs font-bold text-zinc-950">
                                Fast &amp; Convenient Delivery
                            </p>
                            <p className="mt-0.5 text-xs text-zinc-500">
                                Reliable rider &amp; courier dispatch straight to you
                            </p>
                        </div>
                    </div>
                    <div className="flex items-start gap-3">
                        <RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-zinc-900" />
                        <div>
                            <p className="text-xs font-bold text-zinc-950">
                                7-Day Easy Returns
                            </p>
                            <p className="mt-0.5 text-xs text-zinc-500">
                                Hassle-free size swaps &amp; refunds
                            </p>
                        </div>
                    </div>
                    <div className="flex items-start gap-3">
                        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-zinc-900" />
                        <div>
                            <p className="text-xs font-bold text-zinc-950">
                                Quality Guaranteed
                            </p>
                            <p className="mt-0.5 text-xs text-zinc-500">
                                Hand-inspected authentic streetwear
                            </p>
                        </div>
                    </div>
                    <div className="flex items-start gap-3">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-zinc-900" />
                        <div>
                            <p className="text-xs font-bold text-zinc-950">
                                M-Pesa Express Checkout
                            </p>
                            <p className="mt-0.5 text-xs text-zinc-500">
                                Instant STK push, Airtel Money &amp; Card
                            </p>
                        </div>
                    </div>
                </div>
            </footer>
        </div>
    );
}