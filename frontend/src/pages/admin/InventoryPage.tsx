import { useEffect, useState, type FormEvent } from "react";
import {
    AlertCircle,
    CheckCircle2,
    FolderPlus,
    Layers,
    Minus,
    PackagePlus,
    Plus,
    Warehouse,
} from "lucide-react";
import {
    adjustInventoryStock,
    createCategory,
    createProduct,
    createProductVariant,
    fetchAdminProducts,
    fetchInventoryBatches,
    receiveStockBatch,
    type InventoryBatch,
} from "../../api/admin";
import {
    fetchCategories,
    formatKES,
    type Category,
} from "../../api/catalogue";
import type { Product } from "../../types/api";
import { useAuth } from "../../context/AuthContext";
import { AdminLayout } from "../../components/layout/AdminLayout";

type CreatorTab = "product" | "variant" | "category" | "batch";

function toSlug(raw: string): string {
    return raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

export function InventoryPage() {
    const { hasPermission } = useAuth();
    const canWriteCatalog = hasPermission("products:write");
    const canReceiveStock = hasPermission("inventory:receive");

    const [batches, setBatches] = useState<InventoryBatch[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    const [busyBatchId, setBusyBatchId] = useState<string | null>(null);
    const [reasonNote, setReasonNote] = useState("Manual warehouse stock audit");
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    // Creator studio state
    const [creatorOpen, setCreatorOpen] = useState(true);
    const [activeTab, setActiveTab] = useState<CreatorTab>("product");
    const [saving, setSaving] = useState(false);

    // 1. Category form state
    const [catName, setCatName] = useState("");
    const [catSlug, setCatSlug] = useState("");
    const [catDesc, setCatDesc] = useState("");
    const [catOrder, setCatOrder] = useState("0");

    // 2. Product form state
    const [prodCategoryId, setProdCategoryId] = useState("");
    const [prodName, setProdName] = useState("");
    const [prodSlug, setProdSlug] = useState("");
    const [prodPrice, setProdPrice] = useState("");
    const [prodDesc, setProdDesc] = useState("");
    const [prodStatus, setProdStatus] = useState<"active" | "draft">("active");
    const [prodFeatured, setProdFeatured] = useState(false);

    // 3. Variant (+ optional initial stock batch) form state
    const [varProductId, setVarProductId] = useState("");
    const [varSku, setVarSku] = useState("");
    const [varName, setVarName] = useState("");
    const [varPriceOverride, setVarPriceOverride] = useState("");
    const [varBarcode, setVarBarcode] = useState("");
    const [initBatchCode, setInitBatchCode] = useState(() =>
        `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`
    );
    const [initQty, setInitQty] = useState("10");
    const [initUnitCost, setInitUnitCost] = useState("");
    const [initSupplier, setInitSupplier] = useState("");

    // 4. Standalone Receive Stock Batch form state
    const [batchVariantId, setBatchVariantId] = useState("");
    const [batchCode, setBatchCode] = useState(() =>
        `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`
    );
    const [batchQty, setBatchQty] = useState("");
    const [batchUnitCost, setBatchUnitCost] = useState("");
    const [batchSupplier, setBatchSupplier] = useState("");

    async function loadAllData() {
        setLoading(true);
        setError(null);
        try {
            const [batchList, categoryList, productList] = await Promise.all([
                fetchInventoryBatches(),
                fetchCategories(),
                fetchAdminProducts(),
            ]);
            setBatches(batchList);
            setCategories(categoryList);
            setProducts(productList);

            if (categoryList.length > 0 && !prodCategoryId) {
                setProdCategoryId(categoryList[0].category_id);
            }
            if (productList.length > 0 && !varProductId) {
                setVarProductId(productList[0].product_id);
            }
            const allVariants = productList.flatMap((p) => p.variants);
            if (allVariants.length > 0 && !batchVariantId) {
                setBatchVariantId(allVariants[0].variant_id);
            }
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to load inventory data."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadAllData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function handleCreateCategory(e: FormEvent) {
        e.preventDefault();
        const slug = toSlug(catSlug || catName);
        if (!catName.trim() || !slug) return;

        setSaving(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createCategory({
                name: catName.trim(),
                slug,
                description: catDesc.trim() || undefined,
                display_order: Math.max(0, Number(catOrder) || 0),
                is_active: true,
            });
            setCategories((prev) => [...prev, created]);
            setProdCategoryId(created.category_id);
            setCatName("");
            setCatSlug("");
            setCatDesc("");
            setFeedback(
                `Category "${created.name}" created. You can now add products to it.`
            );
            setActiveTab("product");
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create category."
            );
        } finally {
            setSaving(false);
        }
    }

    async function handleCreateProduct(e: FormEvent) {
        e.preventDefault();
        const slug = toSlug(prodSlug || prodName);
        if (!prodCategoryId || !prodName.trim() || !slug || Number(prodPrice) <= 0) {
            setError(
                "Select a category, enter a product name, and set a valid KES price."
            );
            return;
        }

        setSaving(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createProduct({
                category_id: prodCategoryId,
                name: prodName.trim(),
                slug,
                description: prodDesc.trim() || undefined,
                base_price: Number(prodPrice),
                status: prodStatus,
                is_featured: prodFeatured,
            });
            setProducts((prev) => [created, ...prev]);
            setVarProductId(created.product_id);
            setProdName("");
            setProdSlug("");
            setProdPrice("");
            setProdDesc("");
            setProdFeatured(false);
            setFeedback(
                `Product "${created.name}" created. Next, add at least one size/color variant and initial stock.`
            );
            setActiveTab("variant");
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create product."
            );
        } finally {
            setSaving(false);
        }
    }

    async function handleCreateVariant(e: FormEvent) {
        e.preventDefault();
        if (!varProductId || !varSku.trim() || !varName.trim()) {
            setError(
                "Select a product, enter a unique SKU, and specify a variant name."
            );
            return;
        }

        setSaving(true);
        setError(null);
        setFeedback(null);
        try {
            const variant = await createProductVariant(varProductId, {
                sku: varSku.trim().toUpperCase(),
                variant_name: varName.trim(),
                price_override: varPriceOverride ? Number(varPriceOverride) : null,
                barcode: varBarcode.trim() || null,
                is_active: true,
            });

            const qty = Number(initQty);
            const cost = Number(initUnitCost);
            if (canReceiveStock && qty > 0 && cost > 0 && initBatchCode.trim()) {
                await receiveStockBatch({
                    variant_id: variant.variant_id,
                    batch_code: initBatchCode.trim().toUpperCase(),
                    unit_cost: cost,
                    initial_quantity: qty,
                    supplier_name: initSupplier.trim() || undefined,
                });
            }

            setVarSku("");
            setVarName("");
            setVarPriceOverride("");
            setVarBarcode("");
            setFeedback(
                qty > 0 && cost > 0
                    ? `Variant "${variant.variant_name}" (${variant.sku}) created with ${qty} units in stock.`
                    : `Variant "${variant.variant_name}" (${variant.sku}) created.`
            );
            await loadAllData();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create product variant."
            );
        } finally {
            setSaving(false);
        }
    }

    async function handleReceiveStandaloneBatch(e: FormEvent) {
        e.preventDefault();
        if (
            !batchVariantId ||
            !batchCode.trim() ||
            Number(batchQty) <= 0 ||
            Number(batchUnitCost) <= 0
        ) {
            setError(
                "Select a variant and enter valid batch code, quantity, and unit cost."
            );
            return;
        }

        setSaving(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await receiveStockBatch({
                variant_id: batchVariantId,
                batch_code: batchCode.trim().toUpperCase(),
                unit_cost: Number(batchUnitCost),
                initial_quantity: Number(batchQty),
                supplier_name: batchSupplier.trim() || undefined,
            });
            setBatchQty("");
            setBatchUnitCost("");
            setBatchSupplier("");
            setFeedback(
                `Received ${created.initial_quantity} units into batch ${created.batch_code}.`
            );
            await loadAllData();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to receive stock batch."
            );
        } finally {
            setSaving(false);
        }
    }

    async function handleDelta(batch: InventoryBatch, delta: number) {
        if (delta < 0 && batch.remaining_quantity <= 0) return;

        setBusyBatchId(batch.batch_id);
        setError(null);
        setFeedback(null);
        try {
            await adjustInventoryStock({
                variant_id: batch.variant_id,
                batch_id: batch.batch_id,
                quantity_delta: delta,
                reason: reasonNote.trim() || "Stock count adjustment",
            });
            setBatches((prev) =>
                prev.map((b) =>
                    b.batch_id === batch.batch_id
                        ? { ...b, remaining_quantity: b.remaining_quantity + delta }
                        : b
                )
            );
            setFeedback(
                `Adjusted ${batch.sku || batch.batch_id.slice(0, 8)} by ${delta > 0 ? `+${delta}` : delta
                }.`
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Stock adjustment failed."
            );
        } finally {
            setBusyBatchId(null);
        }
    }

    const allVariants = products.flatMap((p) =>
        p.variants.map((v) => ({
            ...v,
            product_name: p.name,
        }))
    );

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            Catalog, Inventory & Stock Batches
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Create categories, publish new drops, configure variants, and manage FIFO stock batches.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-end gap-3">
                        {(canWriteCatalog || canReceiveStock) && (
                            <button
                                type="button"
                                onClick={() => setCreatorOpen((prev) => !prev)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
                            >
                                <Plus className="h-4 w-4" />
                                {creatorOpen ? "Hide Catalog Studio" : "Add Item / Category"}
                            </button>
                        )}

                        <div className="w-64">
                            <label className="block text-[11px] font-semibold text-zinc-500">
                                Audit Reason (Logged on +1 / −1)
                            </label>
                            <input
                                type="text"
                                value={reasonNote}
                                onChange={(e) => setReasonNote(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:outline-none"
                            />
                        </div>
                    </div>
                </div>

                {feedback && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{feedback}</span>
                    </div>
                )}

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                {creatorOpen && (canWriteCatalog || canReceiveStock) && (
                    <div className="mt-6 rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs">
                        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 pb-4">
                            {canWriteCatalog && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab("category")}
                                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${activeTab === "category"
                                                ? "bg-[#3B5BFD] text-white"
                                                : "bg-[#F4F5F9] text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
                                            }`}
                                    >
                                        <FolderPlus className="h-3.5 w-3.5" />
                                        1. New Category ({categories.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab("product")}
                                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${activeTab === "product"
                                                ? "bg-[#3B5BFD] text-white"
                                                : "bg-[#F4F5F9] text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
                                            }`}
                                    >
                                        <PackagePlus className="h-3.5 w-3.5" />
                                        2. New Product ({products.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab("variant")}
                                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${activeTab === "variant"
                                                ? "bg-[#3B5BFD] text-white"
                                                : "bg-[#F4F5F9] text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
                                            }`}
                                    >
                                        <Layers className="h-3.5 w-3.5" />
                                        3. Add Variant & Initial Stock
                                    </button>
                                </>
                            )}
                            {canReceiveStock && (
                                <button
                                    type="button"
                                    onClick={() => setActiveTab("batch")}
                                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${activeTab === "batch"
                                            ? "bg-[#3B5BFD] text-white"
                                            : "bg-[#F4F5F9] text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
                                        }`}
                                >
                                    <Warehouse className="h-3.5 w-3.5" />
                                    4. Restock Batch
                                </button>
                            )}
                        </div>

                        {activeTab === "category" && (
                            <form onSubmit={handleCreateCategory} className="mt-4 space-y-4">
                                <div className="grid gap-4 sm:grid-cols-3">
                                    <div>
                                        <label className="block text-xs font-medium text-zinc-600">
                                            Category Name *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={catName}
                                            onChange={(e) => {
                                                setCatName(e.target.value);
                                                setCatSlug(toSlug(e.target.value));
                                            }}
                                            placeholder="e.g., Vintage Jackets"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-zinc-600">
                                            URL Slug *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={catSlug}
                                            onChange={(e) => setCatSlug(toSlug(e.target.value))}
                                            placeholder="vintage-jackets"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-zinc-600">
                                            Display Order
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={catOrder}
                                            onChange={(e) => setCatOrder(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <input
                                        type="text"
                                        value={catDesc}
                                        onChange={(e) => setCatDesc(e.target.value)}
                                        placeholder="Optional category description..."
                                        className="min-w-64 flex-1 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                    />
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                    >
                                        {saving ? "Creating..." : "Create Category"}
                                    </button>
                                </div>
                            </form>
                        )}

                        {activeTab === "product" && (
                            <form onSubmit={handleCreateProduct} className="mt-4 space-y-4">
                                {categories.length === 0 ? (
                                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                                        Create at least one category first before adding a product.
                                    </div>
                                ) : (
                                    <>
                                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                            <div>
                                                <label className="block text-xs font-medium text-zinc-600">
                                                    Category *
                                                </label>
                                                <select
                                                    required
                                                    value={prodCategoryId}
                                                    onChange={(e) => setProdCategoryId(e.target.value)}
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                                >
                                                    {categories.map((cat) => (
                                                        <option
                                                            key={cat.category_id}
                                                            value={cat.category_id}
                                                        >
                                                            {cat.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block text-xs font-medium text-zinc-600">
                                                    Product Name *
                                                </label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={prodName}
                                                    onChange={(e) => {
                                                        setProdName(e.target.value);
                                                        setProdSlug(toSlug(e.target.value));
                                                    }}
                                                    placeholder="e.g., 90s Washed Cargo Pant"
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-medium text-zinc-600">
                                                    Slug *
                                                </label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={prodSlug}
                                                    onChange={(e) => setProdSlug(toSlug(e.target.value))}
                                                    placeholder="90s-washed-cargo-pant"
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-medium text-zinc-600">
                                                    Base Retail Price (KES) *
                                                </label>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    step="0.01"
                                                    required
                                                    value={prodPrice}
                                                    onChange={(e) => setProdPrice(e.target.value)}
                                                    placeholder="3200"
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                                />
                                            </div>
                                        </div>

                                        <div className="grid gap-4 sm:grid-cols-4">
                                            <div className="sm:col-span-2">
                                                <input
                                                    type="text"
                                                    value={prodDesc}
                                                    onChange={(e) => setProdDesc(e.target.value)}
                                                    placeholder="Product description, fit notes, fabric weight..."
                                                    className="w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                                />
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <select
                                                    value={prodStatus}
                                                    onChange={(e) =>
                                                        setProdStatus(
                                                            e.target.value as "active" | "draft"
                                                        )
                                                    }
                                                    className="rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:outline-none"
                                                >
                                                    <option value="active">Active (Live)</option>
                                                    <option value="draft">Draft</option>
                                                </select>
                                                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700">
                                                    <input
                                                        type="checkbox"
                                                        checked={prodFeatured}
                                                        onChange={(e) =>
                                                            setProdFeatured(e.target.checked)
                                                        }
                                                        className="rounded border-zinc-300 accent-[#3B5BFD]"
                                                    />
                                                    Featured
                                                </label>
                                            </div>
                                            <div className="flex justify-end">
                                                <button
                                                    type="submit"
                                                    disabled={saving}
                                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                                >
                                                    {saving ? "Saving..." : "Save Product"}
                                                </button>
                                            </div>
                                        </div>
                                    </>
                                )}
                            </form>
                        )}

                        {activeTab === "variant" && (
                            <form onSubmit={handleCreateVariant} className="mt-4 space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                    <div>
                                        <label className="block text-xs font-medium text-zinc-600">
                                            Parent Product *
                                        </label>
                                        <select
                                            required
                                            value={varProductId}
                                            onChange={(e) => setVarProductId(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        >
                                            {products.map((p) => (
                                                <option key={p.product_id} value={p.product_id}>
                                                    {p.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-zinc-600">
                                            Variant Name (Size / Color) *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={varName}
                                            onChange={(e) => setVarName(e.target.value)}
                                            placeholder="e.g., Large / Olive Wash"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-zinc-600">
                                            Unique SKU *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={varSku}
                                            onChange={(e) => setVarSku(e.target.value.toUpperCase())}
                                            placeholder="UD-CRG-OLV-L"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-xs uppercase text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-zinc-600">
                                            Price Override (Optional KES)
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            step="0.01"
                                            value={varPriceOverride}
                                            onChange={(e) => setVarPriceOverride(e.target.value)}
                                            placeholder="Leave blank for base price"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                    </div>
                                </div>

                                {canReceiveStock && (
                                    <div className="rounded-2xl border border-zinc-200/80 bg-[#F4F5F9] p-4">
                                        <p className="text-xs font-bold text-[#3B5BFD]">
                                            Initial FIFO Stock Batch (Optional — makes item immediately purchasable)
                                        </p>
                                        <div className="mt-3 grid gap-3 sm:grid-cols-4">
                                            <div>
                                                <label className="block text-[11px] font-medium text-zinc-600">
                                                    Batch Code
                                                </label>
                                                <input
                                                    type="text"
                                                    value={initBatchCode}
                                                    onChange={(e) =>
                                                        setInitBatchCode(e.target.value.toUpperCase())
                                                    }
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs uppercase text-zinc-900"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[11px] font-medium text-zinc-600">
                                                    Initial Quantity
                                                </label>
                                                <input
                                                    type="number"
                                                    min={0}
                                                    value={initQty}
                                                    onChange={(e) => setInitQty(e.target.value)}
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[11px] font-medium text-zinc-600">
                                                    Unit COGS Cost (KES)
                                                </label>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    step="0.01"
                                                    value={initUnitCost}
                                                    onChange={(e) => setInitUnitCost(e.target.value)}
                                                    placeholder="1400"
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[11px] font-medium text-zinc-600">
                                                    Supplier (Optional)
                                                </label>
                                                <input
                                                    type="text"
                                                    value={initSupplier}
                                                    onChange={(e) => setInitSupplier(e.target.value)}
                                                    placeholder="Gikomba / Nairobi Mill"
                                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-end">
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                    >
                                        {saving ? "Saving Variant..." : "Save Variant & Stock"}
                                    </button>
                                </div>
                            </form>
                        )}

                        {activeTab === "batch" && (
                            <form
                                onSubmit={handleReceiveStandaloneBatch}
                                className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
                            >
                                <div className="lg:col-span-2">
                                    <label className="block text-xs font-medium text-zinc-600">
                                        Product Variant *
                                    </label>
                                    <select
                                        required
                                        value={batchVariantId}
                                        onChange={(e) => setBatchVariantId(e.target.value)}
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                    >
                                        {allVariants.map((v) => (
                                            <option key={v.variant_id} value={v.variant_id}>
                                                {v.product_name} — {v.variant_name} ({v.sku})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-zinc-600">
                                        Batch Code *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={batchCode}
                                        onChange={(e) =>
                                            setBatchCode(e.target.value.toUpperCase())
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-xs uppercase text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-zinc-600">
                                        Quantity *
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        required
                                        value={batchQty}
                                        onChange={(e) => setBatchQty(e.target.value)}
                                        placeholder="20"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-zinc-600">
                                        Unit Cost (KES) *
                                    </label>
                                    <div className="mt-1 flex gap-2">
                                        <input
                                            type="number"
                                            min={1}
                                            step="0.01"
                                            required
                                            value={batchUnitCost}
                                            onChange={(e) => setBatchUnitCost(e.target.value)}
                                            placeholder="1500"
                                            className="w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                        <button
                                            type="submit"
                                            disabled={saving}
                                            className="shrink-0 rounded-xl bg-[#3B5BFD] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                        >
                                            {saving ? "..." : "Receive"}
                                        </button>
                                    </div>
                                </div>
                            </form>
                        )}
                    </div>
                )}

                <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                            <tr>
                                <th className="px-5 py-3.5">Product / SKU</th>
                                <th className="px-5 py-3.5">Batch</th>
                                <th className="px-5 py-3.5">Unit Cost</th>
                                <th className="px-5 py-3.5">Remaining / Initial</th>
                                <th className="px-5 py-3.5 text-right">Atomic Adjust</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                            {loading ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        Loading inventory batches...
                                    </td>
                                </tr>
                            ) : batches.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        No inventory batches found. Use the Catalog Studio above to add products and stock.
                                    </td>
                                </tr>
                            ) : (
                                batches.map((batch) => {
                                    const isBusy = busyBatchId === batch.batch_id;
                                    return (
                                        <tr
                                            key={batch.batch_id}
                                            className="hover:bg-[#F4F5F9]/60"
                                        >
                                            <td className="px-5 py-3.5">
                                                <div className="font-bold text-zinc-950">
                                                    {batch.product_name || "Variant"}
                                                </div>
                                                <div className="text-xs text-zinc-500">
                                                    {batch.sku || batch.variant_id.slice(0, 8)}
                                                    {batch.variant_name
                                                        ? ` • ${batch.variant_name}`
                                                        : ""}
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5 font-mono text-xs text-zinc-600">
                                                {batch.batch_code || batch.batch_id.slice(0, 8)}
                                            </td>
                                            <td className="px-5 py-3.5 text-zinc-700">
                                                {formatKES(batch.unit_cost)}
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <span
                                                    className={`font-extrabold ${batch.remaining_quantity > 5
                                                            ? "text-emerald-600"
                                                            : batch.remaining_quantity > 0
                                                                ? "text-amber-600"
                                                                : "text-rose-600"
                                                        }`}
                                                >
                                                    {batch.remaining_quantity}
                                                </span>
                                                <span className="text-zinc-400">
                                                    {" "}
                                                    / {batch.initial_quantity}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3.5 text-right">
                                                <div className="inline-flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        disabled={
                                                            isBusy || batch.remaining_quantity <= 0
                                                        }
                                                        onClick={() => handleDelta(batch, -1)}
                                                        title="Decrement stock by 1"
                                                        className="rounded-xl border border-zinc-200 bg-[#F4F5F9] p-1.5 text-zinc-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                                                    >
                                                        <Minus className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleDelta(batch, 1)}
                                                        title="Increment stock by 1"
                                                        className="rounded-xl border border-zinc-200 bg-[#F4F5F9] p-1.5 text-zinc-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-40"
                                                    >
                                                        <Plus className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </AdminLayout>
    );
}