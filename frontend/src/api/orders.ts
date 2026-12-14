import { apiClient } from "./client";
import type { Order, PromotionValidateResponse } from "../types/api";

export interface CreateOrderItemPayload {
    variant_id: string;
    quantity: number;
}

export interface CreateOrderPayload {
    channel: "online" | "in_store";
    customer_name: string;
    customer_email?: string;
    customer_phone: string;
    delivery_town_or_county?: string;
    delivery_notes?: string;
    promo_code?: string;
    discount_amount?: number;
    delivery_fee?: number;
    handoff_method: "shop_pickup" | "local_rider" | "parcel_courier" | "matatu_sac_courier";
    notes?: string;
    items: CreateOrderItemPayload[];
}

export interface MpesaStkPushPayload {
    order_id: string;
    phone_number: string;
    amount: number;
}

export interface MpesaStkPushResponse {
    checkout_request_id?: string;
    merchant_request_id?: string;
    response_description?: string;
    customer_message?: string;
    status?: string;
}

export interface MpesaCheckoutStkInitiateResponse {
    checkout_request_id: string;
    merchant_request_id?: string | null;
    phone_number: string;
    amount: number;
    status: "pending";
    customer_message: string;
}

export interface MpesaCheckoutStatusResponse {
    checkout_request_id: string;
    status: "pending" | "paid" | "cancelled" | "failed";
    order_id: string | null;
    order_number: string | null;
    mpesa_receipt_number: string | null;
    result_desc: string;
}

export interface ReturnItemPayload {
    order_item_id: string;
    quantity_returned: number;
    item_condition: "unopened" | "like_new" | "damaged";
}

export type ReturnStatus =
    | "requested"
    | "approved"
    | "rejected"
    | "completed"
    | "cancelled";

export interface CreateReturnPayload {
    items: ReturnItemPayload[];
    reason: string;
    contact?: string;
}

function unwrapList<T>(data: unknown): T[] {
    if (Array.isArray(data)) return data as T[];
    if (data && typeof data === "object" && "items" in data) {
        const items = (data as { items: unknown }).items;
        if (Array.isArray(items)) return items as T[];
    }
    return [];
}

export function normalizeKenyanPhone(raw: string): string {
    const digits = raw.replace(/\D/g, "");
    if (digits.startsWith("254") && digits.length === 12) return digits;
    if (digits.startsWith("0") && digits.length === 10) return `254${digits.slice(1)}`;
    if ((digits.startsWith("7") || digits.startsWith("1")) && digits.length === 9) {
        return `254${digits}`;
    }
    return digits;
}

export async function validatePromoCode(
    code: string,
    subtotal: number
): Promise<PromotionValidateResponse> {
    const { data } = await apiClient.post<PromotionValidateResponse>(
        "/promotions/validate",
        {
            code: code.trim().toUpperCase(),
            order_subtotal: subtotal,
        }
    );
    return data;
}

export async function createOrder(payload: CreateOrderPayload): Promise<Order> {
    const { data } = await apiClient.post<Order>("/orders", payload);
    if (payload.customer_email) {
        localStorage.setItem(
            "ud_guest_email",
            payload.customer_email.trim().toLowerCase()
        );
    }
    return data;
}

export async function initiateMpesaCheckoutStkPush(
    mpesaPhone: string,
    orderPayload: CreateOrderPayload
): Promise<MpesaCheckoutStkInitiateResponse> {
    const { data } = await apiClient.post<MpesaCheckoutStkInitiateResponse>(
        "/payments/mpesa/checkout-stk-push",
        {
            mpesa_phone: mpesaPhone,
            order: orderPayload,
        }
    );
    if (orderPayload.customer_email) {
        localStorage.setItem(
            "ud_guest_email",
            orderPayload.customer_email.trim().toLowerCase()
        );
    }
    return data;
}

export async function getMpesaCheckoutStatus(
    checkoutRequestId: string
): Promise<MpesaCheckoutStatusResponse> {
    const { data } = await apiClient.get<MpesaCheckoutStatusResponse>(
        `/payments/mpesa/checkout/${encodeURIComponent(checkoutRequestId)}/status`
    );
    return data;
}

export async function initiateMpesaStkPush(
    payload: MpesaStkPushPayload
): Promise<MpesaStkPushResponse> {
    const { data } = await apiClient.post<MpesaStkPushResponse>(
        "/payments/mpesa/stk-push",
        payload
    );
    return data;
}

export async function fetchOrderById(orderId: string): Promise<Order> {
    const { data } = await apiClient.get<Order>(`/orders/${orderId}`);
    return data;
}

