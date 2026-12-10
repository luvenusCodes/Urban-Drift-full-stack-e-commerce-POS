import { AlertTriangle } from "lucide-react";

interface ConfirmDialogProps {
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
    busy?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    danger = false,
    busy = false,
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    if (!open) return null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs"
        >
            <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl">
                <div className="flex items-start gap-3">
                    {danger && (
                        <div className="mt-0.5 rounded-xl bg-rose-50 p-2 text-rose-600">
                            <AlertTriangle className="h-5 w-5" />
                        </div>
                    )}
                    <div>
                        <h3 className="text-base font-extrabold text-zinc-950">
                            {title}
                        </h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                            {message}
                        </p>
                    </div>
                </div>

                <div className="mt-6 flex justify-end gap-2.5">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onCancel}
                        className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onConfirm}
                        className={`rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-50 ${danger
                                ? "bg-rose-600 text-white hover:bg-rose-500"
                                : "bg-[#3B5BFD] text-white hover:bg-blue-700"
                            }`}
                    >
                        {busy ? "Please wait..." : confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}