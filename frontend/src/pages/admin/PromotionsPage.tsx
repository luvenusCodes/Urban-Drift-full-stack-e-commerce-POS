import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Clock, Plus, Tag, Trash2 } from "lucide-react";
import {
    createPromotion,
    deletePromotion,
    fetchPromotions,
    togglePromotionStatus,
    type Promotion,
} from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import { AdminLayout } from "../../components/layout/AdminLayout";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";

function toLocalDateTimeInput(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
        date.getDate()
    )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function isPromotionExpired(promo: Promotion): boolean {
    if (!promo.expires_at) return false;
    return new Date(promo.expires_at).getTime() <= Date.now();
}

export function PromotionsPage() {
    const [promotions, setPromotions] = useState<Promotion[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    const [code, setCode] = useState("");
    const [description, setDescription] = useState("");
    const [discountType, setDiscountType] = useState<
        "percentage" | "fixed_amount"
    >("percentage");
    const [discountValue, setDiscountValue] = useState("10");
    const [minOrderAmount, setMinOrderAmount] = useState("0");
    const [maxUses, setMaxUses] = useState("50");
    const [startsAt, setStartsAt] = useState(() =>
        toLocalDateTimeInput(new Date())
    );
    const [expiresAt, setExpiresAt] = useState(() => {
        const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        return toLocalDateTimeInput(nextWeek);
    });
    const [creating, setCreating] = useState(false);

    const [promoToDelete, setPromoToDelete] = useState<Promotion | null>(null);
    const [deletingPromo, setDeletingPromo] = useState(false);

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

        if (startsAt && expiresAt && new Date(expiresAt) <= new Date(startsAt)) {
            setError("Expiration date/time must be after the start date/time.");
            return;
        }

        const parsedMaxUses = Math.round(Number(maxUses));
        if (!Number.isFinite(parsedMaxUses) || parsedMaxUses < 1) {
            setError("Max uses is required and must be at least 1.");
            return;
        }

        setCreating(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createPromotion({
                code: code.trim().toUpperCase(),
                description: description.trim() || undefined,
                discount_type: discountType,
                discount_value: Math.round(Number(discountValue)),
                min_order_amount: Math.round(Number(minOrderAmount || 0)),
                max_uses_total: parsedMaxUses,
                starts_at: startsAt ? new Date(startsAt).toISOString() : null,
                expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
                is_active: true,
            });
            setPromotions((prev) => [created, ...prev]);
            setCode("");
            setDescription("");
            setMaxUses("50");
            setFeedback(`Promo code ${created.code} created and scheduled.`);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create promotion."
            );
        } finally {
            setCreating(false);
        }
    }

    async function handleToggleActive(promo: Promotion) {
        if (isPromotionExpired(promo) && !promo.is_active) {
            setError(
                `Promo ${promo.code} has passed its expiration date (${new Date(
                    promo.expires_at!
                ).toLocaleString("en-KE")}) and remains inactive.`
            );
            return;
        }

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

    async function handleConfirmDeletePromo() {
        if (!promoToDelete) return;
        setDeletingPromo(true);
        setError(null);
        setFeedback(null);
        try {
            await deletePromotion(promoToDelete.promotion_id);
            setPromotions((prev) =>
                prev.filter((p) => p.promotion_id !== promoToDelete.promotion_id)
            );
            setFeedback(`Promo code ${promoToDelete.code} deleted.`);
            setPromoToDelete(null);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to delete promotion."
            );
            setPromoToDelete(null);
        } finally {
            setDeletingPromo(false);
        }
    }

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div>
                    <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                        Promotions
                    </h1>
                    <p className="mt-1 text-xs text-zinc-500">
                        Create scheduled percentage or fixed KES discount codes and track
                        redemptions.
                    </p>
                </div>

                {feedback && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{feedback}</span>
                    </div>
                )}

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                <form
                    onSubmit={handleCreatePromo}
                    className="mt-6 rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs"
                >
                    <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                        New Scheduled Promo Code
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
                        <div className="lg:col-span-1">
                            <label className="block text-xs font-medium text-zinc-600">
                                Code *
                            </label>
                            <input
                                type="text"
                                required
                                value={code}
                                onChange={(e) => setCode(e.target.value.toUpperCase())}
                                placeholder="DRIFT15"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-bold uppercase text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div className="lg:col-span-2">
                            <label className="block text-xs font-medium text-zinc-600">
                                Description
                            </label>
                            <input
                                type="text"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Weekend drop launch promo"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Type
                            </label>
                            <select
                                value={discountType}
                                onChange={(e) =>
                                    setDiscountType(
                                        e.target.value as "percentage" | "fixed_amount"
                                    )
                                }
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-2.5 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            >
                                <option value="percentage">Percentage (%)</option>
                                <option value="fixed_amount">Fixed (KES)</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Value *
                            </label>
                            <input
                                type="number"
                                min={1}
                                step={1}
                                required
                                value={discountValue}
                                onChange={(e) => setDiscountValue(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Min Order (KES)
                            </label>
                            <input
                                type="number"
                                min={0}
                                step={1}
                                value={minOrderAmount}
                                onChange={(e) => setMinOrderAmount(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>
                    </div>

                    <div className="mt-4 grid gap-4 border-t border-zinc-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Starts At *
                            </label>
                            <input
                                type="datetime-local"
                                required
                                value={startsAt}
                                onChange={(e) => setStartsAt(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Expires At (Auto-Deactivates)
                            </label>
                            <input
                                type="datetime-local"
                                value={expiresAt}
                                onChange={(e) => setExpiresAt(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Max Uses *
                            </label>
                            <input
                                type="number"
                                required
                                min={1}
                                step={1}
                                value={maxUses}
                                onChange={(e) => setMaxUses(e.target.value)}
                                placeholder="e.g. 50"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div className="flex items-end justify-end">
                            <button
                                type="submit"
                                disabled={creating}
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#3B5BFD] px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:w-auto"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                {creating ? "Creating..." : "Create Promo"}
                            </button>
                        </div>
                    </div>
                </form>

                <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                            <tr>
                                <th className="px-5 py-3.5">Code</th>
                                <th className="px-5 py-3.5">Discount</th>
                                <th className="px-5 py-3.5">Active Window</th>
                                <th className="px-5 py-3.5">Usage</th>
                                <th className="px-5 py-3.5 text-right">Status &amp; Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                            {loading ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        Loading promotions...
                                    </td>
                                </tr>
                            ) : promotions.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        No promo codes created yet.
                                    </td>
                                </tr>
                            ) : (
                                promotions.map((promo) => {
                                    const expired = isPromotionExpired(promo);
                                    const effectivelyActive = promo.is_active && !expired;
                                    const usageCap =
                                        promo.max_uses ?? null;

                                    return (
                                        <tr
                                            key={promo.promotion_id}
                                            className="hover:bg-[#F4F5F9]/60"
                                        >
                                            <td className="px-5 py-3.5">
                                                <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#3B5BFD]">
                                                    <Tag className="h-3.5 w-3.5" />
                                                    {promo.code}
                                                </span>
                                                {promo.description && (
                                                    <p className="text-xs text-zinc-500">
                                                        {promo.description}
                                                    </p>
                                                )}
                                                <p className="text-[11px] text-zinc-400">
                                                    Min order: {formatKES(promo.min_order_amount)}
                                                </p>
                                            </td>
                                            <td className="px-5 py-3.5 font-bold text-zinc-950">
                                                {promo.discount_type === "percentage"
                                                    ? `${promo.discount_value}% OFF`
                                                    : `${formatKES(promo.discount_value)} OFF`}
                                            </td>
                                            <td className="px-5 py-3.5 text-xs text-zinc-600">
                                                <div className="flex items-start gap-1.5">
                                                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                                    <div>
                                                        <div>
                                                            From:{" "}
                                                            {promo.starts_at
                                                                ? new Date(
                                                                    promo.starts_at
                                                                ).toLocaleString("en-KE", {
                                                                    dateStyle: "medium",
                                                                    timeStyle: "short",
                                                                })
                                                                : "Immediate"}
                                                        </div>
                                                        <div
                                                            className={
                                                                expired
                                                                    ? "font-semibold text-red-600"
                                                                    : "text-zinc-500"
                                                            }
                                                        >
                                                            Until:{" "}
                                                            {promo.expires_at
                                                                ? new Date(
                                                                    promo.expires_at
                                                                ).toLocaleString("en-KE", {
                                                                    dateStyle: "medium",
                                                                    timeStyle: "short",
                                                                })
                                                                : "No expiry"}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5 text-xs text-zinc-600">
                                                {promo.current_uses}
                                                {usageCap ? ` / ${usageCap}` : " uses"}
                                            </td>
                                            <td className="px-5 py-3.5 text-right">
                                                <div className="inline-flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleActive(promo)}
                                                        className={`rounded-full px-3 py-1 text-xs font-bold transition ${expired
                                                            ? "bg-red-50 text-red-700"
                                                            : effectivelyActive
                                                                ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                                                                : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"
                                                            }`}
                                                    >
                                                        {expired
                                                            ? "Expired (Inactive)"
                                                            : effectivelyActive
                                                                ? "Active"
                                                                : "Inactive"}
                                                    </button>

                                                    <button
                                                        type="button"
                                                        title={`Delete promo ${promo.code}`}
                                                        onClick={() => setPromoToDelete(promo)}
                                                        className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                <ConfirmDialog
                    open={Boolean(promoToDelete)}
                    danger
                    busy={deletingPromo}
                    title={`Delete Promo Code ${promoToDelete?.code ?? ""}?`}
                    message="This promo code will be permanently deleted and customers will no longer be able to redeem it at checkout."
                    confirmLabel="Yes, Delete Promo"
                    onCancel={() => setPromoToDelete(null)}
                    onConfirm={handleConfirmDeletePromo}
                />
            </div>
        </AdminLayout>
    );
}