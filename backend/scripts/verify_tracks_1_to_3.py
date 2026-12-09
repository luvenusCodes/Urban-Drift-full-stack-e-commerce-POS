"""
End-to-end verification script for Urban Drift Backend (Tracks 1, 2, and 3).
Usage:
    python scripts/verify_tracks_1_to_3.py
"""
from datetime import date, datetime, timezone
import os
import secrets
import sys
import httpx

BASE_URL = os.getenv("UD_API_URL", "http://127.0.0.1:8000")
ADMIN_EMAIL = os.getenv("UD_ADMIN_EMAIL", "admin@urbandrift.ke")
ADMIN_PASSWORD = os.getenv("UD_ADMIN_PASSWORD", "Admin@1234")

def fail(step: str, res: httpx.Response) -> None:
    print(f"\n[FAIL] {step} -> HTTP {res.status_code}")
    print(res.text)
    sys.exit(1)

def main() -> None:
    suffix = secrets.token_hex(3).upper()
    now = datetime.now(timezone.utc)

    with httpx.Client(base_url=BASE_URL, timeout=15.0) as client:
        # 0. Authenticate
        print("0. Authenticating as {ADMIN_EMAIL}...")
        login_res = client.post(
            "/auth/login",
            json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, 
        )
        if login_res.status_code != 200:
            fail("POST /auth/login", login_res)

        token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        print(" [OK] Authenticated.")

