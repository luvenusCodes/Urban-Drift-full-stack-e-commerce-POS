import { useEffect, useState, type FormEvent } from "react";
import {
    AlertCircle,
    AlertTriangle,
    ArrowLeftRight,
    Banknote,
    Check,
    CheckCircle2,
    Copy,
    Image as ImageIcon,
    Lock,
    Mail,
    MapPin,
    MessageCircle,
    Phone,
    RotateCcw,
    Store,
    Truck,
    X,
} from "lucide-react";
import {
    completeReturnExchange,
    fetchAdminProducts,
    fetchAllOrders,
    fetchAllReturns,
    fetchReturnWindowAlerts,
    issueOrderRefund,
    processOrderReturn,
    updateOrderDelivery,
    updateOrderStatus,
    type AdminOrderDetail,
    type OrderReturn,
    type ReturnWindowAlert,
} from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import { normalizeKenyanPhone } from "../../api/orders";
import { useAuth } from "../../context/AuthContext";
import type { Product } from "../../types/api";
import { AdminLayout } from "../../components/layout/AdminLayout";

const ORDER_STATUSES = [
    "all",
    "pending_payment",
    "paid",
    "processing",
    "ready_for_pickup",
    "out_for_delivery",
    "completed",
];

const FULFILLMENT_OPTIONS = [
    "pending_payment",
    "paid",
    "processing",
    "ready_for_pickup",
    "out_for_delivery",
    "completed",
];

const DELIVERY_STATUS_OPTIONS = [
    { value: "pending_outreach", label: "Pending Outreach" },
    { value: "contacted", label: "Customer Contacted" },
    { value: "arranged", label: "Rider / Courier Arranged" },
    { value: "dispatched", label: "Dispatched" },
    { value: "delivered", label: "Delivered" },
    { value: "failed_delivery", label: "Failed Delivery" },
];

const HANDOFF_OPTIONS = [
    { value: "shop_pickup", label: "In-Shop Pickup" },
    { value: "local_rider", label: "Local Rider Delivery" },
    { value: "parcel_courier", label: "Parcel Courier" },
    { value: "matatu_sac_courier", label: "Matatu SACCO Courier" },
];

function getHandoffBadge(order: AdminOrderDetail) {
    const method =
        order.delivery?.handoff_method ??
        (order.channel === "in_store" ? "shop_pickup" : "local_rider");

    if (method === "shop_pickup") {
        return {
            isPickup: true,
            label: "In-Shop Pickup",
            className: "border-emerald-200 bg-emerald-50 text-emerald-800",
        };
    }

    const subLabel =
        method === "parcel_courier"
            ? "Delivery · Parcel"
            : method === "matatu_sac_courier"
                ? "Delivery · Matatu SACCO"
                : "Delivery · Rider";

    return {
        isPickup: false,
        label: subLabel,
        className: "border-blue-200 bg-blue-50 text-[#3B5BFD]",
    };
}

