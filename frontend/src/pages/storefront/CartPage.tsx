import { Link, useNavigate } from "react-router-dom";
import { Trash2, ShoppingBag, ArrowRight } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { formatKES } from "../../api/catalogue";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

export function CartPage() {
    const { items, subtotal, updateQuantity, removeItem, clearCart } = useCart();
    const { isAuthenticated } = useAuth();
    const navigate = useNavigate();

    function handleProceedToCheckout() {
        if (!isAuthenticated) {
            navigate("/login", { state: { from: { pathname: "/checkout" } } });
            return;
        }
        navigate("/checkout");
    }

    return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100">
            <StorefrontNavbar />

            <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
                <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-bold text-white">Your Cart</h1>
                    {items.length > 0 && (
                        <button
                            onClick={clearCart}
                            className="text-xs text-zinc-400 hover:text-red-400"
                        >
                            Clear cart
                        </button>
                    )}
                </div>

                {items.length === 0 ? (
                    <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/40 py-16 text-center">
                        <ShoppingBag className="h-10 w-10 text-zinc-600" />
                        <h2 className="mt-3 text-base font-semibold text-zinc-200">
                            Your cart is empty
                        </h2>
                        <p className="mt-1 text-sm text-zinc-400">
                            Browse the Urban Drift catalogue to add items.
                        </p>
                        <Link
                            to="/"
                            className="mt-5 rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300"
                        >
                            Explore Drops
                        </Link>
                    </div>
                ) : (
                    <div className="mt-6 grid gap-8 lg:grid-cols-3">
                        <div className="space-y-4 lg:col-span-2">
                            {items.map((item) => {
                                const variantLabel = [item.size, item.color]
                                    .filter(Boolean)
                                    .join(" • ");

                                return (
                                    <div
                                        key={item.variant_id}
                                        className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <Link
                                                to={`/products/${item.product_id}`}
                                                className="font-semibold text-white hover:text-amber-400"
                                            >
                                                {item.product_name}
                                            </Link>
                                            <p className="mt-0.5 text-xs text-zinc-400">
                                                {variantLabel ? `${variantLabel} • ` : ""}
                                                SKU: {item.sku}
                                            </p>
                                            <p className="mt-1 text-sm font-medium text-amber-400">
                                                {formatKES(item.unit_price)} each
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-3">
                                            <div className="flex items-center rounded-lg border border-zinc-700 bg-zinc-950">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateQuantity(item.variant_id, item.quantity - 1)
                                                    }
                                                    className="px-2.5 py-1 text-sm text-zinc-300 hover:text-white"
                                                >
                                                    −
                                                </button>
                                                <span className="w-8 text-center text-xs font-semibold">
                                                    {item.quantity}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={item.quantity >= item.max_stock}
                                                    onClick={() =>
                                                        updateQuantity(item.variant_id, item.quantity + 1)
                                                    }
                                                    className="px-2.5 py-1 text-sm text-zinc-300 hover:text-white disabled:opacity-40"
                                                >
                                                    +
                                                </button>
                                            </div>

                                            <div className="w-24 text-right text-sm font-bold text-white">
                                                {formatKES(item.unit_price * item.quantity)}
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => removeItem(item.variant_id)}
                                                title="Remove item"
                                                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="h-fit rounded-xl border border-zinc-800 bg-zinc-900/80 p-6">
                            <h2 className="text-base font-bold text-white">Order Summary</h2>
                            <div className="mt-4 space-y-2 border-b border-zinc-800 pb-4 text-sm">
                                <div className="flex justify-between text-zinc-400">
                                    <span>Subtotal</span>
                                    <span className="font-medium text-white">
                                        {formatKES(subtotal)}
                                    </span>
                                </div>
                                <div className="flex justify-between text-zinc-400">
                                    <span>Promo Discount</span>
                                    <span>Applied at checkout</span>
                                </div>
                            </div>

                            <div className="mt-4 flex items-center justify-between text-base font-bold text-white">
                                <span>Estimated Total</span>
                                <span className="text-amber-400">{formatKES(subtotal)}</span>
                            </div>

                            <button
                                type="button"
                                onClick={handleProceedToCheckout}
                                className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300"
                            >
                                <span>Proceed to Checkout</span>
                                <ArrowRight className="h-4 w-4" />
                            </button>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}