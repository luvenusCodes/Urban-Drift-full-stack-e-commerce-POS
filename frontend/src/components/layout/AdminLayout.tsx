import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import {
    BarChart3,
    Boxes,
    ClipboardList,
    ExternalLink,
    LogOut,
    Receipt,
    Store,
    Tag,
    Users,
    ShoppingBag,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";

interface AdminLayoutProps {
    children: ReactNode;
}

export function AdminLayout({ children }: AdminLayoutProps) {
    const { user, logout, hasPermission } = useAuth();
    const isOwner = Boolean(
        user?.roles?.some((r) => r.toLowerCase() === "owner")
    );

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
            visible: hasPermission("report:financial"),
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
            visible: true,
        },
    ];

    const financialNavItems = [
        {
            to: "/admin/promotions",
            label: "Promotions",
            icon: Tag,
            visible: true,
        },
        {
            to: "/admin/expenses",
            label: "Expenses",
            icon: Receipt,
            visible: true,
        },
        {
            to: "/admin/staff",
            label: "Staff Accounts",
            icon: Users,
            visible: isOwner,
        },
    ];

    return (
        <div className="min-h-screen bg-[#F4F5F9] text-zinc-900 lg:flex">
            {/* White Left ERP Sidebar */}
            <aside className="flex flex-col justify-between border-b border-zinc-200/80 bg-white p-4 lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r lg:p-6">
                <div>
                    {/* Brand Header */}
                    <div className="flex items-center justify-between lg:block">
                        <div className="flex items-center gap-2.5">
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3B5BFD] text-xs font-extrabold tracking-wider text-white shadow-xs">
                                UD
                            </div>
                            <div>
                                <h2 className="text-base font-extrabold tracking-tight text-zinc-950">
                                    URBAN DRIFT
                                </h2>
                                <span className="block text-[11px] font-medium text-zinc-400">
                                    Operations Console
                                </span>
                            </div>
                        </div>

                        <Link
                            to="/"
                            className="inline-flex items-center justify-between gap-1.5 rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 lg:mt-5 lg:w-full"
                        >
                            <span className="inline-flex items-center gap-2">
                                <Store className="h-3.5 w-3.5 text-[#3B5BFD]" />
                                Storefront
                            </span>
                            <ExternalLink className="h-3 w-3 text-zinc-400" />
                        </Link>
                    </div>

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

                        <div>
                            <p className="hidden px-3 text-[10px] font-bold uppercase tracking-widest text-zinc-400 lg:block">
                                Financial &amp; Team
                            </p>
                            <nav className="flex gap-1.5 lg:mt-2 lg:flex-col">
                                {financialNavItems
                                    .filter((item) => item.visible)
                                    .map((item) => {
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
                    </div>
                </div>

                {/* Owner Profile Card */}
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