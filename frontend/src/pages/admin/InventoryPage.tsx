import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
    AlertCircle,
    AlertTriangle,
    Bell,
    CheckCircle2,
    FolderPlus,
    ImagePlus,
    Layers,
    PackagePlus,
    Pencil,
    Plus,
    RefreshCw,
    Sliders,
    Trash2,
    X,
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
    updateBatchBuyingPrice,
    updateProduct,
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

function normalizeProductImages(prod: Product): string[] {
    const rawUrls = (prod as { image_urls?: unknown }).image_urls;
    if (Array.isArray(rawUrls) && rawUrls.length > 0) {
        return rawUrls
            .flat(2)
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .slice(0, 3);
    }
    const rawSingle = (prod as { image_url?: unknown }).image_url;
    if (Array.isArray(rawSingle)) {
        return rawSingle
            .flat(2)
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .slice(0, 3);
    }
    if (typeof rawSingle === "string" && rawSingle.trim().length > 0) {
        return [rawSingle];
    }
    return [];
}

async function compressImageToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Failed to read image file."));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error("Invalid image file."));
            img.onload = () => {
                const maxDim = 900;
                let { width, height } = img;
                if (width > maxDim || height > maxDim) {
                    if (width > height) {
                        height = Math.round((height * maxDim) / width);
                        width = maxDim;
                    } else {
                        width = Math.round((width * maxDim) / height);
                        height = maxDim;
                    }
                }
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    resolve(String(reader.result));
                    return;
                }
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL("image/jpeg", 0.82));
            };
            img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
    });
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

    // Clickable Product Inspector & Price/Image Editor Modal
    const [inspectedProduct, setInspectedProduct] = useState<Product | null>(
        null
    );
    const [editName, setEditName] = useState("");
    const [editDescription, setEditDescription] = useState("");
    const [editSellingPrice, setEditSellingPrice] = useState("");
    const [editFeatured, setEditFeatured] = useState(false);
    const [editImages, setEditImages] = useState<string[]>([]);
    const [editImageUrlInput, setEditImageUrlInput] = useState("");
    const [batchCostEdits, setBatchCostEdits] = useState<Record<string, string>>(
        {}
    );
    const [savingProductEdits, setSavingProductEdits] = useState(false);
    const [modalWarning, setModalWarning] = useState<string | null>(null);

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
    const [prodImages, setProdImages] = useState<string[]>([]);
    const [prodImageUrlInput, setProdImageUrlInput] = useState("");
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

    // Atomic Adjustment Form
    const [movementType, setMovementType] = useState<
        "adjustment" | "damage_loss"
    >("adjustment");
    const [delta, setDelta] = useState<string>("0");
    const [notes, setNotes] = useState<string>("");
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
            basePrice: Number(p.base_price),
        }))
    );

    function openProductInspector(prod: Product) {
        setInspectedProduct(prod);
        setEditName(prod.name);
        setEditDescription(prod.description ?? "");
        setEditSellingPrice(String(prod.base_price));
        setEditFeatured(Boolean(prod.is_featured));
        setEditImages(normalizeProductImages(prod));
        setEditImageUrlInput("");
        setModalWarning(null);

        const variantIds = new Set(prod.variants.map((v) => v.variant_id));
        const productBatches = batches.filter((b) => variantIds.has(b.variant_id));
        const costMap: Record<string, string> = {};
        for (const b of productBatches) {
            costMap[b.batch_id] = String(b.unit_cost);
        }
        setBatchCostEdits(costMap);
    }

    async function handleFileSelection(
        e: ChangeEvent<HTMLInputElement>,
        currentList: string[],
        setter: (next: string[]) => void,
        onError: (msg: string) => void
    ) {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length === 0) return;

        const slotsLeft = 3 - currentList.length;
        if (slotsLeft <= 0) {
            onError("Maximum of 3 pictures allowed per item.");
            return;
        }

        try {
            const compressed = await Promise.all(
                files.slice(0, slotsLeft).map((f) => compressImageToDataUrl(f))
            );
            setter([...currentList, ...compressed].slice(0, 3));
        } catch (err) {
            onError(
                err instanceof Error ? err.message : "Failed to process selected images."
            );
        }
    }

    async function handleSaveInspectedProduct(e: FormEvent) {
        e.preventDefault();
        if (!inspectedProduct) return;

        const nextSelling = Number(editSellingPrice);
        if (!Number.isFinite(nextSelling) || nextSelling <= 0) {
            setModalWarning("Selling price must be greater than KES 0.");
            return;
        }

        const variantIds = new Set(
            inspectedProduct.variants.map((v) => v.variant_id)
        );
        const productBatches = batches.filter((b) => variantIds.has(b.variant_id));

        for (const b of productBatches) {
            const editedCost = Number(batchCostEdits[b.batch_id] ?? b.unit_cost);
            if (!Number.isFinite(editedCost) || editedCost <= 0) {
                setModalWarning(
                    `Buying price for batch ${b.batch_code || b.batch_id.slice(0, 8)} must be greater than KES 0.`
                );
                return;
            }
            if (nextSelling < editedCost) {
                setModalWarning(
                    `Alert: Selling price (${formatKES(nextSelling)}) cannot be less than buying price (${formatKES(editedCost)}). Increase the selling price or lower the batch unit cost.`
                );
                return;
            }
        }

        setSavingProductEdits(true);
        setModalWarning(null);
        setError(null);
        setFeedback(null);
        try {
            for (const b of productBatches) {
                const editedCost = Number(batchCostEdits[b.batch_id] ?? b.unit_cost);
                if (editedCost !== Number(b.unit_cost)) {
                    await updateBatchBuyingPrice(b.batch_id, editedCost);
                }
            }

            await updateProduct(inspectedProduct.product_id, {
                name: editName.trim(),
                description: editDescription.trim(),
                base_price: nextSelling,
                is_featured: editFeatured,
                image_urls: editImages.slice(0, 3),
            });

            setFeedback(`Updated "${editName.trim()}" prices and gallery.`);
            setInspectedProduct(null);
            await loadAll();
        } catch (err) {
            setModalWarning(
                err instanceof Error ? err.message : "Failed to update product."
            );
        } finally {
            setSavingProductEdits(false);
        }
    }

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
                if (inspectedProduct?.product_id === deleteTarget.id) {
                    setInspectedProduct(null);
                }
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
                image_urls: prodImages.slice(0, 3),
            });
            setFeedback(`Product "${created.name}" published to storefront.`);
            setProdName("");
            setProdDescription("");
            setProdBasePrice("");
            setProdImages([]);
            setProdImageUrlInput("");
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
        const latestCost = (parentProduct as { latest_unit_cost?: number | string | null } | undefined)
            ?.latest_unit_cost;
        const minSelling = latestCost != null ? Number(latestCost) : 0;
        if (varPriceOverride && Number(varPriceOverride) < minSelling) {
            setError(
                `Variant selling price (${formatKES(varPriceOverride)}) cannot be less than the buying price (${formatKES(minSelling)}).`
            );
            return;
        }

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
        const selectedVar = allVariants.find(
            (v) => v.variant_id === batchVariantId
        );
        const sellingPrice = selectedVar
            ? Number(selectedVar.effective_price ?? selectedVar.basePrice)
            : 0;
        const buyingPrice = Number(batchUnitCost);
        if (sellingPrice > 0 && buyingPrice > sellingPrice) {
            setError(
                `Alert: Buying price (${formatKES(buyingPrice)}) exceeds the item's selling price (${formatKES(sellingPrice)}). Update the selling price first so Selling Price >= Buying Price.`
            );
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
                unit_cost: buyingPrice,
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
        setMovementType("adjustment");
        setDelta("0");
        setNotes("");
    }

    async function handleAdjustSubmit(e: FormEvent) {
        e.preventDefault();
        if (!selectedBatch) return;

        const numericDelta = Number(delta);
        if (!Number.isInteger(numericDelta) || numericDelta === 0) {
            setError("Quantity delta must be a non-zero integer (e.g., -2 or +5).");
            return;
        }

        if (movementType === "damage_loss" && numericDelta >= 0) {
            setError(
                "Damage / Loss movements must have a negative quantity delta (e.g., -1)."
            );
            return;
        }

        if (movementType === "damage_loss" && !notes.trim()) {
            setError("Notes are required when recording a damage or loss adjustment.");
            return;
        }

        if (selectedBatch.remaining_quantity + numericDelta < 0) {
            setError(
                `Cannot deduct ${Math.abs(numericDelta)} units; only ${selectedBatch.remaining_quantity} remain in this batch.`
            );
            return;
        }

        setSubmittingAdj(true);
        setError(null);
        setFeedback(null);
        try {
            await adjustInventoryStock({
                variant_id: selectedBatch.variant_id,
                batch_id: selectedBatch.batch_id,
                movement_type: movementType,
                quantity_delta: numericDelta,
                notes: notes.trim() || undefined,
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

    const inspectedCreatedAt = (inspectedProduct as { created_at?: string } | null)
        ?.created_at;

    const [stockAlertOpen, setStockAlertOpen] = useState(false);

    const outOfStockVariants = products
        .filter((p) => p.status === "active")
        .flatMap((p) =>
            p.variants
                .filter((v) => v.is_active && Number(v.available_stock ?? 0) <= 0)
                .map((v) => ({
                    productId: p.product_id,
                    productName: p.name,
                    variantId: v.variant_id,
                    variantName: v.variant_name || "Standard",
                    sku: v.sku,
                }))
        );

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
                            Click any product card to view details, edit buying &amp; selling
                            prices, or manage up to 3 photos.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative">
                                <button
                                    type="button"
                                    onClick={() => setStockAlertOpen((prev) => !prev)}
                                    title={
                                        outOfStockVariants.length > 0
                                            ? `${outOfStockVariants.length} out-of-stock item(s)`
                                            : "Out-of-stock notifications"
                                    }
                                    className={`relative inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-2xs transition ${outOfStockVariants.length > 0
                                        ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                        : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                                        }`}
                                >
                                    <Bell className="h-3.5 w-3.5" />
                                    <span>Stock Alerts</span>
                                    {outOfStockVariants.length > 0 && (
                                        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                            {outOfStockVariants.length}
                                        </span>
                                    )}
                                </button>

                                {stockAlertOpen && (
                                    <div className="absolute right-0 z-40 mt-2 w-80 rounded-2xl border border-zinc-200 bg-white p-4 shadow-xl">
                                        <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                                            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-zinc-900">
                                                <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                                                Out-of-Stock Items
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setStockAlertOpen(false)}
                                                className="rounded p-0.5 text-zinc-400 hover:text-zinc-700"
                                            >
                                                <X className="h-3.5 w-3.5" />
                                            </button>
                                        </div>

                                        {outOfStockVariants.length === 0 ? (
                                            <p className="py-5 text-center text-xs text-zinc-400">
                                                All active items currently have available stock.
                                            </p>
                                        ) : (
                                            <ul className="mt-2 max-h-64 divide-y divide-zinc-100 overflow-y-auto text-xs">
                                                {outOfStockVariants.map((item) => (
                                                    <li
                                                        key={item.variantId}
                                                        className="flex items-center justify-between gap-2 py-2.5"
                                                    >
                                                        <div className="min-w-0">
                                                            <p className="truncate font-bold text-zinc-950">
                                                                {item.productName}
                                                            </p>
                                                            <p className="font-mono text-[11px] text-red-600">
                                                                {item.variantName} ({item.sku})
                                                            </p>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setBatchVariantId(item.variantId);
                                                                setStockAlertOpen(false);
                                                                openBatchModal();
                                                            }}
                                                            className="shrink-0 rounded-lg bg-[#3B5BFD] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                                                        >
                                                            Restock
                                                        </button>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                )}
                            </div>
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

                    {/* Clickable Storefront Products & Variants Grid */}
                    <div className="mt-6 rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                        <div className="flex items-center justify-between">
                            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                Storefront Products &amp; Variants ({products.length} products)
                            </h2>
                            <span className="text-xs text-zinc-400">
                                Click a product card to inspect or edit prices &amp; photos
                            </span>
                        </div>

                        {products.length === 0 ? (
                            <p className="mt-3 text-xs text-zinc-400">
                                No products in catalogue yet. Click &ldquo;New Category&rdquo;
                                then &ldquo;New Product&rdquo; to publish items.
                            </p>
                        ) : (
                            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                {products.map((prod) => {
                                    const thumb: string | undefined =
                                        normalizeProductImages(prod)[0];
                                    const rawUnitCost = (
                                        prod as { latest_unit_cost?: number | string | null }
                                    ).latest_unit_cost;
                                    const buyingCost =
                                        rawUnitCost != null ? Number(rawUnitCost) : null;
                                    const sellingPrice = Number(prod.base_price);

                                    return (
                                        <div
                                            key={prod.product_id}
                                            onClick={() => openProductInspector(prod)}
                                            role="button"
                                            tabIndex={0}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter" || e.key === " ") {
                                                    e.preventDefault();
                                                    openProductInspector(prod);
                                                }
                                            }}
                                            className="group cursor-pointer rounded-xl border border-zinc-200/80 bg-[#F4F5F9]/70 p-3.5 transition hover:border-[#3B5BFD] hover:bg-white hover:shadow-sm"
                                        >
                                            <div className="flex items-start justify-between gap-2.5">
                                                <div className="flex min-w-0 items-center gap-2.5">
                                                    {thumb ? (
                                                        <img
                                                            src={thumb}
                                                            alt={prod.name}
                                                            className="h-12 w-12 shrink-0 rounded-lg border border-zinc-200 object-cover"
                                                        />
                                                    ) : (
                                                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white text-[10px] font-bold text-zinc-400">
                                                            NO PIC
                                                        </div>
                                                    )}
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#3B5BFD]">
                                                                {prod.category_name}
                                                            </span>
                                                            {prod.is_featured && (
                                                                <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                                                                    New Drop
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="truncate text-sm font-bold text-zinc-950 group-hover:text-[#3B5BFD]">
                                                            {prod.name}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div
                                                    className="flex shrink-0 items-center gap-1"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <button
                                                        type="button"
                                                        title="Edit product, prices & photos"
                                                        onClick={() => openProductInspector(prod)}
                                                        className="rounded-lg p-1 text-zinc-400 transition hover:bg-blue-50 hover:text-[#3B5BFD]"
                                                    >
                                                        <Pencil className="h-3.5 w-3.5" />
                                                    </button>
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

                                            {/* Buying vs Selling Price Strip */}
                                            <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-zinc-200/70 bg-white px-2.5 py-1.5 text-xs">
                                                <div>
                                                    <span className="block text-[10px] font-semibold uppercase text-zinc-400">
                                                        Selling Price
                                                    </span>
                                                    <span className="font-extrabold text-zinc-950">
                                                        {formatKES(sellingPrice)}
                                                    </span>
                                                </div>
                                                <div className="border-l border-zinc-100 pl-2.5">
                                                    <span className="block text-[10px] font-semibold uppercase text-zinc-400">
                                                        Buying Price
                                                    </span>
                                                    <span className="font-bold text-zinc-700">
                                                        {buyingCost != null
                                                            ? formatKES(buyingCost)
                                                            : "No batch yet"}
                                                    </span>
                                                </div>
                                            </div>

                                            <div
                                                className="mt-2.5 flex flex-wrap gap-1.5"
                                                onClick={(e) => e.stopPropagation()}
                                            >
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
                                    );
                                })}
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
                                    <th className="px-5 py-3.5">Buying Cost</th>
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

                    {/* Product Inspector & Buying/Selling Price + 3-Photo Editor Modal */}
                    {inspectedProduct && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/45 p-4 backdrop-blur-xs">
                            <form
                                onSubmit={handleSaveInspectedProduct}
                                className="my-auto w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                            >
                                <div className="flex items-start justify-between gap-4">
                                    <div>
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#3B5BFD]">
                                            {inspectedProduct.category_name}
                                            {inspectedCreatedAt
                                                ? ` • Created ${new Date(
                                                    inspectedCreatedAt
                                                ).toLocaleDateString("en-KE")}`
                                                : ""}
                                        </span>
                                        <h2 className="text-lg font-extrabold text-zinc-950">
                                            Product Details, Pricing &amp; Gallery
                                        </h2>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setInspectedProduct(null)}
                                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>

                                {modalWarning && (
                                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                                        <span>{modalWarning}</span>
                                    </div>
                                )}

                                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Product Name
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={editName}
                                            onChange={(e) => setEditName(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Selling Price (KES)
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            step="0.01"
                                            required
                                            value={editSellingPrice}
                                            onChange={(e) => setEditSellingPrice(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm font-bold text-zinc-900"
                                        />
                                    </div>
                                </div>

                                <div className="mt-3">
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Description
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={editDescription}
                                        onChange={(e) => setEditDescription(e.target.value)}
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                {/* Editable Buying Prices (Batch Unit Costs) */}
                                <div className="mt-4 rounded-xl border border-zinc-200 bg-[#F4F5F9]/70 p-3.5">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold uppercase tracking-wider text-zinc-700">
                                            Buying Prices (Stock Batches)
                                        </span>
                                        <span className="text-[11px] text-zinc-500">
                                            Selling price must be &ge; buying price
                                        </span>
                                    </div>
                                    {(() => {
                                        const variantIds = new Set(
                                            inspectedProduct.variants.map((v) => v.variant_id)
                                        );
                                        const prodBatches = batches.filter((b) =>
                                            variantIds.has(b.variant_id)
                                        );
                                        if (prodBatches.length === 0) {
                                            return (
                                                <p className="mt-2 text-xs text-zinc-500">
                                                    No stock batches received for this product yet.
                                                </p>
                                            );
                                        }
                                        return (
                                            <div className="mt-2 space-y-2">
                                                {prodBatches.map((b) => (
                                                    <div
                                                        key={b.batch_id}
                                                        className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs"
                                                    >
                                                        <div>
                                                            <span className="font-mono font-bold text-zinc-800">
                                                                {b.batch_code || b.batch_id.slice(0, 8)}
                                                            </span>
                                                            <span className="ml-2 text-zinc-500">
                                                                {b.variant_name} • {b.remaining_quantity}{" "}
                                                                left
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-zinc-400">KES</span>
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                step="0.01"
                                                                value={
                                                                    batchCostEdits[b.batch_id] ??
                                                                    String(b.unit_cost)
                                                                }
                                                                onChange={(e) =>
                                                                    setBatchCostEdits((prev) => ({
                                                                        ...prev,
                                                                        [b.batch_id]: e.target.value,
                                                                    }))
                                                                }
                                                                className="w-28 rounded-lg border border-zinc-200 bg-[#F4F5F9] px-2.5 py-1 text-right font-bold text-zinc-900"
                                                            />
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        );
                                    })()}
                                </div>

                                {/* Product Pictures (Max 3) */}
                                <div className="mt-4">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-semibold text-zinc-700">
                                            Product Pictures ({editImages.length} / 3 max)
                                        </label>
                                        {editImages.length < 3 && (
                                            <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#3B5BFD] hover:underline">
                                                <ImagePlus className="h-3.5 w-3.5" />
                                                Upload Photo(s)
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    multiple
                                                    className="hidden"
                                                    onChange={(e) =>
                                                        handleFileSelection(
                                                            e,
                                                            editImages,
                                                            setEditImages,
                                                            setModalWarning
                                                        )
                                                    }
                                                />
                                            </label>
                                        )}
                                    </div>

                                    {editImages.length < 3 && (
                                        <div className="mt-2 flex gap-2">
                                            <input
                                                type="url"
                                                value={editImageUrlInput}
                                                onChange={(e) => setEditImageUrlInput(e.target.value)}
                                                placeholder="Or paste image URL (https://...)"
                                                className="flex-1 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 text-xs text-zinc-900"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const url = editImageUrlInput.trim();
                                                    if (!url || editImages.length >= 3) return;
                                                    setEditImages((prev) => [...prev, url]);
                                                    setEditImageUrlInput("");
                                                }}
                                                className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                            >
                                                Add URL
                                            </button>
                                        </div>
                                    )}

                                    <div className="mt-2.5 grid grid-cols-3 gap-2.5">
                                        {editImages.map((src, idx) => (
                                            <div
                                                key={idx}
                                                className="relative overflow-hidden rounded-xl border border-zinc-200 bg-[#F4F5F9]"
                                            >
                                                <img
                                                    src={src}
                                                    alt={`Product ${idx + 1}`}
                                                    className="aspect-square w-full object-cover"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setEditImages((prev) =>
                                                            prev.filter((_, i) => i !== idx)
                                                        )
                                                    }
                                                    className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-white hover:bg-red-600"
                                                >
                                                    <X className="h-3 w-3" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-4">
                                    <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                                        <input
                                            type="checkbox"
                                            checked={editFeatured}
                                            onChange={(e) => setEditFeatured(e.target.checked)}
                                            className="h-4 w-4 rounded border-zinc-300 accent-[#3B5BFD]"
                                        />
                                        New Drop badge (auto-expires 5 days after creation)
                                    </label>

                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setInspectedProduct(null)}
                                            className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                        >
                                            Close
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={savingProductEdits}
                                            className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                        >
                                            {savingProductEdits ? "Saving..." : "Save Changes"}
                                        </button>
                                    </div>
                                </div>
                            </form>
                        </div>
                    )}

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

                    {/* Modal 2: Create Product (with up to 3 Pictures) */}
                    {productModalOpen && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4 backdrop-blur-xs">
                            <form
                                onSubmit={handleCreateProduct}
                                className="my-auto w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                            >
                                <h2 className="text-lg font-extrabold text-zinc-950">
                                    New Storefront Product
                                </h2>
                                <p className="mt-1 text-xs text-zinc-500">
                                    Publishes an active garment with up to 3 pictures to the Urban
                                    Drift lookbook.
                                </p>

                                <div className="mt-4 space-y-4">
                                    <div className="grid gap-3 sm:grid-cols-2">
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
                                                Selling Price (KES)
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

                                    {/* Up to 3 Pictures */}
                                    <div>
                                        <div className="flex items-center justify-between">
                                            <label className="text-xs font-semibold text-zinc-700">
                                                Product Pictures ({prodImages.length} / 3 max)
                                            </label>
                                            {prodImages.length < 3 && (
                                                <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#3B5BFD] hover:underline">
                                                    <ImagePlus className="h-3.5 w-3.5" />
                                                    Upload Photo(s)
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        multiple
                                                        className="hidden"
                                                        onChange={(e) =>
                                                            handleFileSelection(
                                                                e,
                                                                prodImages,
                                                                setProdImages,
                                                                setError
                                                            )
                                                        }
                                                    />
                                                </label>
                                            )}
                                        </div>

                                        {prodImages.length < 3 && (
                                            <div className="mt-2 flex gap-2">
                                                <input
                                                    type="url"
                                                    value={prodImageUrlInput}
                                                    onChange={(e) =>
                                                        setProdImageUrlInput(e.target.value)
                                                    }
                                                    placeholder="Or paste image URL (https://...)"
                                                    className="flex-1 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 text-xs text-zinc-900"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const url = prodImageUrlInput.trim();
                                                        if (!url || prodImages.length >= 3) return;
                                                        setProdImages((prev) => [...prev, url]);
                                                        setProdImageUrlInput("");
                                                    }}
                                                    className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                                >
                                                    Add URL
                                                </button>
                                            </div>
                                        )}

                                        {prodImages.length > 0 && (
                                            <div className="mt-2.5 grid grid-cols-3 gap-2">
                                                {prodImages.map((src, idx) => (
                                                    <div
                                                        key={idx}
                                                        className="relative overflow-hidden rounded-xl border border-zinc-200"
                                                    >
                                                        <img
                                                            src={src}
                                                            alt={`Preview ${idx + 1}`}
                                                            className="aspect-square w-full object-cover"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setProdImages((prev) =>
                                                                    prev.filter((_, i) => i !== idx)
                                                                )
                                                            }
                                                            className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white hover:bg-red-600"
                                                        >
                                                            <X className="h-3 w-3" />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                                        <input
                                            type="checkbox"
                                            checked={prodFeatured}
                                            onChange={(e) => setProdFeatured(e.target.checked)}
                                            className="h-4 w-4 rounded border-zinc-300 accent-[#3B5BFD]"
                                        />
                                        Highlight with &ldquo;New Drop&rdquo; badge (auto-expires in
                                        5 days)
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
                                            Selling Price Override (KES, Optional)
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            step="0.01"
                                            value={varPriceOverride}
                                            onChange={(e) =>
                                                setVarPriceOverride(e.target.value)
                                            }
                                            placeholder="Leave blank to use product selling price"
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

                    {/* Modal 4: Receive Stock Batch (with Auto-Generated Batch Code & Buying <= Selling check) */}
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
                                    Adds sellable units and buying price basis (must be &le;
                                    selling price).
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
                                                    {v.productName} — {v.variant_name} ({v.sku}) •
                                                    Sell: {formatKES(v.effective_price)}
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
                                                Buying Price / Unit Cost (KES)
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
                                            Movement Type
                                        </label>
                                        <select
                                            value={movementType}
                                            onChange={(e) => {
                                                const nextType = e.target.value as
                                                    | "adjustment"
                                                    | "damage_loss";
                                                setMovementType(nextType);
                                                if (
                                                    nextType === "damage_loss" &&
                                                    Number(delta) > 0
                                                ) {
                                                    setDelta(String(-Math.abs(Number(delta))));
                                                }
                                            }}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                        >
                                            <option value="adjustment">
                                                Cycle Count / Stock Adjustment (+ or −)
                                            </option>
                                            <option value="damage_loss">
                                                Damage / Shrinkage Loss (− only)
                                            </option>
                                        </select>
                                    </div>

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
                                            placeholder={
                                                movementType === "damage_loss"
                                                    ? "e.g., -2"
                                                    : "e.g., -2 or 5"
                                            }
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-zinc-700">
                                            Audit Notes{" "}
                                            {movementType === "damage_loss"
                                                ? "(Required)"
                                                : "(Recommended)"}
                                        </label>
                                        <input
                                            type="text"
                                            required={movementType === "damage_loss"}
                                            minLength={3}
                                            value={notes}
                                            onChange={(e) => setNotes(e.target.value)}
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
            </div>
        </AdminLayout>
    );
}