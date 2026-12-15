from datetime import datetime, timezone
import json
import logging
import math
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings

logger = logging.getLogger(__name__)

LEAD_TIME_DAYS = 4
TARGET_COVER_DAYS = 21


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        return float(val) if val is not None else default
    except (TypeError, ValueError):
        return default


async def _resolve_category_sql(db: AsyncSession) -> tuple[str, str]:
    """Safely resolves the product category table/column in PostgreSQL if present."""
    cols_res = await db.execute(
        text("""
            SELECT table_name, column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name IN ('products', 'categories', 'product_categories')
        """)
    )
    schema: dict[str, set[str]] = {}
    for tbl, col in cols_res.all():
        schema.setdefault(tbl, set()).add(col)

    prod_cols = schema.get("products", set())
    prod_fk = (
        "category_id"
        if "category_id" in prod_cols
        else ("product_category_id" if "product_category_id" in prod_cols else None)
    )
    if not prod_fk:
        return "'General'", ""

    for tbl in ("product_categories", "categories"):
        cat_cols = schema.get(tbl, set())
        if not cat_cols or "name" not in cat_cols:
            continue
        cat_pk = (
            prod_fk
            if prod_fk in cat_cols
            else ("id" if "id" in cat_cols else None)
        )
        if cat_pk:
            return (
                f"COALESCE(c.name, 'General')",
                f"LEFT JOIN {tbl} c ON c.{cat_pk} = p.{prod_fk}",
            )

    return "'General'", ""


