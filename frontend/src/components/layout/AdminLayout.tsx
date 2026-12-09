import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import {
    BarChart3,
    Boxes,
    ClipboardList,
    LogOut,
    Receipt,
    Store,
    Tag,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";

interface AdminLayoutProps {
    children: ReactNode;
}
export function AdminLayout({ children }: AdminLayoutProps) {
    const { user, logout, hasPermission } = useAuth();

    const navItems = [
        {
            to: "/admin/orders",
            label: "Orders & Returns",
            icon: ClipboardList,
            visible: true,
        },
        {
            to: "/admin/inventory",
            label: "Inventory & Batches",
            icon: Boxes,
            visible: true,
        },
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
            to: "/admin/pnl",
            label: "Monthly P&L",
            icon: BarChart3,
            visible: hasPermission("report:financial"),
        },
    ];

    return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100 lg:flex">
            <aside className="flex flex-col justify-between border-b border-zinc-800 bg-zinc-900/80 p-4 lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r lg:p-6">
                <div>
                    <div className="flex items-center justify-between lg:block">
                        <div>
                            <span className="text-xs font-semibold uppercase tracking-widest text-amber-400">
                                Urban Drift
                            </span>
                            <h2 className="text-lg font-extrabold text-white">
                                Operations Console
                            </h2>
                        </div>
                        <Link
                            to="/"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800 lg:mt-3"
                        >
                            <Store className="h-3.5 w-3.5 text-amber-400" />
                            <span>Storefront</span>
                        </Link>
                    </div>

                    <nav className="mt-5 flex gap-2 overflow-x-auto pb-1 lg:mt-8 lg:flex-col lg:gap-1.5 lg:overflow-visible lg:pb-0">
                        {navItems
                            .filter((item) => item.visible)
                            .map((item) => {
                                const Icon = item.icon;
                                return (
                                    <NavLink
                                        key={item.to}
                                        to={item.to}
                                        className={({ isActive }) =>
                                            `inline-flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive
                                                ? "bg-amber-400 text-zinc-950 font-semibold"
                                                : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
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

                <div className="mt-4 hidden border-t border-zinc-800 pt-4 lg:block">
                    <p className="truncate text-sm font-medium text-white">
                        {user?.full_name}
                    </p>
                    <p className="truncate text-xs text-zinc-400">{user?.email}</p>
                    <button
                        type="button"
                        onClick={logout}
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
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