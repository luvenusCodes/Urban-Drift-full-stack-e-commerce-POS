export interface AuthUser {
    user_id: string;
    email: string;
    full_name: string;
    phone_number?: string | null;
    status: string;
    roles: string[];
    permissions: string[];
}

export interface LoginRequest {
    email: string;
    password: string;
}

export interface TokenResponse {
    access_token: string;
    token_type: string;
    user?: AuthUser;
}

export interface ProductVariant {
    variant_id: string;
    product_id: string;
    sku: string;
    size?: string | null;
    color?: string | null;
    unit_price: string | number;
    available_quantity: number;
    is_active: boolean;
}

export interface Product {
    product_id: string;
    name: string;
    slug: string;
    description?: string | null;
    category_id?: string | null;
    category_name?: string | null;
    image_url?: string | null;
    is_active: boolean;
    variants: ProductVariant[];
}

export interface PromotionValidateResponse {
    valid: boolean;
    promotion_id: string;
    code: string;
    discount_type: "percentage" | "fixed_amount";
    discount_value: string | number;
    discount_applied: string | number;
    final_subtotal: string | number;
}

export interface OrderItem {
    order_item_id: string;
    variant_id: string;
    product_name?: string;
    sku?: string;
    quantity: number;
    unit_price: string | number;
    line_total: string | number;
}

export interface Order {
    order_id: string;
    order_number: string;
    customer_user_id: string;
    status: string;
    subtotal_amount: string | number;
    discount_amount: string | number;
    total_amount: string | number;
    shipping_address?: string | null;
    created_at: string;
    items: OrderItem[];
}

export interface MonthlyPnLReport {
    year: number;
    month: number;
    gross_revenue: string | number;
    total_discounts: string | number;
    net_revenue: string | number;
    total_refunds: string | number;
    total_cogs: string | number;
    gross_profit: string | number;
    total_expenses: string | number;
    net_profit: string | number;
}