async def generate_business_intelligence(
    db: AsyncSession,
    horizon_days: int = 14,
) -> dict[str, Any]:
    cat_select_expr, cat_join_sql = await _resolve_category_sql(db)

    # 1. Sales & channel momentum (last 7d, prior 7d, last 30d)
    sales_summary_res = await db.execute(
        text("""
            SELECT
                COALESCE(SUM(CASE
                    WHEN placed_at >= NOW() - INTERVAL '7 days'
                    THEN total_amount ELSE 0
                END), 0) AS rev_7d,
                COALESCE(SUM(CASE
                    WHEN placed_at >= NOW() - INTERVAL '14 days'
                     AND placed_at < NOW() - INTERVAL '7 days'
                    THEN total_amount ELSE 0
                END), 0) AS rev_prev_7d,
                COALESCE(SUM(CASE
                    WHEN placed_at >= NOW() - INTERVAL '30 days'
                    THEN total_amount ELSE 0
                END), 0) AS rev_30d,
                COUNT(CASE
                    WHEN placed_at >= NOW() - INTERVAL '30 days'
                    THEN 1
                END) AS orders_30d,
                COALESCE(SUM(CASE
                    WHEN placed_at >= NOW() - INTERVAL '30 days' AND channel = 'in_store'
                    THEN total_amount ELSE 0
                END), 0) AS pos_rev_30d,
                COALESCE(SUM(CASE
                    WHEN placed_at >= NOW() - INTERVAL '30 days' AND channel <> 'in_store'
                    THEN total_amount ELSE 0
                END), 0) AS online_rev_30d
            FROM orders
            WHERE status NOT IN ('pending_payment', 'cancelled', 'refunded')
        """)
    )
    s_row = sales_summary_res.mappings().one()

    rev_7d = _safe_float(s_row["rev_7d"])
    rev_prev_7d = _safe_float(s_row["rev_prev_7d"])
    rev_30d = _safe_float(s_row["rev_30d"])
    orders_30d = int(s_row["orders_30d"] or 0)
    pos_rev_30d = _safe_float(s_row["pos_rev_30d"])
    online_rev_30d = _safe_float(s_row["online_rev_30d"])

    wow_growth_pct = (
        round(((rev_7d - rev_prev_7d) / rev_prev_7d) * 100, 1)
        if rev_prev_7d > 0
        else (100.0 if rev_7d > 0 else 0.0)
    )
    aov_30d = round(rev_30d / orders_30d, 2) if orders_30d > 0 else 0.0

    # 2. SKU-level velocity, stock cover, unit cost, and return rates
    sku_res = await db.execute(
        text(f"""
            WITH variant_stock AS (
                SELECT
                    variant_id,
                    COALESCE(SUM(remaining_quantity), 0)::int AS available_stock,
                    CASE
                        WHEN SUM(initial_quantity) > 0
                        THEN SUM(initial_quantity * unit_cost) / SUM(initial_quantity)
                        ELSE 0
                    END AS avg_unit_cost
                FROM inventory_batches
                GROUP BY variant_id
            ),
            variant_sales AS (
                SELECT
                    oi.variant_id,
                    COALESCE(SUM(CASE
                        WHEN o.placed_at >= NOW() - INTERVAL '7 days'
                        THEN oi.quantity ELSE 0
                    END), 0)::int AS units_7d,
                    COALESCE(SUM(CASE
                        WHEN o.placed_at >= NOW() - INTERVAL '14 days'
                        THEN oi.quantity ELSE 0
                    END), 0)::int AS units_14d,
                    COALESCE(SUM(CASE
                        WHEN o.placed_at >= NOW() - INTERVAL '30 days'
                        THEN oi.quantity ELSE 0
                    END), 0)::int AS units_30d,
                    COALESCE(SUM(CASE
                        WHEN o.placed_at >= NOW() - INTERVAL '30 days'
                        THEN oi.line_total ELSE 0
                    END), 0) AS revenue_30d
                FROM order_items oi
                JOIN orders o ON o.order_id = oi.order_id
                WHERE o.status NOT IN ('pending_payment', 'cancelled', 'refunded')
                GROUP BY oi.variant_id
            ),
            variant_returns AS (
                SELECT
                    oi.variant_id,
                    COALESCE(SUM(ri.quantity), 0)::int AS returned_30d
                FROM return_items ri
                JOIN return_requests rr ON rr.return_id = ri.return_id
                JOIN order_items oi ON oi.order_item_id = ri.order_item_id
                WHERE rr.status NOT IN ('rejected', 'cancelled')
                  AND rr.created_at >= NOW() - INTERVAL '30 days'
                GROUP BY oi.variant_id
            )
            SELECT
                pv.variant_id,
                pv.sku,
                pv.variant_name,
                p.product_id,
                p.name AS product_name,
                {cat_select_expr} AS category_name,
                COALESCE(pv.price_override, p.base_price) AS selling_price,
                COALESCE(vs.available_stock, 0) AS available_stock,
                COALESCE(vs.avg_unit_cost, 0) AS avg_unit_cost,
                COALESCE(vsa.units_7d, 0) AS units_7d,
                COALESCE(vsa.units_14d, 0) AS units_14d,
                COALESCE(vsa.units_30d, 0) AS units_30d,
                COALESCE(vsa.revenue_30d, 0) AS revenue_30d,
                COALESCE(vr.returned_30d, 0) AS returned_30d
            FROM product_variants pv
            JOIN products p ON p.product_id = pv.product_id
            {cat_join_sql}
            LEFT JOIN variant_stock vs ON vs.variant_id = pv.variant_id
            LEFT JOIN variant_sales vsa ON vsa.variant_id = pv.variant_id
            LEFT JOIN variant_returns vr ON vr.variant_id = pv.variant_id
            WHERE pv.deleted_at IS NULL
              AND p.deleted_at IS NULL
              AND pv.is_active = TRUE
              AND p.status = 'active'
            ORDER BY COALESCE(vsa.revenue_30d, 0) DESC, p.name ASC
        """)
    )

    raw_skus = [dict(r) for r in sku_res.mappings().all()]
    total_sku_rev_30d = sum(_safe_float(r["revenue_30d"]) for r in raw_skus)

    cumulative_rev = 0.0
    sku_forecasts: list[dict[str, Any]] = []
    category_map: dict[str, dict[str, Any]] = {}

    total_projected_units = 0
    total_projected_revenue = 0.0
    total_reorder_cost = 0.0
    slow_mover_capital = 0.0
    stockout_risk_count = 0
    critical_restock_count = 0

    for row in raw_skus:
        avail = int(row["available_stock"] or 0)
        unit_cost = _safe_float(row["avg_unit_cost"])
        selling_price = _safe_float(row["selling_price"])
        u7 = int(row["units_7d"] or 0)
        u14 = int(row["units_14d"] or 0)
        u30 = int(row["units_30d"] or 0)
        rev30 = _safe_float(row["revenue_30d"])
        ret30 = int(row["returned_30d"] or 0)

        if total_sku_rev_30d > 0 and rev30 > 0:
            share_before = cumulative_rev / total_sku_rev_30d
            cumulative_rev += rev30
            if share_before < 0.70:
                abc_class = "A"
            elif share_before < 0.90:
                abc_class = "B"
            else:
                abc_class = "C"
        else:
            abc_class = "C"

        rate_7 = u7 / 7.0
        rate_14 = u14 / 14.0
        rate_30 = u30 / 30.0
        weighted_daily = (0.50 * rate_7) + (0.30 * rate_14) + (0.20 * rate_30)

        if rate_30 > 0:
            momentum_pct = round(((rate_7 - rate_30) / rate_30) * 100, 1)
        elif rate_7 > 0:
            momentum_pct = 100.0
        else:
            momentum_pct = 0.0

        forecast_7d = math.ceil(weighted_daily * 7) if weighted_daily > 0 else 0
        forecast_14d = math.ceil(weighted_daily * 14) if weighted_daily > 0 else 0
        forecast_30d = math.ceil(weighted_daily * 30) if weighted_daily > 0 else 0
        forecast_horizon = (
            math.ceil(weighted_daily * horizon_days) if weighted_daily > 0 else 0
        )

        days_of_cover = (
            round(avail / weighted_daily, 1)
            if weighted_daily > 0.01
            else (999.0 if avail > 0 else 0.0)
        )

        target_stock = math.ceil(weighted_daily * (TARGET_COVER_DAYS + LEAD_TIME_DAYS))
        recommended_reorder_qty = max(0, target_stock - avail) if weighted_daily > 0.02 else 0
        estimated_reorder_cost = round(recommended_reorder_qty * unit_cost, 2)

        if avail == 0 and weighted_daily > 0:
            risk_status = "stockout"
            stockout_risk_count += 1
            critical_restock_count += 1
        elif weighted_daily > 0.02 and days_of_cover <= 5:
            risk_status = "critical"
            stockout_risk_count += 1
            critical_restock_count += 1
        elif weighted_daily > 0.02 and days_of_cover <= 12:
            risk_status = "low"
            stockout_risk_count += 1
        elif avail > 0 and u30 == 0:
            risk_status = "slow_mover"
            slow_mover_capital += avail * unit_cost
        else:
            risk_status = "healthy"

        margin_pct = (
            round(((selling_price - unit_cost) / selling_price) * 100, 1)
            if selling_price > 0 and unit_cost > 0
            else None
        )
        return_rate_pct = (
            round((ret30 / u30) * 100, 1) if u30 > 0 else 0.0
        )

        total_projected_units += forecast_horizon
        total_projected_revenue += forecast_horizon * selling_price
        total_reorder_cost += estimated_reorder_cost

        cat = row["category_name"]
        if cat not in category_map:
            category_map[cat] = {
                "category_name": cat,
                "sku_count": 0,
                "available_stock": 0,
                "units_sold_30d": 0,
                "revenue_30d": 0.0,
                "projected_units": 0,
            }
        category_map[cat]["sku_count"] += 1
        category_map[cat]["available_stock"] += avail
        category_map[cat]["units_sold_30d"] += u30
        category_map[cat]["revenue_30d"] = round(
            category_map[cat]["revenue_30d"] + rev30, 2
        )
        category_map[cat]["projected_units"] += forecast_horizon

        sku_forecasts.append(
            {
                "variant_id": str(row["variant_id"]),
                "sku": row["sku"],
                "product_name": row["product_name"],
                "variant_name": row["variant_name"] or "Standard",
                "category_name": cat,
                "abc_class": abc_class,
                "selling_price": round(selling_price, 2),
                "unit_cost": round(unit_cost, 2),
                "margin_pct": margin_pct,
                "available_stock": avail,
                "units_7d": u7,
                "units_14d": u14,
                "units_30d": u30,
                "revenue_30d": round(rev30, 2),
                "daily_velocity": round(weighted_daily, 2),
                "momentum_pct": momentum_pct,
                "forecast_7d": forecast_7d,
                "forecast_14d": forecast_14d,
                "forecast_30d": forecast_30d,
                "forecast_horizon": forecast_horizon,
                "days_of_cover": days_of_cover,
                "recommended_reorder_qty": recommended_reorder_qty,
                "estimated_reorder_cost": estimated_reorder_cost,
                "risk_status": risk_status,
                "return_rate_pct": return_rate_pct,
            }
        )

    categories = sorted(
        category_map.values(),
        key=lambda c: c["revenue_30d"],
        reverse=True,
    )

    kpis = {
        "horizon_days": horizon_days,
        "revenue_7d": round(rev_7d, 2),
        "revenue_30d": round(rev_30d, 2),
        "wow_growth_pct": wow_growth_pct,
        "orders_30d": orders_30d,
        "aov_30d": aov_30d,
        "pos_share_pct": round((pos_rev_30d / rev_30d) * 100, 1) if rev_30d > 0 else 0.0,
        "online_share_pct": round((online_rev_30d / rev_30d) * 100, 1) if rev_30d > 0 else 0.0,
        "projected_units": total_projected_units,
        "projected_revenue": round(total_projected_revenue, 2),
        "stockout_risk_count": stockout_risk_count,
        "critical_restock_count": critical_restock_count,
        "recommended_reorder_budget": round(total_reorder_cost, 2),
        "slow_mover_capital": round(slow_mover_capital, 2),
    }

    briefing = await _build_ai_executive_briefing(kpis, sku_forecasts, categories)

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "horizon_days": horizon_days,
        "kpis": kpis,
        "briefing": briefing,
        "categories": categories,
        "sku_forecasts": sku_forecasts,
    }


