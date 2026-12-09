import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Package, RotateCcw, AlertCircle, CheckCircle2 } from "lucide-react";
import { fetchMyOrders, submitOrderReturn } from "../../api/orders";
import { formatKES } from "../../api/catalogue";
import type { Order } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

const RETURNABLE_STATUSES = new Set(["paid", "delivered", "completed"]);

export function MyOrdersPage() {
    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Return request model state
    const [returnTarget, setReturnTarget] = useState<Order | null>(null);
    const [returnReason, setReturnReason] = useState("");
    const [returnQuantities, setReturnQuantities] = useState<
        Record<string, number>
    >({});
    const [returnSubmitting, setReturnSubmitting] = useState(false);
    const [returnFeedback, setReturnFeedback] = useState<string | null>(null);

    async function loadOrders() {
        setLoading(true);
        setError(null);
        try {
            const list = await fetchMyOrders();
            setOrders(list);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load orders.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadOrders();
    }, []);

    function openReturnModal(order: Order) {
        setReturnTarget(order);
        setReturnReason("");
        setReturnFeedback(null);
        const initialQty: Record<string, number> = {};
        for (const item of order.items) {
            initialQty[item.order_item_id] = item.quantity;
        }
        setReturnQuantities(initialQty);
    }

    async function handleSubmitReturn(e: FormEvent) {
        e.preventDefault();
        if (!returnTarget) return;

        const selectedItems = returnTarget.items
            .filter((item) => (returnQuantities[item.order_item_id] ?? 0) > 0)
            .map((item) => ({
                order_item_id: item.order_item_id,
                quantity_returned: returnQuantities[item.order_item_id],
                item_condition: "unopened" as const,
            }));

        if (selectedItems.length === 0) return;

        setReturnSubmitting(true);
        setError(null);
        try {
            await submitOrderReturn(returnTarget.order_id, {
                reason: returnReason.trim() || "Customer requested return",
                items: selectedItems,
            });
            setReturnFeedback(
                `Return request submitted for ${returnTarget.order_number}.`
            );
            setReturnTarget(null);
            await loadOrders();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to submit return request."
            );
        } finally {
            setReturnSubmitting(false);
        }
    }

    return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100">
            <StorefrontNavbar />

            <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-bold text-white">My Orders</h1>
                        <p className="mt-1 text-sm text-zinc-400">
                            Track payment confirmations, deliveries, and return requests.
                        </p>
                    </div>
                    <Link
                        to="/"
                        className="rounded-lg border border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900"
                    >
                        Continue Shopping
                    </Link>
                </div>

                {returnFeedback && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        <span>{returnFeedback}</span>
                    </div>
                )}

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                        <span>{error}</span>
                    </div>
                )}

                {loading ? (
                    <div className="mt-6 space-y-4">
                        {[1, 2, 3].map((n) => (
                            <div
                                key={n}
                                className="h-36 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60"
                            />
                        ))}
                    </div>
                ) : orders.length === 0 ? (
                    <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/40 py-16 text-center">
                        <Package className="h-10 w-10 text-zinc-600" />
                        <h2 className="mt-3 text-base font-semibold text-zinc-200">
                            No orders yet
                        </h2>
                        <p className="mt-1 text-sm text-zinc-400">
                            Once you place an order, it will appear here.
                        </p>
                    </div>
                ) : (
                    <div className="mt-6 space-y-4">
                        {orders.map((order) => (
                            <div
                                key={order.order_id}
                                className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
                                    <div>
                                        <span className="font-mono text-sm font-bold text-amber-400">
                                            {order.order_number}
                                        </span>
                                        <span className="ml-3 text-xs text-zinc-400">
                                            {new Date(order.created_at).toLocaleDateString("en-KE", {
                                                year: "numeric",
                                                month: "short",
                                                day: "numeric",
                                            })}
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-3">
                                        <span className="rounded-full border border-zinc-700 bg-zinc-950 px-3 py-0.5 text-xs font-semibold uppercase tracking-wide text-zinc-200">
                                            {order.status.replace("_", " ")}
                                        </span>
                                        <span className="text-sm font-bold text-white">
                                            {formatKES(order.total_amount)}
                                        </span>
                                    </div>
                                </div>

                                <div className="mt-3 space-y-1.5 text-sm text-zinc-300">
                                    {order.items.map((item) => (
                                        <div
                                            key={item.order_item_id}
                                            className="flex justify-between text-xs sm:text-sm"
                                        >
                                            <span>
                                                {item.quantity} ×{" "}
                                                {item.product_name || item.sku || "Item"}
                                            </span>
                                            <span className="text-zinc-400">
                                                {formatKES(item.line_total)}
                                            </span>
                                        </div>
                                    ))}
                                </div>

                                {RETURNABLE_STATUSES.has(order.status) && (
                                    <div className="mt-4 flex justify-end border-t border-zinc-800/80 pt-3">
                                        <button
                                            type="button"
                                            onClick={() => openReturnModal(order)}
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-amber-400 hover:text-amber-300"
                                        >
                                            <RotateCcw className="h-3.5 w-3.5" />
                                            Request Return
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {/* Self-service Return Modal */}
                {returnTarget && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
                        <form
                            onSubmit={handleSubmitReturn}
                            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-bold text-white">
                                Request Return — {returnTarget.order_number}
                            </h2>
                            <p className="mt-1 text-xs text-zinc-400">
                                Select item quantities to return and provide a brief reason.
                            </p>

                            <div className="mt-4 space-y-3">
                                {returnTarget.items.map((item) => (
                                    <div
                                        key={item.order_item_id}
                                        className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm"
                                    >
                                        <span className="truncate pr-2 text-zinc-200">
                                            {item.product_name || item.sku || "Item"} (max{" "}
                                            {item.quantity})
                                        </span>
                                        <input
                                            type="number"
                                            min={0}
                                            max={item.quantity}
                                            value={returnQuantities[item.order_item_id] ?? 0}
                                            onChange={(e) =>
                                                setReturnQuantities((prev) => ({
                                                    ...prev,
                                                    [item.order_item_id]: Math.min(
                                                        item.quantity,
                                                        Math.max(0, Number(e.target.value))
                                                    ),
                                                }))
                                            }
                                            className="w-16 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-center text-sm text-white"
                                        />
                                    </div>
                                ))}

                                <div>
                                    <label className="block text-xs font-medium text-zinc-400">
                                        Reason for Return
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={returnReason}
                                        onChange={(e) => setReturnReason(e.target.value)}
                                        placeholder="e.g., Wrong size ordered"
                                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                                    />
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setReturnTarget(null)}
                                    className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={returnSubmitting}
                                    className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-50"
                                >
                                    {returnSubmitting ? "Submitting..." : "Submit Return"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </main>
        </div>
    );
}