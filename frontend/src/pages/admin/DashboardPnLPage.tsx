import { useEffect, useState } from "react";
import {
    AlertCircle,
    ArrowDownRight,
    ArrowUpRight,
    DollarSign,
    Receipt,
    ShoppingBag,
    TrendingUp,
} from "lucide-react";
import { fetchMonthlyPnL } from "../../api/finance";
import { formatKES } from "../../api/catalogue";
import type { MonthlyPnLReport } from "../../types/api";
import { AdminLayout } from "../../components/layout/AdminLayout";

const MONTHS = [
    { value: 1, label: "January" },
    { value: 2, label: "February" },
    { value: 3, label: "March" },
    { value: 4, label: "April" },
    { value: 5, label: "May" },
    { value: 6, label: "June" },
    { value: 7, label: "July" },
    { value: 8, label: "August" },
    { value: 9, label: "September" },
    { value: 10, label: "October" },
    { value: 11, label: "November" },
    { value: 12, label: "December" },
];

export function DashboardPnLPage() {
    const now = new Date();
    const [year, setYear] = useState<number>(now.getFullYear());
    const [month, setMonth] = useState<number>(now.getMonth() + 1);

    const [report, setReport] = useState<MonthlyPnLReport | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;

        async function loadPnL() {
            setLoading(true);
            setError(null);
            try {
                const data = await fetchMonthlyPnL(year, month);
                if (active) setReport(data);
            } catch (err) {
                if (active) {
                    setError(
                        err instanceof Error ? err.message : "Failed to load P&L report."
                    );
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        loadPnL();
        return () => {
            active = false;
        };
    }, [year, month]);

    const grossRevenue = Number(report?.gross_revenue ?? 0);
    const netRevenue = Number(report?.net_revenue ?? 0);
    const totalCogs = Number(report?.total_cogs ?? 0);
    const grossProfit = Number(report?.gross_profit ?? 0);
    const totalExpenses = Number(report?.total_expenses ?? 0);
    const netProfit = Number(report?.net_profit ?? 0);

    const grossMarginPct =
        netRevenue > 0 ? ((grossProfit / netRevenue) * 100).toFixed(1) : "0.0";
    const netMarginPct =
        netRevenue > 0 ? ((netProfit / netRevenue) * 100).toFixed(1) : "0.0";

    const maxBarValue = Math.max(
        grossRevenue,
        netRevenue,
        totalCogs,
        totalExpenses,
        Math.abs(netProfit),
        1
    );

    const yearOptions = [
        now.getFullYear() - 1,
        now.getFullYear(),
        now.getFullYear() + 1,
    ];

    const todayLabel = now.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
    });

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                {/* Top Header */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                            Sales & P&L Report
                        </h1>
                        <p className="mt-0.5 text-xs text-zinc-500">
                            {todayLabel} • Real-time Store Financial Overview
                        </p>
                    </div>

                    <div className="flex items-center gap-2 rounded-2xl border border-zinc-200/80 bg-white p-1.5 shadow-2xs">
                        <select
                            value={month}
                            onChange={(e) => setMonth(Number(e.target.value))}
                            className="rounded-xl bg-[#F4F5F9] px-3 py-1.5 text-xs font-semibold text-zinc-800 focus:outline-none"
                        >
                            {MONTHS.map((m) => (
                                <option key={m.value} value={m.value}>
                                    {m.label}
                                </option>
                            ))}
                        </select>

                        <select
                            value={year}
                            onChange={(e) => setYear(Number(e.target.value))}
                            className="rounded-xl bg-[#F4F5F9] px-3 py-1.5 text-xs font-semibold text-zinc-800 focus:outline-none"
                        >
                            {yearOptions.map((y) => (
                                <option key={y} value={y}>
                                    {y}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                {loading || !report ? (
                    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {[1, 2, 3, 4].map((n) => (
                            <div
                                key={n}
                                className="h-32 animate-pulse rounded-2xl bg-white"
                            />
                        ))}
                    </div>
                ) : (
                    <>
                        {/* Top 4 ERP KPI Cards (Royal Cobalt Hero Card + 3 Crisp White Cards) */}
                        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            {/* Hero Card 1: Net Revenue */}
                            <div className="rounded-2xl bg-[#3B5BFD] p-5 text-white shadow-sm">
                                <div className="flex items-center justify-between">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                                        <DollarSign className="h-4 w-4 text-white" />
                                    </div>
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-400/25 px-2.5 py-0.5 text-[11px] font-bold text-emerald-100">
                                        <ArrowUpRight className="h-3 w-3" />
                                        Net Sales
                                    </span>
                                </div>
                                <p className="mt-4 text-xs font-medium text-blue-100">
                                    Net Revenue
                                </p>
                                <p className="mt-1 text-2xl font-extrabold tracking-tight">
                                    {formatKES(report.net_revenue)}
                                </p>
                                <p className="mt-2 text-[11px] text-blue-100/90">
                                    Gross: {formatKES(report.gross_revenue)}
                                </p>
                            </div>

                            {/* Card 2: Gross Profit */}
                            <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                                <div className="flex items-center justify-between">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-[#3B5BFD]">
                                        <ShoppingBag className="h-4 w-4" />
                                    </div>
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                                        +{grossMarginPct}%
                                    </span>
                                </div>
                                <p className="mt-4 text-xs font-medium text-zinc-500">
                                    Gross Profit
                                </p>
                                <p className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-950">
                                    {formatKES(report.gross_profit)}
                                </p>
                                <p className="mt-2 text-[11px] text-zinc-400">
                                    After FIFO COGS ({formatKES(report.total_cogs)})
                                </p>
                            </div>

                            {/* Card 3: Operating Expenses */}
                            <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                                <div className="flex items-center justify-between">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                                        <Receipt className="h-4 w-4" />
                                    </div>
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                                        <ArrowDownRight className="h-3 w-3" />
                                        Overhead
                                    </span>
                                </div>
                                <p className="mt-4 text-xs font-medium text-zinc-500">
                                    Operating Expenses
                                </p>
                                <p className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-950">
                                    {formatKES(report.total_expenses)}
                                </p>
                                <p className="mt-2 text-[11px] text-zinc-400">
                                    Active ledger entries
                                </p>
                            </div>

                            {/* Card 4: Net Profit */}
                            <div className="rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-2xs">
                                <div className="flex items-center justify-between">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                                        <TrendingUp className="h-4 w-4" />
                                    </div>
                                    <span
                                        className={`inline-flex items-center gap-0.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${netProfit >= 0
                                                ? "bg-emerald-100 text-emerald-700"
                                                : "bg-rose-100 text-rose-700"
                                            }`}
                                    >
                                        {netMarginPct}% margin
                                    </span>
                                </div>
                                <p className="mt-4 text-xs font-medium text-zinc-500">
                                    Net Operating Profit
                                </p>
                                <p
                                    className={`mt-1 text-2xl font-extrabold tracking-tight ${netProfit >= 0 ? "text-zinc-950" : "text-rose-600"
                                        }`}
                                >
                                    {formatKES(report.net_profit)}
                                </p>
                                <p className="mt-2 text-[11px] text-zinc-400">
                                    Bottom-line monthly earnings
                                </p>
                            </div>
                        </div>

                        {/* Visual Analytics Row: Bar Comparison + Margin Breakdown */}
                        <div className="mt-6 grid gap-6 lg:grid-cols-12">
                            {/* Left: Financial Pillars Bar Visual */}
                            <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs lg:col-span-7">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h2 className="text-base font-bold text-zinc-950">
                                            Revenue vs. Costs Comparison
                                        </h2>
                                        <p className="text-xs text-zinc-400">
                                            {MONTHS.find((m) => m.value === month)?.label} {year}{" "}
                                            performance breakdown
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-3 text-[11px] font-medium text-zinc-500">
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="h-2.5 w-2.5 rounded-full bg-[#3B5BFD]" />
                                            Inflow
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="h-2.5 w-2.5 rounded-full bg-zinc-300" />
                                            Outflow
                                        </span>
                                    </div>
                                </div>

                                <div className="mt-8 grid grid-cols-5 items-end gap-4 h-44 px-2">
                                    {[
                                        {
                                            label: "Gross Sales",
                                            value: grossRevenue,
                                            color: "bg-[#3B5BFD]",
                                        },
                                        {
                                            label: "Net Rev",
                                            value: netRevenue,
                                            color: "bg-[#5B76FE]",
                                        },
                                        {
                                            label: "Batch COGS",
                                            value: totalCogs,
                                            color: "bg-zinc-300",
                                        },
                                        {
                                            label: "Expenses",
                                            value: totalExpenses,
                                            color: "bg-rose-300",
                                        },
                                        {
                                            label: "Net Profit",
                                            value: Math.max(0, netProfit),
                                            color: "bg-emerald-500",
                                        },
                                    ].map((bar) => {
                                        const pct = Math.max(
                                            8,
                                            Math.round((bar.value / maxBarValue) * 100)
                                        );
                                        return (
                                            <div
                                                key={bar.label}
                                                className="flex h-full flex-col items-center justify-end gap-2"
                                            >
                                                <span className="text-[10px] font-bold text-zinc-600">
                                                    {bar.value >= 1000
                                                        ? `${(bar.value / 1000).toFixed(0)}k`
                                                        : bar.value}
                                                </span>
                                                <div className="flex h-32 w-full items-end justify-center">
                                                    <div
                                                        style={{ height: `${pct}%` }}
                                                        className={`w-8 rounded-t-xl transition-all duration-500 ${bar.color}`}
                                                    />
                                                </div>
                                                <span className="text-center text-[11px] font-medium text-zinc-500">
                                                    {bar.label}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Right: Cost & Margin Distribution */}
                            <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs lg:col-span-5">
                                <h2 className="text-base font-bold text-zinc-950">
                                    Margin & Deductions
                                </h2>
                                <p className="text-xs text-zinc-400">
                                    Share of gross revenue retained as net profit
                                </p>

                                <div className="mt-6 space-y-4">
                                    <div>
                                        <div className="flex justify-between text-xs font-semibold">
                                            <span className="text-zinc-700">Gross Margin</span>
                                            <span className="text-[#3B5BFD]">{grossMarginPct}%</span>
                                        </div>
                                        <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-100">
                                            <div
                                                style={{
                                                    width: `${Math.min(100, Math.max(0, Number(grossMarginPct)))}%`,
                                                }}
                                                className="h-full rounded-full bg-[#3B5BFD]"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <div className="flex justify-between text-xs font-semibold">
                                            <span className="text-zinc-700">Net Profit Margin</span>
                                            <span className="text-emerald-600">{netMarginPct}%</span>
                                        </div>
                                        <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-100">
                                            <div
                                                style={{
                                                    width: `${Math.min(100, Math.max(0, Number(netMarginPct)))}%`,
                                                }}
                                                className="h-full rounded-full bg-emerald-500"
                                            />
                                        </div>
                                    </div>

                                    <div className="pt-2 space-y-2 border-t border-zinc-100 text-xs">
                                        <div className="flex items-center justify-between">
                                            <span className="text-zinc-500">Promo Discounts</span>
                                            <span className="font-bold text-zinc-900">
                                                {formatKES(report.total_discounts)}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-zinc-500">Customer Refunds</span>
                                            <span className="font-bold text-zinc-900">
                                                {formatKES(report.total_refunds)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Itemized Income Statement Card */}
                        <div className="mt-6 overflow-hidden rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                            <div className="border-b border-zinc-100 px-6 py-4">
                                <h2 className="text-sm font-bold text-zinc-950">
                                    Income Statement Breakdown —{" "}
                                    {MONTHS.find((m) => m.value === month)?.label} {year}
                                </h2>
                            </div>

                            <div className="divide-y divide-zinc-100 px-6 text-sm">
                                <div className="flex justify-between py-3.5">
                                    <span className="text-zinc-600">
                                        Gross Merchandise Sales
                                    </span>
                                    <span className="font-semibold text-zinc-950">
                                        {formatKES(report.gross_revenue)}
                                    </span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-500">
                                    <span>Less: Promotional Discounts</span>
                                    <span>−{formatKES(report.total_discounts)}</span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-500">
                                    <span>Less: Customer Refunds</span>
                                    <span>−{formatKES(report.total_refunds)}</span>
                                </div>

                                <div className="flex justify-between bg-[#F4F5F9]/70 px-3 py-3.5 font-bold text-zinc-950 rounded-lg">
                                    <span>Net Revenue</span>
                                    <span>{formatKES(report.net_revenue)}</span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-500">
                                    <span>Less: Cost of Goods Sold (COGS)</span>
                                    <span>−{formatKES(report.total_cogs)}</span>
                                </div>

                                <div className="flex justify-between bg-blue-50/70 px-3 py-3.5 font-bold text-[#3B5BFD] rounded-lg">
                                    <span>Gross Profit</span>
                                    <span>{formatKES(report.gross_profit)}</span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-500">
                                    <span>Less: Operating Expenses</span>
                                    <span>−{formatKES(report.total_expenses)}</span>
                                </div>

                                <div className="flex justify-between py-4 text-base font-extrabold">
                                    <span className="text-zinc-950">Net Operating Income</span>
                                    <span
                                        className={
                                            netProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                                        }
                                    >
                                        {formatKES(report.net_profit)}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </AdminLayout>
    );
}