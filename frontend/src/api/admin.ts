import { apiClient } from "./client";
import type { Order, Product, ProductVariant } from "../types/api";
import type { Category } from "./catalogue";

export interface ReturnRequestItem {
    return_item_id?: string;
    order_item_id: string;
    product_name?: string;
    sku?: string;
    quantity_returned: number;
    item_condition: string;
}

export interface OrderReturn {
    return_id: string;
    order_id: string;
    order_number?: string;
    status: string;
    reason: string;
    refund_amount?: string | number | null;
    restocked?: boolean;
    created_at: string;
    items?: ReturnRequestItem[];
}

export interface ProcessReturnPayload {
    status: "approved" | "rejected" | "refunded";
    restock: boolean;
    refund_amount?: number;
    notes?: string;
}

export interface InventoryBatch {
    batch_id: string;
    variant_id: string;
    product_name?: string;
    variant_name?: string;
    sku?: string;
    size?: string | null;
    color?: string | null;
    batch_code?: string | null;
    initial_quantity: number;
    remaining_quantity: number;
    unit_cost: string | number;
    supplier_name?: string | null;
    received_at?: string;
}

export interface InventoryAdjustmentPayload {
    variant_id: string;
    batch_id: string;
    movement_type: "adjustment" | "damage_loss";
    quantity_delta: number;
    notes?: string;
}

export interface CreateCategoryPayload {
    name: string;
    slug: string;
    description?: string;
    display_order?: number;
    is_active?: boolean;
}

export interface CreateProductPayload {
    category_id: string;
    name: string;
    slug: string;
    description?: string;
    base_price: number;
    status?: "draft" | "active" | "archived";
    is_featured?: boolean;
    image_urls?: string[];
}

export interface UpdateProductPayload {
    name?: string;
    description?: string;
    base_price?: number;
    status?: "draft" | "active" | "archived";
    is_featured?: boolean;
    image_urls?: string[];
}

export interface CreateVariantPayload {
    sku: string;
    variant_name: string;
    price_override?: number | null;
    barcode?: string | null;
    is_active?: boolean;
}

export interface CreateStockBatchPayload {
    variant_id: string;
    batch_code: string;
    unit_cost: number;
    initial_quantity: number;
    supplier_name?: string | null;
}

export interface Promotion {
    promotion_id: string;
    code: string;
    description?: string | null;
    discount_type: "percentage" | "fixed_amount";
    discount_value: string | number;
    min_order_amount: string | number;
    max_uses?: number | null;
    current_uses: number;
    is_active: boolean;
    starts_at?: string | null;
    expires_at?: string | null;
}

export interface CreatePromotionPayload {
    code: string;
    description?: string;
    discount_type: "percentage" | "fixed_amount";
    discount_value: number;
    min_order_amount: number;
    max_uses_total?: number | null;
    starts_at?: string | null;
    expires_at?: string | null;
    is_active: boolean;
}

export interface StaffUser {
    user_id: string;
    email: string;
    full_name: string;
    status: "active" | "suspended" | string;
    roles: string[];
    created_at: string;
}

function unwrapList<T>(data: unknown): T[] {
    if (Array.isArray(data)) return data as T[];
    if (data && typeof data === "object" && "items" in data) {
        const items = (data as { items: unknown }).items;
        if (Array.isArray(items)) return items as T[];
    }
    return [];
}

// -- Catalogue Creation (Owner / Staff with products:write) ---
export async function fetchAdminProducts(): Promise<Product[]> {
    const { data } = await apiClient.get("/catalogue/products", {
        params: { include_non_active: true },
    });
    return unwrapList<Product>(data);
}

export async function createCategory(
    payload: CreateCategoryPayload
): Promise<Category> {
    const { data } = await apiClient.post<Category>(
        "/catalogue/categories",
        payload
    );
    return data;
}

export async function createProduct(
    payload: CreateProductPayload
): Promise<Product> {
    const { data } = await apiClient.post<Product>(
        "/catalogue/products",
        payload
    );
    return data;
}

export async function updateProduct(
    productId: string,
    payload: UpdateProductPayload
): Promise<Product> {
    const { data } = await apiClient.patch<Product>(
        `/catalogue/products/${productId}`,
        payload
    );
    return data;
}

export async function updateBatchBuyingPrice(
    batchId: string,
    unitCost: number
): Promise<void> {
    await apiClient.patch(`/catalogue/batches/${batchId}/cost`, {
        unit_cost: unitCost,
    });
}

