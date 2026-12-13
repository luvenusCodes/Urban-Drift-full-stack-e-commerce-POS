import calendar
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.expenses_reports import (
    ExpenseCategoryBreakdown,
    ExpenseCategoryCreate,
    ExpenseCategoryResponse,
    ExpenseCreateRequest,
    ExpenseResponse,
    ExpenseVoidRequest,
    MonthlyPnLResponse,
)


async def create_expense_category(
    db: AsyncSession,
    payload: ExpenseCategoryCreate,
) -> ExpenseCategoryResponse:
    try:
        res = await db.execute(
            text("""
                INSERT INTO expense_categories (name, description, is_active)
                VALUES (:name, :description, :is_active)
                RETURNING expense_category_id, name, description, is_active, created_at, updated_at
            """),
            {
                "name": payload.name,
                "description": payload.description,
                "is_active": payload.is_active,
            },
        )
        row = res.mappings().one()
        await db.commit()
        return ExpenseCategoryResponse(**dict(row))
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Expense category '{payload.name}' already exists.",
        ) from exc


async def list_expense_categories(
    db: AsyncSession,
    active_only: bool = False,
) -> list[ExpenseCategoryResponse]:
    where_sql = "WHERE is_active = TRUE" if active_only else ""
    res = await db.execute(
        text(f"""
            SELECT expense_category_id, name, description, is_active, created_at, updated_at
            FROM expense_categories
            {where_sql}
            ORDER BY name ASC
        """)
    )
    return [ExpenseCategoryResponse(**dict(r)) for r in res.mappings().all()]


async def create_expense(
    db: AsyncSession,
    payload: ExpenseCreateRequest,
    recorded_by: UUID,
) -> ExpenseResponse:
    cat_res = await db.execute(
        text("SELECT name, is_active FROM expense_categories WHERE expense_category_id = :cid"),
        {"cid": payload.expense_category_id},
    )
    cat = cat_res.mappings().first()
    if not cat:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense category not found.",
        )
    if not cat["is_active"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Expense category is inactive.",
        )

    res = await db.execute(
        text("""
            INSERT INTO expenses (
                expense_category_id, title, amount, payment_method,
                receipt_reference, incurred_date, notes, status, recorded_by
            )
            VALUES (
                :expense_category_id, :title, :amount, :payment_method,
                :receipt_reference, COALESCE(:incurred_date, CURRENT_DATE),
                :notes, 'recorded', :recorded_by
            )
            RETURNING expense_id, expense_category_id, title, amount, payment_method,
                      receipt_reference, incurred_date, notes, status,
                      void_reason, voided_by, voided_at, recorded_by, created_at, updated_at
        """),
        {
            "expense_category_id": payload.expense_category_id,
            "title": payload.title,
            "amount": Decimal(payload.amount),
            "payment_method": payload.payment_method,
            "receipt_reference": payload.receipt_reference,
            "incurred_date": payload.incurred_date,
            "notes": payload.notes,
            "recorded_by": recorded_by,
        },
    )
    row = dict(res.mappings().one())
    await db.commit()
    return ExpenseResponse(**row, category_name=cat["name"])


