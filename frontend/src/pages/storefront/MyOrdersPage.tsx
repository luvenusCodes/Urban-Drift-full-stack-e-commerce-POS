import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
    AlertCircle,
    Check,
    CheckCircle2,
    Copy,
    Download,
    Mail,
    Package,
    RotateCcw,
    Search,
    Trash2,
    X,
} from "lucide-react";
import {
    fetchMyOrders,
    lookupGuestOrder,
    submitOrderReturn,
    type ReturnItemPayload,
} from "../../api/orders";
import { updateOrderStatus } from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import { useAuth } from "../../context/AuthContext";
import type { Order } from "../../types/api";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";
import {
    downloadOrderReceiptPdf,
    type ReceiptOrderShape,
} from "../../utils/receiptPdf";

const STATUS_BADGES: Record<string, string> = {
    pending_payment: "border-amber-200 bg-amber-50 text-amber-800",
    paid: "border-emerald-200 bg-emerald-50 text-emerald-800",
    processing: "border-blue-200 bg-blue-50 text-blue-800",
    out_for_delivery: "border-indigo-200 bg-indigo-50 text-indigo-800",
    completed: "border-emerald-200 bg-emerald-50 text-emerald-800",
    cancelled: "border-red-200 bg-red-50 text-red-700",
    refunded: "border-zinc-200 bg-zinc-100 text-zinc-700",
};

const RETURN_ELIGIBLE_STATUSES = new Set([
    "paid",
    "out_for_delivery",
    "completed",
]);