export async function createProductVariant(
    productId: string,
    payload: CreateVariantPayload
): Promise<ProductVariant> {
    const { data } = await apiClient.post<ProductVariant>(
        `/catalogue/products/${productId}/variants`,
        payload
    );
    return data;
}

export async function deleteCategory(categoryId: string): Promise<void> {
    await apiClient.delete(`/catalogue/categories/${categoryId}`);
}

export async function deleteProduct(productId: string): Promise<void> {
    await apiClient.delete(`/catalogue/products/${productId}`);
}

export async function deleteProductVariant(variantId: string): Promise<void> {
    await apiClient.delete(`/catalogue/variants/${variantId}`);
}

export async function receiveStockBatch(
    payload: CreateStockBatchPayload
): Promise<InventoryBatch> {
    const { data } = await apiClient.post<InventoryBatch>(
        "/inventory/batches",
        payload
    );
    return data;
}

// -- Orders & Returns ---
export async function fetchAllOrders(status?: string): Promise<Order[]> {
    const params = status && status !== "all" ? { status_filter: status } : undefined;
    const { data } = await apiClient.get("/orders", { params });
    return unwrapList<Order>(data);
}

export async function updateOrderStatus(
    orderId: string,
    status: string
): Promise<Order> {
    const { data } = await apiClient.patch<Order>(`/orders/${orderId}/status`, {
        status,
    });
    return data;
}

export async function fetchAllReturns(): Promise<OrderReturn[]> {
    const { data } = await apiClient.get("/returns");
    return unwrapList<OrderReturn>(data);
}

export async function processOrderReturn(
    returnId: string,
    payload: ProcessReturnPayload
): Promise<OrderReturn> {
    const { data } = await apiClient.post<OrderReturn>(
        `/returns/${returnId}/process`,
        payload
    );
    return data;
}

// -- Inventory Batches & Atomic Adjustments --
export async function fetchInventoryBatches(): Promise<InventoryBatch[]> {
    const { data } = await apiClient.get("/inventory/batches");
    return unwrapList<InventoryBatch>(data).map((b) => ({
        ...b,
        initial_quantity: Number(b.initial_quantity ?? 0),
        remaining_quantity: Number(b.remaining_quantity ?? 0),
        unit_cost: Number(b.unit_cost ?? 0),
    }));
}

export async function adjustInventoryStock(payload: {
    variant_id: string;
    batch_id: string;
    movement_type: "adjustment" | "damage_loss";
    quantity_delta: number;
    notes?: string;
}) {
    const { data } = await apiClient.post("/inventory/adjustments", payload);
    return data;
}

// -- Promotions --
export async function fetchPromotions(): Promise<Promotion[]> {
    const { data } = await apiClient.get("/promotions");
    return unwrapList<Promotion>(data);
}

export async function createPromotion(
    payload: CreatePromotionPayload
): Promise<Promotion> {
    const { data } = await apiClient.post<Promotion>("/promotions", {
        ...payload,
        code: payload.code.trim().toUpperCase(),
    });
    return data;
}

export async function togglePromotionStatus(
    promotionId: string,
    isActive: boolean
): Promise<Promotion> {
    const { data } = await apiClient.patch<Promotion>(
        `/promotions/${promotionId}`,
        { is_active: isActive }
    );
    return data;
}

export async function deletePromotion(promotionId: string): Promise<void> {
    await apiClient.delete(`/promotions/${promotionId}`);
}

export interface StaffUser {
    user_id: string;
    email: string;
    full_name: string;
    status: "active" | "suspended" | string;
    roles: string[];
    created_at: string;
}

export async function fetchStaffUsers(): Promise<StaffUser[]> {
    const { data } = await apiClient.get("/users");
    return unwrapList<StaffUser>(data);
}

export async function createStaffUser(payload: {
    full_name: string;
    email: string;
    password: string;
    role_name: "staff" | "owner";
}): Promise<StaffUser> {
    const { data } = await apiClient.post("/users", payload);
    return data;
}

export async function updateStaffUser(
    userId: string,
    payload: {
        full_name?: string;
        status?: "active" | "suspended";
        role_name?: "staff" | "owner";
        password?: string;
    }
): Promise<StaffUser> {
    const { data } = await apiClient.patch(`/users/${userId}`, payload);
    return data;
}