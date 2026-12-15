import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
    AlertCircle,
    AlertTriangle,
    ArrowUpRight,
    Boxes,
    CheckCircle2,
    Flame,
    PackageCheck,
    RefreshCw,
    Send,
    Sparkles,
    TrendingDown,
    TrendingUp,
} from "lucide-react";
import {
    askAiBusinessIntelligence,
    fetchAiBusinessIntelligence,
    type BusinessIntelligenceResponse,
} from "../../api/admin";
import { formatKES } from "../../api/catalogue";
import { AdminLayout } from "../../components/layout/AdminLayout";

const QUICK_QUESTIONS = [
    "Which SKUs should I restock first this weeke?",
    "How much capital is Tied up in slow-moving stock?",
    "Compare our In-Store POS vs. Online Storefront sales.",
    "What are our top-selling items and 14-day demand?",
];

export function AiInsightsPage() {
    const [horizonDays, setHorizonDays] = useState<number>(14);
    const [data, setData] = useState<BusinessIntelligenceResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const [skuFilter, setSkuFilter] = useState<
        "all" | "reorder" | "slow_mover" | "class_a"
    >("all");

    const [question, setQuestion] = useState<string>("");
    const [asking, setAsking] = useState<boolean>(false);
    const [qaResult, setQaResult] = useState<{
        question: string;
        answer: string;
        engine: string;
    } | null>(null);

    async function loadIntelligence(days = horizonDays) {
        setLoading(true);
        setError(null);
        try {
            const res = await fetchAiBusinessIntelligence(days);
            setData(res);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to load AI business intelligence."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadIntelligence(horizonDays);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [horizonDays]);

    async function submitQuestion(qText: string) {
        const clean = qText.trim();
        if (!clean || asking) return;
        setAsking(true);
        setError(null);
        try {
            const res = await askAiBusinessIntelligence(clean, horizonDays);
            setQaResult(res);
            setQuestion("");
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Could not answer business intelligence question."
            );
        } finally {
            setAsking(false);
        }
    }

    function handleAskSubmit(e: FormEvent) {
        e.preventDefault();
        submitQuestion(question);
    }

    const filteredSkus = useMemo(() => {
        const list = data?.sku_forecasts ?? [];
        if (skuFilter === "reorder") {
            return list.filter((s) => s.recommended_reorder_qty > 0);
        }
        if (skuFilter === "slow_mover") {
            return list.filter((s) => s.risk_status === "slow_mover");
        }
        if (skuFilter === "class_a") {
            return list.filter((s) => s.abc_class === "A");
        }
        return list;
    }, [data, skuFilter]);

    return (
        <AdminLayout>
            <div className="mx-auto max-w-7xl space-y-6">
                {/* Header & Forecast Horizon Controls */}
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#3B5BFD]">
                            <Sparkles className="h-3.5 w-3.5" />
                            Owner Intelligence Suite
                        </div>
                        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-zinc-950">
                            AI Demand Forecasting &amp; Sales Insights
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500">
                            Predictive SKU velocity, automated reorder quantities, ABC
                            revenue tiering, and live sales diagnostics.
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        <div className="flex rounded-xl border border-zinc-200 bg-white p-1 text-xs font-bold shadow-2xs">
                            {[7, 14, 30].map((d) => (
                                <button
                                    key={d}
                                    type="button"
                                    onClick={() => setHorizonDays(d)}
                                    className={`rounded-lg px-3 py-1.5 transition ${horizonDays === d
                                        ? "bg-[#3B5BFD] text-white"
                                        : "text-zinc-600 hover:text-zinc-950"
                                        }`}
                                >
                                    {d}d Horizon
                                </button>
                            ))}
                        </div>

                        <button
                            type="button"
                            onClick={() => loadIntelligence(horizonDays)}
                            disabled={loading}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-bold text-zinc-700 shadow-2xs hover:bg-zinc-50 disabled:opacity-50"
                        >
                            <RefreshCw
                                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                            />
                            Refresh
                        </button>
                    </div>
                </div>

                {error && (
                    <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                {loading && !data ? (
                    <div className="rounded-2xl border border-zinc-200/70 bg-white p-12 text-center text-xs text-zinc-400">
                        Analyzing sales velocity, batch costs, and stock cover...
                    </div>
                ) : (
                    data && (
                        <>
                            {/* KPI Summary Strip */}
                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                            Projected {horizonDays}d Sales
                                        </span>
                                        <TrendingUp className="h-4 w-4 text-[#3B5BFD]" />
                                    </div>
                                    <p className="mt-2 text-2xl font-extrabold text-zinc-950">
                                        {formatKES(data.kpis.projected_revenue)}
                                    </p>
                                    <p className="mt-1 text-xs text-zinc-500">
                                        ~{data.kpis.projected_units} units · WoW{" "}
                                        <span
                                            className={`font-bold ${data.kpis.wow_growth_pct >= 0
                                                ? "text-emerald-600"
                                                : "text-red-600"
                                                }`}
                                        >
                                            {data.kpis.wow_growth_pct >= 0 ? "+" : ""}
                                            {data.kpis.wow_growth_pct}%
                                        </span>
                                    </p>
                                </div>

                                <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                            Reorder Budget Needed
                                        </span>
                                        <Boxes className="h-4 w-4 text-emerald-600" />
                                    </div>
                                    <p className="mt-2 text-2xl font-extrabold text-zinc-950">
                                        {formatKES(data.kpis.recommended_reorder_budget)}
                                    </p>
                                    <p className="mt-1 text-xs text-zinc-500">
                                        25-day cover target across low-stock SKUs
                                    </p>
                                </div>

                                <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                            Stockout Risk SKUs
                                        </span>
                                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                                    </div>
                                    <p className="mt-2 text-2xl font-extrabold text-zinc-950">
                                        {data.kpis.stockout_risk_count}
                                    </p>
                                    <p className="mt-1 text-xs text-zinc-500">
                                        {data.kpis.critical_restock_count} critical (&le;5 days
                                        left)
                                    </p>
                                </div>

                                <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                            Slow-Moving Capital
                                        </span>
                                        <TrendingDown className="h-4 w-4 text-rose-500" />
                                    </div>
                                    <p className="mt-2 text-2xl font-extrabold text-zinc-950">
                                        {formatKES(data.kpis.slow_mover_capital)}
                                    </p>
                                    <p className="mt-1 text-xs text-zinc-500">
                                        POS {data.kpis.pos_share_pct}% · Web{" "}
                                        {data.kpis.online_share_pct}% (30d)
                                    </p>
                                </div>
                            </div>

                            {/* AI Executive Briefing + Interactive Owner Q&A */}
                            <div className="grid gap-6 lg:grid-cols-12">
                                <div className="rounded-2xl border border-blue-200/80 bg-linear-to-br from-white via-white to-blue-50/50 p-6 shadow-2xs lg:col-span-7">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#3B5BFD]">
                                            <Sparkles className="h-4 w-4" />
                                            AI Executive Briefing
                                        </span>
                                        <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-bold text-zinc-600">
                                            {data.briefing.engine}
                                        </span>
                                    </div>

                                    <p className="mt-3 text-sm font-bold text-zinc-950">
                                        {data.briefing.headline}
                                    </p>

                                    <div className="mt-4 space-y-2.5">
                                        {data.briefing.insights.map((ins, idx) => {
                                            const badgeColor =
                                                ins.severity === "critical"
                                                    ? "bg-red-100 text-red-700"
                                                    : ins.severity === "warning"
                                                        ? "bg-amber-100 text-amber-800"
                                                        : ins.severity === "good"
                                                            ? "bg-emerald-100 text-emerald-700"
                                                            : "bg-blue-100 text-[#3B5BFD]";
                                            return (
                                                <div
                                                    key={idx}
                                                    className="rounded-xl border border-zinc-200/70 bg-white/90 p-3.5"
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <span
                                                            className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${badgeColor}`}
                                                        >
                                                            {ins.category}
                                                        </span>
                                                        <h3 className="text-xs font-bold text-zinc-950">
                                                            {ins.title}
                                                        </h3>
                                                    </div>
                                                    <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                                                        {ins.detail}
                                                    </p>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Ask Urban Drift BI */}
                                <div className="flex flex-col justify-between rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs lg:col-span-5">
                                    <div>
                                        <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-700">
                                            Ask Business Intelligence
                                        </h2>
                                        <p className="mt-1 text-xs text-zinc-500">
                                            Query live inventory velocity, reorder budgets, or
                                            channel performance.
                                        </p>

                                        <div className="mt-3 flex flex-wrap gap-1.5">
                                            {QUICK_QUESTIONS.map((q) => (
                                                <button
                                                    key={q}
                                                    type="button"
                                                    disabled={asking}
                                                    onClick={() => submitQuestion(q)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-[#F4F5F9] px-2.5 py-1.5 text-left text-[11px] font-semibold text-zinc-700 transition hover:border-[#3B5BFD] hover:text-[#3B5BFD] disabled:opacity-50"
                                                >
                                                    <span>{q}</span>
                                                    <ArrowUpRight className="h-3 w-3 shrink-0" />
                                                </button>
                                            ))}
                                        </div>

                                        {qaResult && (
                                            <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 text-xs">
                                                <p className="font-bold text-zinc-900">
                                                    Q: {qaResult.question}
                                                </p>
                                                <p className="mt-1.5 leading-relaxed text-zinc-700">
                                                    {qaResult.answer}
                                                </p>
                                                <span className="mt-2 block text-[10px] font-semibold text-zinc-400">
                                                    Answered by {qaResult.engine}
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    <form
                                        onSubmit={handleAskSubmit}
                                        className="mt-4 flex gap-2 border-t border-zinc-100 pt-4"
                                    >
                                        <input
                                            type="text"
                                            value={question}
                                            onChange={(e) => setQuestion(e.target.value)}
                                            placeholder="Ask about stockouts, margins, or bestsellers..."
                                            className="w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3.5 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                                        />
                                        <button
                                            type="submit"
                                            disabled={asking || !question.trim()}
                                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                                        >
                                            <Send className="h-3.5 w-3.5" />
                                            {asking ? "..." : "Ask"}
                                        </button>
                                    </form>
                                </div>
                            </div>

                            {/* SKU Demand Forecast & Automated Reorder Table */}
                            <div className="rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 p-5">
                                    <div>
                                        <h2 className="text-sm font-extrabold text-zinc-950">
                                            SKU Demand Forecast &amp; Reorder Recommendations
                                        </h2>
                                        <p className="text-xs text-zinc-500">
                                            Recency-weighted daily velocity (50% 7d · 30% 14d ·
                                            20% 30d) with 25-day cover reorder targets.
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap gap-1.5 text-xs font-bold">
                                        {[
                                            { id: "all", label: `All SKUs (${data.sku_forecasts.length})` },
                                            {
                                                id: "reorder",
                                                label: `Reorder Needed (${data.sku_forecasts.filter(
                                                    (s) => s.recommended_reorder_qty > 0
                                                ).length
                                                    })`,
                                            },
                                            {
                                                id: "class_a",
                                                label: "Class A Movers",
                                            },
                                            {
                                                id: "slow_mover",
                                                label: "Slow Movers",
                                            },
                                        ].map((tab) => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() =>
                                                    setSkuFilter(
                                                        tab.id as
                                                        | "all"
                                                        | "reorder"
                                                        | "slow_mover"
                                                        | "class_a"
                                                    )
                                                }
                                                className={`rounded-xl px-3 py-1.5 transition ${skuFilter === tab.id
                                                    ? "bg-[#3B5BFD] text-white"
                                                    : "bg-[#F4F5F9] text-zinc-600 hover:text-zinc-950"
                                                    }`}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                        <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                            <tr>
                                                <th className="px-5 py-3.5">SKU / Product</th>
                                                <th className="px-4 py-3.5">ABC</th>
                                                <th className="px-4 py-3.5">In Stock</th>
                                                <th className="px-4 py-3.5">Velocity / Day</th>
                                                <th className="px-4 py-3.5">
                                                    {horizonDays}d Forecast
                                                </th>
                                                <th className="px-4 py-3.5">Stock Cover</th>
                                                <th className="px-4 py-3.5">Suggested Reorder</th>
                                                <th className="px-5 py-3.5 text-right">
                                                    Est. Restock Cost
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-zinc-100">
                                            {filteredSkus.length === 0 ? (
                                                <tr>
                                                    <td
                                                        colSpan={8}
                                                        className="px-5 py-8 text-center text-zinc-400"
                                                    >
                                                        No SKUs match the selected filter.
                                                    </td>
                                                </tr>
                                            ) : (
                                                filteredSkus.map((sku) => {
                                                    const statusBadge =
                                                        sku.risk_status === "stockout"
                                                            ? {
                                                                label: "Out of Stock",
                                                                cls: "bg-red-100 text-red-700",
                                                                icon: Flame,
                                                            }
                                                            : sku.risk_status === "critical"
                                                                ? {
                                                                    label: `${sku.days_of_cover}d left`,
                                                                    cls: "bg-red-100 text-red-700",
                                                                    icon: AlertTriangle,
                                                                }
                                                                : sku.risk_status === "low"
                                                                    ? {
                                                                        label: `${sku.days_of_cover}d left`,
                                                                        cls: "bg-amber-100 text-amber-800",
                                                                        icon: AlertTriangle,
                                                                    }
                                                                    : sku.risk_status === "slow_mover"
                                                                        ? {
                                                                            label: "Slow Mover",
                                                                            cls: "bg-zinc-100 text-zinc-600",
                                                                            icon: TrendingDown,
                                                                        }
                                                                        : {
                                                                            label:
                                                                                sku.days_of_cover >= 900
                                                                                    ? "Ample"
                                                                                    : `${sku.days_of_cover}d left`,
                                                                            cls: "bg-emerald-100 text-emerald-700",
                                                                            icon: PackageCheck,
                                                                        };
                                                    const Icon = statusBadge.icon;

                                                    return (
                                                        <tr
                                                            key={sku.variant_id}
                                                            className="hover:bg-[#F4F5F9]/60"
                                                        >
                                                            <td className="px-5 py-3.5">
                                                                <p className="font-bold text-zinc-950">
                                                                    {sku.product_name}
                                                                </p>
                                                                <p className="text-[11px] text-zinc-500">
                                                                    {sku.variant_name} ·{" "}
                                                                    <span className="font-mono">
                                                                        {sku.sku}
                                                                    </span>
                                                                </p>
                                                            </td>
                                                            <td className="px-4 py-3.5">
                                                                <span
                                                                    className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${sku.abc_class === "A"
                                                                        ? "bg-blue-100 text-[#3B5BFD]"
                                                                        : sku.abc_class === "B"
                                                                            ? "bg-indigo-50 text-indigo-700"
                                                                            : "bg-zinc-100 text-zinc-600"
                                                                        }`}
                                                                >
                                                                    Class {sku.abc_class}
                                                                </span>
                                                            </td>
                                                            <td className="px-4 py-3.5 font-bold text-zinc-900">
                                                                {sku.available_stock}
                                                            </td>
                                                            <td className="px-4 py-3.5">
                                                                <span className="font-semibold text-zinc-900">
                                                                    {sku.daily_velocity}/day
                                                                </span>
                                                                <span className="block text-[10px] text-zinc-400">
                                                                    {sku.units_30d} sold (30d)
                                                                </span>
                                                            </td>
                                                            <td className="px-4 py-3.5 font-bold text-[#3B5BFD]">
                                                                {sku.forecast_horizon} units
                                                            </td>
                                                            <td className="px-4 py-3.5">
                                                                <span
                                                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusBadge.cls}`}
                                                                >
                                                                    <Icon className="h-3 w-3" />
                                                                    {statusBadge.label}
                                                                </span>
                                                            </td>
                                                            <td className="px-4 py-3.5">
                                                                {sku.recommended_reorder_qty > 0 ? (
                                                                    <span className="rounded-lg bg-blue-50 px-2.5 py-1 font-extrabold text-[#3B5BFD]">
                                                                        +{sku.recommended_reorder_qty}{" "}
                                                                        units
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center gap-1 text-zinc-400">
                                                                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                                                        OK
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="px-5 py-3.5 text-right font-bold text-zinc-900">
                                                                {sku.estimated_reorder_cost > 0
                                                                    ? formatKES(
                                                                        sku.estimated_reorder_cost
                                                                    )
                                                                    : "—"}
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </>
                    )
                )}
            </div>
        </AdminLayout>
    );
}