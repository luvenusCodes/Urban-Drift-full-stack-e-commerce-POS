import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, Lock, Mail } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

const STAFF_ROLES = new Set(["owner", "admin", "manager", "staff"]);

export function LoginPage() {
    const { login } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const from = (location.state as { from?: { pathname: string } })?.from?.pathname;

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setSubmitting(true);

        try {
            const profile = await login({ email: email.trim(), password });
            const userIsStaff = profile.roles.some((r) => STAFF_ROLES.has(r));
            const destination = from || (userIsStaff ? "/admin" : "/");
            navigate(destination, { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to sign in.");
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F5F9] px-4 text-zinc-900">
            <div className="mb-4 w-full max-w-md">
                <Link
                    to="/"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 transition hover:text-zinc-950"
                >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Storefront
                </Link>
            </div>

            <div className="w-full max-w-md rounded-2xl border border-zinc-200/80 bg-white p-8 shadow-sm">
                <div className="mb-6">
                    <div className="flex flex-col leading-none">
                        <span className="text-sm font-extrabold tracking-[0.14em] text-zinc-950">
                            URBAN DRIFT
                        </span>
                        <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.26em] text-zinc-400">
                            Vintage Soul
                        </span>
                    </div>
                    <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-zinc-950">
                        Sign in to your account
                    </h1>
                    <p className="mt-1 text-xs text-zinc-500">
                        Track your orders or access the operations console.
                    </p>
                </div>

                {error && (
                    <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label
                            htmlFor="email"
                            className="block text-xs font-semibold text-zinc-700"
                        >
                            Email address
                        </label>
                        <div className="relative mt-1.5">
                            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                            <input
                                id="email"
                                type="email"
                                required
                                autoComplete="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@urbandrift.ke"
                                className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                            />
                        </div>
                    </div>

                    <div>
                        <label
                            htmlFor="password"
                            className="block text-xs font-semibold text-zinc-700"
                        >
                            Password
                        </label>
                        <div className="relative mt-1.5">
                            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                            <input
                                id="password"
                                type="password"
                                required
                                autoComplete="current-password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                                className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full rounded-xl bg-zinc-950 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {submitting ? "Signing in..." : "Sign In"}
                    </button>
                </form>
            </div>
        </div>
    );
}