async def list_expenses(
    db: AsyncSession,
    category_id: UUID | None = None,
    status_filter: str | None = None,
    include_voided: bool = True,
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[ExpenseResponse]:
    conditions: list[str] = []
    params: dict[str, Any] = {"limit": limit, "offset": offset}

    if category_id is not None:
        conditions.append("e.expense_category_id = :category_id")
        params["category_id"] = category_id
    if status_filter is not None:
        conditions.append("e.status = :status")
        params["status"] = status_filter
    elif not include_voided:
        conditions.append("e.status = 'recorded'")
    if start_date is not None:
        conditions.append("e.incurred_date >= :start_date")
        params["start_date"] = start_date
    if end_date is not None:
        conditions.append("e.incurred_date <= :end_date")
        params["end_date"] = end_date

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    res = await db.execute(
        text(f"""
            SELECT
                e.expense_id,
                e.expense_category_id,
                ec.name AS category_name,
                e.title,
                e.amount,
                e.payment_method,
                e.receipt_reference,
                e.incurred_date,
                e.notes,
                e.status,
                e.void_reason,
                e.voided_by,
                e.voided_at,
                e.recorded_by,
                e.created_at,
                e.updated_at
            FROM expenses e
            JOIN expense_categories ec ON ec.expense_category_id = e.expense_category_id
            {where_sql}
            ORDER BY e.incurred_date DESC, e.created_at DESC
            LIMIT :limit OFFSET :offset
        """),
        params,
    )
    return [ExpenseResponse(**dict(r)) for r in res.mappings().all()]


async def void_expense(
    db: AsyncSession,
    expense_id: UUID,
    payload: ExpenseVoidRequest,
    voided_by: UUID,
) -> ExpenseResponse:
    res = await db.execute(
        text("""
            UPDATE expenses e
            SET status = 'voided',
                void_reason = :void_reason,
                voided_by = :voided_by,
                voided_at = NOW(),
                updated_at = NOW()
            FROM expense_categories ec
            WHERE e.expense_id = :expense_id
              AND e.expense_category_id = ec.expense_category_id
              AND e.status = 'recorded'
            RETURNING e.expense_id, e.expense_category_id, ec.name AS category_name,
                      e.title, e.amount, e.payment_method, e.receipt_reference,
                      e.incurred_date, e.notes, e.status, e.void_reason,
                      e.voided_by, e.voided_at, e.recorded_by, e.created_at, e.updated_at
        """),
        {
            "expense_id": expense_id,
            "void_reason": payload.void_reason,
            "voided_by": voided_by,
        },
    )
    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recorded expense not found or already voided.",
        )
    await db.commit()
    return ExpenseResponse(**dict(row))


