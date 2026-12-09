import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Plus, Tag } from "lucide-react";
import {
    createPromotion,
    fetchPromotions,
    togglePromotionStatus,
    type Promotion,
} from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import { AdminLayout } from "../../components/layout/AdminLayout";

export function PromotionsPage() {
    const [promotions, setPromotions] = useState<Promotion[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    // Create form state
    const [code, setCode] = useState("");
    const [description, setDescription] = useState("");
    const [discountType, setDiscountType] = useState<
        "percentage" | "fixed_amount"
    >("percentage");
    const [discountValue, setDiscountValue] = useState("10");
    const [minOrderAmount, setMinOrderAmount] = useState("0");
    const [maxUses, setMaxUses] = useState("");
    const [creating, setCreating] = useState(false);

    async function loadPromos() {
        setLoading(true);
        setError(null);
        try {
            const list = await fetchPromotions();
            setPromotions(list);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to load promotions."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadPromos();
    }, []);

    async function handleCreatePromo(e: FormEvent) {
        e.preventDefault();
        if (!code.trim()) return;

        setCreating(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createPromotion({
                code: code.trim().toUpperCase(),
                description: description.trim() || undefined,
                discount_type: discountType,
                discount_value: Number(discountValue),
                min_order_amount: Number(minOrderAmount || 0),
                max_uses: maxUses ? Number(maxUses) : null,
                is_active: true,
            });
            setPromotions((prev) => [created, ...prev]);
            setCode("");
            setDescription("");
            setMaxUses("");
            setFeedback(`Promo code ${created.code} created and active.`);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create promotion."
            );
        } finally {
            setCreating(false);
        }
    }

    async function handleToggleActive(promo: Promotion) {
        setError(null);
        try {
            const updated = await togglePromotionStatus(
                promo.promotion_id,
                !promo.is_active
            );
            setPromotions((prev) =>
                prev.map((p) => (p.promotion_id === promo.promotion_id ? updated : p))
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to toggle promotion."
            );
        }
    }

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div>
                    <h1 className="text-2xl font-bold text-white">Promotions</h1>
                    <p className="mt-1 text-sm text-zinc-400">
                        Create percentage or fixed KES discount codes and track redemptions.
                    </p>
                </div>

                {feedback && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        <span>{feedback}</span>
                    </div>
                )}

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                        <span>{error}</span>
                    </div>
                )}

                {/* Create Promo Form */}
                <form
                    onSubmit={handleCreatePromo}
                    className="mt-6 rounded-xl border border-zinc-800 bg-zinc-900/70 p-5"
                >
                    <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300">
                        New Promo Code
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
                        <div className="lg:col-span-1">
                            <label className="block text-xs text-zinc-400">Code</label>
                            <input
                                type="text"
                                required
                                value={code}
                                onChange={(e) => setCode(e.target.value.toUpperCase())}
                                placeholder="DRIFT15"
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs uppercase text-white"
                            />
                        </div>

                        <div className="lg:col-span-2">
                            <label className="block text-xs text-zinc-400">Description</label>
                            <input
                                type="text"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Weekend drop launch promo"
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white"
                            />
                        </div>

                        <div>
                            <label className="block text-xs text-zinc-400">Type</label>
                            <select
                                value={discountType}
                                onChange={(e) =>
                                    setDiscountType(
                                        e.target.value as "percentage" | "fixed_amount"
                                    )
                                }
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-white"
                            >
                                <option value="percentage">Percentage (%)</option>
                                <option value="fixed_amount">Fixed (KES)</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs text-zinc-400">Value</label>
                            <input
                                type="number"
                                min={1}
                                step="0.01"
                                required
                                value={discountValue}
                                onChange={(e) => setDiscountValue(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white"
                            />
                        </div>

                        <div>
                            <label className="block text-xs text-zinc-400">
                                Min Order (KES)
                            </label>
                            <input
                                type="number"
                                min={0}
                                value={minOrderAmount}
                                onChange={(e) => setMinOrderAmount(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white"
                            />
                        </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <label className="text-xs text-zinc-400">Max Uses (optional):</label>
                            <input
                                type="number"
                                min={1}
                                value={maxUses}
                                onChange={(e) => setMaxUses(e.target.value)}
                                placeholder="Unlimited"
                                className="w-28 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={creating}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-50"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            {creating ? "Creating..." : "Create Promo"}
                        </button>
                    </div>
                </form>

                {/* Promotions Table */}
                <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/70">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-800 bg-zinc-900 text-xs uppercase text-zinc-400">
                            <tr>
                                <th className="px-4 py-3">Code</th>
                                <th className="px-4 py-3">Discount</th>
                                <th className="px-4 py-3">Min Order</th>
                                <th className="px-4 py-3">Usage</th>
                                <th className="px-4 py-3 text-right">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800">
                            {loading ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                                        Loading promotions...
                                    </td>
                                </tr>
                            ) : promotions.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                                        No promo codes created yet.
                                    </td>
                                </tr>
                            ) : (
                                promotions.map((promo) => (
                                    <tr key={promo.promotion_id} className="hover:bg-zinc-900">
                                        <td className="px-4 py-3">
                                            <span className="inline-flex items-center gap-1.5 font-mono font-bold text-amber-400">
                                                <Tag className="h-3.5 w-3.5" />
                                                {promo.code}
                                            </span>
                                            {promo.description && (
                                                <p className="text-xs text-zinc-400">
                                                    {promo.description}
                                                </p>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 font-medium text-white">
                                            {promo.discount_type === "percentage"
                                                ? `${promo.discount_value}% OFF`
                                                : `${formatKES(promo.discount_value)} OFF`}
                                        </td>
                                        <td className="px-4 py-3 text-xs text-zinc-300">
                                            {formatKES(promo.min_order_amount)}
                                        </td>
                                        <td className="px-4 py-3 text-xs text-zinc-300">
                                            {promo.current_uses}
                                            {promo.max_uses ? ` / ${promo.max_uses}` : " uses"}
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            <button
                                                type="button"
                                                onClick={() => handleToggleActive(promo)}
                                                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${promo.is_active
                                                        ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                                                        : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
                                                    }`}
                                            >
                                                {promo.is_active ? "Active" : "Inactive"}
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </AdminLayout>
    );
}