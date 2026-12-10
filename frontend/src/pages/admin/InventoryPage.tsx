import { useEffect, useState, type FormEvent } from "react";
import {
    AlertCircle,
    CheckCircle2,
    FolderPlus,
    Layers,
    PackagePlus,
    Plus,
    RefreshCw,
    Sliders,
    Trash2,
} from "lucide-react";
import {
    adjustInventoryStock,
    createCategory,
    createProduct,
    createProductVariant,
    deleteCategory,
    deleteProduct,
    deleteProductVariant,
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
import { AdminLayout } from "../../components/layout/AdminLayout";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";

function slugify(value: string): string {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function generateAutoSku(productName: string, variantName: string): string {
    const prodCode = productName
        .replace(/[^a-zA-Z0-9]/g, "")
        .toUpperCase()
        .slice(0, 4)
        .padEnd(3, "X");
    const varCode = variantName
        .replace(/[^a-zA-Z0-9]/g, "")
        .toUpperCase()
        .slice(0, 4)
        .padEnd(2, "V");
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `UD-${prodCode}-${varCode}-${rand}`;
}

function generateAutoBatchCode(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const dateStamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(
        d.getDate()
    )}`;
    const rand = Math.floor(100 + Math.random() * 900);
    return `BCH-${dateStamp}-${rand}`;
}

type DeleteTarget =
    | { kind: "category"; id: string; name: string }
    | { kind: "product"; id: string; name: string }
    | { kind: "variant"; id: string; name: string };

export function InventoryPage() {
    const [batches, setBatches] = useState<InventoryBatch[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
    const [deletingItem, setDeletingItem] = useState(false);

    // Modals
    const [categoryModalOpen, setCategoryModalOpen] = useState(false);
    const [productModalOpen, setProductModalOpen] = useState(false);
    const [variantModalOpen, setVariantModalOpen] = useState(false);
    const [batchModalOpen, setBatchModalOpen] = useState(false);
    const [selectedBatch, setSelectedBatch] = useState<InventoryBatch | null>(
        null
    );

    // Category Form
    const [catName, setCatName] = useState("");
    const [catDescription, setCatDescription] = useState("");
    const [savingCategory, setSavingCategory] = useState(false);

    // Product Form
    const [prodCategoryId, setProdCategoryId] = useState("");
    const [prodName, setProdName] = useState("");
    const [prodDescription, setProdDescription] = useState("");
    const [prodBasePrice, setProdBasePrice] = useState("");
    const [prodFeatured, setProdFeatured] = useState(true);
    const [savingProduct, setSavingProduct] = useState(false);

    // Variant Form
    const [varProductId, setVarProductId] = useState("");
    const [varSku, setVarSku] = useState("");
    const [skuManuallyEdited, setSkuManuallyEdited] = useState(false);
    const [varName, setVarName] = useState("");
    const [varPriceOverride, setVarPriceOverride] = useState("");
    const [savingVariant, setSavingVariant] = useState(false);

    // Stock Batch Form
    const [batchVariantId, setBatchVariantId] = useState("");
    const [batchCode, setBatchCode] = useState(() => generateAutoBatchCode());
    const [batchUnitCost, setBatchUnitCost] = useState("");
    const [batchQty, setBatchQty] = useState("");
    const [batchSupplier, setBatchSupplier] = useState("");
    const [savingBatch, setSavingBatch] = useState(false);

    // Adjustment Form
    const [delta, setDelta] = useState<string>("0");
    const [reason, setReason] = useState<string>("");
    const [submittingAdj, setSubmittingAdj] = useState(false);

    async function loadAll() {
        setLoading(true);
        setError(null);
        try {
            const [batchData, catData, prodData] = await Promise.all([
                fetchInventoryBatches(),
                fetchCategories(),
                fetchAdminProducts(),
            ]);
            setBatches(batchData);
            setCategories(catData);
            setProducts(prodData);

            if (catData.length > 0 && !prodCategoryId) {
                setProdCategoryId(catData[0].category_id);
            }
            if (prodData.length > 0 && !varProductId) {
                setVarProductId(prodData[0].product_id);
            }
            const firstVariant = prodData.flatMap((p) => p.variants)[0];
            if (firstVariant && !batchVariantId) {
                setBatchVariantId(firstVariant.variant_id);
            }
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to load catalogue and inventory."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadAll();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Keep SKU auto-generated whenever parent product or variant label changes unless manually overridden
    useEffect(() => {
        if (skuManuallyEdited) return;
        const parentProduct = products.find((p) => p.product_id === varProductId);
        if (!parentProduct && !varName.trim()) {
            setVarSku("");
            return;
        }
        setVarSku(
            generateAutoSku(parentProduct?.name ?? "ITEM", varName || "STD")
        );
    }, [varProductId, varName, products, skuManuallyEdited]);

    const allVariants = products.flatMap((p) =>
        p.variants.map((v) => ({
            ...v,
            productName: p.name,
        }))
    );

    function openVariantModal() {
        setSkuManuallyEdited(false);
        setVarName("");
        setVarPriceOverride("");
        const parentProduct = products.find((p) => p.product_id === varProductId);
        setVarSku(generateAutoSku(parentProduct?.name ?? "ITEM", "STD"));
        setVariantModalOpen(true);
    }

    function openBatchModal() {
        setBatchCode(generateAutoBatchCode());
        setBatchModalOpen(true);
    }

    async function handleConfirmDelete() {
        if (!deleteTarget) return;
        setDeletingItem(true);
        setError(null);
        setFeedback(null);
        try {
            if (deleteTarget.kind === "category") {
                await deleteCategory(deleteTarget.id);
                setFeedback(`Category "${deleteTarget.name}" deleted.`);
            } else if (deleteTarget.kind === "product") {
                await deleteProduct(deleteTarget.id);
                setFeedback(`Product "${deleteTarget.name}" deleted.`);
            } else {
                await deleteProductVariant(deleteTarget.id);
                setFeedback(`Variant "${deleteTarget.name}" deleted.`);
            }
            setDeleteTarget(null);
            await loadAll();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : `Failed to delete ${deleteTarget.kind}.`
            );
            setDeleteTarget(null);
        } finally {
            setDeletingItem(false);
        }
    }

    async function handleCreateCategory(e: FormEvent) {
        e.preventDefault();
        setSavingCategory(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createCategory({
                name: catName.trim(),
                slug: slugify(catName),
                description: catDescription.trim() || undefined,
                is_active: true,
            });
            setFeedback(`Category "${created.name}" created.`);
            setCatName("");
            setCatDescription("");
            setCategoryModalOpen(false);
            await loadAll();
            setProdCategoryId(created.category_id);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create category."
            );
        } finally {
            setSavingCategory(false);
        }
    }

    async function handleCreateProduct(e: FormEvent) {
        e.preventDefault();
        if (!prodCategoryId) {
            setError("Create or select a category first.");
            return;
        }
        setSavingProduct(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createProduct({
                category_id: prodCategoryId,
                name: prodName.trim(),
                slug: `${slugify(prodName)}-${Date.now().toString().slice(-4)}`,
                description: prodDescription.trim() || undefined,
                base_price: Number(prodBasePrice),
                status: "active",
                is_featured: prodFeatured,
            });
            setFeedback(`Product "${created.name}" published to storefront.`);
            setProdName("");
            setProdDescription("");
            setProdBasePrice("");
            setProductModalOpen(false);
            await loadAll();
            setVarProductId(created.product_id);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create product."
            );
        } finally {
            setSavingProduct(false);
        }
    }

    async function handleCreateVariant(e: FormEvent) {
        e.preventDefault();
        if (!varProductId) {
            setError("Create or select a parent product first.");
            return;
        }
        const parentProduct = products.find((p) => p.product_id === varProductId);
        const resolvedSku =
            varSku.trim().toUpperCase() ||
            generateAutoSku(parentProduct?.name ?? "ITEM", varName || "STD");

        setSavingVariant(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createProductVariant(varProductId, {
                sku: resolvedSku,
                variant_name: varName.trim(),
                price_override: varPriceOverride ? Number(varPriceOverride) : null,
                is_active: true,
            });
            setFeedback(`Variant "${created.variant_name}" (${created.sku}) added.`);
            setVarSku("");
            setSkuManuallyEdited(false);
            setVarName("");
            setVarPriceOverride("");
            setVariantModalOpen(false);
            await loadAll();
            setBatchVariantId(created.variant_id);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create variant."
            );
        } finally {
            setSavingVariant(false);
        }
    }

    async function handleReceiveBatch(e: FormEvent) {
        e.preventDefault();
        if (!batchVariantId) {
            setError("Create or select a product variant first.");
            return;
        }
        setSavingBatch(true);
        setError(null);
        setFeedback(null);
        try {
            await receiveStockBatch({
                variant_id: batchVariantId,
                batch_code:
                    batchCode.trim().toUpperCase() || generateAutoBatchCode(),
                unit_cost: Number(batchUnitCost),
                initial_quantity: Number(batchQty),
                supplier_name: batchSupplier.trim() || null,
            });
            setFeedback(`Received ${batchQty} units into stock.`);
            setBatchCode(generateAutoBatchCode());
            setBatchUnitCost("");
            setBatchQty("");
            setBatchSupplier("");
            setBatchModalOpen(false);
            await loadAll();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to receive stock batch."
            );
        } finally {
            setSavingBatch(false);
        }
    }

    function openAdjustModal(batch: InventoryBatch) {
        setSelectedBatch(batch);
        setDelta("0");
        setReason("");
    }

    async function handleAdjustSubmit(e: FormEvent) {
        e.preventDefault();
        if (!selectedBatch) return;

        const numericDelta = Number(delta);
        if (!Number.isInteger(numericDelta) || numericDelta === 0) {
            setError("Quantity delta must be a non-zero integer (e.g., -2 or +5).");
            return;
        }

        setSubmittingAdj(true);
        setError(null);
        setFeedback(null);
        try {
            await adjustInventoryStock({
                variant_id: selectedBatch.variant_id,
                batch_id: selectedBatch.batch_id,
                quantity_delta: numericDelta,
                reason: reason.trim(),
            });
            setFeedback(
                `Adjusted stock for ${selectedBatch.sku || selectedBatch.batch_id.slice(0, 8)} by ${numericDelta > 0 ? `+${numericDelta}` : numericDelta}.`
            );
            setSelectedBatch(null);
            await loadAll();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Stock adjustment failed."
            );
        } finally {
            setSubmittingAdj(false);
        }
    }

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                {/* Header & Catalogue Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            Catalog, Inventory &amp; Stock Batches
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Add or remove categories, products, and variants, and receive
                            or adjust FIFO stock batches.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setCategoryModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 shadow-2xs transition hover:border-zinc-300 hover:bg-zinc-50"
                        >
                            <FolderPlus className="h-3.5 w-3.5 text-[#3B5BFD]" />
                            New Category
                        </button>
                        <button
                            type="button"
                            onClick={() => setProductModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 shadow-2xs transition hover:border-zinc-300 hover:bg-zinc-50"
                        >
                            <PackagePlus className="h-3.5 w-3.5 text-[#3B5BFD]" />
                            New Product
                        </button>
                        <button
                            type="button"
                            onClick={openVariantModal}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 shadow-2xs transition hover:border-zinc-300 hover:bg-zinc-50"
                        >
                            <Layers className="h-3.5 w-3.5 text-[#3B5BFD]" />
                            Add Variant
                        </button>
                        <button
                            type="button"
                            onClick={openBatchModal}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Receive Stock Batch
                        </button>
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

                {/* Categories Management Strip */}
                <div className="mt-6 rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                    <div className="flex items-center justify-between">
                        <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                            Categories ({categories.length})
                        </h2>
                        <span className="text-xs text-zinc-400">
                            Remove empty categories with the delete icon
                        </span>
                    </div>

                    {categories.length === 0 ? (
                        <p className="mt-3 text-xs text-zinc-400">
                            No categories yet. Click &ldquo;New Category&rdquo; to create one.
                        </p>
                    ) : (
                        <div className="mt-3 flex flex-wrap gap-2">
                            {categories.map((cat) => (
                                <div
                                    key={cat.category_id}
                                    className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-[#F4F5F9] py-1 pl-3.5 pr-2 text-xs font-semibold text-zinc-800"
                                >
                                    <span>{cat.name}</span>
                                    <button
                                        type="button"
                                        title={`Delete category ${cat.name}`}
                                        onClick={() =>
                                            setDeleteTarget({
                                                kind: "category",
                                                id: cat.category_id,
                                                name: cat.name,
                                            })
                                        }
                                        className="rounded-full p-1 text-zinc-400 transition hover:bg-red-100 hover:text-red-600"
                                    >
                                        <Trash2 className="h-3 w-3" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Live Storefront Catalogue Summary */}
                <div className="mt-6 rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                    <div className="flex items-center justify-between">
                        <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                            Storefront Products &amp; Variants ({products.length} products)
                        </h2>
                        <span className="text-xs text-zinc-400">
                            {allVariants.length} total SKUs
                        </span>
                    </div>

                    {products.length === 0 ? (
                        <p className="mt-3 text-xs text-zinc-400">
                            No products in catalogue yet. Click &ldquo;New Category&rdquo;
                            then &ldquo;New Product&rdquo; to publish items.
                        </p>
                    ) : (
                        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {products.map((prod) => (
                                <div
                                    key={prod.product_id}
                                    className="rounded-xl border border-zinc-200/80 bg-[#F4F5F9]/70 p-3.5"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#3B5BFD]">
                                                {prod.category_name}
                                            </span>
                                            <p className="truncate text-sm font-bold text-zinc-950">
                                                {prod.name}
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-2">
                                            <span className="text-xs font-extrabold text-zinc-900">
                                                {formatKES(prod.base_price)}
                                            </span>
                                            <button
                                                type="button"
                                                title={`Delete product ${prod.name}`}
                                                onClick={() =>
                                                    setDeleteTarget({
                                                        kind: "product",
                                                        id: prod.product_id,
                                                        name: prod.name,
                                                    })
                                                }
                                                className="rounded-lg p-1 text-zinc-400 transition hover:bg-red-100 hover:text-red-600"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                                        {prod.variants.length === 0 ? (
                                            <span className="text-[11px] text-amber-600">
                                                No variants yet — click &ldquo;Add Variant&rdquo;
                                            </span>
                                        ) : (
                                            prod.variants.map((v) => (
                                                <span
                                                    key={v.variant_id}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white py-0.5 pl-2 pr-1 text-[11px] font-medium text-zinc-700"
                                                >
                                                    <span>
                                                        {v.variant_name} ({v.sku}):{" "}
                                                        <strong className="text-zinc-950">
                                                            {v.available_stock}
                                                        </strong>
                                                    </span>
                                                    <button
                                                        type="button"
                                                        title={`Delete variant ${v.variant_name} (${v.sku})`}
                                                        onClick={() =>
                                                            setDeleteTarget({
                                                                kind: "variant",
                                                                id: v.variant_id,
                                                                name: `${prod.name} — ${v.variant_name} (${v.sku})`,
                                                            })
                                                        }
                                                        className="rounded p-0.5 text-zinc-400 transition hover:bg-red-100 hover:text-red-600"
                                                    >
                                                        <Trash2 className="h-3 w-3" />
                                                    </button>
                                                </span>
                                            ))
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Inventory Stock Batches Table */}
                <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                            <tr>
                                <th className="px-5 py-3.5">SKU / Product</th>
                                <th className="px-5 py-3.5">Batch</th>
                                <th className="px-5 py-3.5">Unit Cost</th>
                                <th className="px-5 py-3.5">Remaining</th>
                                <th className="px-5 py-3.5 text-right">Action</th>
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
                                        No stock batches recorded. Click &ldquo;Receive Stock
                                        Batch&rdquo; to add stock.
                                    </td>
                                </tr>
                            ) : (
                                batches.map((batch) => {
                                    const isLow = batch.remaining_quantity <= 5;
                                    return (
                                        <tr
                                            key={batch.batch_id}
                                            className="hover:bg-[#F4F5F9]/60"
                                        >
                                            <td className="px-5 py-3.5">
                                                <div className="font-bold text-zinc-950">
                                                    {batch.product_name || "Product"}
                                                </div>
                                                <div className="font-mono text-xs text-zinc-400">
                                                    {batch.sku || batch.variant_id.slice(0, 8)}
                                                    {batch.variant_name
                                                        ? ` • ${batch.variant_name}`
                                                        : ""}
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5 font-mono text-xs text-zinc-500">
                                                {batch.batch_code || batch.batch_id.slice(0, 8)}
                                            </td>
                                            <td className="px-5 py-3.5 text-zinc-700">
                                                {formatKES(batch.unit_cost)}
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <span
                                                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${isLow
                                                            ? "bg-red-50 text-red-700"
                                                            : "bg-emerald-50 text-emerald-700"
                                                        }`}
                                                >
                                                    {batch.remaining_quantity} /{" "}
                                                    {batch.initial_quantity}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3.5 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => openAdjustModal(batch)}
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:border-[#3B5BFD] hover:text-[#3B5BFD]"
                                                >
                                                    <Sliders className="h-3.5 w-3.5" />
                                                    Adjust
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Confirmation Modal for Deleting Category / Product / Variant */}
                <ConfirmDialog
                    open={Boolean(deleteTarget)}
                    danger
                    busy={deletingItem}
                    title={`Delete ${deleteTarget?.kind === "category"
                            ? "Category"
                            : deleteTarget?.kind === "product"
                                ? "Product"
                                : "Variant"
                        }?`}
                    message={
                        deleteTarget?.kind === "product"
                            ? `Are you sure you want to delete "${deleteTarget.name}"? It and all of its variants will be removed from the storefront. Past orders remain intact.`
                            : deleteTarget?.kind === "category"
                                ? `Are you sure you want to delete category "${deleteTarget.name}"? Only categories without active products can be removed.`
                                : `Are you sure you want to delete variant "${deleteTarget?.name ?? ""}"? It will no longer appear for purchase.`
                    }
                    confirmLabel="Yes, Delete"
                    onCancel={() => setDeleteTarget(null)}
                    onConfirm={handleConfirmDelete}
                />

                {/* Modal 1: Create Category */}
                {categoryModalOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleCreateCategory}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                New Category
                            </h2>
                            <p className="mt-1 text-xs text-zinc-500">
                                Creates a storefront filter tab (e.g., Hoodies, Cargo
                                Pants, Graphic Tees).
                            </p>

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Category Name
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={catName}
                                        onChange={(e) => setCatName(e.target.value)}
                                        placeholder="e.g., Heavyweight Hoodies"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Description (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={catDescription}
                                        onChange={(e) => setCatDescription(e.target.value)}
                                        placeholder="450 GSM brushed fleece drops"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setCategoryModalOpen(false)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingCategory}
                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {savingCategory ? "Saving..." : "Create Category"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {/* Modal 2: Create Product */}
                {productModalOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleCreateProduct}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                New Storefront Product
                            </h2>
                            <p className="mt-1 text-xs text-zinc-500">
                                Publishes an active garment to the Urban Drift lookbook.
                            </p>

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Category
                                    </label>
                                    <select
                                        required
                                        value={prodCategoryId}
                                        onChange={(e) => setProdCategoryId(e.target.value)}
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    >
                                        <option value="">Select category...</option>
                                        {categories.map((c) => (
                                            <option
                                                key={c.category_id}
                                                value={c.category_id}
                                            >
                                                {c.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Product Name
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={prodName}
                                        onChange={(e) => setProdName(e.target.value)}
                                        placeholder="e.g., Washed Charcoal Boxy Hoodie"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Base Selling Price (KES)
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        step="0.01"
                                        required
                                        value={prodBasePrice}
                                        onChange={(e) => setProdBasePrice(e.target.value)}
                                        placeholder="3500"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Description
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={prodDescription}
                                        onChange={(e) => setProdDescription(e.target.value)}
                                        placeholder="Drop-shoulder silhouette, enzyme-washed cotton."
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                                    <input
                                        type="checkbox"
                                        checked={prodFeatured}
                                        onChange={(e) => setProdFeatured(e.target.checked)}
                                        className="h-4 w-4 rounded border-zinc-300 accent-[#3B5BFD]"
                                    />
                                    Highlight with &ldquo;New Drop&rdquo; badge
                                </label>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setProductModalOpen(false)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingProduct}
                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {savingProduct ? "Publishing..." : "Publish Product"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {/* Modal 3: Create Variant (with Auto-Generated SKU) */}
                {variantModalOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleCreateVariant}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                Add Product Variant / Size
                            </h2>
                            <p className="mt-1 text-xs text-zinc-500">
                                SKU is auto-generated from the product and variant label.
                            </p>

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Parent Product
                                    </label>
                                    <select
                                        required
                                        value={varProductId}
                                        onChange={(e) => setVarProductId(e.target.value)}
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    >
                                        <option value="">Select product...</option>
                                        {products.map((p) => (
                                            <option
                                                key={p.product_id}
                                                value={p.product_id}
                                            >
                                                {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Variant Label / Size
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={varName}
                                            onChange={(e) => setVarName(e.target.value)}
                                            placeholder="e.g., Large / Charcoal"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between">
                                            <label className="block text-xs font-semibold text-zinc-700">
                                                SKU (Auto)
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const parent = products.find(
                                                        (p) => p.product_id === varProductId
                                                    );
                                                    setSkuManuallyEdited(false);
                                                    setVarSku(
                                                        generateAutoSku(
                                                            parent?.name ?? "ITEM",
                                                            varName || "STD"
                                                        )
                                                    );
                                                }}
                                                title="Regenerate SKU"
                                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B5BFD] hover:underline"
                                            >
                                                <RefreshCw className="h-2.5 w-2.5" />
                                                New
                                            </button>
                                        </div>
                                        <input
                                            type="text"
                                            required
                                            value={varSku}
                                            onChange={(e) => {
                                                setSkuManuallyEdited(true);
                                                setVarSku(e.target.value.toUpperCase());
                                            }}
                                            placeholder="UD-HOOD-LRG-4821"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-xs uppercase text-zinc-900"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Price Override (KES, Optional)
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        step="0.01"
                                        value={varPriceOverride}
                                        onChange={(e) =>
                                            setVarPriceOverride(e.target.value)
                                        }
                                        placeholder="Leave blank to use product base price"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setVariantModalOpen(false)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingVariant}
                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {savingVariant ? "Saving..." : "Save Variant"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {/* Modal 4: Receive Stock Batch (with Auto-Generated Batch Code) */}
                {batchModalOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleReceiveBatch}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                Receive Stock Batch (FIFO)
                            </h2>
                            <p className="mt-1 text-xs text-zinc-500">
                                Adds sellable units and unit cost basis for COGS &amp;
                                P&amp;L tracking.
                            </p>

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Product Variant (SKU)
                                    </label>
                                    <select
                                        required
                                        value={batchVariantId}
                                        onChange={(e) =>
                                            setBatchVariantId(e.target.value)
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    >
                                        <option value="">Select variant...</option>
                                        {allVariants.map((v) => (
                                            <option
                                                key={v.variant_id}
                                                value={v.variant_id}
                                            >
                                                {v.productName} — {v.variant_name} ({v.sku})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Quantity Received
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            required
                                            value={batchQty}
                                            onChange={(e) => setBatchQty(e.target.value)}
                                            placeholder="25"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Unit Cost (KES)
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            step="0.01"
                                            required
                                            value={batchUnitCost}
                                            onChange={(e) =>
                                                setBatchUnitCost(e.target.value)
                                            }
                                            placeholder="1450"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <div className="flex items-center justify-between">
                                            <label className="block text-xs font-semibold text-zinc-700">
                                                Batch Code (Auto)
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setBatchCode(generateAutoBatchCode())
                                                }
                                                title="Regenerate Batch Code"
                                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B5BFD] hover:underline"
                                            >
                                                <RefreshCw className="h-2.5 w-2.5" />
                                                New
                                            </button>
                                        </div>
                                        <input
                                            type="text"
                                            required
                                            value={batchCode}
                                            onChange={(e) =>
                                                setBatchCode(e.target.value.toUpperCase())
                                            }
                                            placeholder="BCH-20261210-492"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-xs uppercase text-zinc-900"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Supplier (Optional)
                                        </label>
                                        <input
                                            type="text"
                                            value={batchSupplier}
                                            onChange={(e) =>
                                                setBatchSupplier(e.target.value)
                                            }
                                            placeholder="Local Textile Co."
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setBatchModalOpen(false)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingBatch}
                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {savingBatch ? "Receiving..." : "Receive Stock"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {/* Modal 5: Atomic Adjustment */}
                {selectedBatch && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleAdjustSubmit}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                Atomic Stock Adjustment
                            </h2>
                            <p className="mt-1 text-xs text-zinc-500">
                                {selectedBatch.product_name} ({selectedBatch.sku}) •
                                Current remaining: {selectedBatch.remaining_quantity}
                            </p>

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Quantity Delta (+ to add, − to deduct)
                                    </label>
                                    <input
                                        type="number"
                                        step={1}
                                        required
                                        value={delta}
                                        onChange={(e) => setDelta(e.target.value)}
                                        placeholder="e.g., -2 or 5"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Audit Reason
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        minLength={3}
                                        value={reason}
                                        onChange={(e) => setReason(e.target.value)}
                                        placeholder="e.g., Physical cycle count reconciliation"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setSelectedBatch(null)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submittingAdj}
                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {submittingAdj ? "Recording..." : "Record Adjustment"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </AdminLayout>
    );
}