async def get_monthly_pnl(
    db: AsyncSession,
    year: int,
    month: int,
) -> MonthlyPnLResponse:
    last_day = calendar.monthrange(year, month)[1]
    start_dt = date(year, month, 1)
    end_dt = date(year, month, last_day)

    sales_res = await db.execute(
        text("""
            SELECT
                COUNT(*) AS orders_count,
                COALESCE(SUM(subtotal_amount), 0) AS gross_sales,
                COALESCE(SUM(discount_amount), 0) AS discounts_total,
                COALESCE(SUM(delivery_fee), 0) AS delivery_fees_collected
            FROM orders
            WHERE status NOT IN ('pending_payment', 'cancelled')
              AND (placed_at AT TIME ZONE 'Africa/Nairobi')::date BETWEEN :start_dt AND :end_dt
        """),
        {"start_dt": start_dt, "end_dt": end_dt},
    )
    sales = sales_res.mappings().one()

    ref_res = await db.execute(
        text("""
            SELETE
                COALESCE((
                    SELECT SUM(amount)
                    FROM refunds
                    WHERE (refunded_at AT TIME ZONE 'Africa/Nairobi')::date BETWEEN :start_dt AND :end_dt
                ), 0)
                +
                COALESCE((
                    SELECT SUM(COALESCE(ri.quantity_returned, 1) * oi.unit_price)
                    FROM return_requests rr
                    JOIN return_items ri ON ri.return_id = rr.return_id
                    JOIN order_items oi ON oi.order_item_id = ri.order_item_id
                    WHERE rr.status = 'approved'
                        AND COALESCE(rr.resolution_type, 'refund') = 'refund'
                        AND NOT EXISTS (
                            SELECT 1 FROM refunds r WHERE r.return_id = rr.return_id
                        )
                        AND (COALESCE(rr.reviewed_at, rr.crreated_at) AT TIME ZONE 'Africa/Nairobi')::date
                            BETWEEN :start_dt AND :end_dt
                ), 0) AS refunds_total
        """),
        {"start_dt": start_dt, "end_dt": end_dt},
    )
    refunds_total = Decimal(ref_res.scalar_one()).quantize(Decimal("0.01"))

    cogs_res = await db.execute(
        text("""
            WITH variant_avg_cost AS (
                SELECT
                    variant_id,
                    CASE
                        WHEN SUM(initial_quantity) > 0
                        THEN SUM(initial_quantity * unit_cost) / SUM(initial_quantity)
                        ELSE 0
                    END AS avg_unit_cost
                FROM inventory_batches
                GROUP BY variant_id
            )
            SELECT COALESCE(SUM(oi.quantity * COALESCE(vac.avg_unit_cost, 0)), 0) AS total_cogs
            FROM order_items oi
            JOIN orders o ON o.order_id = oi.order_id
            LEFT JOIN variant_avg_cost vac ON vac.variant_id = oi.variant_id
            WHERE o.status NOT IN ('pending_payment', 'cancelled', 'refunded')
              AND (o.placed_at AT TIME ZONE 'Africa/Nairobi')::date BETWEEN :start_dt AND :end_dt
        """),
        {"start_dt": start_dt, "end_dt": end_dt},
    )
    estimated_cogs = Decimal(cogs_res.scalar_one()).quantize(Decimal("0.01"))

    exp_res = await db.execute(
        text("""
            SELECT
                ec.expense_category_id,
                ec.name AS category_name,
                COALESCE(SUM(e.amount), 0) AS total_amount
            FROM expenses e
            JOIN expense_categories ec ON ec.expense_category_id = e.expense_category_id
            WHERE e.status = 'recorded'
              AND e.incurred_date BETWEEN :start_dt AND :end_dt
            GROUP BY ec.expense_category_id, ec.name
            ORDER BY total_amount DESC
        """),
        {"start_dt": start_dt, "end_dt": end_dt},
    )
    breakdown = [ExpenseCategoryBreakdown(**dict(r)) for r in exp_res.mappings().all()]
    operating_expenses = sum((b.total_amount for b in breakdown), Decimal(0))

    gross_sales = Decimal(sales["gross_sales"])
    discounts_total = Decimal(sales["discounts_total"])
    delivery_fees = Decimal(sales["delivery_fees_collected"])
    net_revenue = (gross_sales - discounts_total + delivery_fees) - refunds_total
    gross_profit = net_revenue - estimated_cogs
    net_profit = gross_profit - operating_expenses

    return MonthlyPnLResponse(
        period=f"{year:04d}-{month:02d}",
        start_date=start_dt,
        end_date=end_dt,
        orders_count=int(sales["orders_count"]),
        gross_sales=gross_sales,
        discounts_total=discounts_total,
        delivery_fees_collected=delivery_fees,
        refunds_total=refunds_total,
        net_revenue=net_revenue,
        estimated_cogs=estimated_cogs,
        gross_profit=gross_profit,
        operating_expenses=operating_expenses,
        net_profit=net_profit,
        expenses_by_category=breakdown,
    )


async def list_all_monthly_pnl(
    db: AsyncSession,
    months_back: int = 12,
) -> list[dict[str, Any]]:
    today = date.today()
    rows: list[dict[str, Any]] = []
    year, month = today.year, today.month
    for _ in range(months_back):
        pnl = await get_monthly_pnl(db, year=year, month=month)
        rows.append(
            {
                "month_start": pnl.start_date.isoformat(),
                "order_count": pnl.orders_count,
                "gross_revenue": float(pnl.gross_sales + pnl.delivery_fees_collected),
                "total_refunds": float(pnl.refunds_total),
                "net_revenue": float(pnl.net_revenue),
                "net_cogs": float(pnl.estimated_cogs),
                "gross_profit": float(pnl.gross_profit),
                "operating_expenses": float(pnl.operating_expenses),
                "net_profit": float(pnl.net_profit),
            }
        )
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    return rows