def _build_deterministic_briefing(
    kpis: dict[str, Any],
    skus: list[dict[str, Any]],
    categories: list[dict[str, Any]],
) -> dict[str, Any]:
    urgent = [s for s in skus if s["risk_status"] in ("stockout", "critical")]
    slow = [s for s in skus if s["risk_status"] == "slow_mover"]
    high_returns = [s for s in skus if s["return_rate_pct"] >= 15.0 and s["units_30d"] >= 2]
    top_sku = skus[0] if skus and skus[0]["revenue_30d"] > 0 else None

    headline = (
        f"Projected {kpis['horizon_days']}-day demand is {kpis['projected_units']} units "
        f"(~KES {int(round(kpis['projected_revenue'])):,}), with {len(urgent)} SKU(s) needing urgent restock."
    )

    insights: list[dict[str, str]] = []

    if urgent:
        names = ", ".join(f"{u['product_name']} ({u['sku']})" for u in urgent[:3])
        insights.append(
            {
                "category": "Restock Priority",
                "severity": "critical",
                "title": f"{len(urgent)} Fast-Moving SKU(s) Below 5 Days of Cover",
                "detail": (
                    f"Prioritize restocking {names}. Estimated restock budget across all "
                    f"low-cover SKUs is KES {int(round(kpis['recommended_reorder_budget'])):,}."
                ),
            }
        )
    else:
        insights.append(
            {
                "category": "Inventory Health",
                "severity": "good",
                "title": "No Immediate Stockout Emergencies",
                "detail": "Active fast-moving SKUs currently hold more than 5 days of projected demand cover.",
            }
        )

    if top_sku:
        insights.append(
            {
                "category": "Sales Driver",
                "severity": "info",
                "title": f"Top Revenue Leader: {top_sku['product_name']} ({top_sku['sku']})",
                "detail": (
                    f"Generated KES {int(round(top_sku['revenue_30d'])):,} over 30 days "
                    f"({top_sku['daily_velocity']} units/day, {top_sku['momentum_pct']:+.1f}% 7d vs 30d trend)."
                ),
            }
        )

    if slow:
        insights.append(
            {
                "category": "Capital Optimization",
                "severity": "warning",
                "title": f"KES {int(round(kpis['slow_mover_capital'])):,} Tied in {len(slow)} Zero-Velocity SKU(s)",
                "detail": (
                    f"Consider bundling or running a targeted promo code on slow movers like "
                    f"{slow[0]['product_name']} ({slow[0]['sku']}) to free up working capital."
                ),
            }
        )

    if high_returns:
        insights.append(
            {
                "category": "Quality & Sizing Alert",
                "severity": "warning",
                "title": f"Elevated Return Rate on {high_returns[0]['product_name']}",
                "detail": (
                    f"{high_returns[0]['return_rate_pct']}% return rate in the past 30 days—review "
                    "size chart accuracy or supplier batch quality."
                ),
            }
        )
    elif categories:
        top_cat = categories[0]
        insights.append(
            {
                "category": "Category & Channel Mix",
                "severity": "info",
                "title": f"{top_cat['category_name']} Leads Store Revenue",
                "detail": (
                    f"Channel split over 30 days: {kpis['pos_share_pct']}% In-Store POS vs. "
                    f"{kpis['online_share_pct']}% Online Storefront (WoW sales {kpis['wow_growth_pct']:+.1f}%)."
                ),
            }
        )

    return {
        "engine": "Urban Drift Predictive Engine",
        "headline": headline,
        "insights": insights,
    }


