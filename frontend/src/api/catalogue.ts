import { apiClient } from "./client";
import type { Product, ProductVariant } from "../types/api";

export interface Category {
    category_id: string;
    name: string;
    slug?: string;
}

function unwrapList<T>(data: unknown): T[] {
    if (Array.isArray(data)) return data as T[];
    if (data && typeof data == "object" && "items" in data) {
        const items = (data as { items: unknown }).items;
        if (Array.isArray(items)) return items as T[];
    }
    return [];
}

function normalizeVariant(v: ProductVariant): ProductVariant {
    return {
        ...v,
        effective_price: Number(v.effective_price ?? 0),
        available_stock: Number(v.available_stock ?? 0),
    };
}

function normalizeProduct(p: Product): Product {
    return {
        ...p,
        variants: Array.isArray(p.variants) ? p.variants.map(normalizeVariant) : [],
    };
}

export async function fetchProducts(params?: {
    search?: string;
    category_id?: string;
}): Promise<Product[]> {
    const { data } = await apiClient.get("/catalogue/products", { params });
    return unwrapList<Product>(data).map(normalizeProduct);
}

export async function fetchProductById(productId: string): Promise<Product> {
    const products = await fetchProducts();
    const match = products.find((p) => p.product_id === productId);
    if (!match) {
        throw new Error("Product not found.");
    }
    return match;
}

export async function fetchCategories(): Promise<Category[]> {
    try {
        const { data } = await apiClient.get("/catalogue/categories");
        return unwrapList<Category>(data);
    } catch {
        return [];
    }
}

export function formatKES(amount: string | number): string {
    const numeric = typeof amount === "string" ? parseFloat(amount) : amount;
    return `KES ${Number.isFinite(numeric) ? numeric.toLocaleString("en-KE") : "0"}`;
}