export function OrdersReturnsPage() {
    const { hasPermission } = useAuth();
    const canManageReturns = hasPermission("returns:manage");
    const canProcessRefunds = hasPermission("refunds:process");

    const [activeTab, setActiveTab] = useState<"orders" | "returns">("orders");
    const [statusFilter, setStatusFilter] = useState<string>("all");

    const [orders, setOrders] = useState<AdminOrderDetail[]>([]);
    const [returnsList, setReturnsList] = useState<OrderReturn[]>([]);
    const [windowAlerts, setWindowAlerts] = useState<ReturnWindowAlert[]>([]);
    const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    // Selected Order Detail & Customer Outreach Modal
    const [selectedOrder, setSelectedOrder] = useState<AdminOrderDetail | null>(
        null
    );
    const [copiedContact, setCopiedContact] = useState<string | null>(null);
    const [deliveryStatus, setDeliveryStatus] = useState("pending_outreach");
    const [handoffMethod, setHandoffMethod] = useState("local_rider");
    const [riderDetails, setRiderDetails] = useState("");
    const [agreedFee, setAgreedFee] = useState("0");
    const [outreachNotes, setOutreachNotes] = useState("");
    const [savingDelivery, setSavingDelivery] = useState(false);

    // Step 1: Return Review Modal (Approve / Reject)
    const [selectedReturn, setSelectedReturn] = useState<OrderReturn | null>(
        null
    );
    const [restockItems, setRestockItems] = useState<boolean>(true);
    const [resolutionNotes, setResolutionNotes] = useState<string>("");
    const [decisionStatus, setDecisionStatus] = useState<"approved" | "rejected">(
        "approved"
    );
    const [processingReturn, setProcessingReturn] = useState(false);

    // Step 2A: Post-Approval Refund Disbursement Modal
    const [refundTarget, setRefundTarget] = useState<OrderReturn | null>(null);
    const [refundAmount, setRefundAmount] = useState<string>("");
    const [refundMethod, setRefundMethod] = useState<
        "mpesa" | "cash" | "bank_transfer"
    >("mpesa");
    const [refundRef, setRefundRef] = useState<string>("");
    const [refundReason, setRefundReason] = useState<string>("");
    const [submittingRefund, setSubmittingRefund] = useState(false);

    // Step 2B: Post-Approval Exchange Fulfillment Modal
    const [exchangeTarget, setExchangeTarget] = useState<OrderReturn | null>(null);
    const [exchangeVariantId, setExchangeVariantId] = useState<string>("");
    const [exchangeQty, setExchangeQty] = useState<number>(1);
    const [exchangeNotes, setExchangeNotes] = useState<string>("");
    const [submittingExchange, setSubmittingExchange] = useState(false);

    async function loadData() {
        setLoading(true);
        setError(null);
        try {
            const [orderData, returnData, alertData] = await Promise.all([
                fetchAllOrders(statusFilter),
                fetchAllReturns(),
                fetchReturnWindowAlerts(),
            ]);
            setOrders(orderData as AdminOrderDetail[]);
            setReturnsList(returnData);
            setWindowAlerts(alertData);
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

    function openOrderModal(order: AdminOrderDetail) {
        setSelectedOrder(order);
        setCopiedContact(null);
        setDeliveryStatus(order.delivery?.status ?? "pending_outreach");
        setHandoffMethod(
            order.delivery?.handoff_method ??
            (order.channel === "in_store" ? "shop_pickup" : "local_rider")
        );
        setRiderDetails(order.delivery?.courier_or_rider_details ?? "");
        setAgreedFee(String(Math.round(Number(order.delivery?.agreed_fee ?? 0))));
        setOutreachNotes(order.delivery?.outreach_notes ?? "");
    }

    function copyText(value: string, tag: string) {
        navigator.clipboard?.writeText(value);
        setCopiedContact(tag);
        setTimeout(() => setCopiedContact(null), 1800);
    }

    async function handleSaveDeliveryArrangement(e: FormEvent) {
        e.preventDefault();
        if (!selectedOrder) return;
        setSavingDelivery(true);
        setError(null);
        setFeedback(null);
        try {
            await updateOrderDelivery(selectedOrder.order_id, {
                status: deliveryStatus,
                handoff_method: handoffMethod,
                courier_or_rider_details: riderDetails.trim() || undefined,
                agreed_fee: Math.max(0, Math.round(Number(agreedFee || 0))),
                outreach_notes: outreachNotes.trim() || undefined,
            });
            setFeedback(
                `Delivery arrangement updated for ${selectedOrder.order_number}.`
            );
            setSelectedOrder(null);
            await loadData();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to save delivery arrangement."
            );
        } finally {
            setSavingDelivery(false);
        }
    }

    async function handleStatusChange(orderId: string, nextStatus: string) {
        if (!FULFILLMENT_OPTIONS.includes(nextStatus)) return;
        setError(null);
        setFeedback(null);
        try {
            const updated = (await updateOrderStatus(
                orderId,
                nextStatus
            )) as AdminOrderDetail;
            setOrders((prev) =>
                prev.map((o) => (o.order_id === orderId ? updated : o))
            );
            if (selectedOrder?.order_id === orderId) {
                setSelectedOrder(updated);
            }
            setFeedback(
                `Order ${updated.order_number} updated to ${nextStatus.replace(/_/g, " ")}.`
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to update order status."
            );
        }
    }

    function openProcessModal(ret: OrderReturn) {
        if (!canManageReturns) return;
        setSelectedReturn(ret);
        setRestockItems(true);
        setDecisionStatus("approved");
        setResolutionNotes("");
    }

    async function handleProcessReturn(e: FormEvent) {
        e.preventDefault();
        if (!selectedReturn || !canManageReturns) return;

        if (decisionStatus === "rejected" && !resolutionNotes.trim()) {
            setError("Please provide a reason for rejecting this return request.");
            return;
        }

        setProcessingReturn(true);
        setError(null);
        setFeedback(null);
        try {
            await processOrderReturn(selectedReturn.return_id, {
                status: decisionStatus,
                restock_sellable_items:
                    decisionStatus === "approved" ? restockItems : false,
                resolution_notes: resolutionNotes.trim() || undefined,
            });
            const approvedCopy =
                decisionStatus === "approved"
                    ? selectedReturn.resolution_type === "exchange"
                        ? "Approved! Click 'Complete Exchange' to dispatch the replacement item."
                        : "Approved! Click 'Issue Refund' to disburse funds and update P&L."
                    : "Rejected. Customer notified.";
            setFeedback(
                `Return ${selectedReturn.order_number ?? selectedReturn.return_id.slice(0, 8)} — ${approvedCopy}`
            );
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

    function openRefundWorkflow(ret: OrderReturn) {
        if (!canProcessRefunds) return;
        const matchedOrder = orders.find((o) => o.order_id === ret.order_id);
        let defaultAmount = Number(matchedOrder?.total_amount ?? 0);

        if (matchedOrder?.items && ret.items && ret.items.length > 0) {
            let sum = 0;
            for (const ri of ret.items) {
                const oi = matchedOrder.items.find(
                    (item) => item.order_item_id === ri.order_item_id
                );
                if (oi) {
                    const qtyReturned = Number(
                        (ri as unknown as { quantity?: number }).quantity ??
                        ri.quantity_returned ??
                        1
                    );
                    sum += Number(oi.unit_price ?? 0) * qtyReturned;
                }
            }
            if (sum > 0) defaultAmount = sum;
        }

        setRefundTarget(ret);
        setRefundAmount(defaultAmount > 0 ? String(Math.round(defaultAmount)) : "");
        setRefundMethod("mpesa");
        setRefundRef("");
        setRefundReason(`Approved return (${ret.reason})`);
    }

    async function handleIssueRefund(e: FormEvent) {
        e.preventDefault();
        if (!refundTarget || !canProcessRefunds) return;
        const parsedAmount = Number(refundAmount);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
            setError("Enter a valid refund amount greater than KES 0.");
            return;
        }

        setSubmittingRefund(true);
        setError(null);
        setFeedback(null);
        try {
            await issueOrderRefund(refundTarget.order_id, {
                return_id: refundTarget.return_id,
                amount: parsedAmount,
                refund_method: refundMethod,
                external_reference: refundRef.trim() || undefined,
                reason: refundReason.trim() || `Return refund — ${refundTarget.reason}`,
            });
            setFeedback(
                `Refund of ${formatKES(parsedAmount)} issued for ${refundTarget.order_number}. Reflected in Dashboard P&L.`
            );
            setRefundTarget(null);
            await loadData();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to issue customer refund."
            );
        } finally {
            setSubmittingRefund(false);
        }
    }

    async function openExchangeWorkflow(ret: OrderReturn) {
        if (!canManageReturns) return;
        setExchangeTarget(ret);
        setExchangeQty(1);
        setExchangeNotes("");
        setExchangeVariantId("");
        try {
            const prods =
                catalogProducts.length > 0
                    ? catalogProducts
                    : await fetchAdminProducts();
            setCatalogProducts(prods);
            const firstInStock = prods
                .filter((p) => p.status === "active")
                .flatMap((p) => p.variants)
                .find((v) => v.is_active && Number(v.available_stock ?? 0) > 0);
            if (firstInStock) {
                setExchangeVariantId(firstInStock.variant_id);
            }
        } catch {
            // Non-blocking
        }
    }

    async function handleCompleteExchange(e: FormEvent) {
        e.preventDefault();
        if (!exchangeTarget || !exchangeVariantId || !canManageReturns) {
            setError("Please select a replacement variant for the exchange.");
            return;
        }

        setSubmittingExchange(true);
        setError(null);
        setFeedback(null);
        try {
            await completeReturnExchange(exchangeTarget.return_id, {
                replacement_variant_id: exchangeVariantId,
                replacement_quantity: exchangeQty,
                notes: exchangeNotes.trim() || undefined,
            });
            setFeedback(
                `Exchange completed for ${exchangeTarget.order_number}. Replacement stock deducted & customer notified.`
            );
            setExchangeTarget(null);
            await loadData();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to complete exchange."
            );
        } finally {
            setSubmittingExchange(false);
        }
    }

    const whatsappPhone = selectedOrder?.customer_phone
        ? normalizeKenyanPhone(selectedOrder.customer_phone)
        : "";
    const whatsappHref = whatsappPhone
        ? `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(
            `Hi ${selectedOrder?.customer_name || "there"}, this is Urban Drift regarding your order ${selectedOrder?.order_number}. We're reaching out to coordinate your delivery!`
        )}`
        : "";

    const availableExchangeVariants = catalogProducts
        .filter((p) => p.status === "active")
        .flatMap((p) =>
            p.variants
                .filter((v) => v.is_active && Number(v.available_stock ?? 0) > 0)
                .map((v) => ({
                    variant_id: v.variant_id,
                    label: `${p.name} — ${v.variant_name || "Standard"} (${v.sku}) · ${v.available_stock} in stock`,
                }))
        );

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            Orders &amp; Returns
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Manage order fulfillment, review return evidence, and execute
                            post-approval refunds or exchanges.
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
                            {windowAlerts.length > 0 && (
                                <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                    {windowAlerts.length}
                                </span>
                            )}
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
                                    {st.replace(/_/g, " ")}
                                </button>
                            ))}
                        </div>

                        <div className="overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                            <table className="w-full text-left text-sm">
                                <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                    <tr>
                                        <th className="px-5 py-3.5">Order #</th>
                                        <th className="px-5 py-3.5">Customer</th>
                                        <th className="px-5 py-3.5">Handoff / Method</th>
                                        <th className="px-5 py-3.5">Date</th>
                                        <th className="px-5 py-3.5">Items</th>
                                        <th className="px-5 py-3.5">Total</th>
                                        <th className="px-5 py-3.5">Fulfillment Stage</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-zinc-100">
                                    {loading ? (
                                        <tr>
                                            <td
                                                colSpan={7}
                                                className="px-5 py-8 text-center text-zinc-400"
                                            >
                                                Loading orders...
                                            </td>
                                        </tr>
                                    ) : orders.length === 0 ? (
                                        <tr>
                                            <td
                                                colSpan={7}
                                                className="px-5 py-8 text-center text-zinc-400"
                                            >
                                                No orders match the current filter.
                                            </td>
                                        </tr>
                                    ) : (
                                        orders.map((order) => {
                                            const placedDate =
                                                order.placed_at ?? order.created_at;
                                            const customerName =
                                                order.customer_name ?? "Customer";
                                            const badge = getHandoffBadge(order);

                                            return (
                                                <tr
                                                    key={order.order_id}
                                                    onClick={() => openOrderModal(order)}
                                                    className="cursor-pointer transition hover:bg-[#F4F5F9]/80"
                                                >
                                                    <td className="px-5 py-3.5">
                                                        <span className="font-mono font-bold text-[#3B5BFD] underline-offset-2 hover:underline">
                                                            {order.order_number}
                                                        </span>
                                                        {order.channel && (
                                                            <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-zinc-500">
                                                                {order.channel === "in_store"
                                                                    ? "POS"
                                                                    : "Web"}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-5 py-3.5 text-xs">
                                                        <p className="font-semibold text-zinc-900">
                                                            {customerName}
                                                        </p>
                                                        {order.customer_phone && (
                                                            <p className="font-mono text-[11px] text-zinc-500">
                                                                {order.customer_phone}
                                                            </p>
                                                        )}
                                                    </td>
                                                    <td className="px-5 py-3.5">
                                                        <span
                                                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${badge.className}`}
                                                        >
                                                            {badge.isPickup ? (
                                                                <Store className="h-3 w-3" />
                                                            ) : (
                                                                <Truck className="h-3 w-3" />
                                                            )}
                                                            {badge.label}
                                                        </span>
                                                        {!badge.isPickup &&
                                                            order.delivery_town_or_county && (
                                                                <p className="mt-1 max-w-44 truncate text-[11px] text-zinc-500">
                                                                    {order.delivery_town_or_county}
                                                                </p>
                                                            )}
                                                    </td>
                                                    <td className="px-5 py-3.5 text-xs text-zinc-500">
                                                        {placedDate
                                                            ? new Date(placedDate).toLocaleDateString(
                                                                "en-KE"
                                                            )
                                                            : "—"}
                                                    </td>
                                                    <td className="px-5 py-3.5 text-xs text-zinc-600">
                                                        {order.items?.length ?? 0} line(s)
                                                    </td>
                                                    <td className="px-5 py-3.5 font-bold text-zinc-950">
                                                        {formatKES(order.total_amount)}
                                                    </td>
                                                    <td
                                                        className="px-5 py-3.5"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <select
                                                            value={
                                                                FULFILLMENT_OPTIONS.includes(order.status)
                                                                    ? order.status
                                                                    : "paid"
                                                            }
                                                            onChange={(e) =>
                                                                handleStatusChange(
                                                                    order.order_id,
                                                                    e.target.value
                                                                )
                                                            }
                                                            className="rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-1.5 text-xs font-semibold capitalize text-zinc-800 focus:border-[#3B5BFD] focus:outline-none"
                                                        >
                                                            {FULFILLMENT_OPTIONS.map((st) => (
                                                                <option key={st} value={st}>
                                                                    {st.replace(/_/g, " ")}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <div className="mt-6 space-y-6">
                        {!canManageReturns && !canProcessRefunds && (
                            <div className="flex items-center gap-2.5 rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-700">
                                <Lock className="h-4 w-4 shrink-0 text-zinc-500" />
                                <span>
                                    <strong>Read-Only View:</strong> Return approvals,
                                    exchanges, and refund disbursements are restricted to the
                                    store Owner / Admin.
                                </span>
                            </div>
                        )}

                        {windowAlerts.length > 0 && (
                            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-900">
                                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                                    <span>
                                        7-Day Window Exceeded Notifications ({windowAlerts.length})
                                    </span>
                                </div>
                                <div className="mt-2.5 space-y-2">
                                    {windowAlerts.slice(0, 5).map((al) => (
                                        <div
                                            key={al.alert_id}
                                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3.5 py-2 text-xs"
                                        >
                                            <div>
                                                <span className="mr-2 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                                    {al.tag}
                                                </span>
                                                <span className="font-mono font-bold text-zinc-900">
                                                    {al.order_number}
                                                </span>{" "}
                                                — {al.message}
                                            </div>
                                            <span className="text-[11px] text-zinc-400">
                                                {new Date(al.created_at).toLocaleDateString("en-KE")}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                            <table className="w-full text-left text-sm">
                                <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                    <tr>
                                        <th className="px-5 py-3.5">Order</th>
                                        <th className="px-5 py-3.5">Customer</th>
                                        <th className="px-5 py-3.5">Photo</th>
                                        <th className="px-5 py-3.5">Reason &amp; Preference</th>
                                        <th className="px-5 py-3.5">Status</th>
                                        <th className="px-5 py-3.5 text-right">Workflow Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-zinc-100">
                                    {returnsList.length === 0 ? (
                                        <tr>
                                            <td
                                                colSpan={6}
                                                className="px-5 py-8 text-center text-zinc-400"
                                            >
                                                No return requests recorded.
                                            </td>
                                        </tr>
                                    ) : (
                                        returnsList.map((ret) => {
                                            const isExchange =
                                                ret.resolution_type === "exchange";
                                            return (
                                                <tr
                                                    key={ret.return_id}
                                                    className="hover:bg-[#F4F5F9]/60"
                                                >
                                                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-[#3B5BFD]">
                                                        {ret.order_number ||
                                                            ret.order_id.slice(0, 8)}
                                                    </td>
                                                    <td className="px-5 py-3.5 text-xs text-zinc-700">
                                                        <p className="font-semibold text-zinc-900">
                                                            {ret.customer_name || "Customer"}
                                                        </p>
                                                        <p className="text-[11px] text-zinc-400">
                                                            {ret.customer_contact || ""}
                                                        </p>
                                                    </td>
                                                    <td className="px-5 py-3.5">
                                                        {ret.photo_url ? (
                                                            <img
                                                                src={ret.photo_url}
                                                                alt="Return evidence"
                                                                className="h-12 w-12 rounded-lg border border-zinc-200 object-cover"
                                                            />
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                                                                <ImageIcon className="h-3.5 w-3.5" />
                                                                None
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-5 py-3.5 text-xs text-zinc-700">
                                                        <p className="font-semibold">{ret.reason}</p>
                                                        <p className="mt-0.5 text-[11px] text-zinc-500">
                                                            Preferred Outcome:{" "}
                                                            <span
                                                                className={`rounded px-1.5 py-0.5 font-bold ${isExchange
                                                                    ? "bg-indigo-50 text-indigo-700"
                                                                    : "bg-emerald-50 text-emerald-700"
                                                                    }`}
                                                            >
                                                                {isExchange
                                                                    ? "Make the Right Purchase (Exchange)"
                                                                    : "Request a Refund"}
                                                            </span>
                                                        </p>
                                                        {ret.resolution_notes && (
                                                            <p className="mt-1 text-[11px] text-zinc-500">
                                                                Note: {ret.resolution_notes}
                                                            </p>
                                                        )}
                                                    </td>
                                                    <td className="px-5 py-3.5">
                                                        <span
                                                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase ${ret.status === "rejected"
                                                                ? "bg-red-100 text-red-700"
                                                                : ret.status === "completed"
                                                                    ? "bg-emerald-100 text-emerald-800"
                                                                    : ret.status === "approved"
                                                                        ? "bg-blue-100 text-blue-800"
                                                                        : "bg-amber-100 text-amber-800"
                                                                }`}
                                                        >
                                                            {ret.status}
                                                        </span>
                                                    </td>
                                                    <td className="px-5 py-3.5 text-right">
                                                        {ret.status === "pending" ||
                                                            ret.status === "requested" ? (
                                                            canManageReturns ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openProcessModal(ret)}
                                                                    className="inline-flex items-center gap-1 rounded-xl bg-[#3B5BFD] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                                                                >
                                                                    <RotateCcw className="h-3.5 w-3.5" />
                                                                    Review
                                                                </button>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-500">
                                                                    <Lock className="h-3 w-3" />
                                                                    Owner Review Only
                                                                </span>
                                                            )
                                                        ) : ret.status === "approved" ? (
                                                            isExchange ? (
                                                                canManageReturns ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            openExchangeWorkflow(ret)
                                                                        }
                                                                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-indigo-700"
                                                                    >
                                                                        <ArrowLeftRight className="h-3.5 w-3.5" />
                                                                        Complete Exchange
                                                                    </button>
                                                                ) : (
                                                                    <span className="text-xs font-medium text-zinc-400">
                                                                        Approved · Owner Action
                                                                    </span>
                                                                )
                                                            ) : canProcessRefunds ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        openRefundWorkflow(ret)
                                                                    }
                                                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700"
                                                                >
                                                                    <Banknote className="h-3.5 w-3.5" />
                                                                    Issue Refund
                                                                </button>
                                                            ) : (
                                                                <span className="text-xs font-medium text-zinc-400">
                                                                    Approved · Owner Refund
                                                                </span>
                                                            )
                                                        ) : (
                                                            <span className="text-xs font-medium text-zinc-400">
                                                                {ret.status === "completed"
                                                                    ? isExchange
                                                                        ? "Exchanged"
                                                                        : "Refunded"
                                                                    : "Closed"}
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
                    </div>
                )}

                {/* Order & Customer Details + Delivery Coordination Modal */}
                {selectedOrder && (
                    <div
                        onClick={() => setSelectedOrder(null)}
                        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs"
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            {(() => {
                                const badge = getHandoffBadge(selectedOrder);
                                return (
                                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
                                        <div>
                                            <div className="flex flex-wrap items-center gap-2.5">
                                                <h2 className="font-mono text-lg font-extrabold text-zinc-950">
                                                    {selectedOrder.order_number}
                                                </h2>
                                                <span
                                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.className}`}
                                                >
                                                    {badge.isPickup ? (
                                                        <Store className="h-3 w-3" />
                                                    ) : (
                                                        <Truck className="h-3 w-3" />
                                                    )}
                                                    {badge.label}
                                                </span>
                                                <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-zinc-700">
                                                    {selectedOrder.status.replace(/_/g, " ")}
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs text-zinc-500">
                                                Placed on{" "}
                                                {new Date(
                                                    selectedOrder.placed_at ??
                                                    selectedOrder.created_at
                                                ).toLocaleString("en-KE", {
                                                    dateStyle: "medium",
                                                    timeStyle: "short",
                                                })}
                                            </p>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setSelectedOrder(null)}
                                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
                                        >
                                            <X className="h-4 w-4" />
                                        </button>
                                    </div>
                                );
                            })()}

                            {/* Customer Contact & Outreach Card */}
                            <div className="mt-4 rounded-2xl border border-zinc-200/80 bg-[#F4F5F9] p-4">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                            Customer Details
                                        </span>
                                        <p className="mt-0.5 text-base font-extrabold text-zinc-950">
                                            {selectedOrder.customer_name || "Walk-in Customer"}
                                        </p>

                                        <div className="mt-2 space-y-1.5 text-xs text-zinc-700">
                                            {selectedOrder.customer_phone && (
                                                <div className="flex items-center gap-2">
                                                    <Phone className="h-3.5 w-3.5 text-[#3B5BFD]" />
                                                    <a
                                                        href={`tel:${selectedOrder.customer_phone}`}
                                                        className="font-mono font-semibold text-zinc-900 hover:underline"
                                                    >
                                                        {selectedOrder.customer_phone}
                                                    </a>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            copyText(
                                                                selectedOrder.customer_phone!,
                                                                "phone"
                                                            )
                                                        }
                                                        className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-600 shadow-2xs hover:text-zinc-950"
                                                    >
                                                        {copiedContact === "phone" ? (
                                                            <>
                                                                <Check className="h-3 w-3 text-emerald-600" />
                                                                Copied
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Copy className="h-3 w-3" />
                                                                Copy
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                            )}

                                            {selectedOrder.customer_email && (
                                                <div className="flex items-center gap-2">
                                                    <Mail className="h-3.5 w-3.5 text-[#3B5BFD]" />
                                                    <a
                                                        href={`mailto:${selectedOrder.customer_email}`}
                                                        className="font-medium text-zinc-900 hover:underline"
                                                    >
                                                        {selectedOrder.customer_email}
                                                    </a>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            copyText(
                                                                selectedOrder.customer_email!,
                                                                "email"
                                                            )
                                                        }
                                                        className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-600 shadow-2xs hover:text-zinc-950"
                                                    >
                                                        {copiedContact === "email" ? (
                                                            <>
                                                                <Check className="h-3 w-3 text-emerald-600" />
                                                                Copied
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Copy className="h-3 w-3" />
                                                                Copy
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                            )}

                                            {(selectedOrder.delivery_town_or_county ||
                                                selectedOrder.shipping_address) && (
                                                    <div className="flex items-start gap-2 pt-1">
                                                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B5BFD]" />
                                                        <span>
                                                            <strong>Destination:</strong>{" "}
                                                            {selectedOrder.delivery_town_or_county ??
                                                                selectedOrder.shipping_address}
                                                        </span>
                                                    </div>
                                                )}

                                            {selectedOrder.delivery_notes && (
                                                <p className="rounded-lg bg-white px-3 py-1.5 text-[11px] text-zinc-600">
                                                    <strong>Customer Note:</strong>{" "}
                                                    {selectedOrder.delivery_notes}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap gap-2">
                                        {whatsappHref && (
                                            <a
                                                href={whatsappHref}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700"
                                            >
                                                <MessageCircle className="h-3.5 w-3.5" />
                                                WhatsApp
                                            </a>
                                        )}
                                        {selectedOrder.customer_phone && (
                                            <a
                                                href={`tel:${selectedOrder.customer_phone}`}
                                                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-bold text-zinc-900 hover:bg-zinc-50"
                                            >
                                                <Phone className="h-3.5 w-3.5" />
                                                Call
                                            </a>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Items Summary */}
                            <div className="mt-4">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                                    Items Ordered
                                </h3>
                                <ul className="mt-2 divide-y divide-zinc-100 rounded-xl border border-zinc-200 px-3.5 text-xs">
                                    {(selectedOrder.items ?? []).map((item) => {
                                        const raw = item as typeof item & {
                                            product_name_snapshot?: string;
                                            variant_name_snapshot?: string;
                                            sku_snapshot?: string;
                                        };
                                        return (
                                            <li
                                                key={item.order_item_id}
                                                className="flex items-center justify-between py-2.5"
                                            >
                                                <div>
                                                    <span className="font-bold text-zinc-950">
                                                        {raw.product_name_snapshot ?? raw.product_name}
                                                    </span>
                                                    {raw.variant_name_snapshot && (
                                                        <span className="ml-1.5 text-zinc-500">
                                                            ({raw.variant_name_snapshot})
                                                        </span>
                                                    )}
                                                    <span className="ml-2 font-mono text-[11px] text-zinc-400">
                                                        [{raw.sku_snapshot ?? raw.sku}] × {item.quantity}
                                                    </span>
                                                </div>
                                                <span className="font-bold text-zinc-950">
                                                    {formatKES(item.line_total)}
                                                </span>
                                            </li>
                                        );
                                    })}
                                    <li className="flex items-center justify-between py-2.5 text-sm font-extrabold text-zinc-950">
                                        <span>Total Order Value</span>
                                        <span className="text-[#3B5BFD]">
                                            {formatKES(selectedOrder.total_amount)}
                                        </span>
                                    </li>
                                </ul>
                            </div>

                            {/* Delivery Coordination Form */}
                            <form
                                onSubmit={handleSaveDeliveryArrangement}
                                className="mt-5 border-t border-zinc-100 pt-4"
                            >
                                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                                    Delivery &amp; Handoff Coordination
                                </h3>

                                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-700">
                                            Handoff Method
                                        </label>
                                        <select
                                            value={handoffMethod}
                                            onChange={(e) => setHandoffMethod(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-semibold text-zinc-900"
                                        >
                                            {HANDOFF_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>
                                                    {opt.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-700">
                                            Outreach / Dispatch Stage
                                        </label>
                                        <select
                                            value={deliveryStatus}
                                            onChange={(e) => setDeliveryStatus(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-semibold text-zinc-900"
                                        >
                                            {DELIVERY_STATUS_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>
                                                    {opt.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-700">
                                            Agreed Rider / Courier Fee (KES)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={1}
                                            value={agreedFee}
                                            onChange={(e) => setAgreedFee(e.target.value)}
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900"
                                        />
                                    </div>
                                </div>

                                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-700">
                                            Rider / Courier Details (Name, Plate, Waybill)
                                        </label>
                                        <input
                                            type="text"
                                            value={riderDetails}
                                            onChange={(e) => setRiderDetails(e.target.value)}
                                            placeholder="e.g., Rider Kevin 0722... / G4S Waybill #..."
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-semibold text-zinc-700">
                                            Owner Outreach Notes
                                        </label>
                                        <input
                                            type="text"
                                            value={outreachNotes}
                                            onChange={(e) => setOutreachNotes(e.target.value)}
                                            placeholder="e.g., Customer confirmed 3 PM drop-off"
                                            className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900"
                                        />
                                    </div>
                                </div>

                                <div className="mt-5 flex justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setSelectedOrder(null)}
                                        className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                    >
                                        Close
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingDelivery}
                                        className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                                    >
                                        {savingDelivery
                                            ? "Saving..."
                                            : "Save Delivery Arrangement"}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* Step 1: Return Review Modal (Approve / Reject) */}
                {selectedReturn && canManageReturns && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleProcessReturn}
                            className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                Review Return Request — {selectedReturn.order_number}
                            </h2>
                            <p className="mt-1 text-xs text-zinc-600">
                                Reason: <strong>{selectedReturn.reason}</strong> · Preferred
                                Outcome:{" "}
                                <strong className="capitalize">
                                    {selectedReturn.resolution_type === "exchange"
                                        ? "Make the Right Purchase (Exchange)"
                                        : "Request a Refund"}
                                </strong>
                            </p>

                            {selectedReturn.photo_url && (
                                <div className="mt-3">
                                    <p className="text-[11px] font-semibold text-zinc-500">
                                        Customer Uploaded Photo:
                                    </p>
                                    <img
                                        src={selectedReturn.photo_url}
                                        alt="Customer return evidence"
                                        className="mt-1 max-h-52 w-full rounded-xl border border-zinc-200 bg-zinc-50 object-contain"
                                    />
                                </div>
                            )}

                            <div className="mt-4 space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Owner Decision
                                    </label>
                                    <select
                                        value={decisionStatus}
                                        onChange={(e) =>
                                            setDecisionStatus(
                                                e.target.value as "approved" | "rejected"
                                            )
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    >
                                        <option value="approved">
                                            Approve Return (Proceed to{" "}
                                            {selectedReturn.resolution_type === "exchange"
                                                ? "Exchange"
                                                : "Refund"}
                                            )
                                        </option>
                                        <option value="rejected">Reject Return</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        {decisionStatus === "rejected"
                                            ? "Rejection Reason (Compulsory — sent to customer) *"
                                            : "Approval Notes (Optional)"}
                                    </label>
                                    <textarea
                                        rows={2}
                                        required={decisionStatus === "rejected"}
                                        value={resolutionNotes}
                                        onChange={(e) => setResolutionNotes(e.target.value)}
                                        placeholder={
                                            decisionStatus === "rejected"
                                                ? "Explain clearly why the return is rejected..."
                                                : "Instructions for refund or exchange pickup..."
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                {decisionStatus === "approved" && (
                                    <label className="flex items-center gap-2.5 text-sm text-zinc-700">
                                        <input
                                            type="checkbox"
                                            checked={restockItems}
                                            onChange={(e) => setRestockItems(e.target.checked)}
                                            className="h-4 w-4 rounded border-zinc-300 accent-[#3B5BFD]"
                                        />
                                        <span>Restock sellable units back into inventory</span>
                                    </label>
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
                                    {processingReturn
                                        ? "Saving..."
                                        : "Confirm & Notify Customer"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {/* Step 2A: Post-Approval Refund Disbursement Workflow Modal */}
                {refundTarget && canProcessRefunds && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleIssueRefund}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <div className="flex items-center justify-between">
                                <h2 className="text-lg font-extrabold text-zinc-950">
                                    Issue Customer Refund — {refundTarget.order_number}
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => setRefundTarget(null)}
                                    className="rounded-lg p-1 text-zinc-400 hover:text-zinc-900"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                            <p className="mt-1 text-xs text-zinc-500">
                                Disbursing this refund records it in the financial ledger and
                                deducts it from <strong>Less: Customer refunds</strong> on the
                                P&amp;L dashboard.
                            </p>

                            <div className="mt-4 space-y-3.5">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Refund Amount (KES) *
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        min={1}
                                        step={1}
                                        value={refundAmount}
                                        onChange={(e) => setRefundAmount(e.target.value)}
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm font-bold text-zinc-950"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Disbursement Method *
                                    </label>
                                    <select
                                        value={refundMethod}
                                        onChange={(e) =>
                                            setRefundMethod(
                                                e.target.value as
                                                | "mpesa"
                                                | "cash"
                                                | "bank_transfer"
                                            )
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    >
                                        <option value="mpesa">M-Pesa</option>
                                        <option value="cash">Cash (In-Store)</option>
                                        <option value="bank_transfer">Bank Transfer</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        M-Pesa / Transaction Reference
                                    </label>
                                    <input
                                        type="text"
                                        value={refundRef}
                                        onChange={(e) =>
                                            setRefundRef(e.target.value.toUpperCase())
                                        }
                                        placeholder="e.g., SL89K2M1P0"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 font-mono text-sm uppercase text-zinc-900"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Refund Reason / Audit Note
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={refundReason}
                                        onChange={(e) => setRefundReason(e.target.value)}
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setRefundTarget(null)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submittingRefund}
                                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                                >
                                    {submittingRefund
                                        ? "Issuing Refund..."
                                        : "Confirm & Issue Refund"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {/* Step 2B: Post-Approval Exchange Workflow Modal */}
                {exchangeTarget && canManageReturns && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleCompleteExchange}
                            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <div className="flex items-center justify-between">
                                <h2 className="text-lg font-extrabold text-zinc-950">
                                    Complete Exchange — {exchangeTarget.order_number}
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => setExchangeTarget(null)}
                                    className="rounded-lg p-1 text-zinc-400 hover:text-zinc-900"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                            <p className="mt-1 text-xs text-zinc-500">
                                Select the replacement size/color/item to dispatch for{" "}
                                <strong>{exchangeTarget.customer_name || "Customer"}</strong>.
                                Stock will be deducted automatically.
                            </p>

                            <div className="mt-4 space-y-3.5">
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Replacement Item &amp; Variant *
                                    </label>
                                    <select
                                        required
                                        value={exchangeVariantId}
                                        onChange={(e) =>
                                            setExchangeVariantId(e.target.value)
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-semibold text-zinc-900"
                                    >
                                        <option value="" disabled>
                                            Select replacement SKU...
                                        </option>
                                        {availableExchangeVariants.map((v) => (
                                            <option
                                                key={v.variant_id}
                                                value={v.variant_id}
                                            >
                                                {v.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Replacement Quantity *
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        min={1}
                                        value={exchangeQty}
                                        onChange={(e) =>
                                            setExchangeQty(
                                                Math.max(1, Number(e.target.value || 1))
                                            )
                                        }
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-zinc-700">
                                        Exchange Handoff / Rider Notes
                                    </label>
                                    <input
                                        type="text"
                                        value={exchangeNotes}
                                        onChange={(e) => setExchangeNotes(e.target.value)}
                                        placeholder="e.g., Swapped Medium for Large via Rider Kevin"
                                        className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                    />
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setExchangeTarget(null)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submittingExchange}
                                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                    {submittingExchange
                                        ? "Completing..."
                                        : "Dispatch Replacement & Notify"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </AdminLayout>
    );
}