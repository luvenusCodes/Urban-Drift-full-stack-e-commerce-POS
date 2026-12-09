import { Link } from "react-router-dom";
import { ShoppingBag, ShieldCheck, LogOut, User } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";

export function StorefrontNavbar() {
    const { user, isAuthenticated, isStaff, logout } = useAuth();
    const { totalItems } = useCart();

    return (
        <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/90 backdrop-blur">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
                <Link
                    to="/"
                    className="text-lg font-extrabold tracking-wider text-amber-400"
                >
                    URBAN DRIFT
                </Link>

                <nav className="flex items-center gap-4 text-sm sm:gap-6">
                    <Link to="/" className="text-zinc-300 transition hover:text-white">
                        Shop
                    </Link>

                    {isAuthenticated && (
                        <Link
                            to="/orders"
                            className="text-zinc-300 transition hover:text-white"
                        >
                            My Orders
                        </Link>
                    )}

                    {isStaff && (
                        <Link
                            to="/admin"
                            className="inline-flex items-center gap-1.5 text-amber-400 transition hover:text-amber-300"
                        >
                            <ShieldCheck className="h-4 w-4" />
                            <span>Admin</span>
                        </Link>
                    )}

                    <Link
                        to="/cart"
                        className="relative inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-200 transition hover:border-zinc-700 hover:text-white"
                    >
                        <ShoppingBag className="h-4 w-4 text-amber-400" />
                        <span>Cart</span>
                        {totalItems > 0 && (
                            <span className="ml-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-xs font-bold text-zinc-950">
                                {totalItems}
                            </span>
                        )}
                    </Link>

                    {isAuthenticated ? (
                        <div className="flex items-center gap-3">
                            <span className="hidden items-center gap-1 text-zinc-400 sm:inline-flex">
                                <User className="h-3.5 w-3.5" />
                                {user?.full_name.split(" ")[0]}
                            </span>
                            <button
                                onClick={logout}
                                title="Sign out"
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
                            >
                                <LogOut className="h-4 w-4" />
                            </button>
                        </div>
                    ) : (
                        <Link
                            to="/login"
                            className="rounded-lg bg-amber-400 px-3.5 py-1.5 font-semibold text-zinc-950 transition hover:bg-amber-300"
                        >
                            Sign In
                        </Link>
                    )}
                </nav>
            </div>
        </header>
    );
}