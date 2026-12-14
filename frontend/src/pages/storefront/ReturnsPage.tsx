import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
    AlertCircle,
    ArrowLeft,
    Ban,
    Camera,
    CheckCircle2,
    Clock,
    Lock,
    PackageCheck,
    RefreshCw,
    RotateCcw,
    Search,
    ShieldAlert,
} from "lucide-react";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";
import { formatKES } from "../../api/catalogue";
import {
    cancelCustomerReturn,
    lookupOrderForReturn,
    submitCustomerReturn,
    type CustomerReturnLookupResponse,
    type CustomerReturnReason,
} from "../../api/orders";

const RETURN_REASONS: CustomerReturnReason[] = [
    "Damaged on arrival",
    "Wrong size",
    "Wrong color",
    "Different item was ordered",
];

function compressImageToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read image file."));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error("Invalid image file."));
            img.onload = () => {
                const maxDim = 900;
                const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                const canvas = document.createElement("canvas");
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    resolve(String(reader.result));
                    return;
                }
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL("image/jpeg", 0.78));
            };
            img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
    });
}

export function ReturnsPage() {
    const [orderRef, setOrderRef] = useState("");
    const [contact, setContact] = useState("");
    const [lookingUp, setLookingUp] = useState(false);
    const [lookupError, setLookupError] = useState<string | null>(null);
    const [orderData, setOrderData] =
        useState<CustomerReturnLookupResponse | null>(null);

    const [selectedItems, setSelectedItems] = useState<Record<string, number>>({});
    const [reason, setReason] = useState<CustomerReturnReason | "">("");
    const [additionalNotes, setAdditionalNotes] = useState("");
    const [resolutionType, setResolutionType] = useState<"refund" | "exchange">("refund");

    const [photoUrl, setPhotoUrl] = useState<string>("");
    const [photoName, setPhotoName] = useState<string>("");

    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submittedSuccess, setSubmittiedSuccess] = useState(false);

    const [cancellingId, setCancellingId] = useState<string | null>(null);
    const [cancelError, setCancelError] = useState<string | null>(null);
    const [cancelledSuccess, setCancelledSuccess] = useState(false);

    function initializeItemSelection(res: CustomerReturnLookupResponse) {
        const initialSelection: Record<string, number> = {};
        for (const item of res.items) {
            const remaining = Math.max(0, item.quantity - item.already_returned);
            if (remaining > 0) {
                initialSelection[item.order_item_id] = remaining;
            }
        }
        setSelectedItems(initialSelection);
    }

    async function handleLookup(e: FormEvent) {
        e.preventDefault();
        if (!orderRef.trim()) return;

        setLookingUp(true);
        setLookupError(null);
        setSubmitError(null);
        setCancelError(null);
        setSubmittiedSuccess(false);
        setCancelledSuccess(false);

        try {
            const res = await lookupOrderForReturn(
                orderRef.trim(),
                contact.trim() || undefined
            );
            setOrderData(res);
            initializeItemSelection(res);
        } catch (err) {
            setOrderData(null);
            setLookupError(
                err instanceof Error
                    ? err.message
                    : "Unable to verify order for return."
            );
        } finally {
            setLookingUp(false);
        }
    }

    async function handleCancelPendingReturn(returnId: string) {
        if (!orderData) return;

        const confirmed = window.confirm(
            "Cancel this pending return request? Once cancelled, you can submit a new request for this order within the 7-day return window."
        );
        if (!confirmed) return;

        setCancellingId(returnId);
        setCancelError(null);
        setSubmittiedSuccess(false);

        try {
            await cancelCustomerReturn(returnId, {
                contact: contact.trim() || undefined,
            });
            setCancelledSuccess(true);
            const refreshed = await lookupOrderForReturn(
                orderData.order_id,
                contact.trim() || undefined
            );
            setOrderData(refreshed);
            initializeItemSelection(refreshed);
        } catch (err) {
            setCancelError(
                err instanceof Error
                    ? err.message
                    : "Unable to cancel return request."
            );
        } finally {
            setCancellingId(null);
        }
    }

    async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const compressed = await compressImageToDataUrl(file);
            setPhotoUrl(compressed);
            setPhotoName(file.name);
            setSubmitError(null);
        } catch (err) {
            setSubmitError(
                err instanceof Error ? err.message : "Failed to process uploaded photo."
            );
        }
    }

    function toggleItem(orderItemId: string, maxQty: number) {
        setSelectedItems((prev) => {
            const next = { ...prev };
            if (next[orderItemId]) {
                delete next[orderItemId];
            } else {
                next[orderItemId] = maxQty;
            }
            return next;
        });
    }

    async function handleSubmitReturn(e: FormEvent) {
        e.preventDefault();
        if (!orderData || orderData.can_submit_claim === false) return;

        const chosenEntries = Object.entries(selectedItems).filter(
            ([, qty]) => qty > 0
        );
        if (chosenEntries.length === 0) {
            setSubmitError("Select at least one item to return.");
            return;
        }
        if (!reason) {
            setSubmitError("Please select a compulsory return reason.");
            return;
        }
        if (!photoUrl) {
            setSubmitError("Please upload a clear photo of the item before submitting.");
            return;
        }

        setSubmitting(true);
        setSubmitError(null);
        setCancelledSuccess(false);
        try {
            await submitCustomerReturn({
                order_ref: orderData.order_id,
                contact: contact.trim() || undefined,
                reason,
                additional_notes: additionalNotes.trim() || undefined,
                resolution_type: resolutionType,
                photo_url: photoUrl,
                items: chosenEntries.map(([order_item_id, quantity]) => ({
                    order_item_id,
                    quantity,
                    item_condition:
                        reason === "Damaged on arrival" ? "damaged" : "sellable",
                    restock: reason !== "Damaged on arrival",
                })),
            });

            setSubmittiedSuccess(true);
            const refreshed = await lookupOrderForReturn(
                orderData.order_id,
                contact.trim() || undefined
            );
            setOrderData(refreshed);
            setPhotoUrl("");
            setPhotoName("");
            setAdditionalNotes("");
            setReason("");
        } catch (err) {
            setSubmitError(
                err instanceof Error
                    ? err.message
                    : "Failed to submit return request."
            );
        } finally {
            setSubmitting(false);
        }
    }

    const canSubmitClaim = orderData ? orderData.can_submit_claim !== false : false;
    const blockingStatus = orderData?.blocking_claim_status ?? null;

    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
                <div className="mb-6">
                    <Link
                        to="/"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-950"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to Shop
                    </Link>
                    <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-zinc-950">
                        Returns &amp; Exchanges
                    </h1>
                    <p className="mt-1 text-xs text-zinc-500">
                        Enter your Order ID or Order Number within 7 days of purchase to
                        request a refund or exchange for the right item. Each order allows
                        one active or reviewed claim.
                    </p>
                </div>

                {/* Step 1: Order Verification */}
                <form
                    onSubmit={handleLookup}
                    className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-6"
                >
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                        1. Verify Paid Order
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-12">
                        <div className="sm:col-span-6">
                            <label className="block text-xs font-semibold text-zinc-700">
                                Order ID or Order Number *
                            </label>
                            <input
                                type="text"
                                required
                                value={orderRef}
                                onChange={(e) => setOrderRef(e.target.value)}
                                placeholder="e.g., UD-1024 or Order UUID"
                                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
                            />
                        </div>
                        <div className="sm:col-span-4">
                            <label className="block text-xs font-semibold text-zinc-700">
                                Phone or Email
                            </label>
                            <input
                                type="text"
                                value={contact}
                                onChange={(e) => setContact(e.target.value)}
                                placeholder="0712345678"
                                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
                            />
                        </div>
                        <div className="flex items-end sm:col-span-2">
                            <button
                                type="submit"
                                disabled={lookingUp || !orderRef.trim()}
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800 disabled:opacity-50"
                            >
                                <Search className="h-3.5 w-3.5" />
                                {lookingUp ? "Checking..." : "Verify"}
                            </button>
                        </div>
                    </div>

                    {lookupError && (
                        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                            <div>
                                <p className="font-bold">Return Eligibility Notice</p>
                                <p className="mt-0.5">{lookupError}</p>
                            </div>
                        </div>
                    )}
                </form>

                {/* Notification Banner after Successful Submission */}
                {submittedSuccess && (
                    <div className="mt-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                        <div>
                            <p className="font-extrabold">
                                Return Request Submitted — Owner Reviewing
                            </p>
                            <p className="mt-1 text-xs text-emerald-800">
                                Your uploaded photo, return reason, and resolution preference
                                have been sent to the shop owner for review. You can cancel
                                this request below before the owner reviews it if you need to
                                make changes.
                            </p>
                        </div>
                    </div>
                )}

                {/* Notification Banner after Cancelling Pending Request */}
                {cancelledSuccess && (
                    <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
                        <Ban className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                        <div>
                            <p className="font-extrabold">
                                Pending Return Request Cancelled
                            </p>
                            <p className="mt-1 text-xs text-amber-900">
                                Your previous unreviewed request has been cancelled. You may
                                submit a corrected return request below while within the 7-day
                                return window.
                            </p>
                        </div>
                    </div>
                )}

                {cancelError && (
                    <div className="mt-6 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{cancelError}</span>
                    </div>
                )}

                {/* Existing Return Requests for This Order */}
                {orderData && orderData.existing_returns.length > 0 && (
                    <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-6">
                        <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                            Return History for {orderData.order_number}
                        </h2>
                        <div className="mt-3 space-y-3">
                            {orderData.existing_returns.map((ret) => (
                                <div
                                    key={ret.return_id}
                                    className="rounded-xl border border-zinc-200 bg-[#F6F5F2] p-4 text-xs"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-bold text-zinc-950">
                                            {ret.reason}
                                        </span>
                                        <span
                                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${ret.status === "rejected"
                                                    ? "bg-red-100 text-red-700"
                                                    : ret.status === "cancelled"
                                                        ? "bg-zinc-200 text-zinc-700"
                                                        : ret.status === "approved" ||
                                                            ret.status === "completed"
                                                            ? "bg-emerald-100 text-emerald-800"
                                                            : "bg-amber-100 text-amber-800"
                                                }`}
                                        >
                                            {ret.status === "requested"
                                                ? "Owner Reviewing"
                                                : ret.status}
                                        </span>
                                    </div>
                                    <p className="mt-1 text-zinc-600">
                                        Preference:{" "}
                                        <strong className="capitalize">
                                            {ret.resolution_type === "exchange"
                                                ? "Make the right purchase (Exchange)"
                                                : "Refund"}
                                        </strong>
                                    </p>

                                    {ret.status === "requested" && (
                                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3">
                                            <span className="text-[11px] text-zinc-500">
                                                Awaiting owner review. You can cancel now if you
                                                need to resubmit.
                                            </span>
                                            <button
                                                type="button"
                                                disabled={cancellingId === ret.return_id}
                                                onClick={() =>
                                                    handleCancelPendingReturn(ret.return_id)
                                                }
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-[11px] font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                                            >
                                                <Ban className="h-3.5 w-3.5" />
                                                {cancellingId === ret.return_id
                                                    ? "Cancelling..."
                                                    : "Cancel Request Before Review"}
                                            </button>
                                        </div>
                                    )}

                                    {ret.status === "rejected" && ret.resolution_notes && (
                                        <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                                            <strong>Owner Rejection Reason:</strong>{" "}
                                            {ret.resolution_notes}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Lockout Banner when an active or already-decided claim exists */}
                {orderData && !canSubmitClaim && (
                    <div className="mt-6 flex items-start gap-3 rounded-2xl border border-zinc-300 bg-[#F6F5F2] p-5 text-xs text-zinc-800">
                        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-zinc-900" />
                        <div>
                            <p className="text-sm font-extrabold text-zinc-950">
                                {blockingStatus === "requested"
                                    ? "Claim Currently Pending Owner Review"
                                    : `Return Claim Closed (${blockingStatus?.toUpperCase()})`}
                            </p>
                            <p className="mt-1 leading-relaxed text-zinc-600">
                                {blockingStatus === "requested"
                                    ? "Order " +
                                    orderData.order_number +
                                    " already has a return request awaiting review. Only one active claim is permitted per order. If you made a mistake, use 'Cancel Request Before Review' above before the owner makes a decision."
                                    : "Order " +
                                    orderData.order_number +
                                    " has already been reviewed and closed (" +
                                    blockingStatus +
                                    "). Under our one-claim-per-order policy, this Order ID cannot be used to file another return or refund request."}
                            </p>
                        </div>
                    </div>
                )}

                {/* Step 2: Return Details Form (Only shown when no active or decided claim exists) */}
                {orderData && canSubmitClaim && (
                    <form
                        onSubmit={handleSubmitReturn}
                        className="mt-6 space-y-6 rounded-2xl border border-zinc-200 bg-white p-6"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
                            <div>
                                <div className="flex items-center gap-2">
                                    <PackageCheck className="h-4 w-4 text-emerald-600" />
                                    <h2 className="text-sm font-extrabold text-zinc-950">
                                        Order {orderData.order_number} Confirmed Paid
                                    </h2>
                                </div>
                                <p className="mt-0.5 text-xs text-zinc-500">
                                    Purchased{" "}
                                    {new Date(orderData.created_at).toLocaleDateString("en-KE")} ·
                                    Total {formatKES(orderData.total_amount)}
                                </p>
                            </div>
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                                <Clock className="h-3.5 w-3.5" />
                                {orderData.days_remaining} day(s) left in 7-day window
                            </span>
                        </div>

                        {submitError && (
                            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700">
                                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                                <span>{submitError}</span>
                            </div>
                        )}

                        {/* Select Items */}
                        <div>
                            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                2. Select Item(s) to Return *
                            </label>
                            <div className="mt-3 space-y-2.5">
                                {orderData.items.map((item) => {
                                    const maxReturnable = Math.max(
                                        0,
                                        item.quantity - item.already_returned
                                    );
                                    const isChecked = Boolean(
                                        selectedItems[item.order_item_id]
                                    );
                                    return (
                                        <div
                                            key={item.order_item_id}
                                            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${maxReturnable === 0
                                                    ? "border-zinc-100 bg-zinc-50 opacity-55"
                                                    : isChecked
                                                        ? "border-zinc-950 bg-[#F6F5F2]"
                                                        : "border-zinc-200"
                                                }`}
                                        >
                                            <label className="flex items-center gap-3 text-xs">
                                                <input
                                                    type="checkbox"
                                                    disabled={maxReturnable === 0}
                                                    checked={isChecked}
                                                    onChange={() =>
                                                        toggleItem(
                                                            item.order_item_id,
                                                            maxReturnable
                                                        )
                                                    }
                                                    className="h-4 w-4 accent-zinc-950"
                                                />
                                                <div>
                                                    <p className="font-bold text-zinc-950">
                                                        {item.product_name_snapshot} (
                                                        {item.variant_name_snapshot})
                                                    </p>
                                                    <p className="text-[11px] text-zinc-500">
                                                        SKU: {item.sku_snapshot} ·{" "}
                                                        {formatKES(item.unit_price)} each · Eligible:{" "}
                                                        {maxReturnable} of {item.quantity}
                                                    </p>
                                                </div>
                                            </label>

                                            {isChecked && maxReturnable > 1 && (
                                                <div className="flex items-center gap-2 text-xs">
                                                    <span className="text-zinc-500">Qty:</span>
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={maxReturnable}
                                                        value={selectedItems[item.order_item_id]}
                                                        onChange={(e) =>
                                                            setSelectedItems((prev) => ({
                                                                ...prev,
                                                                [item.order_item_id]: Math.min(
                                                                    maxReturnable,
                                                                    Math.max(
                                                                        1,
                                                                        Number(e.target.value)
                                                                    )
                                                                ),
                                                            }))
                                                        }
                                                        className="w-16 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-center font-bold"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Compulsory Return Reason */}
                        <div>
                            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                3. Return Reason (Compulsory) *
                            </label>
                            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                                {RETURN_REASONS.map((r) => (
                                    <label
                                        key={r}
                                        className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 text-xs font-semibold transition ${reason === r
                                                ? "border-zinc-950 bg-[#F6F5F2] text-zinc-950"
                                                : "border-zinc-200 text-zinc-700 hover:border-zinc-400"
                                            }`}
                                    >
                                        <input
                                            type="radio"
                                            name="returnReason"
                                            required
                                            checked={reason === r}
                                            onChange={() => setReason(r)}
                                            className="h-4 w-4 accent-zinc-950"
                                        />
                                        <span>{r}</span>
                                    </label>
                                ))}
                            </div>

                            <input
                                type="text"
                                value={additionalNotes}
                                onChange={(e) => setAdditionalNotes(e.target.value)}
                                placeholder="Additional details (e.g., expected size M instead of L)..."
                                className="mt-3 w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] px-3.5 py-2.5 text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none"
                            />
                        </div>

                        {/* Photo Upload */}
                        <div>
                            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                4. Upload Photo Evidence *
                            </label>
                            <p className="mt-0.5 text-[11px] text-zinc-500">
                                Upload a clear photo showing the item tag, size label, or
                                defect for owner verification.
                            </p>
                            <div className="mt-3 flex flex-wrap items-center gap-4">
                                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-950 bg-white px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-zinc-950 hover:text-white">
                                    <Camera className="h-4 w-4" />
                                    <span>
                                        {photoUrl ? "Replace Photo" : "Choose / Take Photo"}
                                    </span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        onChange={handlePhotoUpload}
                                        className="hidden"
                                    />
                                </label>
                                {photoName && (
                                    <span className="text-xs font-medium text-zinc-600">
                                        {photoName}
                                    </span>
                                )}
                            </div>
                            {photoUrl && (
                                <img
                                    src={photoUrl}
                                    alt="Return item preview"
                                    className="mt-3 h-36 w-36 rounded-xl border border-zinc-200 object-cover"
                                />
                            )}
                        </div>

                        {/* Preferred Resolution: Refund vs Right Purchase */}
                        <div>
                            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                5. Preferred Outcome *
                            </label>
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                <label
                                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${resolutionType === "refund"
                                            ? "border-zinc-950 bg-[#F6F5F2]"
                                            : "border-zinc-200 hover:border-zinc-400"
                                        }`}
                                >
                                    <input
                                        type="radio"
                                        name="resolutionType"
                                        checked={resolutionType === "refund"}
                                        onChange={() => setResolutionType("refund")}
                                        className="mt-0.5 h-4 w-4 accent-zinc-950"
                                    />
                                    <div>
                                        <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-950">
                                            <RotateCcw className="h-3.5 w-3.5" />
                                            Request a Refund
                                        </p>
                                        <p className="mt-0.5 text-[11px] text-zinc-500">
                                            Get your money refunded once the owner approves the
                                            return.
                                        </p>
                                    </div>
                                </label>

                                <label
                                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${resolutionType === "exchange"
                                            ? "border-zinc-950 bg-[#F6F5F2]"
                                            : "border-zinc-200 hover:border-zinc-400"
                                        }`}
                                >
                                    <input
                                        type="radio"
                                        name="resolutionType"
                                        checked={resolutionType === "exchange"}
                                        onChange={() => setResolutionType("exchange")}
                                        className="mt-0.5 h-4 w-4 accent-zinc-950"
                                    />
                                    <div>
                                        <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-950">
                                            <RefreshCw className="h-3.5 w-3.5" />
                                            Make the Right Purchase (Exchange)
                                        </p>
                                        <p className="mt-0.5 text-[11px] text-zinc-500">
                                            Swap for the correct size, color, or item once
                                            approved.
                                        </p>
                                    </div>
                                </label>
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full rounded-xl bg-zinc-950 py-3.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800 disabled:opacity-50"
                        >
                            {submitting
                                ? "Submitting Return Request..."
                                : "Submit Return Request for Owner Review"}
                        </button>
                    </form>
                )}
            </main>
        </div>
    );
}