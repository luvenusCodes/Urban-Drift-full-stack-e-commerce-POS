import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Minus, Plus } from "lucide-react";
import {
    adjustInventoryStock,
    fetchInventoryBatches,
    type InventoryBatch,
} from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import { AdminLayout } from "../../components/layout/AdminLayout";

export function InventoryPage() {
    const [batches, setBatches] = useState<InventoryBatch[]>([]);
    const [loading, setLoading] = useState(true);
    const [busyBatchId, setBusyBatchId] = useState<string | null>(null);
    const [reasonNote, setReasonNote] = useState("Manual warehouse stock audit");
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    async function loadBatches() {
        setLoading(true);
        setError(null);
        try {
            const list = await fetchInventoryBatches();
            setBatches(list);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to load inventory batches."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadBatches();
    }, []);

    async function handleDelta(batch: InventoryBatch, delta: number) {
        if (delta < 0 && batch.remaining_quantity <= 0) return;

        setBusyBatchId(batch.batch_id);
        setError(null);
        setFeedback(null);
        try {
            await adjustInventoryStock({
                variant_id: batch.variant_id,
                batch_id: batch.batch_id,
                quantity_delta: delta,
                reason: reasonNote.trim() || "Stock count adjustment",
            });
            setBatches((prev) =>
                prev.map((b) =>
                    b.batch_id === batch.batch_id
                        ? { ...b, remaining_quantity: b.remaining_quantity + delta }
                        : b
                )
            );
            setFeedback(
                `Adjusted ${batch.sku || batch.batch_id.slice(0, 8)} by ${delta > 0 ? `+${delta}` : delta
                }.`
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Stock adjustment failed."
            );
        } finally {
            setBusyBatchId(null);
        }
    }

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-white">
                            Inventory & Stock Batches
                        </h1>
                        <p className="mt-1 text-sm text-zinc-400">
                            Monitor batch-level remaining stock, unit COGS, and atomic adjustments.
                        </p>
                    </div>

                    <div className="w-full max-w-xs">
                        <label className="block text-xs font-medium text-zinc-400">
                            Audit Reason (Logged on +1 / −1)
                        </label>
                        <input
                            type="text"
                            value={reasonNote}
                            onChange={(e) => setReasonNote(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                        />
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

                <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/70">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-800 bg-zinc-900 text-xs uppercase text-zinc-400">
                            <tr>
                                <th className="px-4 py-3">Product / SKU</th>
                                <th className="px-4 py-3">Batch</th>
                                <th className="px-4 py-3">Unit Cost</th>
                                <th className="px-4 py-3">Remaining / Initial</th>
                                <th className="px-4 py-3 text-right">Atomic Adjust</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800">
                            {loading ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                                        Loading inventory batches...
                                    </td>
                                </tr>
                            ) : batches.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                                        No inventory batches found.
                                    </td>
                                </tr>
                            ) : (
                                batches.map((batch) => {
                                    const isBusy = busyBatchId === batch.batch_id;
                                    return (
                                        <tr key={batch.batch_id} className="hover:bg-zinc-900">
                                            <td className="px-4 py-3">
                                                <div className="font-semibold text-white">
                                                    {batch.product_name || "Variant"}
                                                </div>
                                                <div className="text-xs text-zinc-400">
                                                    {batch.sku || batch.variant_id.slice(0, 8)}
                                                    {batch.size || batch.color
                                                        ? ` • ${[batch.size, batch.color]
                                                            .filter(Boolean)
                                                            .join(" / ")}`
                                                        : ""}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                                                {batch.batch_code || batch.batch_id.slice(0, 8)}
                                            </td>
                                            <td className="px-4 py-3 text-zinc-300">
                                                {formatKES(batch.unit_cost)}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={`font-bold ${batch.remaining_quantity > 5
                                                        ? "text-emerald-400"
                                                        : batch.remaining_quantity > 0
                                                            ? "text-amber-400"
                                                            : "text-red-400"
                                                        }`}
                                                >
                                                    {batch.remaining_quantity}
                                                </span>
                                                <span className="text-zinc-500">
                                                    {" "}
                                                    / {batch.initial_quantity}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <div className="inline-flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        disabled={isBusy || batch.remaining_quantity <= 0}
                                                        onClick={() => handleDelta(batch, -1)}
                                                        title="Decrement stock by 1"
                                                        className="rounded-lg border border-zinc-700 bg-zinc-950 p-1.5 text-zinc-300 hover:border-red-400 hover:text-red-300 disabled:opacity-40"
                                                    >
                                                        <Minus className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleDelta(batch, 1)}
                                                        title="Increment stock by 1"
                                                        className="rounded-lg border border-zinc-700 bg-zinc-950 p-1.5 text-zinc-300 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                                                    >
                                                        <Plus className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </AdminLayout>
    );
}