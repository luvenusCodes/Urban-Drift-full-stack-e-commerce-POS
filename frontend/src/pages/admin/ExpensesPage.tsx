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
                        <h1 className="text-2xl font-bold text-white">
                            Operating Expenses
                        </h1>
                        <p className="mt-1 text-sm text-zinc-400">
                            Log store operating expenses and audit non-voided spend.
                        </p>
                    </div>
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-right">
                        <span className="block text-xs uppercase tracking-wider text-zinc-400">
                            Active Recorded Spend
                        </span>
                        <span className="text-lg font-extrabold text-amber-400">
                            {formatKES(activeTotal)}
                        </span>
                    </div>
                </div>

                {feedback && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        <span>{feedback}</span>
                    </div>
                )}

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                        <span>{error}</span>
                    </div>
                )}

                {/* Record Expense Form */}
                <form
                    onSubmit={handleRecordExpense}
                    className="mt-6 rounded-xl border border-zinc-800 bg-zinc-900/70 p-5"
                >
                    <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300">
                        Record New Expense
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                        <div>
                            <label className="block text-xs text-zinc-400">Category</label>
                            <select
                                value={category}
                                onChange={(e) => setCategory(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs capitalize text-white"
                            >
                                {EXPENSE_CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                        {cat.replace(/_/g, " ")}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="lg:col-span-2">
                            <label className="block text-xs text-zinc-400">Description</label>
                            <input
                                type="text"
                                required
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="e.g., Branded mailer bags & tissue paper"
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white"
                            />
                        </div>

                        <div>
                            <label className="block text-xs text-zinc-400">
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
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white"
                            />
                        </div>

                        <div>
                            <label className="block text-xs text-zinc-400">Date</label>
                            <input
                                type="date"
                                required
                                value={expenseDate}
                                onChange={(e) => setExpenseDate(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white"
                            />
                        </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <label className="text-xs text-zinc-400">
                                Receipt / M-Pesa Ref (optional):
                            </label>
                            <input
                                type="text"
                                value={receiptRef}
                                onChange={(e) => setReceiptRef(e.target.value)}
                                placeholder="e.g., SL89K2M1P0"
                                className="w-40 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs uppercase text-white"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-50"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            {submitting ? "Saving..." : "Record Expense"}
                        </button>
                    </div>
                </form>

                {/* Expenses Table */}
                <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/70">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-800 bg-zinc-900 text-xs uppercase text-zinc-400">
                            <tr>
                                <th className="px-4 py-3">Date</th>
                                <th className="px-4 py-3">Category</th>
                                <th className="px-4 py-3">Description</th>
                                <th className="px-4 py-3">Amount</th>
                                <th className="px-4 py-3 text-right">Status / Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800">
                            {loading ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-4 py-8 text-center text-zinc-400"
                                    >
                                        Loading expenses...
                                    </td>
                                </tr>
                            ) : expenses.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-4 py-8 text-center text-zinc-400"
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
                                                    ? "bg-zinc-950/50 text-zinc-500"
                                                    : "hover:bg-zinc-900"
                                            }
                                        >
                                            <td className="px-4 py-3 text-xs">
                                                {expense.expense_date || "—"}
                                            </td>
                                            <td className="px-4 py-3 text-xs capitalize">
                                                <span className="inline-flex items-center gap-1.5">
                                                    <Receipt className="h-3.5 w-3.5 text-zinc-500" />
                                                    {categoryLabel}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={isVoided ? "line-through" : "text-white"}
                                                >
                                                    {expense.description}
                                                </span>
                                                {expense.receipt_reference && (
                                                    <span className="ml-2 font-mono text-xs text-zinc-500">
                                                        [{expense.receipt_reference}]
                                                    </span>
                                                )}
                                                {isVoided && expense.void_reason && (
                                                    <p className="text-xs text-red-400/80">
                                                        Void reason: {expense.void_reason}
                                                    </p>
                                                )}
                                            </td>
                                            <td
                                                className={`px-4 py-3 font-semibold ${isVoided ? "line-through" : "text-white"
                                                    }`}
                                            >
                                                {formatKES(expense.amount)}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {isVoided ? (
                                                    <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-medium text-red-400">
                                                        Voided
                                                    </span>
                                                ) : canVoid ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setVoidTarget(expense);
                                                            setVoidReason("");
                                                        }}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:border-red-400 hover:text-red-300"
                                                    >
                                                        <Ban className="h-3 w-3" />
                                                        Void
                                                    </button>
                                                ) : (
                                                    <span className="text-xs text-emerald-400">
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
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
                        <form
                            onSubmit={handleConfirmVoid}
                            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-bold text-white">Void Expense</h2>
                            <p className="mt-1 text-xs text-zinc-400">
                                Voiding{" "}
                                <strong className="text-zinc-200">
                                    {voidTarget.description}
                                </strong>{" "}
                                ({formatKES(voidTarget.amount)}) removes it from Monthly P&L
                                calculations while keeping an audit trail.
                            </p>

                            <div className="mt-4">
                                <label className="block text-xs font-medium text-zinc-400">
                                    Void Reason (Required)
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={voidReason}
                                    onChange={(e) => setVoidReason(e.target.value)}
                                    placeholder="e.g., Duplicate entry or cancelled supplier invoice"
                                    className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-red-400 focus:outline-none"
                                />
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setVoidTarget(null)}
                                    className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={voiding || !voidReason.trim()}
                                    className="rounded-lg bg-red-500 px-4 py-2 text-xs font-semibold text-white hover:bg-red-400 disabled:opacity-50"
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