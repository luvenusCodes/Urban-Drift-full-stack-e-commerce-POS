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
    customer_name?: string | null;
    customer_contact?: string | null;
    status: string;
    reason: string;
    resolution_type?: "refund" | "exchange" | string;
    photo_url?: string | null;
    resolution_notes?: string | null;
    refund_amount?: string | number | null;
    restocked?: boolean;
    created_at: string;
    items?: ReturnRequestItem[];
}

export interface ReturnWindowAlert {
    alert_id: string;
    order_id: string;
    order_number: string;
    customer_name?: string | null;
    customer_contact?: string | null;
    tag: string;
    days_since_purchase: number;
    message: string;
    created_at: string;
}

export interface ProcessReturnPayload {
    status: "approved" | "rejected" | "completed";
    restock_sellable_items: boolean;
    resolution_notes?: string;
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

export async function fetchReturnWindowAlerts(): Promise<ReturnWindowAlert[]> {
    const { data } = await apiClient.get("/returns/alerts");
    return unwrapList<ReturnWindowAlert>(data);
}

export async function processOrderReturn(
    returnId: string,
    payload: ProcessReturnPayload
): Promise<OrderReturn> {
    const { data } = await apiClient.patch<OrderReturn>(
        `/returns/${returnId}`,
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

function normalizePromotion(raw: Record<string, unknown>): Promotion {
    return {
        promotion_id: String(raw.promotion_id ?? ""),
        code: String(raw.code ?? ""),
        description: raw.description != null ? String(raw.description) : null,
        discount_type:
            raw.discount_type === "fixed_amount" ? "fixed_amount" : "percentage",
        discount_value: Number(raw.discount_value ?? 0),
        min_order_amount: Number(raw.min_order_amount ?? 0),
        max_uses:
            raw.max_uses_total != null
                ? Number(raw.max_uses_total)
                : raw.max_uses != null
                    ? Number(raw.max_uses)
                    : null,
        current_uses: Number(raw.current_uses ?? 0),
        is_active: Boolean(raw.is_active),
        starts_at: raw.starts_at != null ? String(raw.starts_at) : null,
        expires_at: raw.expires_at != null ? String(raw.expires_at) : null,
    };
}

export async function fetchPromotions(): Promise<Promotion[]> {
    const { data } = await apiClient.get("/promotions");
    return unwrapList<Record<string, unknown>>(data).map(normalizePromotion);
}

export async function createPromotion(
    payload: CreatePromotionPayload
): Promise<Promotion> {
    const { data } = await apiClient.post<Record<string, unknown>>("/promotions", {
        ...payload,
        code: payload.code.trim().toUpperCase(),
    });
    return normalizePromotion(data);
}

export async function togglePromotionStatus(
    promotionId: string,
    isActive: boolean
): Promise<Promotion> {
    const { data } = await apiClient.patch<Record<string, unknown>>(
        `/promotions/${promotionId}`,
        { is_active: isActive }
    );
    return normalizePromotion(data);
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

export type PosPaymentMethod = "cash" | "mpesa_till" | "mpesa_stk" | "bank_transfer";

export async function recordManualOrderPayment(
    orderId: string,
    payload: {
        payment_method: PosPaymentMethod;
        amount: number;
        external_reference?: string;
    }
): Promise<void> {
    await apiClient.post(`/orders/${orderId}/payments`, {
        payment_method: payload.payment_method,
        amount: Math.round(payload.amount),
        status: "completed",
        external_reference: payload.external_reference?.trim() || undefined,
    });
}

export interface AdminOrderDelivery {
    delivery_id: string;
    order_id: string;
    status:
    | "pending_outreach"
    | "contacted"
    | "arranged"
    | "dispatched"
    | "delivered"
    | "failed_delivery"
    | string;
    handoff_method?:
    | "shop_pickup"
    | "local_rider"
    | "parcel_courier"
    | "matatu_sac_courier"
    | string
    | null;
    courier_or_rider_details?: string | null;
    agreed_fee?: string | number;
    outreach_notes?: string | null;
    dispatched_at?: string | null;
    delivered_at?: string | null;
}

export interface AdminOrderDetail extends Order {
    channel?: "online" | "in_store" | string;
    customer_name?: string;
    customer_email?: string | null;
    customer_phone?: string | null;
    delivery_town_or_county?: string | null;
    delivery_notes?: string | null;
    notes?: string | null;
    placed_at?: string;
    delivery?: AdminOrderDelivery | null;
    payments?: Array<{
        payment_id: string;
        payment_method: string;
        amount: string | number;
        status: string;
        external_reference?: string | null;
    }>;
    applied_promotion?: {
        code_snapshot: string;
        discount_applied: string | number;
    } | null;
}

export async function updateOrderDelivery(
    orderId: string,
    payload: {
        status: string;
        handoff_method?: string;
        courier_or_rider_details?: string;
        agreed_fee?: number;
        outreach_notes?: string;
    }
): Promise<AdminOrderDelivery> {
    const { data } = await apiClient.patch<AdminOrderDelivery>(
        `/orders/${orderId}/delivery`,
        payload
    );
    return data;
}

export async function issueOrderRefund(
    orderId: string,
    payload: {
        return_id?: string;
        amount: number;
        refund_method: "mpesa" | "cash" | "bank_transfer";
        external_reference?: string;
        reason: string;
    }
): Promise<void> {
    await apiClient.post(`/orders/${orderId}/refunds`, {
        ...payload,
        amount: Math.round(payload.amount),
        external_reference: payload.external_reference?.trim() || undefined,
    });
}

export async function completeReturnExchange(
    returnId: string,
    payload: {
        replacement_variant_id: string;
        replacement_quantity: number;
        notes?: string;
    }
): Promise<OrderReturn> {
    const { data } = await apiClient.post<OrderReturn>(
        `/returns/${returnId}/exchange`,
        payload
    );
    return data;
}

// -- AI Business Intelligence & Inventory Forecasting (Owner / Admin Only) --
export interface BiExecutiveInsight {
    category: string;
    severity: "critical" | "warning" | "good" | "info" | string;
    title: string;
    detail: string;
}

export interface BiSkuForecast {
    variant_id: string;
    sku: string;
    product_name: string;
    variant_name: string;
    category_name: string;
    abc_class: "A" | "B" | "c" | string;
    selling_price: number;
    unit_cost: number;
    margin_pct: number | null;
    available_stock: number;
    units_7d: number;
    units_14d: number;
    units_30d: number;
    revenue_30d: number;
    daily_velocity: number;
    momentum_pct: number;
    forecast_7d: number;
    forecast_14d: number;
    forecast_30d: number;
    forecast_horizon: number;
    days_of_cover: number;
    recommended_reorder_qty: number;
    estimated_reorder_cost: number;
    risk_status: "stockout" | "critical" | "low" | "healthy" | "slow_mover" | string;
    return_rate_pct: number;
}

export interface BiCategoryForecast {
    category_name: string;
    sku_count: number;
    available_stock: number;
    units_sold_30d: number;
    revenue_30d: number;
    projected_units: number;
}

export interface BusinessIntelligenceResponse {
    generated_at: string;
    horizon_days: number;
    kpis: {
        horizon_days: number;
        revenue_7d: number;
        revenue_30d: number;
        wow_growth_pct: number;
        orders_30d: number;
        aov_30d: number;
        pos_share_pct: number;
        online_share_pct: number;
        projected_units: number;
        projected_revenue: number;
        stockout_risk_count: number;
        critical_restock_count: number;
        recommended_reorder_budget: number;
        slow_mover_capital: number;
    };
    briefing: {
        engine: string;
        headline: string;
        insights: BiExecutiveInsight[];
    };
    categories: BiCategoryForecast[];
    sku_forecasts: BiSkuForecast[];
}

export async function fetchAiBusinessIntelligence(
    horizonDays = 14
): Promise<BusinessIntelligenceResponse> {
    const { data } = await apiClient.get<BusinessIntelligenceResponse>(
        "/reports/ai-intelligence",
        { params: { horizon_days: horizonDays } }
    );
    return data;
}

export async function askAiBusinessIntelligence(
    question: string,
    horizonDays = 14
): Promise<{ question: string; answer: string; engine: string }> {
    const { data } = await apiClient.post<{
        question: string;
        answer: string;
        engine: string;
    }>("/reports/ai-intelligence/ask", {
        question,
        horizon_days: horizonDays,
    });
    return data;
}