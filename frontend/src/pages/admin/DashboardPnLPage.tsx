import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    AlertCircle,
    ArrowDownRight,
    ArrowUpRight,
    CheckCircle2,
    ChevronRight,
    DollarSign,
    Download,
    Plus,
    Receipt,
    ShoppingBag,
    TrendingUp,
} from "lucide-react";
import {
    fetchAllMonthlyPnL,
    fetchMonthlyPnL,
    type MonthlyPnLRow,
} from "../../api/finance";
import { formatKES } from "../../api/catalogue";
import { useAuth } from "../../context/AuthContext";
import type { MonthlyPnLReport } from "../../types/api";
import { AdminLayout } from "../../components/layout/AdminLayout";
import { InStoreOrderModal } from "../../components/admin/InStoreOrderModal";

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
    const { hasPermission } = useAuth();
    const navigate = useNavigate();
    const canCreatePos = hasPermission("orders:create_in_store");

    const now = new Date();
    const [year, setYear] = useState<number>(now.getFullYear());
    const [month, setMonth] = useState<number>(now.getMonth() + 1);
    const [dashboardTab, setDashboardTab] = useState<
        "overview" | "statement" | "history"
    >("overview");

    const statementRef = useRef<HTMLDivElement | null>(null);
    const historyRef = useRef<HTMLDivElement | null>(null);

    const [report, setReport] = useState<
        (MonthlyPnLReport & { order_count?: number }) | null
    >(null);
    const [historyRows, setHistoryRows] = useState<MonthlyPnLRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [posOpen, setPosOpen] = useState(false);
    const [posFeedback, setPosFeedback] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);

    useEffect(() => {
        let active = true;

        async function loadPnL() {
            setLoading(true);
            setError(null);
            try {
                const [selected, allRows] = await Promise.all([
                    fetchMonthlyPnL(year, month),
                    fetchAllMonthlyPnL(),
                ]);
                if (active) {
                    setReport(selected);
                    setHistoryRows(allRows);
                }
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
    }, [year, month, refreshKey]);

    function handleExportCsv() {
        if (historyRows.length === 0) return;
        const headers = [
            "Month",
            "Orders",
            "Gross Revenue (KES)",
            "Refunds (KES)",
            "Net Revenue (KES)",
            "COGS (KES)",
            "Gross Profit (KES)",
            "Operating Expenses (KES)",
            "Net Profit (KES)",
        ];
        const lines = historyRows.map((r) =>
            [
                r.month_start.slice(0, 7),
                r.order_count,
                r.gross_revenue,
                r.total_refunds,
                r.net_revenue,
                r.net_cogs,
                r.gross_profit,
                r.operating_expenses,
                r.net_profit,
            ].join(",")
        );
        const csv = [headers.join(","), ...lines].join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `urban-drift-pnl-${year}-${String(month).padStart(2, "0")}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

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
                            Sales &amp; P&amp;L Report
                        </h1>
                        <p className="mt-0.5 text-xs text-zinc-500">
                            {todayLabel} • Real-time Store Financial Overview
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        {canCreatePos && (
                            <button
                                type="button"
                                onClick={() => setPosOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-zinc-800"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                New In-Store Sale (POS)
                            </button>
                        )}

                        <button
                            type="button"
                            disabled={historyRows.length === 0}
                            onClick={handleExportCsv}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 shadow-2xs hover:bg-zinc-50 disabled:opacity-40"
                        >
                            <Download className="h-3.5 w-3.5 text-[#3B5BFD]" />
                            Export CSV
                        </button>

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
                </div>

                {/* Interactive Dashboard Tabs */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex rounded-2xl border border-zinc-200/80 bg-white p-1 text-xs font-semibold shadow-2xs">
                        <button
                            type="button"
                            onClick={() => setDashboardTab("overview")}
                            className={`rounded-xl px-4 py-1.5 transition ${dashboardTab === "overview"
                                ? "bg-[#3B5BFD] text-white"
                                : "text-zinc-600 hover:text-zinc-950"
                                }`}
                        >
                            Full Overview
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setDashboardTab("statement");
                                statementRef.current?.scrollIntoView({
                                    behavior: "smooth",
                                    block: "start",
                                });
                            }}
                            className={`rounded-xl px-4 py-1.5 transition ${dashboardTab === "statement"
                                ? "bg-[#3B5BFD] text-white"
                                : "text-zinc-600 hover:text-zinc-950"
                                }`}
                        >
                            Income Statement
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setDashboardTab("history");
                                historyRef.current?.scrollIntoView({
                                    behavior: "smooth",
                                    block: "start",
                                });
                            }}
                            className={`rounded-xl px-4 py-1.5 transition ${dashboardTab === "history"
                                ? "bg-[#3B5BFD] text-white"
                                : "text-zinc-600 hover:text-zinc-950"
                                }`}
                        >
                            Monthly Ledger ({historyRows.length})
                        </button>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                        <button
                            type="button"
                            onClick={() => navigate("/admin/orders")}
                            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 font-semibold text-zinc-700 hover:border-[#3B5BFD] hover:text-[#3B5BFD]"
                        >
                            Orders &amp; Refunds
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate("/admin/expenses")}
                            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 font-semibold text-zinc-700 hover:border-[#3B5BFD] hover:text-[#3B5BFD]"
                        >
                            Expenses Ledger
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate("/admin/inventory")}
                            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 font-semibold text-zinc-700 hover:border-[#3B5BFD] hover:text-[#3B5BFD]"
                        >
                            Stock &amp; Batches
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>

                {posFeedback && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{posFeedback}</span>
                    </div>
                )}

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
                        {/* Clickable Top 4 ERP KPI Cards */}
                        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <button
                                type="button"
                                onClick={() => navigate("/admin/orders")}
                                className="rounded-2xl bg-[#3B5BFD] p-5 text-left text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-blue-700"
                            >
                                <div className="flex items-center justify-between">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                                        <DollarSign className="h-4 w-4 text-white" />
                                    </div>
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-400/25 px-2.5 py-0.5 text-[11px] font-bold text-emerald-100">
                                        <ArrowUpRight className="h-3 w-3" />
                                        {report.order_count ?? 0} Orders
                                    </span>
                                </div>
                                <p className="mt-4 text-xs font-medium text-blue-100">
                                    Net Revenue
                                </p>
                                <p className="mt-1 text-2xl font-extrabold tracking-tight">
                                    {formatKES(report.net_revenue)}
                                </p>
                                <p className="mt-2 flex items-center justify-between text-[11px] text-blue-100/90">
                                    <span>Gross: {formatKES(report.gross_revenue)}</span>
                                    <span className="underline">View Orders →</span>
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => navigate("/admin/inventory")}
                                className="rounded-2xl border border-zinc-200/70 bg-white p-5 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#3B5BFD]"
                            >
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
                                <p className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                                    <span>After FIFO COGS ({formatKES(report.total_cogs)})</span>
                                    <span className="font-semibold text-[#3B5BFD]">Stock →</span>
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => navigate("/admin/expenses")}
                                className="rounded-2xl border border-zinc-200/70 bg-white p-5 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#3B5BFD]"
                            >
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
                                <p className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                                    <span>Active ledger entries</span>
                                    <span className="font-semibold text-[#3B5BFD]">
                                        Expenses →
                                    </span>
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setDashboardTab("statement");
                                    statementRef.current?.scrollIntoView({
                                        behavior: "smooth",
                                        block: "start",
                                    });
                                }}
                                className="rounded-2xl border border-zinc-200/70 bg-white p-5 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#3B5BFD]"
                            >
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
                                <p className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                                    <span>Bottom-line monthly earnings</span>
                                    <span className="font-semibold text-[#3B5BFD]">P&amp;L ↓</span>
                                </p>
                            </button>
                        </div>

                        {/* Visual Analytics Row */}
                        {dashboardTab === "overview" && (
                            <div className="mt-6 grid gap-6 lg:grid-cols-12">
                                <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs lg:col-span-7">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h2 className="text-base font-bold text-zinc-950">
                                                Revenue vs. Costs Comparison
                                            </h2>
                                            <p className="text-xs text-zinc-400">
                                                {MONTHS.find((m) => m.value === month)?.label}{" "}
                                                {year} performance breakdown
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

                                    <div className="mt-8 grid h-44 grid-cols-5 items-end gap-4 px-2">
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

                                <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs lg:col-span-5">
                                    <h2 className="text-base font-bold text-zinc-950">
                                        Margin &amp; Deductions
                                    </h2>
                                    <p className="text-xs text-zinc-400">
                                        Share of gross revenue retained as net profit
                                    </p>

                                    <div className="mt-6 space-y-4">
                                        <div>
                                            <div className="flex justify-between text-xs font-semibold">
                                                <span className="text-zinc-700">Gross Margin</span>
                                                <span className="text-[#3B5BFD]">
                                                    {grossMarginPct}%
                                                </span>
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
                                                <span className="text-zinc-700">
                                                    Net Profit Margin
                                                </span>
                                                <span className="text-emerald-600">
                                                    {netMarginPct}%
                                                </span>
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

                                        <div className="space-y-2 border-t border-zinc-100 pt-2 text-xs">
                                            <button
                                                type="button"
                                                onClick={() => navigate("/admin/promotions")}
                                                className="flex w-full items-center justify-between rounded-lg py-1 hover:bg-zinc-50"
                                            >
                                                <span className="text-zinc-500">
                                                    Promo Discounts
                                                </span>
                                                <span className="font-bold text-zinc-900">
                                                    {formatKES(report.total_discounts)}
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => navigate("/admin/orders")}
                                                className="flex w-full items-center justify-between rounded-lg py-1 hover:bg-zinc-50"
                                            >
                                                <span className="text-zinc-500">
                                                    Customer Refunds
                                                </span>
                                                <span className="font-bold text-rose-600">
                                                    {formatKES(report.total_refunds)}
                                                </span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Itemized Income Statement Card */}
                        {(dashboardTab === "overview" ||
                            dashboardTab === "statement") && (
                                <div
                                    ref={statementRef}
                                    className="mt-6 overflow-hidden rounded-2xl border border-zinc-200/70 bg-white shadow-2xs"
                                >
                                    <div className="border-b border-zinc-100 px-6 py-4">
                                        <h2 className="text-sm font-bold text-zinc-950">
                                            Income Statement Breakdown —{" "}
                                            {MONTHS.find((m) => m.value === month)?.label}{" "}
                                            {year}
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

                                        <button
                                            type="button"
                                            onClick={() => navigate("/admin/orders")}
                                            className="flex w-full justify-between py-3.5 text-left text-zinc-500 transition hover:text-rose-600"
                                        >
                                            <span>Less: Customer Refunds (Click to inspect)</span>
                                            <span className="font-semibold text-rose-600">
                                                −{formatKES(report.total_refunds)}
                                            </span>
                                        </button>

                                        <div className="flex justify-between rounded-lg bg-[#F4F5F9]/70 px-3 py-3.5 font-bold text-zinc-950">
                                            <span>Net Revenue</span>
                                            <span>{formatKES(report.net_revenue)}</span>
                                        </div>

                                        <div className="flex justify-between py-3.5 text-zinc-500">
                                            <span>Less: Cost of Goods Sold (COGS)</span>
                                            <span>−{formatKES(report.total_cogs)}</span>
                                        </div>

                                        <div className="flex justify-between rounded-lg bg-blue-50/70 px-3 py-3.5 font-bold text-[#3B5BFD]">
                                            <span>Gross Profit</span>
                                            <span>{formatKES(report.gross_profit)}</span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => navigate("/admin/expenses")}
                                            className="flex w-full justify-between py-3.5 text-left text-zinc-500 transition hover:text-zinc-950"
                                        >
                                            <span>
                                                Less: Operating Expenses (Click to inspect)
                                            </span>
                                            <span>−{formatKES(report.total_expenses)}</span>
                                        </button>

                                        <div className="flex justify-between py-4 text-base font-extrabold">
                                            <span className="text-zinc-950">
                                                Net Operating Income
                                            </span>
                                            <span
                                                className={
                                                    netProfit >= 0
                                                        ? "text-emerald-600"
                                                        : "text-rose-600"
                                                }
                                            >
                                                {formatKES(report.net_profit)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                        {/* Historical Monthly P&L Ledger Table */}
                        {(dashboardTab === "overview" ||
                            dashboardTab === "history") && (
                                <div
                                    ref={historyRef}
                                    className="mt-6 overflow-hidden rounded-2xl border border-zinc-200/70 bg-white shadow-2xs"
                                >
                                    <div className="border-b border-zinc-100 px-6 py-4">
                                        <h2 className="text-sm font-bold text-zinc-950">
                                            All Recorded Months (Click a row to inspect)
                                        </h2>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                                                <tr>
                                                    <th className="px-5 py-3">Month</th>
                                                    <th className="px-5 py-3">Orders</th>
                                                    <th className="px-5 py-3">Refunds</th>
                                                    <th className="px-5 py-3">Net Revenue</th>
                                                    <th className="px-5 py-3">COGS</th>
                                                    <th className="px-5 py-3">Expenses</th>
                                                    <th className="px-5 py-3 text-right">
                                                        Net Profit
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-zinc-100">
                                                {historyRows.length === 0 ? (
                                                    <tr>
                                                        <td
                                                            colSpan={7}
                                                            className="px-5 py-6 text-center text-zinc-400"
                                                        >
                                                            No monthly financial history yet.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    historyRows.map((row) => {
                                                        const [rYear, rMonth] = row.month_start
                                                            .slice(0, 7)
                                                            .split("-")
                                                            .map(Number);
                                                        return (
                                                            <tr
                                                                key={row.month_start}
                                                                onClick={() => {
                                                                    if (rYear && rMonth) {
                                                                        setYear(rYear);
                                                                        setMonth(rMonth);
                                                                        setDashboardTab("overview");
                                                                    }
                                                                }}
                                                                className="cursor-pointer hover:bg-[#F4F5F9]"
                                                            >
                                                                <td className="px-5 py-3 font-bold text-zinc-900">
                                                                    {row.month_start.slice(0, 7)}
                                                                </td>
                                                                <td className="px-5 py-3 text-zinc-600">
                                                                    {row.order_count}
                                                                </td>
                                                                <td className="px-5 py-3 font-medium text-rose-600">
                                                                    {formatKES(row.total_refunds)}
                                                                </td>
                                                                <td className="px-5 py-3 font-semibold text-zinc-900">
                                                                    {formatKES(row.net_revenue)}
                                                                </td>
                                                                <td className="px-5 py-3 text-zinc-600">
                                                                    {formatKES(row.net_cogs)}
                                                                </td>
                                                                <td className="px-5 py-3 text-zinc-600">
                                                                    {formatKES(
                                                                        row.operating_expenses
                                                                    )}
                                                                </td>
                                                                <td
                                                                    className={`px-5 py-3 text-right font-extrabold ${row.net_profit >= 0
                                                                        ? "text-emerald-600"
                                                                        : "text-rose-600"
                                                                        }`}
                                                                >
                                                                    {formatKES(row.net_profit)}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                    </>
                )}

                <InStoreOrderModal
                    open={posOpen}
                    onClose={() => setPosOpen(false)}
                    onOrderCreated={(orderNumber) => {
                        setPosFeedback(`In-store order ${orderNumber} recorded!`);
                        setRefreshKey((k) => k + 1);
                    }}
                />
            </div>
        </AdminLayout>
    );
}