export async function fetchMyOrders(): Promise<Order[]> {
    const { data } = await apiClient.get("/orders/my");
    return unwrapList<Order>(data);
}

export async function submitOrderReturn(
    orderId: string,
    payload: CreateReturnPayload
): Promise<unknown> {
    const { data } = await apiClient.post(`/orders/${orderId}/returns`, payload);
    return data;
}

export async function lookupGuestOrder(
    orderNumber: string,
    contact: string
): Promise<Order> {
    const { data } = await apiClient.get<Order>("/orders/lookup", {
        params: {
            order_number: orderNumber.trim().toUpperCase(),
            contact: contact.trim(),
        },
    });
    return data;
}

export type CustomerReturnReason =
    | "Damaged on arrival"
    | "Wrong size"
    | "Wrong color"
    | "Different item was ordered";

export interface CustomerReturnLookupItem {
    order_item_id: string;
    variant_id: string;
    sku_snapshot: string;
    product_name_snapshot: string;
    variant_name_snapshot: string;
    quantity: number;
    unit_price: number;
    already_returned: number;
}

export interface CustomerReturnSummary {
    return_id: string;
    order_id: string;
    order_number: string;
    status: ReturnStatus;
    reason: string;
    resolution_type: "refund" | "exchange";
    photo_url?: string | null;
    resolution_notes?: string | null;
    created_at: string;
}

export interface CustomerReturnLookupResponse {
    order_id: string;
    order_number: string;
    status: string;
    customer_name: string;
    total_amount: number;
    created_at: string;
    days_since_purchase: number;
    days_remaining: number;
    can_submit_claim: boolean;
    blocking_claim_status: ReturnStatus | null;
    items: CustomerReturnLookupItem[];
    existing_returns: Array<{
        return_id: string;
        status: ReturnStatus;
        reason: string;
        resolution_type: "refund" | "exchange";
        resolution_notes?: string | null;
        created_at: string;
    }>;
}

export async function lookupOrderForReturn(
    orderRef: string,
    contact?: string
): Promise<CustomerReturnLookupResponse> {
    const { data } = await apiClient.get<CustomerReturnLookupResponse>(
        "/returns/lookup-order",
        {
            params: {
                order_ref: orderRef,
                ...(contact ? { contact } : {}),
            },
        }
    );
    return data;
}

export async function submitCustomerReturn(payload: {
    order_ref: string;
    contact?: string;
    reason: CustomerReturnReason;
    additional_notes?: string;
    resolution_type: "refund" | "exchange";
    photo_url: string;
    items: {
        order_item_id: string;
        quantity: number;
        item_condition: "sellable" | "damaged";
        restock: boolean;
    }[];
}): Promise<CustomerReturnSummary> {
    const { data } = await apiClient.post<CustomerReturnSummary>(
        "/returns/customer-submit",
        payload
    );
    return data;
}

export async function cancelCustomerReturn(
    returnId: string,
    payload: { contact?: string; cancellation_reason?: string }
): Promise<CustomerReturnSummary> {
    const { data } = await apiClient.post<CustomerReturnSummary>(
        `/returns/${returnId}/cancel`,
        payload
    );
    return data;
}

export interface CustomerNotification {
    notification_id: string;
    category: "order" | "payment" | "return" | string;
    title: string;
    message: string;
    link_path: string;
    order_number?: string | null;
    is_read: boolean;
    created_at: string;
}

export async function fetchCustomerNotification(
    guestEmail?: string | null
): Promise<CustomerNotification[]> {
    const cleanEmail = (guestEmail || "").trim().toLowerCase();
    const { data } = await apiClient.get<CustomerNotification[]>(
        "/notifications/my",
        {
            params: cleanEmail ? { email: cleanEmail } : undefined,
        }
    );
    return Array.isArray(data) ? data : [];
}

export async function markCustomerNotificationRead(
    notificationId: string,
    guestEmail?: string | null
): Promise<void> {
    const cleanEmail = (guestEmail || "").trim().toLowerCase();
    await apiClient.post(`/notifications/${notificationId}/read`, null, {
        params: cleanEmail ? { email: cleanEmail } : undefined,
    });
}

export async function markAllCustomerNotificationRead(
    guestEmail?: string | null
): Promise<void> {
    const cleanEmail = (guestEmail || "").trim().toLowerCase();
    await apiClient.post("/notifications/read-all", null, {
        params: cleanEmail ? { email: cleanEmail } : undefined,
    });
}