async def _build_ai_executive_briefing(
    kpis: dict[str, Any],
    skus: list[dict[str, Any]],
    categories: list[dict[str, Any]],
) -> dict[str, Any]:
    fallback = _build_deterministic_briefing(kpis, skus, categories)
    api_key = (settings.GEMINI_API_KEY or "").strip()
    if not api_key:
        return fallback

    compact_context = {
        "kpis": kpis,
        "top_categories": categories[:5],
        "priority_skus": skus[:12],
    }
    prompt = (
        "You are the retail business intelligence advisor for Urban Drift (urbandrift.ke), "
        "a Kenyan fashion/streetwear retail and e-commerce store operating in KES. "
        "Analyze the JSON metrics below and return ONLY valid JSON with keys: "
        '{"headline": string, "insights": [{"category": string, "severity": "critical"|"warning"|"good"|"info", "title": string, "detail": string}]}. '
        "Provide 3 to 4 concrete, data-backed recommendations referencing exact SKUs and KES figures.\n\n"
        f"METRICS:\n{json.dumps(compact_context)}"
    )

    try:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{settings.GEMINI_MODEL}:generateContent?key={api_key}"
        )
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                url,
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {
                        "temperature": 0.2,
                        "responseMimeType": "application/json",
                    },
                },
            )
            if resp.status_code != 200:
                return fallback
            data = resp.json()
            raw_text = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            parsed = json.loads(raw_text)
            if isinstance(parsed.get("headline"), str) and isinstance(
                parsed.get("insights"), list
            ):
                return {
                    "engine": f"Gemini AI ({settings.GEMINI_MODEL})",
                    "headline": parsed["headline"],
                    "insights": parsed["insights"][:4],
                }
    except Exception as exc:
        logger.warning("Gemini BI briefing fallback triggered: %s", exc)

    return fallback


