import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
    AlertTriangle,
    BarChart3,
    Bell,
    Boxes,
    ClipboardList,
    ExternalLink,
    LogOut,
    Receipt,
    ShoppingBag,
    Store,
    Tag,
    Users,
    Sparkles,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchAdminProducts } from "../../api/admin";

interface AdminLayoutProps {
    children: ReactNode;
}

interface OutOfStockAlertItem {
    productId: string;
    productName: string;
    variantId: string;
    variantName: string;
    sku: string;
}

export function AdminLayout({ children }: AdminLayoutProps) {
    const { user, logout, hasPermission } = useAuth();
    const navigate = useNavigate();
    const isOwner = Boolean(
        user?.roles?.some((r) => r.toLowerCase() === "owner")
    );

    const [outOfStockItems, setOutOfStockItems] = useState<OutOfStockAlertItem[]>([]);
    const [notifOpen, setNotifOpen] = useState(false);
    const notifRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!isOwner) return;
        let active = true;

        async function loadOutOfStock() {
            try {
                const prods = await fetchAdminProducts();
                if (!active) return;
                const depleted: OutOfStockAlertItem[] = [];
                for (const p of prods) {
                    if (p.status !== "active") continue;
                    for (const v of p.variants ?? []) {
                        if (v.is_active && Number(v.available_stock ?? 0) <= 0) {
                            depleted.push({
                                productId: p.product_id,
                                productName: p.name,
                                variantId: v.variant_id,
                                variantName: v.variant_name || "Standard",
                                sku: v.sku,
                            });
                        }
                    }
                }
                setOutOfStockItems(depleted);
            } catch {
                // Non-blocking background check
            }
        }

        loadOutOfStock();
        const timer = window.setInterval(loadOutOfStock, 30000);
        return () => {
            active = false;
            window.clearInterval(timer);
        };
    }, [isOwner]);

    useEffect(() => {
        function handleOutsideClick(e: MouseEvent) {
            if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
                setNotifOpen(false);
            }
        }
        document.addEventListener("mousedown", handleOutsideClick);
        return () => document.removeEventListener("mousedown", handleOutsideClick);
    }, []);

    const menuNavItems = [
        {
            to: "/admin/pos",
            label: "POS Checkout",
            icon: ShoppingBag,
            visible: true,
        },
        {
            to: "/admin/pnl",
            label: "Dashboard & P&L",
            icon: BarChart3,
            visible: isOwner && hasPermission("report:financial"),
        },
        {
            to: "/admin/pnl",
            label: "Dashboard & P&L",
            icon: BarChart3,
            visible: isOwner && hasPermission("report:financial"),
        },
        {
            to: "/admin/ai-insights",
            label: "AI Insights",
            icon: Sparkles,
            visible: isOwner && hasPermission("report:financial"),
        },
        {
            to: "/admin/orders",
            label: "Orders & Returns",
            icon: ClipboardList,
            visible: true,
        },
        {
            to: "/admin/inventory",
            label: "Catalog & Stock",
            icon: Boxes,
            visible: isOwner,
        },
    ];

    const financialNavItems = [
        {
            to: "/admin/promotions",
            label: "Promotions",
            icon: Tag,
            visible: isOwner,
        },
        {
            to: "/admin/expenses",
            label: "Expenses",
            icon: Receipt,
            visible: isOwner,
        },
        {
            to: "/admin/staff",
            label: "Staff Accounts",
            icon: Users,
            visible: isOwner,
        },
    ].filter((item) => item.visible);

    return (
        <div className="min-h-screen bg-[#F4F5F9] text-zinc-900 lg:flex">
            {/* White Left ERP Sidebar */}
            <aside className="flex flex-col justify-between border-b border-zinc-200/80 bg-white p-4 lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r lg:p-6">
                <div>
                    {/* Brand Header + Owner Out-of-Stock Bell */}
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3B5BFD] text-xs font-extrabold tracking-wider text-white shadow-xs">
                                UD
                            </div>
                            <div>
                                <h2 className="text-base font-extrabold tracking-tight text-zinc-950">
                                    URBAN DRIFT
                                </h2>
                                <span className="block text-[11px] font-medium text-zinc-400">
                                    {isOwner ? "Owner Console" : "Staff POS Console"}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                            {isOwner && (
                                <div ref={notifRef} className="relative">
                                    <button
                                        type="button"
                                        onClick={() => setNotifOpen((prev) => !prev)}
                                        title={
                                            outOfStockItems.length > 0
                                                ? `${outOfStockItems.length} out-of-stock item(s)`
                                                : "Stock notifications"
                                        }
                                        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-[#F4F5F9] text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100"
                                    >
                                        <Bell
                                            className={`h-4 w-4 ${outOfStockItems.length > 0
                                                ? "text-red-600"
                                                : "text-zinc-600"
                                                }`}
                                        />
                                        {outOfStockItems.length > 0 && (
                                            <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold text-white shadow-xs">
                                                {outOfStockItems.length}
                                            </span>
                                        )}
                                    </button>

                                    {notifOpen && (
                                        <div className="absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xl lg:left-0 lg:right-auto">
                                            <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                                                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-zinc-900">
                                                    <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                                                    Out-of-Stock Alerts
                                                </span>
                                                <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                                    {outOfStockItems.length} SKU
                                                    {outOfStockItems.length === 1 ? "" : "s"}
                                                </span>
                                            </div>

                                            {outOfStockItems.length === 0 ? (
                                                <p className="py-5 text-center text-xs text-zinc-400">
                                                    All active catalog items are in stock.
                                                </p>
                                            ) : (
                                                <>
                                                    <ul className="mt-2 max-h-60 divide-y divide-zinc-100 overflow-y-auto text-xs">
                                                        {outOfStockItems.map((item) => (
                                                            <li
                                                                key={item.variantId}
                                                                className="py-2"
                                                            >
                                                                <p className="font-bold text-zinc-900">
                                                                    {item.productName}
                                                                </p>
                                                                <p className="font-mono text-[11px] text-red-600">
                                                                    {item.variantName} ({item.sku}) · 0 left
                                                                </p>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setNotifOpen(false);
                                                            navigate("/admin/inventory");
                                                        }}
                                                        className="mt-2.5 w-full rounded-xl bg-[#3B5BFD] py-2 text-center text-xs font-bold text-white hover:bg-blue-700"
                                                    >
                                                        Restock in Catalog &amp; Stock
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            <Link
                                to="/"
                                className="inline-flex items-center justify-between gap-1.5 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 lg:hidden"
                            >
                                <Store className="h-3.5 w-3.5 text-[#3B5BFD]" />
                                Storefront
                            </Link>
                        </div>
                    </div>

                    <Link
                        to="/"
                        className="mt-5 hidden w-full items-center justify-between gap-1.5 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 lg:inline-flex"
                    >
                        <span className="inline-flex items-center gap-2">
                            <Store className="h-3.5 w-3.5 text-[#3B5BFD]" />
                            Storefront
                        </span>
                        <ExternalLink className="h-3 w-3 text-zinc-400" />
                    </Link>

                    {/* Grouped Navigation */}
                    <div className="mt-5 flex gap-4 overflow-x-auto pb-1 lg:mt-7 lg:block lg:space-y-6 lg:overflow-visible lg:pb-0">
                        <div>
                            <p className="hidden px-3 text-[10px] font-bold uppercase tracking-widest text-zinc-400 lg:block">
                                Menu
                            </p>
                            <nav className="flex gap-1.5 lg:mt-2 lg:flex-col">
                                {menuNavItems
                                    .filter((item) => item.visible)
                                    .map((item) => {
                                        const Icon = item.icon;
                                        return (
                                            <NavLink
                                                key={item.to}
                                                to={item.to}
                                                className={({ isActive }) =>
                                                    `inline-flex shrink-0 items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${isActive
                                                        ? "bg-[#3B5BFD] text-white shadow-sm"
                                                        : "text-zinc-600 hover:bg-[#F4F5F9] hover:text-zinc-950"
                                                    }`
                                                }
                                            >
                                                <span className="inline-flex items-center gap-2.5">
                                                    <Icon className="h-4 w-4" />
                                                    <span>{item.label}</span>
                                                </span>
                                                {item.to === "/admin/inventory" &&
                                                    outOfStockItems.length > 0 && (
                                                        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                                            {outOfStockItems.length}
                                                        </span>
                                                    )}
                                            </NavLink>
                                        );
                                    })}
                            </nav>
                        </div>

                        {financialNavItems.length > 0 && (
                            <div>
                                <p className="hidden px-3 text-[10px] font-bold uppercase tracking-widest text-zinc-400 lg:block">
                                    Financial &amp; Team
                                </p>
                                <nav className="flex gap-1.5 lg:mt-2 lg:flex-col">
                                    {financialNavItems.map((item) => {
                                        const Icon = item.icon;
                                        return (
                                            <NavLink
                                                key={item.to}
                                                to={item.to}
                                                className={({ isActive }) =>
                                                    `inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${isActive
                                                        ? "bg-[#3B5BFD] text-white shadow-sm"
                                                        : "text-zinc-600 hover:bg-[#F4F5F9] hover:text-zinc-950"
                                                    }`
                                                }
                                            >
                                                <Icon className="h-4 w-4" />
                                                <span>{item.label}</span>
                                            </NavLink>
                                        );
                                    })}
                                </nav>
                            </div>
                        )}
                    </div>
                </div>

                {/* User Profile Card */}
                <div className="mt-6 hidden rounded-2xl border border-zinc-200/80 bg-[#F4F5F9] p-3.5 lg:block">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white">
                            {(user?.full_name || "O").charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-zinc-950">
                                {user?.full_name}
                            </p>
                            <p className="truncate text-[11px] text-zinc-500">
                                {user?.email}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={logout}
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:text-zinc-950"
                    >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign Out</span>
                    </button>
                </div>
            </aside>

            <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8">{children}</main>
        </div>
    );
}