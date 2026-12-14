import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
    Bell,
    CheckCheck,
    LayoutDashboard,
    LogOut,
    Package,
    RotateCcw,
    Search,
    ShoppingBag,
    User,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import {
    fetchCustomerNotification,
    markAllCustomerNotificationRead,
    markCustomerNotificationRead,
    type CustomerNotification,
} from "../../api/orders";

interface StorefrontNavbarProps {
    searchValue?: string;
    onSearchChange?: (val: string) => void;
}

function formatTimeAgo(iso: string): string {
    const diffSec = Math.max(
        1,
        Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
    );
    if (diffSec < 60) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
}

export function StorefrontNavbar({
    searchValue,
    onSearchChange,
}: StorefrontNavbarProps) {
    const { isAuthenticated, isStaff, user, logout } = useAuth();
    const { totalItems } = useCart();
    const navigate = useNavigate();

    const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
    const [notifOpen, setNotifOpen] = useState(false);
    const notifRef = useRef<HTMLDivElement | null>(null);

    const guestEmail =
        typeof window !== "undefined"
            ? localStorage.getItem("ud_guest_email")
            : null;
    const canReceiveAlerts = isAuthenticated || Boolean(guestEmail);

    useEffect(() => {
        if (!canReceiveAlerts) {
            setNotifications([]);
            return;
        }
        let active = true;

        async function loadNotifications() {
            try {
                const list = await fetchCustomerNotification(
                    isAuthenticated ? null : guestEmail
                );
                if (active) setNotifications(list);
            } catch {
                // Non-blocking background poll
            }
        }

        loadNotifications();
        const interval = window.setInterval(loadNotifications, 25000);
        return () => {
            active = false;
            window.clearInterval(interval);
        };
    }, [canReceiveAlerts, isAuthenticated, guestEmail]);

    useEffect(() => {
        function handleOutsideClick(e: MouseEvent) {
            if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
                setNotifOpen(false);
            }
        }
        document.addEventListener("mousedown", handleOutsideClick);
        return () => document.removeEventListener("mousedown", handleOutsideClick);
    }, []);

    const unreadCount = notifications.filter((n) => !n.is_read).length;

    async function handleNotificationClick(item: CustomerNotification) {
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
        setNotifOpen(false);
        navigate(
            `/notifications?id=${encodeURIComponent(item.notification_id)}`
        );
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

    return (
        <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/95 backdrop-blur">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
                {/* Brand Wordmark */}
                <Link to="/" className="flex flex-col leading-none">
                    <span className="text-lg font-extrabold tracking-[0.14em] text-zinc-950">
                        URBAN DRIFT
                    </span>
                    <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.26em] text-zinc-500">
                        Vintage Soul
                    </span>
                </Link>

                {/* Center Navigation Links */}
                <nav className="hidden items-center gap-7 text-sm font-medium text-zinc-600 md:flex">
                    <NavLink
                        to="/"
                        end
                        className={({ isActive }) =>
                            isActive
                                ? "font-semibold text-zinc-950"
                                : "transition hover:text-zinc-950"
                        }
                    >
                        Shop
                    </NavLink>
                    <a
                        href="/#catalog"
                        className="transition hover:text-zinc-950"
                    >
                        New Drops
                    </a>
                    <NavLink
                        to="/about"
                        className={({ isActive }) =>
                            isActive
                                ? "font-semibold text-zinc-950"
                                : "transition hover:text-zinc-950"
                        }
                    >
                        About Us
                    </NavLink>
                    {isAuthenticated && (
                        <NavLink
                            to="/orders"
                            className={({ isActive }) =>
                                isActive
                                    ? "font-semibold text-zinc-950"
                                    : "transition hover:text-zinc-950"
                            }
                        >
                            My Orders
                        </NavLink>
                    )}
                    {isStaff && (
                        <Link
                            to="/admin/pos"
                            className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                        >
                            <LayoutDashboard className="h-3.5 w-3.5" />
                            <span>Admin Console</span>
                        </Link>
                    )}
                </nav>

                {/* Right Utility Icons, Notifications, Return & Bag */}
                <div className="flex items-center gap-2 sm:gap-2.5">
                    {onSearchChange && (
                        <div className="relative hidden sm:block">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                            <input
                                type="search"
                                value={searchValue ?? ""}
                                onChange={(e) => onSearchChange(e.target.value)}
                                placeholder="Search drops..."
                                className="w-44 rounded-full border border-zinc-200 bg-[#F6F5F2] py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder-zinc-400 transition focus:w-56 focus:border-zinc-900 focus:bg-white focus:outline-none"
                            />
                        </div>
                    )}

                    {isAuthenticated && (
                        <Link
                            to="/orders"
                            title="My Orders"
                            className="inline-flex items-center gap-1.5 rounded-full p-2 text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 md:hidden"
                        >
                            <Package className="h-4 w-4" />
                        </Link>
                    )}

                    {/* Customer Notifications Bell */}
                    <div ref={notifRef} className="relative">
                        <button
                            type="button"
                            onClick={() => setNotifOpen((prev) => !prev)}
                            aria-label="Notifications"
                            title="Order & Return Notifications"
                            className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-800 transition hover:border-zinc-900"
                        >
                            <Bell className="h-4 w-4" />
                            {unreadCount > 0 && (
                                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold text-white">
                                    {unreadCount}
                                </span>
                            )}
                        </button>

                        {notifOpen && (
                            <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl sm:w-96">
                                <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
                                    <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                        Notifications
                                    </span>
                                    {unreadCount > 0 && (
                                        <button
                                            type="button"
                                            onClick={handleMarkAllRead}
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B5BFD] hover:underline"
                                        >
                                            <CheckCheck className="h-3.5 w-3.5" />
                                            Mark all read
                                        </button>
                                    )}
                                </div>

                                {!canReceiveAlerts ? (
                                    <div className="px-4 py-6 text-center text-xs text-zinc-500">
                                        <p>
                                            Sign in or place an order to see real-time order and return updates here.
                                        </p>
                                        <Link
                                            to="/login"
                                            onClick={() => setNotifOpen(false)}
                                            className="mt-3 inline-block rounded-full bg-zinc-950 px-4 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800"
                                        >
                                            Sign In
                                        </Link>
                                    </div>
                                ) : notifications.length === 0 ? (
                                    <p className="px-4 py-8 text-center text-xs text-zinc-400">
                                        No notifications yet. Order confirmations and return reviews will appear here.
                                    </p>
                                ) : (
                                    <ul className="max-h-80 divide-y divide-zinc-100 overflow-y-auto">
                                        {notifications.map((item) => (
                                            <li key={item.notification_id}>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleNotificationClick(item)
                                                    }
                                                    className={`w-full px-4 py-3 text-left transition hover:bg-[#F6F5F2] ${item.is_read
                                                        ? "bg-white"
                                                        : "bg-blue-50/40"
                                                        }`}
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <p className="text-xs font-bold text-zinc-950">
                                                            {item.title}
                                                        </p>
                                                        <span className="shrink-0 text-[10px] font-medium text-zinc-400">
                                                            {formatTimeAgo(
                                                                item.created_at
                                                            )}
                                                        </span>
                                                    </div>
                                                    <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                                                        {item.message}
                                                    </p>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}

                                {canReceiveAlerts && (
                                    <div className="border-t border-zinc-100 bg-[#F6F5F2]/70 px-4 py-2.5 text-center">
                                        <Link
                                            to="/notifications"
                                            onClick={() => setNotifOpen(false)}
                                            className="text-xs font-bold text-zinc-900 hover:underline"
                                        >
                                            Open Notifications Center
                                        </Link>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <Link
                        to="/returns"
                        aria-label="Return item"
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 transition hover:border-zinc-900"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Return</span>
                    </Link>

                    <Link
                        to="/cart"
                        aria-label="Shopping bag"
                        className="relative inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 transition hover:border-zinc-900"
                    >
                        <ShoppingBag className="h-4 w-4" />
                        <span className="hidden sm:inline">Bag</span>
                        {totalItems > 0 && (
                            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-zinc-950 px-1.5 text-[11px] font-bold text-white">
                                {totalItems}
                            </span>
                        )}
                    </Link>

                    {isAuthenticated ? (
                        <div className="flex items-center gap-1.5">
                            <span className="hidden items-center gap-1.5 rounded-full bg-[#F6F5F2] px-3 py-1.5 text-xs font-medium text-zinc-700 lg:inline-flex">
                                <User className="h-3.5 w-3.5 text-zinc-500" />
                                {user?.full_name.split(" ")[0]}
                            </span>
                            <button
                                type="button"
                                onClick={logout}
                                title="Sign Out"
                                className="rounded-full p-2 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-950"
                            >
                                <LogOut className="h-4 w-4" />
                            </button>
                        </div>
                    ) : (
                        <Link
                            to="/login"
                            className="rounded-full bg-zinc-950 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800"
                        >
                            Sign In
                        </Link>
                    )}
                </div>
            </div>
        </header>
    );
}