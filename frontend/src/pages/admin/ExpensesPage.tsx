import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Ban, CheckCircle2, Plus, Receipt } from "lucide-react";
import {
    createExpense,
    fetchExpenses,
    voidExpense,
    type Expense,
} from "../../api/finance";
import { formatKES } from "../../api/catalogue";
import { useAuth } from "../../context/AuthContext";
import { AdminLayout } from "../../components/layout/AdminLayout";

const EXPENSE_CATEGORIES = [
    "packaging",
    "delivery_logistics",
    "marketing_ads",
    "utilities_internet",
    "rent_storage",
    "software_tools",
    "miscellaneous",
];

export function ExpensesPage() {
    const { hasPermission } = useAuth();
    const canVoid = hasPermission("expense:void");

    const [expenses, setExpenses] = useState<Expense[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    // Create form state
    const [category, setCategory] = useState("packaging");
    const [description, setDescription] = useState("");
    const [amount, setAmount] = useState("");
    const [expenseDate, setExpenseDate] = useState(() =>
        new Date().toISOString().slice(0, 10)
    );
    const [receiptRef, setReceiptRef] = useState("");
    const [submitting, setSubmitting] = useState(false);

    // Void modal state
    const [voidTarget, setVoidTarget] = useState<Expense | null>(null);
    const [voidReason, setVoidReason] = useState("");
    const [voiding, setVoiding] = useState(false);

    async function loadExpenses() {
        setLoading(true);
        setError(null);
        try {
            const list = await fetchExpenses();
            setExpenses(list);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to load expenses."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadExpenses();
    }, []);

    const activeTotal = useMemo(
        () =>
            expenses
                .filter((e) => !e.voided_at && e.status !== "voided")
                .reduce((sum, e) => sum + Number(e.amount ?? 0), 0),
        [expenses]
    );

    async function handleRecordExpense(e: FormEvent) {
        e.preventDefault();
        if (!description.trim() || !amount) return;

        setSubmitting(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createExpense({
                category,
                description: description.trim(),
                amount: Number(amount),
                expense_date: expenseDate,
                receipt_reference: receiptRef.trim() || undefined,
            });
            setExpenses((prev) => [created, ...prev]);
            setDescription("");
            setAmount("");
            setReceiptRef("");
            setFeedback(`Recorded expense of ${formatKES(created.amount)}.`);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to record expense."
            );
        } finally {
            setSubmitting(false);
        }
    }

    async function handleConfirmVoid(e: FormEvent) {
        e.preventDefault();
        if (!voidTarget || !voidReason.trim()) return;

        setVoiding(true);
        setError(null);
        setFeedback(null);
        try {
            const updated = await voidExpense(voidTarget.expense_id, voidReason);
            setExpenses((prev) =>
                prev.map((item) =>
                    item.expense_id === voidTarget.expense_id ? updated : item
                )
            );
            setFeedback("Expense voided and excluded from P&L totals.");
            setVoidTarget(null);
            setVoidReason("");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to void expense.");
        } finally {
            setVoiding(false);
        }
    }

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            Operating Expenses
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Log store operating expenses and audit non-voided spend.
                        </p>
                    </div>
                    <div className="rounded-2xl border border-zinc-200/70 bg-white px-5 py-3 text-right shadow-2xs">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                            Active Recorded Spend
                        </span>
                        <span className="text-lg font-extrabold text-[#3B5BFD]">
                            {formatKES(activeTotal)}
                        </span>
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

                {/* Record Expense Form */}
                <form
                    onSubmit={handleRecordExpense}
                    className="mt-6 rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs"
                >
                    <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                        Record New Expense
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Category
                            </label>
                            <select
                                value={category}
                                onChange={(e) => setCategory(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-2 text-xs capitalize text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            >
                                {EXPENSE_CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                        {cat.replace(/_/g, " ")}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="lg:col-span-2">
                            <label className="block text-xs font-medium text-zinc-600">
                                Description
                            </label>
                            <input
                                type="text"
                                required
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="e.g., Branded mailer bags & tissue paper"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Amount (KES)
                            </label>
                            <input
                                type="number"
                                min={1}
                                step="0.01"
                                required
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                placeholder="2500"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Date
                            </label>
                            <input
                                type="date"
                                required
                                value={expenseDate}
                                onChange={(e) => setExpenseDate(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <label className="text-xs font-medium text-zinc-500">
                                Receipt / M-Pesa Ref (optional):
                            </label>
                            <input
                                type="text"
                                value={receiptRef}
                                onChange={(e) => setReceiptRef(e.target.value)}
                                placeholder="e.g., SL89K2M1P0"
                                className="w-40 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-1.5 text-xs uppercase text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            {submitting ? "Saving..." : "Record Expense"}
                        </button>
                    </div>
                </form>

                {/* Expenses Table */}
                <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                            <tr>
                                <th className="px-5 py-3.5">Date</th>
                                <th className="px-5 py-3.5">Category</th>
                                <th className="px-5 py-3.5">Description</th>
                                <th className="px-5 py-3.5">Amount</th>
                                <th className="px-5 py-3.5 text-right">Status / Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                            {loading ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        Loading expenses...
                                    </td>
                                </tr>
                            ) : expenses.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        No operating expenses recorded yet.
                                    </td>
                                </tr>
                            ) : (
                                expenses.map((expense) => {
                                    const isVoided =
                                        Boolean(expense.voided_at) || expense.status === "voided";
                                    const categoryLabel = (
                                        expense.category ?? "miscellaneous"
                                    ).replace(/_/g, " ");

                                    return (
                                        <tr
                                            key={expense.expense_id}
                                            className={
                                                isVoided
                                                    ? "bg-zinc-50/70 text-zinc-400"
                                                    : "hover:bg-[#F4F5F9]/60"
                                            }
                                        >
                                            <td className="px-5 py-3.5 text-xs text-zinc-500">
                                                {expense.expense_date || "—"}
                                            </td>
                                            <td className="px-5 py-3.5 text-xs capitalize text-zinc-700">
                                                <span className="inline-flex items-center gap-1.5">
                                                    <Receipt className="h-3.5 w-3.5 text-zinc-400" />
                                                    {categoryLabel}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <span
                                                    className={
                                                        isVoided
                                                            ? "line-through text-zinc-400"
                                                            : "font-medium text-zinc-900"
                                                    }
                                                >
                                                    {expense.description}
                                                </span>
                                                {expense.receipt_reference && (
                                                    <span className="ml-2 font-mono text-xs text-zinc-400">
                                                        [{expense.receipt_reference}]
                                                    </span>
                                                )}
                                                {isVoided && expense.void_reason && (
                                                    <p className="text-xs text-rose-600">
                                                        Void reason: {expense.void_reason}
                                                    </p>
                                                )}
                                            </td>
                                            <td
                                                className={`px-5 py-3.5 font-bold ${isVoided
                                                        ? "line-through text-zinc-400"
                                                        : "text-zinc-950"
                                                    }`}
                                            >
                                                {formatKES(expense.amount)}
                                            </td>
                                            <td className="px-5 py-3.5 text-right">
                                                {isVoided ? (
                                                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                                                        Voided
                                                    </span>
                                                ) : canVoid ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setVoidTarget(expense);
                                                            setVoidReason("");
                                                        }}
                                                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                                                    >
                                                        <Ban className="h-3 w-3" />
                                                        Void
                                                    </button>
                                                ) : (
                                                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                                                        Active
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Void Confirmation Modal */}
                {voidTarget && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleConfirmVoid}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                Void Expense
                            </h2>
                            <p className="mt-1 text-xs text-zinc-600">
                                Voiding{" "}
                                <strong className="text-zinc-900">
                                    {voidTarget.description}
                                </strong>{" "}
                                ({formatKES(voidTarget.amount)}) removes it from Monthly P&L
                                calculations while keeping an audit trail.
                            </p>

                            <div className="mt-4">
                                <label className="block text-xs font-semibold text-zinc-700">
                                    Void Reason (Required)
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={voidReason}
                                    onChange={(e) => setVoidReason(e.target.value)}
                                    placeholder="e.g., Duplicate entry or cancelled supplier invoice"
                                    className="mt-1.5 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900 focus:border-rose-500 focus:bg-white focus:outline-none"
                                />
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setVoidTarget(null)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={voiding || !voidReason.trim()}
                                    className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                                >
                                    {voiding ? "Voiding..." : "Confirm Void"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </AdminLayout>
    );
}