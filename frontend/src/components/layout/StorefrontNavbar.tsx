import { Link, NavLink } from "react-router-dom";
import {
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

interface StorefrontNavbarProps {
    searchValue?: string;
    onSearchChange?: (val: string) => void;
}

export function StorefrontNavbar({
    searchValue,
    onSearchChange,
}: StorefrontNavbarProps) {
    const { isAuthenticated, isStaff, user, logout } = useAuth();
    const { totalItems } = useCart();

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
                            to="/admin/pnl"
                            className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                        >
                            <LayoutDashboard className="h-3.5 w-3.5" />
                            <span>Admin Console</span>
                        </Link>
                    )}
                </nav>

                {/* Right Utility Icons, Return & Bag */}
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