# Locate an active in-stock variant & batch from catalogue/inventory
# Locate an active product variant & batch from catalogue/inventory
        print("1. Fetching an active in-stock product variant & batch...")
        prod_res = client.get("/catalogue/products", headers=headers)
        if prod_res.status_code != 200:
            fail("Fetch products", prod_res)

        raw_prods = prod_res.json()
        products_list = raw_prods if isinstance(raw_prods, list) else raw_prods.get("items", raw_prods.get("data", []))

        variant_id = None
        unit_price = 0
        for p in products_list:
            if p.get("status") != "active":
                continue
            for v in p.get("variants", []):
                if v.get("is_active", True):
                    # Check batches for this variant to verify remaining_quantity >= 2
                    b_res = client.get(f"/inventory/batches?variant_id={v['variant_id']}", headers=headers)
                    if b_res.status_code == 200:
                        raw_b = b_res.json()
                        b_list = raw_b if isinstance(raw_b, list) else raw_b.get("items", raw_b.get("data", []))
                        total_stock = sum(int(b.get("remaining_quantity", 0)) for b in b_list)
                        if total_stock >= 2:
                            variant_id = v["variant_id"]
                            unit_price = int(float(v.get("price_override") or p["base_price"]))
                            batch_id = b_list[0]["batch_id"]
                            break
                    else:
                        print(f"   [DEBUG] /inventory/batches returned HTTP {b_res.status_code}: {b_res.text}")
            if variant_id:
                break

        if not variant_id:
            print("[SKIP/WARN] Could not find an active variant with remaining_quantity >= 2.")
            sys.exit(1)

        print(f"   [OK] Using variant_id={variant_id}, batch_id={batch_id}, unit_price={unit_price}")

        batch_res = client.get(f"/inventory/batches?variant_id={variant_id}", headers=headers)
        if batch_res.status_code != 200 or not batch_res.json():
            fail("Fetch inventory batches", batch_res)
        raw_var_batches = batch_res.json()
        var_batches = raw_var_batches if isinstance(raw_var_batches, list) else raw_var_batches.get("items", raw_var_batches.get("data", []))
        batch_id = var_batches[0]["batch_id"]
        print(f"   [OK] Using variant_id={variant_id}, batch_id={batch_id}, unit_price={unit_price}")

        # 2. Track 2 - Create & Validate Promotion
        promo_code = f"VERIFY{suffix}"
        print(f"2. Creating & validating promo code {promo_code}...")
        promo_res = client.post(
            "/promotions",
            headers=headers,
            json={
                "code": promo_code.lower(),
                "description": "Automated Track 2 verification promo",
                "discount_type": "percentage",
                "discount_value": 10,
                "min_order_amount": 500,
                "max_uses_total": 5,
            },
        )
        if promo_res.status_code not in (200, 201):
            fail("POST /promotions", promo_res)
        assert promo_res.json()["code"] == promo_code

        val_res = client.post(
            "/promotions/validate",
            headers=headers,
            json={"code": promo_code, "order_subtotal": unit_price * 2},
        )
        if val_res.status_code != 200:
            fail("POST /promotions/validate", val_res)
        expected_discount = int(float(val_res.json()["discount_applied"]))
        print(f" [OK] Promo validated (discount_applied=KES {expected_discount}).")

        # 3. Track 1 + Track 2 - Create Order with Promo Code & pay
        print("3. Creating order with promo_code and recording payment...")
        order_res = client.post(
            "/orders",
            headers=headers,
            json={
                "channel": "in_store",
                "customer_name": "QA Verification Customer",
                "customer_phone": "254708374149",
                "promo_code": promo_code,
                "discount_amount": 0,
                "delivery_fee": 0,
                "handoff_method": "shop_pickup",
                "items": [{"variant_id": variant_id, "quantity": 2}],
            },
        )
        if order_res.status_code != 201:
            fail("POST /orders with prmo_code", order_res)
        order = order_res.json()
        order_id = order["order_id"]
        order_item_id = order["items"][0]["order_item_id"]
        total_amount = int(float(order["total_amount"]))
        assert order["applied_promotion"]["code_snapshot"] == promo_code
        assert int(float(order["discount_amount"])) == expected_discount

        pay_res = client.post(
            f"/orders/{order_id}/payments",
            headers=headers,
            json={
                "payment_method": "cash",
                "amount": total_amount,
                "status": "completed",
                "external_reference": f"QA-{suffix}",
            },
        )
        if pay_res.status_code != 201:
            fail("POST /orders/{id}/payments", pay_res)
        print(f" [OK] Order {order['order_number']} created with promo & paid (KES {total_amount}).")

        # 4. Track 2 - Inventory Adjustment (+1 then -1 net zero)
        print("4. Testing atomic inventory adjustments...")
        adj_up = client.post(
            "/inventory/adjustments",
            headers=headers,
            json={
                "variant_id": variant_id,
                "batch_id": batch_id,
                "movement_type": "adjustment",
                "quantity_delta": 1,
                "notes": f"QA surplus check {suffix}",
            },
        )
        if adj_up.status_code != 201:
            fail("POST /inventory/adjustments (+1)", adj_up)

        adj_down = client.post(
            "/inventory/adjustments",
            headers=headers,
            json={
                "variant_id": variant_id,
                "batch_id": batch_id,
                "movement_type": "adjustment",
                "quantity_delta": -1,
                "notes": f"QA reversal check {suffix}", 
            },
        )
        if adj_down.status_code != 201:
            fail("POST /inventory/adjustments (-1)", adj_down)
        print(" [OK] Inventory adjustmenst (+1 / -1) verified.")

        # 5. Track 3 - Return Request (auto-approve & restock) + Partial Refund
        print("5. Testing return request with restock and refund...")
        ret_res = client.post(
            f"/orders/{order_id}/returns",
            headers=headers,
            json={
                "reason": "Wrong size selected during QA test",
                "auto_approve": True,
                "items": [
                    {
                        "order_item_id": order_item_id,
                        "quantity": 1,
                        "item_condition": "sellable",
                        "restock": True,
                    }
                ],
            },
        )
        if ret_res.status_code != 201:
            fail("POST /orders/{id}/returns", ret_res)
        return_id = ret_res.json()["return_id"]
        assert ret_res.json()["items"][0]["restocked"] is True

        refund_amt = max(1, total_amount // 2)
        ref_res = client.post(
            f"/orders/{order_id}/refunds",
            headers=headers,
            json={
                "return_id": return_id,
                "amount": refund_amt,
                "refund_method": "cash",
                "reason": "Partial return refund QA",
            },
        )
        if ref_res.status_code != 201:
            fail("POST /orders/{id}/refunds", ref_res)
        print(f" [OK] Return restocked and refund (KES {refund_amt}) recorded.")

        # 6. Track 3 - Expense Category, Record Expense, Void Expense, void Expense & Monthly p&l
        print("6. Testing expenses lifecycle & Monthly P&L report...")
        cat_res = client.post(
            "/expense-categories",
            headers=headers,
            json={"name": f"QA Ops {suffix}", "description": "Temporary QA category"},
        )
        if cat_res.status_code != 201:
            fail("POST /expense-categories", cat_res)
        cat_id = cat_res.json()["expense_category_id"]

        exp_res = client.post(
            "/expenses",
            headers=headers,
            json={
                "expense_category_id": cat_id,
                "title": f"QA Test Courier Expense {suffix}",
                "amount": 500,
                "incurred_date": date.today().isoformat(),
                "payment_method": "mpesa",
                "receipt_reference": f"MPESA-{suffix}",
            },
        )
        if exp_res.status_code != 201:
            fail("POST /expenses", exp_res)
        expense_id = exp_res.json()["expense_id"]

        void_res = client.patch(
            f"/expenses/{expense_id}/void",
            headers=headers,
            json={"void_reason": "Voiding automated QA test expense"},
        )
        if void_res.status_code != 200:
            fail("PATCH /expenses/{id}/void", void_res)
        assert void_res.json()["status"] == "voided"

        pnl_res = client.get(
            f"/reports/pnl?year={now.year}&month={now.month}",
            headers=headers,
        )
        if pnl_res.status_code != 200:
            fail("GET /reports/pnl", pnl_res)
        pnl = pnl_res.json()
        print(
            f"  [OK] P&L ({pnl['period']}): Net Revenue=KES {pnl['net_revenue']},"
            f"Gross Profit=KES {pnl['gross_profit']}, Net Profit=KES {pnl['net_profit']}"
        )

    print("\nALL TRACKS 1-3 VERIFICATION CHECKS PASSED SUCCESSFULLY!")

if __name__ == "__main__":
    main()