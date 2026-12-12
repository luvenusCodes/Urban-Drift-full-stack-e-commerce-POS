import type { Order } from "../types/api";

export interface ReceiptOrderShape extends Order {
    customer_name?: string;
    customer_email?: string | null;
    customer_phone?: string | null;
    delivery_town_or_county?: string | null;
    delivery_fee?: string | number;
    placed_at?: string;
    channel?: string;
    payments?: Array<{
        payment_method?: string;
        amount?: string | number;
        status?: string;
        external_reference?: string | null;
    }>;
    applied_promotion?: {
        code_snapshot?: string;
        discount_applied?: string | number;
    } | null;
}

function pdfEscape(text: string): string {
    return text
        .replace(/[^\x20-\x7E]/g, "-")
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)");
}

function formatMoney(val: string | number | undefined): string {
    const num = Number(val ?? 0);
    return `KES ${Number.isFinite(num) ? Math.round(num).toLocaleString("en-KE") : "0"}`;
}

export function downloadOrderReceiptPdf(order: ReceiptOrderShape): void {
    const commands: string[] = [];

    const text = (
        x: number,
        y: number,
        str: string,
        size = 10,
        bold = false,
        gray = 0
    ) => {
        const font = bold ? "/F2" : "/F1";
        commands.push(`${gray.toFixed(2)} g`);
        commands.push(`BT ${font} ${size} Tf ${x} ${y} Td (${pdfEscape(str)}) Tj ET`);
    };

    const rect = (
        x: number,
        y: number,
        w: number,
        h: number,
        fillGray: number
    ) => {
        commands.push(`${fillGray.toFixed(2)} g ${x} ${y} ${w} ${h} re f`);
    };

    const line = (x1: number, y1: number, x2: number, y2: number, strokeGray = 0.85) => {
        commands.push(
            `${strokeGray.toFixed(2)} G 0.7 w ${x1} ${y1} m ${x2} ${y2} l S`
        );
    };

    // Header Banner (Dark Charcoal)
    rect(40, 710, 515, 78, 0.06);
    text(58, 755, "URBAN DRIFT", 18, true, 1);
    text(58, 736, "OFFICIAL ORDER RECEIPT & TAX INVOICE", 9, false, 0.75);
    text(415, 755, order.order_number, 11, true, 1);
    text(
        415,
        736,
        `Status: ${String(order.status || "pending").replace(/_/g, " ").toUpperCase()}`,
        8.5,
        false,
        0.8
    );

    // Metadata Box
    rect(40, 618, 515, 78, 0.96);
    const placedRaw = order.placed_at ?? order.created_at;
    const dateLabel = placedRaw
        ? new Date(placedRaw).toLocaleString("en-KE", {
            dateStyle: "medium",
            timeStyle: "short",
        })
        : new Date().toLocaleDateString("en-KE");

    text(56, 676, "BILLED TO", 8, true, 0.45);
    text(56, 661, order.customer_name || "Urban Drift Customer", 10.5, true, 0.08);
    text(
        56,
        646,
        [order.customer_phone, order.customer_email].filter(Boolean).join(" | ") ||
        "Nairobi, Kenya",
        9,
        false,
        0.3
    );
    const destination =
        order.delivery_town_or_county ||
        order.shipping_address ||
        "In-Store Pickup / Nairobi";
    text(56, 631, `Fulfillment: ${destination}`, 9, false, 0.3);

    text(355, 676, "RECEIPT DETAILS", 8, true, 0.45);
    text(355, 661, `Date: ${dateLabel}`, 9, false, 0.2);
    text(
        355,
        646,
        `Channel: ${order.channel === "in_store" ? "In-Store POS" : "Online Storefront"}`,
        9,
        false,
        0.2
    );
    const paidPayment = (order.payments ?? []).find((p) => p.status === "completed");
    const payLabel = paidPayment
        ? `${String(paidPayment.payment_method || "paid").toUpperCase()}${paidPayment.external_reference ? ` (${paidPayment.external_reference})` : ""
        }`
        : "M-Pesa / Checkout";
    text(355, 631, `Payment: ${payLabel}`, 9, false, 0.2);

    // Table Header
    let y = 586;
    text(44, y, "ITEM DESCRIPTION", 8.5, true, 0.4);
    text(335, y, "QTY", 8.5, true, 0.4);
    text(390, y, "UNIT PRICE", 8.5, true, 0.4);
    text(485, y, "LINE TOTAL", 8.5, true, 0.4);
    line(40, y - 7, 555, y - 7, 0.75);
    y -= 24;

    // Items
    const items = order.items ?? [];
    for (const raw of items) {
        const it = raw as typeof raw & {
            product_name_snapshot?: string;
            variant_name_snapshot?: string;
            sku_snapshot?: string;
            unit_price_snapshot?: string | number;
        };
        const title = it.product_name_snapshot ?? it.product_name ?? "Product";
        const variant = it.variant_name_snapshot ?? "";
        const sku = it.sku_snapshot ?? it.sku ?? "";
        const displayTitle = `${title}${variant ? ` (${variant})` : ""}`.slice(0, 46);
        const unitPrice = it.unit_price_snapshot ?? it.unit_price ?? 0;

        text(44, y, displayTitle, 9.5, true, 0.08);
        if (sku) {
            text(44, y - 12, `SKU: ${sku}`, 7.5, false, 0.5);
        }
        text(340, y, String(it.quantity), 9.5, false, 0.15);
        text(390, y, formatMoney(unitPrice), 9.5, false, 0.15);
        text(485, y, formatMoney(it.line_total), 9.5, true, 0.08);

        line(40, y - 18, 555, y - 18, 0.9);
        y -= 30;
        if (y < 190) break;
    }

    // Totals Block
    y -= 8;
    const subtotal = Number(order.subtotal_amount ?? order.total_amount ?? 0);
    const discount = Number(order.discount_amount ?? 0);
    const deliveryFee = Number(order.delivery_fee ?? 0);
    const total = Number(order.total_amount ?? 0);

    text(365, y, "Subtotal:", 9.5, false, 0.35);
    text(485, y, formatMoney(subtotal), 9.5, false, 0.1);
    y -= 16;

    if (discount > 0) {
        const promoTag = order.applied_promotion?.code_snapshot
            ? ` (${order.applied_promotion.code_snapshot})`
            : "";
        text(365, y, `Discount${promoTag}:`, 9.5, false, 0.2);
        text(485, y, `-${formatMoney(discount)}`, 9.5, true, 0.2);
        y -= 16;
    }

    text(365, y, "Delivery Fee:", 9.5, false, 0.35);
    text(485, y, formatMoney(deliveryFee), 9.5, false, 0.1);
    y -= 12;

    line(360, y, 555, y, 0.5);
    y -= 18;

    rect(360, y - 7, 195, 24, 0.08);
    text(370, y + 1, "TOTAL PAID / DUE", 9, true, 1);
    text(480, y + 1, formatMoney(total), 10, true, 1);

    // Footer Policy Note
    line(40, 92, 555, 92, 0.85);
    text(
        40,
        74,
        "Thank you for shopping with Urban Drift. Returns & exchanges accepted within 7 days of purchase with original receipt.",
        8,
        false,
        0.4
    );
    text(
        40,
        60,
        "Need help? Visit our store or track your order online at urbandrift.ke/orders",
        8,
        false,
        0.5
    );

    const contentStream = commands.join("\n");

    const objects: string[] = [
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n",
        `4 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
        "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    ];

    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [0];
    for (const obj of objects) {
        offsets.push(pdf.length);
        pdf += obj;
    }
    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += "0000000000 65535 f \n";
    for (let i = 1; i <= objects.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

    const blob = new Blob([pdf], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Urban-Drift-Receipt-${order.order_number}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}