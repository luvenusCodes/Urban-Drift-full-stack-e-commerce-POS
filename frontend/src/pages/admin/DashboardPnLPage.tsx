import { useEffect, useState } from "react";
import { AlertCircle, TrendingDown, TrendingUp } from "lucide-react";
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

    const netRevenue = Number(report?.net_revenue ?? 0);
    const grossProfit = Number(report?.gross_profit ?? 0);
    const netProfit = Number(report?.net_profit ?? 0);

    const grossMarginPct =
        netRevenue > 0 ? ((grossProfit / netRevenue) * 100).toFixed(1) : "0.0";
    const netMarginPct =
        netRevenue > 0 ? ((netProfit / netRevenue) * 100).toFixed(1) : "0.0";

    const yearOptions = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];
    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-white">
                            Monthly Profit & Loss
                        </h1>
                        <p className="mt-1 text-sm text-zinc-400">
                            Revenue, promo discounts, batch COGS, refunds, and operating net income.
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        <select
                            value={month}
                            onChange={(e) => setMonth(Number(e.target.value))}
                            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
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
                            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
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
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                        <span>{error}</span>
                    </div>
                )}

                {loading || !report ? (
                    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {[1, 2, 3, 4].map((n) => (
                            <div
                                key={n}
                                className="h-28 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60"
                            />
                        ))}
                    </div>
                ) : (
                    <>
                        {/* Top KPI Cards */}
                        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
                                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                                    Net Revenue
                                </span>
                                <p className="mt-2 text-2xl font-extrabold text-white">
                                    {formatKES(report.net_revenue)}
                                </p>
                                <span className="mt-1 block text-xs text-zinc-500">
                                    Gross: {formatKES(report.gross_revenue)}
                                </span>
                            </div>

                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
                                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                                    Gross Profit
                                </span>
                                <p className="mt-2 text-2xl font-extrabold text-amber-400">
                                    {formatKES(report.gross_profit)}
                                </p>
                                <span className="mt-1 block text-xs text-zinc-400">
                                    Gross Margin: {grossMarginPct}%
                                </span>
                            </div>

                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
                                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                                    Operating Expenses
                                </span>
                                <p className="mt-2 text-2xl font-extrabold text-zinc-200">
                                    {formatKES(report.total_expenses)}
                                </p>
                                <span className="mt-1 block text-xs text-zinc-500">
                                    Excludes voided entries
                                </span>
                            </div>

                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
                                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                                    Net Profit
                                </span>
                                <div className="mt-2 flex items-center gap-2">
                                    <p
                                        className={`text-2xl font-extrabold ${netProfit >= 0 ? "text-emerald-400" : "text-red-400"
                                            }`}
                                    >
                                        {formatKES(report.net_profit)}
                                    </p>
                                    {netProfit >= 0 ? (
                                        <TrendingUp className="h-5 w-5 text-emerald-400" />
                                    ) : (
                                        <TrendingDown className="h-5 w-5 text-red-400" />
                                    )}
                                </div>
                                <span className="mt-1 block text-xs text-zinc-400">
                                    Net Margin: {netMarginPct}%
                                </span>
                            </div>
                        </div>

                        {/* Statement Breakdown Table */}
                        <div className="mt-8 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70">
                            <div className="border-b border-zinc-800 bg-zinc-900 px-6 py-4">
                                <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-200">
                                    Income Statement Breakdown —{" "}
                                    {MONTHS.find((m) => m.value === month)?.label} {year}
                                </h2>
                            </div>

                            <div className="divide-y divide-zinc-800 px-6 text-sm">
                                <div className="flex justify-between py-3.5">
                                    <span className="text-zinc-300">Gross Merchandise Sales</span>
                                    <span className="font-medium text-white">
                                        {formatKES(report.gross_revenue)}
                                    </span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-400">
                                    <span>Less: Promotional Discounts</span>
                                    <span>−{formatKES(report.total_discounts)}</span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-400">
                                    <span>Less: Customer Refunds</span>
                                    <span>−{formatKES(report.total_refunds)}</span>
                                </div>

                                <div className="flex justify-between bg-zinc-950/50 py-3.5 font-semibold text-white">
                                    <span>Net Revenue</span>
                                    <span>{formatKES(report.net_revenue)}</span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-400">
                                    <span>Less: Cost of Goods Sold (COGS)</span>
                                    <span>−{formatKES(report.total_cogs)}</span>
                                </div>

                                <div className="flex justify-between bg-zinc-950/50 py-3.5 font-semibold text-amber-400">
                                    <span>Gross Profit</span>
                                    <span>{formatKES(report.gross_profit)}</span>
                                </div>

                                <div className="flex justify-between py-3.5 text-zinc-400">
                                    <span>Less: Operating Expenses</span>
                                    <span>−{formatKES(report.total_expenses)}</span>
                                </div>

                                <div className="flex justify-between py-4 text-base font-extrabold">
                                    <span className="text-white">Net Operating Income</span>
                                    <span
                                        className={
                                            netProfit >= 0 ? "text-emerald-400" : "text-red-400"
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