export function MyOrdersPage() {
    const location = useLocation();
    const { isAuthenticated } = useAuth();
    const navState = location.state as {
        justOrderedNumber?: string;
        justOrderedContact?: string;
    } | null;

    const [orders, setOrders] = useState<ReceiptOrderShape[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [copiedOrderNum, setCopiedOrderNum] = useState(false);

    // Guest Order Lookup State
    const [guestOrderNumber, setGuestOrderNumber] = useState(
        navState?.justOrderedNumber ?? ""
    );
    const [guestContact, setGuestContact] = useState(
        navState?.justOrderedContact ?? ""
    );
    const [lookingUpGuest, setLookingUpGuest] = useState(false);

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
            if (isAuthenticated) {
                const list = await fetchMyOrders();
                setOrders(list as ReceiptOrderShape[]);
                return;
            }

            let lookupNum = navState?.justOrderedNumber ?? "";
            let lookupContact = navState?.justOrderedContact ?? "";
            if (!lookupNum || !lookupContact) {
                const raw = sessionStorage.getItem("urban_drift_guest_order");
                if (raw) {
                    const parsed = JSON.parse(raw) as {
                        order_number?: string;
                        contact?: string;
                    };
                    lookupNum = parsed.order_number ?? "";
                    lookupContact = parsed.contact ?? "";
                }
            }

            if (lookupNum && lookupContact) {
                setGuestOrderNumber(lookupNum);
                setGuestContact(lookupContact);
                const guestOrder = await lookupGuestOrder(lookupNum, lookupContact);
                setOrders([guestOrder as ReceiptOrderShape]);
            } else {
                setOrders([]);
            }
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
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isAuthenticated]);

    const confirmedOrder = useMemo(() => {
        if (!navState?.justOrderedNumber) return null;
        return (
            orders.find(
                (o) =>
                    o.order_number.toUpperCase() ===
                    navState.justOrderedNumber!.toUpperCase()
            ) ?? null
        );
    }, [orders, navState?.justOrderedNumber]);

    function handleCopyOrderNumber(num: string) {
        navigator.clipboard?.writeText(num);
        setCopiedOrderNum(true);
        setTimeout(() => setCopiedOrderNum(false), 2000);
    }

    async function handleGuestLookup(e: FormEvent) {
        e.preventDefault();
        if (!guestOrderNumber.trim() || !guestContact.trim()) return;

        setLookingUpGuest(true);
        setError(null);
        setFeedback(null);
        try {
            const found = await lookupGuestOrder(guestOrderNumber, guestContact);
            sessionStorage.setItem(
                "urban_drift_guest_order",
                JSON.stringify({
                    order_number: found.order_number,
                    contact: guestContact.trim(),
                })
            );
            setOrders([found as ReceiptOrderShape]);
        } catch (err) {
            setOrders([]);
            setError(
                err instanceof Error
                    ? err.message
                    : "Could not find an order matching those details."
            );
        } finally {
            setLookingUpGuest(false);
        }
    }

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
                contact: !isAuthenticated ? guestContact.trim() : undefined,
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
                {/* On-Site Order Confirmation & Virtual PDF Receipt Card */}
                {confirmedOrder && (
                    <section className="mb-8 overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-sm">
                        <div className="bg-zinc-950 px-6 py-7 text-white sm:px-8">
                            <div className="flex flex-wrap items-start justify-between gap-4">
                                <div>
                                    <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        Order Confirmed
                                    </div>
                                    <h1
                                        style={{ fontFamily: "'Cinzel', Georgia, serif" }}
                                        className="mt-3 text-2xl font-bold tracking-[0.14em]"
                                    >
                                        THANK YOU FOR YOUR ORDER
                                    </h1>
                                    <p className="mt-1 text-xs text-zinc-400">
                                        Complete the M-Pesa prompt on your phone if requested.
                                        {confirmedOrder.customer_email && (
                                            <span className="ml-1 inline-flex items-center gap-1 text-zinc-200">
                                                <Mail className="inline h-3 w-3" /> Confirmation sent
                                                to <strong>{confirmedOrder.customer_email}</strong>.
                                            </span>
                                        )}
                                    </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            handleCopyOrderNumber(confirmedOrder.order_number)
                                        }
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 font-mono text-xs font-bold text-zinc-200 transition hover:border-zinc-500"
                                    >
                                        {copiedOrderNum ? (
                                            <>
                                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                                                Copied
                                            </>
                                        ) : (
                                            <>
                                                <Copy className="h-3.5 w-3.5" />
                                                {confirmedOrder.order_number}
                                            </>
                                        )}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => downloadOrderReceiptPdf(confirmedOrder)}
                                        className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-zinc-950 transition hover:bg-zinc-200"
                                    >
                                        <Download className="h-4 w-4" />
                                        Download PDF Receipt
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div className="grid gap-4 border-b border-zinc-100 bg-[#F6F5F2] px-6 py-4 text-xs sm:grid-cols-3 sm:px-8">
                            <div>
                                <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                    Customer
                                </span>
                                <span className="mt-0.5 block font-bold text-zinc-950">
                                    {confirmedOrder.customer_name || "Customer"}
                                </span>
                                <span className="text-zinc-500">
                                    {confirmedOrder.customer_phone ||
                                        confirmedOrder.customer_email ||
                                        "—"}
                                </span>
                            </div>

                            <div>
                                <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                    Fulfillment
                                </span>
                                <span className="mt-0.5 block font-bold text-zinc-950">
                                    {confirmedOrder.delivery_town_or_county ||
                                        confirmedOrder.shipping_address ||
                                        "In-Store Pickup"}
                                </span>
                                <span className="text-zinc-500">
                                    7-day return &amp; exchange eligible
                                </span>
                            </div>

                            <div className="sm:text-right">
                                <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                    Total Payable
                                </span>
                                <span className="mt-0.5 block text-lg font-extrabold text-zinc-950">
                                    {formatKES(confirmedOrder.total_amount)}
                                </span>
                                <span className="uppercase text-zinc-500">
                                    {confirmedOrder.status.replace(/_/g, " ")}
                                </span>
                            </div>
                        </div>

                        {confirmedOrder.items && confirmedOrder.items.length > 0 && (
                            <div className="px-6 py-4 sm:px-8">
                                <ul className="divide-y divide-zinc-100 text-xs">
                                    {confirmedOrder.items.map((item) => {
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
                                                        × {item.quantity}
                                                    </span>
                                                </div>
                                                <span className="font-bold text-zinc-950">
                                                    {formatKES(item.line_total)}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        )}
                    </section>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h2 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            {isAuthenticated ? "My Orders" : "Track Order & Returns"}
                        </h2>
                        <p className="mt-1 text-xs text-zinc-500">
                            Track your Urban Drift deliveries, download PDF receipts, and
                            manage 7-day returns.
                        </p>
                    </div>
                    <Link
                        to="/"
                        className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-zinc-800"
                    >
                        Shop More Drops
                    </Link>
                </div>

                {/* Guest Order Lookup Bar */}
                {!isAuthenticated && (
                    <form
                        onSubmit={handleGuestLookup}
                        className="mt-5 rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-5"
                    >
                        <p className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                            Guest Order Lookup
                        </p>
                        <p className="mt-0.5 text-xs text-zinc-500">
                            Checked out as a guest? Enter your Order Number and the M-Pesa
                            phone number or email used at checkout.
                        </p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-3">
                            <input
                                type="text"
                                required
                                value={guestOrderNumber}
                                onChange={(e) =>
                                    setGuestOrderNumber(e.target.value.toUpperCase())
                                }
                                placeholder="Order Number (e.g., UD-20261211-1234)"
                                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs uppercase text-zinc-950"
                            />
                            <input
                                type="text"
                                required
                                value={guestContact}
                                onChange={(e) => setGuestContact(e.target.value)}
                                placeholder="Phone (0712345678) or Email"
                                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-950"
                            />
                            <button
                                type="submit"
                                disabled={lookingUpGuest}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-zinc-800 disabled:opacity-50"
                            >
                                <Search className="h-3.5 w-3.5" />
                                {lookingUpGuest ? "Searching..." : "Find Order"}
                            </button>
                        </div>
                    </form>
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
                        {[1, 2].map((n) => (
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
                            No orders to display
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">
                            {isAuthenticated
                                ? "When you place an order, it will appear right here."
                                : "Enter your Order Number and contact above to view or return a guest order."}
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
                            const canCancel =
                                isAuthenticated && order.status === "pending_payment";
                            const placedDate = order.placed_at ?? order.created_at;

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
                                            {placedDate && (
                                                <p className="text-xs text-zinc-500">
                                                    Placed on{" "}
                                                    {new Date(placedDate).toLocaleDateString(
                                                        "en-KE",
                                                        {
                                                            year: "numeric",
                                                            month: "short",
                                                            day: "numeric",
                                                        }
                                                    )}
                                                </p>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-3">
                                            <span
                                                className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wider ${badgeStyle}`}
                                            >
                                                {order.status.replace(/_/g, " ")}
                                            </span>
                                            <span className="text-base font-extrabold text-zinc-950">
                                                {formatKES(order.total_amount)}
                                            </span>
                                        </div>
                                    </div>

                                    {order.items && order.items.length > 0 && (
                                        <ul className="mt-3 divide-y divide-zinc-100 text-sm">
                                            {order.items.map((item) => {
                                                const itemName =
                                                    (
                                                        item as {
                                                            product_name_snapshot?: string;
                                                            product_name?: string;
                                                        }
                                                    ).product_name_snapshot ?? item.product_name;
                                                const itemSku =
                                                    (
                                                        item as {
                                                            sku_snapshot?: string;
                                                            sku?: string;
                                                        }
                                                    ).sku_snapshot ?? item.sku;

                                                return (
                                                    <li
                                                        key={item.order_item_id}
                                                        className="flex justify-between py-2 text-zinc-700"
                                                    >
                                                        <span>
                                                            {itemName}{" "}
                                                            <span className="text-xs text-zinc-500">
                                                                ({itemSku}) × {item.quantity}
                                                            </span>
                                                        </span>
                                                        <span className="font-semibold text-zinc-900">
                                                            {formatKES(item.line_total)}
                                                        </span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}

                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                                        {order.shipping_address ||
                                            order.delivery_town_or_county ? (
                                            <p className="text-xs text-zinc-500">
                                                Delivery:{" "}
                                                {order.shipping_address ??
                                                    order.delivery_town_or_county}
                                            </p>
                                        ) : (
                                            <span />
                                        )}

                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => downloadOrderReceiptPdf(order)}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-800 transition hover:border-zinc-950"
                                            >
                                                <Download className="h-3.5 w-3.5" />
                                                Receipt PDF
                                            </button>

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
                                {(returnOrder.items ?? []).map((item) => {
                                    const itemName =
                                        (
                                            item as {
                                                product_name_snapshot?: string;
                                                product_name?: string;
                                            }
                                        ).product_name_snapshot ?? item.product_name;
                                    const itemSku =
                                        (
                                            item as {
                                                sku_snapshot?: string;
                                                sku?: string;
                                            }
                                        ).sku_snapshot ?? item.sku;

                                    return (
                                        <div
                                            key={item.order_item_id}
                                            className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2.5 text-xs"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate font-bold text-zinc-950">
                                                    {itemName}
                                                </p>
                                                <p className="text-zinc-500">
                                                    SKU: {itemSku} • Ordered: {item.quantity}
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
                                    );
                                })}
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