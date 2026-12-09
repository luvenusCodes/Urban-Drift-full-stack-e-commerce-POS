import { apiClient } from "./client";
import type { MonthlyPnLReport } from "../types/api";

export interface Expense {
    expense_id: string;
    category: string;
    description: string;
    amount: string | number;
    expense_date: string;
    receipt_reference?: string | null;
    status?: string;
    voided_at?: string | null;
    void_reason?: string | null;
    created_at?: string;
}

export interface CreateExpensePayload {
    category: string;
    description: string;
    amount: number;
    expense_date: string;
    receipt_reference?: string;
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
        category: String(
            raw.category ??
            raw.category_name ??
            raw.expense_category ??
            raw.category_id ??
            "miscellaneous"
        ),
        description: String(raw.description ?? raw.title ?? raw.notes ?? "—"),
        amount: Number(raw.amount ?? 0),
        expense_date: String(
            raw.expense_date ?? raw.incurred_at ?? raw.created_at ?? ""
        ).slice(0, 10),
        receipt_reference:
            raw.receipt_reference != null ? String(raw.receipt_reference) : null,
        status: raw.status != null ? String(raw.status) : undefined,
        voided_at: raw.voided_at != null ? String(raw.voided_at) : null,
        void_reason: raw.void_reason != null ? String(raw.void_reason) : null,
    };
}

export async function fetchExpenses(): Promise<Expense[]> {
    const { data } = await apiClient.get("/expenses");
    return unwrapList<Record<string, unknown>>(data).map(normalizeExpense);
}

export async function createExpense(
    payload: CreateExpensePayload
): Promise<Expense> {
    const { data } = await apiClient.post<Record<string, unknown>>(
        "/expenses",
        payload
    );
    return normalizeExpense(data);
}

export async function voidExpense(
    expenseId: string,
    reason: string
): Promise<Expense> {
    const { data } = await apiClient.patch<Record<string, unknown>>(
        `/expenses/${expenseId}/void`,
        { reason: reason.trim() }
    );
    return normalizeExpense(data);
}

export async function fetchMonthlyPnL(
    year: number,
    month: number
): Promise<MonthlyPnLReport> {
    const { data } = await apiClient.get<MonthlyPnLReport>("/reports/pnl", {
        params: { year, month },
    });
    return data;
}