import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
    ArrowLeft,
    ArrowUpRight,
    Bell,
    CheckCheck,
    CreditCard,
    Package,
    RotateCcw,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
    fetchCustomerNotification,
    markAllCustomerNotificationRead,
    markCustomerNotificationRead,
    type CustomerNotification,
} from "../../api/orders";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

type CategoryFilter = "all" | "unread" | "order" | "payment" | "return";

function formatTimestamp(iso: string): string {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleString("en-KE", {
        dateStyle: "medium",
        timeStyle: "short",
    });
}

function getCategoryMeta(category?: string | null) {
    const key = (category || "order").toLowerCase();
    if (key === "payment") {
        return {
            label: "Payment",
            badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
            Icon: CreditCard,
        };
    }
    if (key === "return") {
        return {
            label: "Return & Refund",
            badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
            Icon: RotateCcw,
        };
    }
    return {
        label: "Order Update",
        badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
        Icon: Package,
    };
}

export function NotificationsPage() {
    const { isAuthenticated } = useAuth();
    const [SearchParams, setSearchParams] = useSearchParams();
    const selectedId = SearchParams.get("id");

    const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [filter, setFilter] = useState<CategoryFilter>("all");

    const guestEmail =
        typeof window !== "undefined"
            ? localStorage.getItem("ud_guest_email")
            : null;
    const canReceiveAlerts = isAuthenticated || Boolean(guestEmail);

    useEffect(() => {
        if (!canReceiveAlerts) {
            setNotifications([]);
            setLoading(false);
            return;
        }

        let active = true;
        async function load() {
            setLoading(true);
            setError(null);
            try {
                const list = await fetchCustomerNotification(
                    isAuthenticated ? null : guestEmail
                );
                if (!active) return;
                setNotifications(list);

                if (selectedId) {
                    const target = list.find(
                        (n) => n.notification_id === selectedId
                    );
                    if (target && !target.is_read) {
                        setNotifications((prev) =>
                            prev.map((n) =>
                                n.notification_id === selectedId
                                    ? { ...n, is_read: true }
                                    : n
                            )
                        );
                        markCustomerNotificationRead(
                            selectedId,
                            isAuthenticated ? null : guestEmail
                        ).catch(() => { });
                    }
                }
            } catch (err) {
                if (active) {
                    setError(
                        err instanceof Error
                            ? err.message
                            : "Unable to load notifications."
                    );
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void load();
        return () => {
            active = false;
        };
    }, [canReceiveAlerts, isAuthenticated, guestEmail, selectedId]);

    const unreadCount = useMemo(
        () => notifications.filter((n) => !n.is_read).length,
        [notifications]
    );

    const filteredNotifications = useMemo(() => {
        return notifications.filter((n) => {
            if (filter === "unread") return !n.is_read;
            if (filter === "all") return true;
            return (n.category || "order").toLowerCase() === filter;
        });
    }, [notifications, filter]);

    const activeNotification = useMemo(() => {
        if (filteredNotifications.length === 0) return null;
        if (selectedId) {
            const match = filteredNotifications.find(
                (n) => n.notification_id === selectedId
            );
            if (match) return match;
        }
        return filteredNotifications[0];
    }, [filteredNotifications, selectedId]);

    async function handleSelectNotification(item: CustomerNotification) {
        setSearchParams({ id: item.notification_id }, { replace: true });
        if (!item.is_read) {
            setNotifications((prev) =>
                prev.map((n) =>
                    n.notification_id === item.notification_id
                        ? { ...n, is_read: true }
                        : n
                )
            );
            try {
                await markCustomerNotificationRead(
                    item.notification_id,
                    isAuthenticated ? null : guestEmail
                );
            } catch {
                // Ignore read-ack network error
            }
        }
    }

    async function handleMarkAllRead() {
        setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
        try {
            await markAllCustomerNotificationRead(
                isAuthenticated ? null : guestEmail
            );
        } catch {
            // Ignore read-ack network error
        }
    }

    const tabs: { key: CategoryFilter; label: string }[] = [
        { key: "all", label: `All (${notifications.length})` },
        { key: "unread", label: `Unread (${unreadCount})` },
        { key: "order", label: "Orders" },
        { key: "payment", label: "Payments" },
        { key: "return", label: "Returns & Refunds" },
    ];

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
                <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <Link
                            to="/"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-950"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to Storefront
                        </Link>
                        <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-extrabold tracking-tight text-zinc-950">
                            <Bell className="h-6 w-6" />
                            Notifications Center
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            View order confirmations, M-Pesa payment receipts, and return or exchange updates.
                        </p>
                    </div>

                    {canReceiveAlerts && unreadCount > 0 && (
                        <button
                            type="button"
                            onClick={handleMarkAllRead}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-[#F6F5F2] px-4 py-2 text-xs font-bold text-zinc-900 transition hover:border-zinc-950 hover:bg-white"
                        >
                            <CheckCheck className="h-4 w-4 text-[#3B5BFD]" />
                            Mark All as Read
                        </button>
                    )}
                </div>

                {!canReceiveAlerts ? (
                    <div className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-10 text-center">
                        <Bell className="mx-auto h-8 w-8 text-zinc-400" />
                        <h2 className="mt-3 text-base font-bold text-zinc-950">
                            Sign in to view your notifications
                        </h2>
                        <p className="mx-auto mt-1 max-w-md text-xs text-zinc-500">
                            Sign in to your Urban Drift account or place an order to receive live status updates on orders, payments, and returns.
                        </p>
                        <Link
                            to="/login"
                            state={{ from: "/notifications" }}
                            className="mt-5 inline-flex items-center rounded-xl bg-zinc-950 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-zinc-800"
                        >
                            Sign In
                        </Link>
                    </div>
                ) : loading ? (
                    <div className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-12 text-center text-xs font-medium text-zinc-500">
                        Loading notifications...
                    </div>
                ) : error ? (
                    <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-xs font-medium text-red-700">
                        {error}
                    </div>
                ) : (
                    <>
                        {/* Category Filter Tabs */}
                        <div className="mb-6 flex flex-wrap gap-2">
                            {tabs.map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setFilter(tab.key)}
                                    className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${filter === tab.key
                                        ? "bg-zinc-950 text-white"
                                        : "border border-zinc-200 bg-[#F6F5F2] text-zinc-700 hover:border-zinc-400"
                                        }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        {filteredNotifications.length === 0 ? (
                            <div className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-12 text-center">
                                <p className="text-sm font-bold text-zinc-900">
                                    No notifications in this view
                                </p>
                                <p className="mt-1 text-xs text-zinc-500">
                                    Updates for your orders, M-Pesa payments, and return requests will appear here.
                                </p>
                            </div>
                        ) : (
                            <div className="grid gap-6 lg:grid-cols-12">
                                {/* Left List: Notification Feed */}
                                <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white lg:col-span-5">
                                    <ul className="divide-y divide-zinc-100">
                                        {filteredNotifications.map((item) => {
                                            const isSelected =
                                                activeNotification?.notification_id ===
                                                item.notification_id;
                                            const meta = getCategoryMeta(
                                                item.category
                                            );
                                            const Icon = meta.Icon;

                                            return (
                                                <li key={item.notification_id}>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            void handleSelectNotification(
                                                                item
                                                            )
                                                        }
                                                        className={`flex w-full items-start gap-3 px-4 py-4 text-left transition ${isSelected
                                                            ? "bg-[#F6F5F2] ring-1 ring-inset ring-zinc-950"
                                                            : item.is_read
                                                                ? "bg-white hover:bg-zinc-50"
                                                                : "bg-blue-50/40 hover:bg-blue-50/70"
                                                            }`}
                                                    >
                                                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800">
                                                            <Icon className="h-4 w-4" />
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span
                                                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                                                                >
                                                                    {meta.label}
                                                                </span>
                                                                {!item.is_read && (
                                                                    <span className="h-2 w-2 rounded-full bg-[#3B5BFD]" />
                                                                )}
                                                            </div>
                                                            <p className="mt-1.5 truncate text-xs font-extrabold text-zinc-950">
                                                                {item.title}
                                                            </p>
                                                            <p className="mt-0.5 line-clamp-2 text-xs text-zinc-600">
                                                                {item.message}
                                                            </p>
                                                            <p className="mt-1.5 text-[10px] font-medium text-zinc-400">
                                                                {formatTimestamp(
                                                                    item.created_at
                                                                )}
                                                            </p>
                                                        </div>
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>

                                {/* Right Pane: Selected Notification Detail */}
                                <div className="lg:col-span-7">
                                    {activeNotification && (
                                        <div className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-6 sm:p-8">
                                            {(() => {
                                                const meta = getCategoryMeta(
                                                    activeNotification.category
                                                );
                                                const Icon = meta.Icon;
                                                return (
                                                    <>
                                                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
                                                            <div className="flex items-center gap-2.5">
                                                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 text-white">
                                                                    <Icon className="h-5 w-5" />
                                                                </div>
                                                                <div>
                                                                    <span
                                                                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                                                                    >
                                                                        {meta.label}
                                                                    </span>
                                                                    <p className="mt-1 text-xs text-zinc-500">
                                                                        {formatTimestamp(
                                                                            activeNotification.created_at
                                                                        )}
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            {activeNotification.order_number && (
                                                                <span className="rounded-lg border border-zinc-300 bg-white px-3 py-1 font-mono text-xs font-bold text-zinc-900">
                                                                    {
                                                                        activeNotification.order_number
                                                                    }
                                                                </span>
                                                            )}
                                                        </div>

                                                        <h2 className="mt-5 text-lg font-extrabold text-zinc-950">
                                                            {
                                                                activeNotification.title
                                                            }
                                                        </h2>

                                                        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-zinc-700">
                                                            {
                                                                activeNotification.message
                                                            }
                                                        </p>

                                                        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-zinc-200 pt-5">
                                                            <Link
                                                                to={
                                                                    activeNotification.link_path ||
                                                                    "/orders"
                                                                }
                                                                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800"
                                                            >
                                                                <span>
                                                                    {activeNotification.link_path ===
                                                                        "/returns"
                                                                        ? "Open Returns Portal"
                                                                        : "View Order Details"}
                                                                </span>
                                                                <ArrowUpRight className="h-4 w-4" />
                                                            </Link>
                                                        </div>
                                                    </>
                                                );
                                            })()}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </>
                )}
            </main>
        </div>
    );
}