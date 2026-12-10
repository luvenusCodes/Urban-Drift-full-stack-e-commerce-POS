import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, PackageOpen, AlertCircle } from "lucide-react";
import {
    fetchCategories,
    fetchProducts,
    formatKES,
    type Category,
} from "../../api/catalogue";
import type { Product } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

export function HomePage() {
    const [products, setProducts] = useState<Product[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<string>("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;

        async function loadCatalogue() {
            setLoading(true);
            setError(null);
            try {
                const [productList, categoryList] = await Promise.all([
                    fetchProducts(),
                    fetchCategories(),
                ]);
                if (!active) return;
                setProducts(productList.filter((p) => p.status === "active"));
                setCategories(categoryList);
            } catch (err) {
                if (!active) return;
                setError(
                    err instanceof Error ? err.message : "Failed to load catalogue."
                );
            } finally {
                if (active) setLoading(false);
            }
        }

        loadCatalogue();
        return () => {
            active = false;
        };
    }, []);

    const filteredProducts = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return products.filter((product) => {
            const matchesCategory =
                selectedCategory === "all" || product.category_id === selectedCategory;
            const matchesSearch =
                !q ||
                product.name.toLowerCase().includes(q) ||
                (product.description ?? "").toLowerCase().includes(q) ||
                product.variants.some((v) => v.sku.toLowerCase().includes(q));
            return matchesCategory && matchesSearch;
        });
    }, [products, selectedCategory, searchQuery]);

    return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100">
            <StorefrontNavbar />

            <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
                <section className="mb-8 rounded-2xl border border-zinc-800 bg-linear-to-br from-zinc-900 to-zinc-950 p-6 sm:p-10">
                    <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
                        Nairobi Streetwear & Essentials
                    </p>
                    <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                        Built for everyday movement.
                    </h1>
                    <p className="mt-2 max-w-xl text-sm text-zinc-400 sm:text-base">
                        Explore limited-run drops with real-time stock availability and instant M-Pesa checkout.
                    </p>

                    <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                        <div className="relative flex-1 max-w-md">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                            <input
                                type="search"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search products or SKU..."
                                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
                            />
                        </div>
                    </div>

                    {categories.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2">
                            <button
                                onClick={() => setSelectedCategory("all")}
                                className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${selectedCategory === "all"
                                    ? "bg-amber-400 text-zinc-950"
                                    : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"
                                    }`}
                            >
                                All Drops
                            </button>
                            {categories.map((cat) => (
                                <button
                                    key={cat.category_id}
                                    onClick={() => setSelectedCategory(cat.category_id)}
                                    className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${selectedCategory === cat.category_id
                                        ? "bg-amber-400 text-zinc-950"
                                        : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"
                                        }`}
                                >
                                    {cat.name}
                                </button>
                            ))}
                        </div>
                    )}
                </section>

                {error && (
                    <div className="mb-6 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                        <span>{error}</span>
                    </div>
                )}

                {loading ? (
                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                            <div
                                key={n}
                                className="h-80 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60"
                            />
                        ))}
                    </div>
                ) : filteredProducts.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/40 py-16 text-center">
                        <PackageOpen className="h-10 w-10 text-zinc-600" />
                        <h2 className="mt-3 text-base font-semibold text-zinc-200">
                            No matching products found
                        </h2>
                        <p className="mt-1 text-sm text-zinc-400">
                            Try clearing your search filter or selecting another category.
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                        {filteredProducts.map((product) => {
                            const activeVariants = product.variants.filter((v) => v.is_active);
                            const totalStock = activeVariants.reduce(
                                (sum, v) => sum + (v.available_stock ?? 0),
                                0
                            );
                            const prices = activeVariants.map((v) =>
                                Number(v.effective_price ?? product.base_price)
                            );
                            const minPrice =
                                prices.length > 0
                                    ? Math.min(...prices)
                                    : Number(product.base_price);

                            return (
                                <Link
                                    key={product.product_id}
                                    to={`/products/${product.product_id}`}
                                    className="group flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70 transition hover:border-amber-400/60"
                                >
                                    <div className="relative aspect-4/3 w-full overflow-hidden bg-zinc-800">
                                        {product.image_url ? (
                                            <img
                                                src={product.image_url}
                                                alt={product.name}
                                                className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                                            />
                                        ) : (
                                            <div className="flex h-full w-full items-center justify-center text-xs font-medium uppercase tracking-widest text-zinc-500">
                                                Urban Drift
                                            </div>
                                        )}
                                        <span
                                            className={`absolute right-3 top-3 rounded-full px-2.5 py-0.5 text-xs font-semibold ${totalStock > 0
                                                ? "bg-emerald-500/20 text-emerald-300 backdrop-blur"
                                                : "bg-red-500/20 text-red-300 backdrop-blur"
                                                }`}
                                        >
                                            {totalStock > 0 ? `${totalStock} in stock` : "Sold out"}
                                        </span>
                                    </div>

                                    <div className="flex flex-1 flex-col justify-between p-5">
                                        <div>
                                            {product.category_name && (
                                                <span className="text-xs font-medium text-amber-400">
                                                    {product.category_name}
                                                </span>
                                            )}
                                            <h2 className="mt-1 text-lg font-semibold text-white group-hover:text-amber-300">
                                                {product.name}
                                            </h2>
                                            {product.description && (
                                                <p className="mt-1 line-clamp-2 text-sm text-zinc-400">
                                                    {product.description}
                                                </p>
                                            )}
                                        </div>

                                        <div className="mt-4 flex items-center justify-between border-t border-zinc-800 pt-3">
                                            <span className="text-base font-bold text-white">
                                                {formatKES(minPrice)}
                                            </span>
                                            <span className="text-xs font-medium text-zinc-400 group-hover:text-amber-400">
                                                Select options →
                                            </span>
                                        </div>
                                    </div>
                                </Link>
                            );
                        })}
                    </div>
                )}
            </main>
        </div>
    );
}