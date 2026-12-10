import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, RotateCcw, Trash2 } from "lucide-react";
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
import { ConfirmDialog } from "../../components/common/ConfirmDialog";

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

    const [orderToCancel, setOrderToCancel] = useState<Order | null>(null);
    const [cancellingOrder, setCancellingOrder] = useState(false);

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

    async function executeStatusChange(orderId: string, nextStatus: string) {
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

    function handleStatusSelect(order: Order, nextStatus: string) {
        if (nextStatus === "cancelled" && order.status !== "cancelled") {
            setOrderToCancel(order);
            return;
        }
        void executeStatusChange(order.order_id, nextStatus);
    }

    async function confirmCancelOrder() {
        if (!orderToCancel) return;
        setCancellingOrder(true);
        try {
            await executeStatusChange(orderToCancel.order_id, "cancelled");
            setOrderToCancel(null);
        } finally {
            setCancellingOrder(false);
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
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            Orders &amp; Returns
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Manage order fulfillment stages, restocks, and customer refunds.
                        </p>
                    </div>

                    <div className="flex rounded-2xl border border-zinc-200/80 bg-white p-1 text-xs font-semibold shadow-2xs">
                        <button
                            type="button"
                            onClick={() => setActiveTab("orders")}
                            className={`rounded-xl px-4 py-1.5 transition ${activeTab === "orders"
                                    ? "bg-[#3B5BFD] text-white"
                                    : "text-zinc-600 hover:text-zinc-950"
                                }`}
                        >
                            Orders ({orders.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab("returns")}
                            className={`rounded-xl px-4 py-1.5 transition ${activeTab === "returns"
                                    ? "bg-[#3B5BFD] text-white"
                                    : "text-zinc-600 hover:text-zinc-950"
                                }`}
                        >
                            Returns ({returnsList.length})
                        </button>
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

                {activeTab === "orders" ? (
                    <div className="mt-6">
                        <div className="mb-4 flex flex-wrap gap-2">
                            {ORDER_STATUSES.map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setStatusFilter(st)}
                                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize transition ${statusFilter === st
                                            ? "bg-[#3B5BFD] text-white"
                                            : "border border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300"
                                        }`}
                                >
                                    {st.replace("_", " ")}
                                </button>
                            ))}
                        </div>

                        <div className="overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                            <table className="w-full text-left text-sm">
                                <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                    <tr>
                                        <th className="px-5 py-3.5">Order #</th>
                                        <th className="px-5 py-3.5">Date</th>
                                        <th className="px-5 py-3.5">Items</th>
                                        <th className="px-5 py-3.5">Total</th>
                                        <th className="px-5 py-3.5">Status</th>
                                        <th className="px-5 py-3.5 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-zinc-100">
                                    {loading ? (
                                        <tr>
                                            <td
                                                colSpan={6}
                                                className="px-5 py-8 text-center text-zinc-400"
                                            >
                                                Loading orders...
                                            </td>
                                        </tr>
                                    ) : orders.length === 0 ? (
                                        <tr>
                                            <td
                                                colSpan={6}
                                                className="px-5 py-8 text-center text-zinc-400"
                                            >
                                                No orders match the current filter.
                                            </td>
                                        </tr>
                                    ) : (
                                        orders.map((order) => (
                                            <tr
                                                key={order.order_id}
                                                className="hover:bg-[#F4F5F9]/60"
                                            >
                                                <td className="px-5 py-3.5 font-mono font-bold text-[#3B5BFD]">
                                                    {order.order_number}
                                                </td>
                                                <td className="px-5 py-3.5 text-xs text-zinc-500">
                                                    {new Date(order.created_at).toLocaleDateString(
                                                        "en-KE"
                                                    )}
                                                </td>
                                                <td className="px-5 py-3.5 text-xs text-zinc-600">
                                                    {order.items?.length ?? 0} line(s)
                                                </td>
                                                <td className="px-5 py-3.5 font-bold text-zinc-950">
                                                    {formatKES(order.total_amount)}
                                                </td>
                                                <td className="px-5 py-3.5">
                                                    <select
                                                        value={order.status}
                                                        onChange={(e) =>
                                                            handleStatusSelect(order, e.target.value)
                                                        }
                                                        className="rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 text-xs font-semibold text-zinc-800 focus:border-[#3B5BFD] focus:outline-none"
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
                                                <td className="px-5 py-3.5 text-right">
                                                    {order.status !== "cancelled" &&
                                                        order.status !== "delivered" && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setOrderToCancel(order)}
                                                                title="Cancel / Drop Order"
                                                                className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                                Cancel
                                                            </button>
                                                        )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                        <table className="w-full text-left text-sm">
                            <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                <tr>
                                    <th className="px-5 py-3.5">Return ID</th>
                                    <th className="px-5 py-3.5">Order</th>
                                    <th className="px-5 py-3.5">Reason</th>
                                    <th className="px-5 py-3.5">Status</th>
                                    <th className="px-5 py-3.5 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-100">
                                {returnsList.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan={5}
                                            className="px-5 py-8 text-center text-zinc-400"
                                        >
                                            No return requests recorded.
                                        </td>
                                    </tr>
                                ) : (
                                    returnsList.map((ret) => (
                                        <tr
                                            key={ret.return_id}
                                            className="hover:bg-[#F4F5F9]/60"
                                        >
                                            <td className="px-5 py-3.5 font-mono text-xs text-zinc-500">
                                                {ret.return_id.slice(0, 8)}…
                                            </td>
                                            <td className="px-5 py-3.5 font-mono text-xs font-bold text-[#3B5BFD]">
                                                {ret.order_number || ret.order_id.slice(0, 8)}
                                            </td>
                                            <td className="px-5 py-3.5 text-xs text-zinc-700">
                                                {ret.reason}
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <span className="rounded-full bg-[#F4F5F9] px-2.5 py-1 text-[11px] font-bold uppercase text-zinc-700">
                                                    {ret.status}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3.5 text-right">
                                                {ret.status === "pending" ||
                                                    ret.status === "requested" ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => openProcessModal(ret)}
                                                        className="inline-flex items-center gap-1 rounded-xl bg-[#3B5BFD] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                                                    >
                                                        <RotateCcw className="h-3.5 w-3.5" />
                                                        Process
                                                    </button>
                                                ) : (
                                                    <span className="text-xs text-zinc-400">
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

                <ConfirmDialog
                    open={Boolean(orderToCancel)}
                    danger
                    busy={cancellingOrder}
                    title={`Cancel Order ${orderToCancel?.order_number ?? ""}?`}
                    message="This will mark the order as cancelled and release any reserved stock back to available inventory. This action cannot be undone."
                    confirmLabel="Yes, Cancel Order"
                    onCancel={() => setOrderToCancel(null)}
                    onConfirm={confirmCancelOrder}
                />

                {selectedReturn && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleProcessReturn}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                Process Return Request
                            </h2>
                            <p className="mt-1 text-xs text-zinc-500">
                                Reason: {selectedReturn.reason}
                            </p>

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Decision
                                    </label>
                                    <select
                                        value={decisionStatus}
                                        onChange={(e) =>
                                            setDecisionStatus(
                                                e.target.value as "refunded" | "rejected"
                                            )
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    >
                                        <option value="refunded">Approve &amp; Issue Refund</option>
                                        <option value="rejected">Reject Return</option>
                                    </select>
                                </div>

                                {decisionStatus === "refunded" && (
                                    <>
                                        <div>
                                            <label className="block text-xs font-semibold text-zinc-700">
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
                                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                            />
                                        </div>

                                        <label className="flex items-center gap-2.5 text-sm text-zinc-700">
                                            <input
                                                type="checkbox"
                                                checked={restockItems}
                                                onChange={(e) => setRestockItems(e.target.checked)}
                                                className="h-4 w-4 rounded border-zinc-300 accent-[#3B5BFD]"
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
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={processingReturn}
                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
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