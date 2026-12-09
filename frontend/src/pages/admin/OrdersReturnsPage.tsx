import { useEffect, useState, type FormEvent } from "react"
import { AlertCircle, CheckCircle2, RotateCcw } from "lucide-react";
import {
    fetchAllOrders,
    fetchAllReturns,
    processOrderReturn,
    updateOrderStatus,
    type OrderReturn,
} from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import type { Order } from "../../types/api";
import { AdminLayout } from "../../components/layout/AdminLayout";

const ORDER_STATUSES = [
    "all",
    "pending_payment",
    "paid",
    "processing",
    "shipped",
    "delivered",
    "cancelled",
];

export function OrdersReturnsPage() {
    const [activeTab, setActiveTab] = useState<"orders" | "returns">("orders");
    const [statusFilter, setStatusFilter] = useState<string>("all");

    const [orders, setOrders] = useState<Order[]>([]);
    const [returnsList, setReturnsList] = useState<OrderReturn[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    // Return processing modal state
    const [selectedReturn, setSelectedReturn] = useState<OrderReturn | null>(
        null
    );
    const [restockItems, setRestockItems] = useState<boolean>(true);
    const [refundAmount, setRefundAmount] = useState<string>("");
    const [decisionStatus, setDecisionStatus] = useState<"refunded" | "rejected">(
        "refunded"
    );
    const [processingReturn, setProcessingReturn] = useState(false);

    async function loadData() {
        setLoading(true);
        setError(null);
        try {
            const [orderData, returnData] = await Promise.all([
                fetchAllOrders(statusFilter),
                fetchAllReturns(),
            ]);
            setOrders(orderData);
            setReturnsList(returnData);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to load operations data."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [statusFilter]);

    async function handleStatusChange(orderId: string, nextStatus: string) {
        setError(null);
        setFeedback(null);
        try {
            const updated = await updateOrderStatus(orderId, nextStatus);
            setOrders((prev) =>
                prev.map((o) => (o.order_id === orderId ? updated : o))
            );
            setFeedback(`Order ${updated.order_number} updated to ${nextStatus}.`);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to update order status."
            );
        }
    }

    function openProcessModal(ret: OrderReturn) {
        setSelectedReturn(ret);
        setRestockItems(true);
        setDecisionStatus("refunded");
        setRefundAmount(ret.refund_amount ? String(ret.refund_amount) : "");
    }

    async function handleProcessReturn(e: FormEvent) {
        e.preventDefault();
        if (!selectedReturn) return;

        setProcessingReturn(true);
        setError(null);
        setFeedback(null);
        try {
            await processOrderReturn(selectedReturn.return_id, {
                status: decisionStatus,
                restock: decisionStatus === "refunded" ? restockItems : false,
                refund_amount:
                    decisionStatus === "refunded" && refundAmount
                        ? Number(refundAmount)
                        : undefined,
            });
            setFeedback(`Return ${selectedReturn.return_id.slice(0, 8)} processed.`);
            setSelectedReturn(null);
            await loadData();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to process return."
            );
        } finally {
            setProcessingReturn(false);
        }
    }

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-white">Orders & Returns</h1>
                        <p className="mt-1 text-sm text-zinc-400">
                            Manage order fulfillment stages, restocks, and customer refunds.
                        </p>
                    </div>

                    <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-xs font-semibold">
                        <button
                            type="button"
                            onClick={() => setActiveTab("orders")}
                            className={`rounded-md px-3.5 py-1.5 transition ${activeTab === "orders"
                                ? "bg-amber-400 text-zinc-950"
                                : "text-zinc-300 hover:text-white"
                                }`}
                        >
                            Orders ({orders.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab("returns")}
                            className={`rounded-md px-3.5 py-1.5 transition ${activeTab === "returns"
                                ? "bg-amber-400 text-zinc-950"
                                : "text-zinc-300 hover:text-white"
                                }`}
                        >
                            Returns ({returnsList.length})
                        </button>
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

                {activeTab === "orders" ? (
                    <div className="mt-6">
                        <div className="mb-4 flex flex-wrap gap-2">
                            {ORDER_STATUSES.map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setStatusFilter(st)}
                                    className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition ${statusFilter === st
                                        ? "bg-amber-400 text-zinc-950"
                                        : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"
                                        }`}
                                >
                                    {st.replace("_", " ")}
                                </button>
                            ))}
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/70">
                            <table className="w-full text-left text-sm">
                                <thead className="border-b border-zinc-800 bg-zinc-900 text-xs uppercase text-zinc-400">
                                    <tr>
                                        <th className="px-4 py-3">Order #</th>
                                        <th className="px-4 py-3">Date</th>
                                        <th className="px-4 py-3">Items</th>
                                        <th className="px-4 py-3">Total</th>
                                        <th className="px-4 py-3">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-zinc-800">
                                    {loading ? (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                                                Loading orders...
                                            </td>
                                        </tr>
                                    ) : orders.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                                                No orders match the current filter.
                                            </td>
                                        </tr>
                                    ) : (
                                        orders.map((order) => (
                                            <tr key={order.order_id} className="hover:bg-zinc-900">
                                                <td className="px-4 py-3 font-mono font-semibold text-amber-400">
                                                    {order.order_number}
                                                </td>
                                                <td className="px-4 py-3 text-xs text-zinc-400">
                                                    {new Date(order.created_at).toLocaleDateString("en-KE")}
                                                </td>
                                                <td className="px-4 py-3 text-xs text-zinc-300">
                                                    {order.items?.length ?? 0} line(s)
                                                </td>
                                                <td className="px-4 py-3 font-semibold text-white">
                                                    {formatKES(order.total_amount)}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <select
                                                        value={order.status}
                                                        onChange={(e) =>
                                                            handleStatusChange(order.order_id, e.target.value)
                                                        }
                                                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-zinc-200 focus:border-amber-400 focus:outline-none"
                                                    >
                                                        {ORDER_STATUSES.filter((s) => s !== "all").map(
                                                            (st) => (
                                                                <option key={st} value={st}>
                                                                    {st}
                                                                </option>
                                                            )
                                                        )}
                                                    </select>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/70">
                        <table className="w-full text-left text-sm">
                            <thead className="border-b border-zinc-800 bg-zinc-900 text-xs uppercase text-zinc-400">
                                <tr>
                                    <th className="px-4 py-3">Return ID</th>
                                    <th className="px-4 py-3">Order</th>
                                    <th className="px-4 py-3">Reason</th>
                                    <th className="px-4 py-3">Status</th>
                                    <th className="px-4 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-800">
                                {returnsList.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                                            No return requests recorded.
                                        </td>
                                    </tr>
                                ) : (
                                    returnsList.map((ret) => (
                                        <tr key={ret.return_id} className="hover:bg-zinc-900">
                                            <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                                                {ret.return_id.slice(0, 8)}…
                                            </td>
                                            <td className="px-4 py-3 font-mono text-xs text-amber-400">
                                                {ret.order_number || ret.order_id.slice(0, 8)}
                                            </td>
                                            <td className="px-4 py-3 text-xs text-zinc-300">
                                                {ret.reason}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2.5 py-0.5 text-xs uppercase text-zinc-200">
                                                    {ret.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {ret.status === "pending" || ret.status === "requested" ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => openProcessModal(ret)}
                                                        className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
                                                    >
                                                        <RotateCcw className="h-3.5 w-3.5" />
                                                        Process
                                                    </button>
                                                ) : (
                                                    <span className="text-xs text-zinc-500">
                                                        {ret.refund_amount
                                                            ? `Refunded ${formatKES(ret.refund_amount)}`
                                                            : "Completed"}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Process Return Modal */}
                {selectedReturn && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
                        <form
                            onSubmit={handleProcessReturn}
                            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-bold text-white">
                                Process Return Request
                            </h2>
                            <p className="mt-1 text-xs text-zinc-400">
                                Reason: {selectedReturn.reason}
                            </p>

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-medium text-zinc-400">
                                        Decision
                                    </label>
                                    <select
                                        value={decisionStatus}
                                        onChange={(e) =>
                                            setDecisionStatus(
                                                e.target.value as "refunded" | "rejected"
                                            )
                                        }
                                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
                                    >
                                        <option value="refunded">Approve & Issue Refund</option>
                                        <option value="rejected">Reject Return</option>
                                    </select>
                                </div>

                                {decisionStatus === "refunded" && (
                                    <>
                                        <div>
                                            <label className="block text-xs font-medium text-zinc-400">
                                                Refund Amount (KES)
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                step="0.01"
                                                required
                                                value={refundAmount}
                                                onChange={(e) => setRefundAmount(e.target.value)}
                                                placeholder="e.g., 2880"
                                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
                                            />
                                        </div>

                                        <label className="flex items-center gap-2.5 text-sm text-zinc-200">
                                            <input
                                                type="checkbox"
                                                checked={restockItems}
                                                onChange={(e) => setRestockItems(e.target.checked)}
                                                className="h-4 w-4 rounded border-zinc-700 accent-amber-400"
                                            />
                                            <span>Restock returned units back into inventory</span>
                                        </label>
                                    </>
                                )}
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setSelectedReturn(null)}
                                    className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={processingReturn}
                                    className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-50"
                                >
                                    {processingReturn ? "Saving..." : "Confirm Decision"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </AdminLayout>
    );
}