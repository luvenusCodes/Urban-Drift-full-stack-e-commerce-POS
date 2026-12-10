import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ShoppingBag, Trash2 } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { formatKES } from "../../api/catalogue";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

export function CartPage() {
    const { items, subtotal, updateQuantity, removeItem } = useCart();
    const { isAuthenticated } = useAuth();
    const navigate = useNavigate();

    function handleProceedCheckout() {
        if (!isAuthenticated) {
            navigate("/login", { state: { from: "/checkout" } });
            return;
        }
        navigate("/checkout");
    }

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
                <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                        Shopping Bag
                    </h1>
                    <Link
                        to="/"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-950"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Continue shopping
                    </Link>
                </div>

                {items.length === 0 ? (
                    <div className="mt-8 rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-12 text-center">
                        <ShoppingBag className="mx-auto h-10 w-10 text-zinc-400" />
                        <p className="mt-3 text-base font-bold text-zinc-900">
                            Your bag is empty
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">
                            Explore our latest streetwear drops to add pieces to your bag.
                        </p>
                        <Link
                            to="/"
                            className="mt-5 inline-block rounded-lg bg-zinc-950 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white hover:bg-zinc-800"
                        >
                            Browse Collection
                        </Link>
                    </div>
                ) : (
                    <div className="mt-8 grid gap-8 lg:grid-cols-3">
                        <div className="space-y-3 lg:col-span-2">
                            {items.map((item) => (
                                <div
                                    key={item.variant_id}
                                    className="flex items-center justify-between gap-4 rounded-2xl border border-zinc-200 bg-white p-4"
                                >
                                    <div className="min-w-0 flex-1">
                                        <Link
                                            to={`/products/${item.product_id}`}
                                            className="font-bold text-zinc-950 hover:underline"
                                        >
                                            {item.product_name}
                                        </Link>
                                        <p className="mt-0.5 text-xs text-zinc-500">
                                            SKU: {item.sku}
                                            {item.size ? ` • ${item.size}` : ""}
                                        </p>
                                        <p className="mt-1 text-sm font-bold text-zinc-900">
                                            {formatKES(item.unit_price)}
                                        </p>
                                    </div>

                                    <div className="flex items-center gap-3">
                                        <div className="flex items-center rounded-lg border border-zinc-200 bg-[#F6F5F2]">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    updateQuantity(item.variant_id, item.quantity - 1)
                                                }
                                                className="px-2.5 py-1 text-zinc-700 hover:text-zinc-950"
                                            >
                                                −
                                            </button>
                                            <span className="w-8 text-center text-xs font-bold text-zinc-950">
                                                {item.quantity}
                                            </span>
                                            <button
                                                type="button"
                                                disabled={item.quantity >= item.max_stock}
                                                onClick={() =>
                                                    updateQuantity(item.variant_id, item.quantity + 1)
                                                }
                                                className="px-2.5 py-1 text-zinc-700 hover:text-zinc-950 disabled:opacity-40"
                                            >
                                                +
                                            </button>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => removeItem(item.variant_id)}
                                            aria-label="Remove item"
                                            className="rounded-lg p-2 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="h-fit rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-6">
                            <h2 className="text-sm font-extrabold uppercase tracking-wider text-zinc-950">
                                Order Summary
                            </h2>
                            <div className="mt-4 flex justify-between text-sm text-zinc-600">
                                <span>Subtotal</span>
                                <span className="font-bold text-zinc-950">
                                    {formatKES(subtotal)}
                                </span>
                            </div>
                            <p className="mt-2 text-xs text-zinc-500">
                                Promo codes, delivery address, and M-Pesa Express checkout are
                                completed on the next step.
                            </p>

                            <button
                                type="button"
                                onClick={handleProceedCheckout}
                                className="mt-6 w-full rounded-lg bg-zinc-950 px-4 py-3 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800"
                            >
                                {isAuthenticated
                                    ? "Proceed to Checkout"
                                    : "Sign In to Checkout"}
                            </button>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}