async def answer_bi_question(
    db: AsyncSession,
    question: str,
    horizon_days: int = 14,
) -> dict[str, Any]:
    bi = await generate_business_intelligence(db, horizon_days=horizon_days)
    q = question.strip()
    q_lower = q.lower()
    kpis = bi["kpis"]
    skus = bi["sku_forecasts"]

    api_key = (settings.GEMINI_API_KEY or "").strip()
    if api_key:
        compact_context = {
            "kpis": kpis,
            "categories": bi["categories"][:8],
            "skus": skus[:20],
        }
        prompt = (
            "You are Urban Drift's Owner Business Intelligence Analyst (currency: KES). "
            "Answer the store owner's question concisely in 3-5 sentences using ONLY the live store metrics provided. "
            "Cite exact SKU codes, unit counts, days of cover, and KES figures.\n\n"
            f"QUESTION: {q}\n\nLIVE METRICS:\n{json.dumps(compact_context)}"
        )
        try:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{settings.GEMINI_MODEL}:generateContent?key={api_key}"
            )
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(
                    url,
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {"temperature": 0.2},
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    ans = (
                        data.get("candidates", [{}])[0]
                        .get("content", {})
                        .get("parts", [{}])[0]
                        .get("text", "")
                        .strip()
                    )
                    if ans:
                        return {
                            "question": q,
                            "answer": ans,
                            "engine": f"Gemini AI ({settings.GEMINI_MODEL})",
                        }
        except Exception as exc:
            logger.warning("Gemini BI Q&A fallback triggered: %s", exc)

    if any(w in q_lower for w in ("restock", "reorder", "stockout", "out of stock", "low")):
        needing = [s for s in skus if s["recommended_reorder_qty"] > 0]
        if not needing:
            answer = "All active SKUs currently have sufficient stock cover for the next 21 days."
        else:
            top_list = ", ".join(
                f"{s['product_name']} ({s['sku']}: order {s['recommended_reorder_qty']} units, ~KES {int(round(s['estimated_reorder_cost'])):,})"
                for s in needing[:4]
            )
            answer = (
                f"{len(needing)} SKU(s) require restocking with a total estimated supplier budget of "
                f"KES {int(round(kpis['recommended_reorder_budget'])):,}. Top priorities: {top_list}."
            )
    elif any(w in q_lower for w in ("slow", "dead", "promo", "discount", "clearance")):
        slow = [s for s in skus if s["risk_status"] == "slow_mover"]
        if not slow:
            answer = "You currently have zero dead-stock SKUs—every active variant recorded sales in the past 30 days."
        else:
            items = ", ".join(f"{s['product_name']} ({s['sku']}, {s['available_stock']} units)" for s in slow[:4])
            answer = (
                f"There are {len(slow)} slow-moving SKU(s) holding KES {int(round(kpis['slow_mover_capital'])):,} "
                f"in stock value with zero sales in 30 days: {items}. Running a bundle or 10–15% promo code on these will free cash flow."
            )
    elif any(w in q_lower for w in ("channel", "pos", "online", "web", "margin", "profit")):
        answer = (
            f"Over the past 30 days, Urban Drift generated KES {int(round(kpis['revenue_30d'])):,} across "
            f"{kpis['orders_30d']} paid orders (AOV: KES {int(round(kpis['aov_30d'])):,}). "
            f"In-store POS contributed {kpis['pos_share_pct']}% and Online Storefront contributed {kpis['online_share_pct']}%, "
            f"with week-over-week revenue trending at {kpis['wow_growth_pct']:+.1f}%."
        )
    else:
        top = [s for s in skus if s["units_30d"] > 0][:3]
        top_str = (
            ", ".join(f"{s['product_name']} ({s['sku']}, {s['units_30d']} sold)" for s in top)
            if top
            else "no completed sales yet"
        )
        answer = (
            f"Over the next {horizon_days} days, Urban Drift is projected to move {kpis['projected_units']} units "
            f"(~KES {int(round(kpis['projected_revenue'])):,}). Top 30-day movers: {top_str}. "
            f"Recommended restock budget is KES {int(round(kpis['recommended_reorder_budget'])):,} across {kpis['stockout_risk_count']} low-cover SKU(s)."
        )

    return {
        "question": q,
        "answer": answer,
        "engine": "Urban Drift Predictive Engine",
    }