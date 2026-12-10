import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
    AlertCircle,
    CheckCircle2,
    Package,
    RotateCcw,
    Trash2,
    X,
} from "lucide-react";
import {
    fetchMyOrders,
    submitOrderReturn,
    type ReturnItemPayload,
} from "../../api/orders";
import { updateOrderStatus } from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import type { Order } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";

const STATUS_BADGES: Record<string, string> = {
    pending_payment: "border-amber-200 bg-amber-50 text-amber-800",
    paid: "border-emerald-200 bg-emerald-50 text-emerald-800",
    processing: "border-blue-200 bg-blue-50 text-blue-800",
    shipped: "border-indigo-200 bg-indigo-50 text-indigo-800",
    delivered: "border-emerald-200 bg-emerald-50 text-emerald-800",
    cancelled: "border-red-200 bg-red-50 text-red-700",
    refunded: "border-zinc-200 bg-zinc-100 text-zinc-700",
};

const RETURN_ELIGIBLE_STATUSES = new Set(["paid", "delivered"]);

export function MyOrdersPage() {
    const location = useLocation();
    const justOrderedNumber = (
        location.state as { justOrderedNumber?: string } | null
    )?.justOrderedNumber;

    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    const [orderToCancel, setOrderToCancel] = useState<Order | null>(null);
    const [cancellingOrder, setCancellingOrder] = useState(false);

    const [returnOrder, setReturnOrder] = useState<Order | null>(null);
    const [returnReason, setReturnReason] = useState("");
    const [returnQuantities, setReturnQuantities] = useState<
        Record<string, number>
    >({});
    const [submittingReturn, setSubmittingReturn] = useState(false);
    const [returnError, setReturnError] = useState<string | null>(null);

    async function loadOrders() {
        setLoading(true);
        setError(null);
        try {
            const list = await fetchMyOrders();
            setOrders(list);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Unable to load your orders."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadOrders();
    }, []);

    async function handleConfirmCancelOrder() {
        if (!orderToCancel) return;
        setCancellingOrder(true);
        setError(null);
        setFeedback(null);
        try {
            await updateOrderStatus(orderToCancel.order_id, "cancelled");
            setFeedback(`Order ${orderToCancel.order_number} has been cancelled.`);
            setOrderToCancel(null);
            await loadOrders();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Unable to cancel order."
            );
        } finally {
            setCancellingOrder(false);
        }
    }

    function openReturnModal(order: Order) {
        setReturnOrder(order);
        setReturnReason("");
        setReturnError(null);
        const initial: Record<string, number> = {};
        for (const item of order.items ?? []) {
            initial[item.order_item_id] = item.quantity;
        }
        setReturnQuantities(initial);
    }

    async function handleSubmitReturn(e: FormEvent) {
        e.preventDefault();
        if (!returnOrder) return;

        const itemsToReturn: ReturnItemPayload[] = (returnOrder.items ?? [])
            .map((item) => ({
                order_item_id: item.order_item_id,
                quantity_returned: Number(
                    returnQuantities[item.order_item_id] ?? 0
                ),
                item_condition: "like_new" as const,
            }))
            .filter((entry) => entry.quantity_returned > 0);

        if (itemsToReturn.length === 0) {
            setReturnError("Select at least one item quantity to return.");
            return;
        }
        if (returnReason.trim().length < 3) {
            setReturnError("Please provide a brief reason for your return.");
            return;
        }

        setSubmittingReturn(true);
        setReturnError(null);
        try {
            await submitOrderReturn(returnOrder.order_id, {
                reason: returnReason.trim(),
                items: itemsToReturn,
            });
            setFeedback(
                `Return request submitted for order ${returnOrder.order_number}. Our team will review it shortly.`
            );
            setReturnOrder(null);
            await loadOrders();
        } catch (err) {
            setReturnError(
                err instanceof Error
                    ? err.message
                    : "Unable to submit return request."
            );
        } finally {
            setSubmittingReturn(false);
        }
    }

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            My Orders
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Track your Urban Drift deliveries, payment status, and 7-day
                            returns.
                        </p>
                    </div>
                    <Link
                        to="/"
                        className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-zinc-800"
                    >
                        Shop More Drops
                    </Link>
                </div>

                {justOrderedNumber && (
                    <div className="mt-5 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        <span>
                            Order{" "}
                            <strong className="font-mono">{justOrderedNumber}</strong>{" "}
                            placed! Complete the M-Pesa prompt on your phone if prompted.
                        </span>
                    </div>
                )}

                {feedback && (
                    <div className="mt-5 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        <span>{feedback}</span>
                    </div>
                )}

                {error && (
                    <div className="mt-5 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                {loading ? (
                    <div className="mt-6 space-y-4">
                        {[1, 2, 3].map((n) => (
                            <div
                                key={n}
                                className="h-32 animate-pulse rounded-2xl bg-[#F6F5F2]"
                            />
                        ))}
                    </div>
                ) : orders.length === 0 ? (
                    <div className="mt-8 rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-12 text-center">
                        <Package className="mx-auto h-10 w-10 text-zinc-400" />
                        <p className="mt-3 text-base font-bold text-zinc-900">
                            No orders yet
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">
                            When you place an order, it will appear right here.
                        </p>
                    </div>
                ) : (
                    <div className="mt-6 space-y-4">
                        {orders.map((order) => {
                            const badgeStyle =
                                STATUS_BADGES[order.status] ??
                                "border-zinc-200 bg-zinc-100 text-zinc-700";
                            const canRequestReturn =
                                RETURN_ELIGIBLE_STATUSES.has(order.status) &&
                                (order.items?.length ?? 0) > 0;
                            const canCancel = order.status === "pending_payment";

                            return (
                                <div
                                    key={order.order_id}
                                    className="rounded-2xl border border-zinc-200 bg-white p-6"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
                                        <div>
                                            <span className="font-mono text-sm font-bold text-zinc-950">
                                                {order.order_number}
                                            </span>
                                            <p className="text-xs text-zinc-500">
                                                Placed on{" "}
                                                {new Date(order.created_at).toLocaleDateString(
                                                    "en-KE",
                                                    {
                                                        year: "numeric",
                                                        month: "short",
                                                        day: "numeric",
                                                    }
                                                )}
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-3">
                                            <span
                                                className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wider ${badgeStyle}`}
                                            >
                                                {order.status.replace("_", " ")}
                                            </span>
                                            <span className="text-base font-extrabold text-zinc-950">
                                                {formatKES(order.total_amount)}
                                            </span>
                                        </div>
                                    </div>

                                    {order.items && order.items.length > 0 && (
                                        <ul className="mt-3 divide-y divide-zinc-100 text-sm">
                                            {order.items.map((item) => (
                                                <li
                                                    key={item.order_item_id}
                                                    className="flex justify-between py-2 text-zinc-700"
                                                >
                                                    <span>
                                                        {item.product_name}{" "}
                                                        <span className="text-xs text-zinc-500">
                                                            ({item.sku}) × {item.quantity}
                                                        </span>
                                                    </span>
                                                    <span className="font-semibold text-zinc-900">
                                                        {formatKES(item.line_total)}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}

                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                                        {order.shipping_address ? (
                                            <p className="text-xs text-zinc-500">
                                                Delivery: {order.shipping_address}
                                            </p>
                                        ) : (
                                            <span />
                                        )}

                                        <div className="flex items-center gap-2">
                                            {canCancel && (
                                                <button
                                                    type="button"
                                                    onClick={() => setOrderToCancel(order)}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                    Cancel Order
                                                </button>
                                            )}

                                            {canRequestReturn && (
                                                <button
                                                    type="button"
                                                    onClick={() => openReturnModal(order)}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3.5 py-1.5 text-xs font-semibold text-zinc-800 transition hover:border-zinc-950 hover:bg-white"
                                                >
                                                    <RotateCcw className="h-3.5 w-3.5" />
                                                    Request Return
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                <ConfirmDialog
                    open={Boolean(orderToCancel)}
                    danger
                    busy={cancellingOrder}
                    title={`Cancel Order ${orderToCancel?.order_number ?? ""}?`}
                    message="Are you sure you want to cancel this order? Reserved items will be released and the order cannot be reopened."
                    confirmLabel="Yes, Cancel Order"
                    onCancel={() => setOrderToCancel(null)}
                    onConfirm={handleConfirmCancelOrder}
                />

                {returnOrder && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleSubmitReturn}
                            className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <div className="flex items-start justify-between">
                                <div>
                                    <h2 className="text-lg font-extrabold text-zinc-950">
                                        Request Return — {returnOrder.order_number}
                                    </h2>
                                    <p className="mt-1 text-xs text-zinc-500">
                                        Select the items and quantities you would like to
                                        return.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setReturnOrder(null)}
                                    className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            {returnError && (
                                <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                                    <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                                    <span>{returnError}</span>
                                </div>
                            )}

                            <div className="mt-4 space-y-2.5">
                                {(returnOrder.items ?? []).map((item) => (
                                    <div
                                        key={item.order_item_id}
                                        className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2.5 text-xs"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-bold text-zinc-950">
                                                {item.product_name}
                                            </p>
                                            <p className="text-zinc-500">
                                                SKU: {item.sku} • Ordered: {item.quantity}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <label className="text-zinc-500">Return Qty:</label>
                                            <input
                                                type="number"
                                                min={0}
                                                max={item.quantity}
                                                value={
                                                    returnQuantities[item.order_item_id] ?? 0
                                                }
                                                onChange={(e) =>
                                                    setReturnQuantities((prev) => ({
                                                        ...prev,
                                                        [item.order_item_id]: Math.min(
                                                            item.quantity,
                                                            Math.max(0, Number(e.target.value))
                                                        ),
                                                    }))
                                                }
                                                className="w-16 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-center font-bold text-zinc-950"
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="mt-4">
                                <label className="block text-xs font-semibold text-zinc-700">
                                    Reason for Return
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    value={returnReason}
                                    onChange={(e) => setReturnReason(e.target.value)}
                                    placeholder="e.g., Size runs small, would like to exchange or refund"
                                    className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-[#F6F5F2] px-3 py-2 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setReturnOrder(null)}
                                    className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submittingReturn}
                                    className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-zinc-800 disabled:opacity-50"
                                >
                                    {submittingReturn
                                        ? "Submitting..."
                                        : "Submit Return Request"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </main>
        </div>
    );
}