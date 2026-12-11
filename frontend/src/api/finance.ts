import { apiClient } from "./client";
import type { MonthlyPnLReport } from "../types/api";

export type ExpensePaymentMethod = "mpesa" | "cash" | "bank_transfer" | "card";

export interface ExpenseCategory {
    expense_category_id: string;
    name: string;
    description?: string | null;
    is_active: boolean;
}

export interface Expense {
    expense_id: string;
    expense_category_id?: string;
    category: string;
    description: string;
    amount: string | number;
    payment_method?: ExpensePaymentMethod;
    expense_date: string;
    receipt_reference?: string | null;
    status?: string;
    voided_at?: string | null;
    void_reason?: string | null;
    created_at?: string;
}

export interface CreateExpensePayload {
    expense_category_id: string;
    title: string;
    amount: number;
    payment_method: ExpensePaymentMethod;
    incurred_date: string;
    receipt_reference?: string;
    notes?: string;
}

export interface MonthlyPnLRow {
    month_start: string;
    order_count: number;
    gross_revenue: number;
    total_refunds: number;
    net_revenue: number;
    net_cogs: number;
    gross_profit: number;
    operating_expenses: number;
    net_profit: number;
}

function unwrapList<T>(data: unknown): T[] {
    if (Array.isArray(data)) return data as T[];
    if (data && typeof data === "object") {
        const obj = data as Record<string, unknown>;
        if (Array.isArray(obj.items)) return obj.items as T[];
        if (Array.isArray(obj.expenses)) return obj.expenses as T[];
        if (Array.isArray(obj.data)) return obj.data as T[];
    }
    return [];
}

function normalizeExpense(raw: Record<string, unknown>): Expense {
    return {
        expense_id: String(raw.expense_id ?? raw.id ?? crypto.randomUUID()),
        expense_category_id:
            raw.expense_category_id != null
                ? String(raw.expense_category_id)
                : undefined,
        category: String(
            raw.category_name ??
            raw.category ??
            raw.expense_category ??
            "miscellaneous"
        ),
        description: String(raw.title ?? raw.description ?? raw.notes ?? "—"),
        amount: Number(raw.amount ?? 0),
        payment_method: (raw.payment_method as ExpensePaymentMethod) ?? "mpesa",
        expense_date: String(
            raw.incurred_date ?? raw.expense_date ?? raw.created_at ?? ""
        ).slice(0, 10),
        receipt_reference:
            raw.receipt_reference != null ? String(raw.receipt_reference) : null,
        status: raw.status != null ? String(raw.status) : undefined,
        voided_at: raw.voided_at != null ? String(raw.voided_at) : null,
        void_reason: raw.void_reason != null ? String(raw.void_reason) : null,
    };
}

export async function fetchExpenseCategories(): Promise<ExpenseCategory[]> {
    const { data } = await apiClient.get("/expenses/categories");
    return unwrapList<ExpenseCategory>(data);
}

export async function createExpenseCategory(payload: {
    name: string;
    description?: string;
}): Promise<ExpenseCategory> {
    const { data } = await apiClient.post<ExpenseCategory>(
        "/expenses/categories",
        {
            name: payload.name.trim(),
            description: payload.description?.trim() || undefined,
            is_active: true,
        }
    );
    return data;
}

export async function fetchExpenses(
    includeVoided = true
): Promise<Expense[]> {
    const { data } = await apiClient.get("/expenses", {
        params: { include_voided: includeVoided, limit: 200 },
    });
    return unwrapList<Record<string, unknown>>(data).map(normalizeExpense);
}

export async function createExpense(
    payload: CreateExpensePayload
): Promise<Expense> {
    const { data } = await apiClient.post<Record<string, unknown>>(
        "/expenses",
        {
            ...payload,
            amount: Math.round(Number(payload.amount)),
        }
    );
    return normalizeExpense(data);
}

export async function voidExpense(
    expenseId: string,
    voidReason: string
): Promise<Expense> {
    const { data } = await apiClient.patch<Record<string, unknown>>(
        `/expenses/${expenseId}/void`,
        { void_reason: voidReason.trim() }
    );
    return normalizeExpense(data);
}

export async function fetchAllMonthlyPnL(): Promise<MonthlyPnLRow[]> {
    const { data } = await apiClient.get("/reports/monthly-pnl");
    return unwrapList<Record<string, unknown>>(data).map((r) => ({
        month_start: String(r.month_start ?? ""),
        order_count: Number(r.order_count ?? 0),
        gross_revenue: Number(r.gross_revenue ?? 0),
        total_refunds: Number(r.total_refunds ?? 0),
        net_revenue: Number(r.net_revenue ?? 0),
        net_cogs: Number(r.net_cogs ?? 0),
        gross_profit: Number(r.gross_profit ?? 0),
        operating_expenses: Number(r.operating_expenses ?? 0),
        net_profit: Number(r.net_profit ?? 0),
    }));
}

export async function fetchMonthlyPnL(
    year: number,
    month: number
): Promise<MonthlyPnLReport & { order_count?: number }> {
    const rows = await fetchAllMonthlyPnL();
    const targetPrefix = `${year}-${String(month).padStart(2, "0")}`;
    const match = rows.find((r) => r.month_start.startsWith(targetPrefix));

    const grossRevenue = match?.gross_revenue ?? 0;
    const totalRefunds = match?.total_refunds ?? 0;
    const netRevenue = match?.net_revenue ?? 0;
    const totalDiscounts = Math.max(0, grossRevenue - totalRefunds - netRevenue);

    return {
        year,
        month,
        order_count: match?.order_count ?? 0,
        gross_revenue: grossRevenue,
        total_discounts: totalDiscounts,
        total_refunds: totalRefunds,
        net_revenue: netRevenue,
        total_cogs: match?.net_cogs ?? 0,
        gross_profit: match?.gross_profit ?? 0,
        total_expenses: match?.operating_expenses ?? 0,
        net_profit: match?.net_profit ?? 0,
    };
}