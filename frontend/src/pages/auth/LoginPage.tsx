import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
    AlertCircle,
    ArrowLeft,
    CheckCircle2,
    KeyRound,
    Lock,
    Mail,
    User,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";

const STAFF_ROLES = new Set(["owner", "admin", "manager", "staff"]);
const API_BASE =
    (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ||
    "";

type AuthMode = "login" | "register" | "forgot" | "reset";

async function postAuthJson<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(
            typeof data?.detail === "string"
                ? data.detail
                : "Request failed. Please check your details and try again."
        );
    }
    return data as T;
}

export function LoginPage() {
    const { login } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const [mode, setMode] = useState<AuthMode>("login");
    const [fullName, setFullName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [resetCode, setResetCode] = useState("");

    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const from = (location.state as { from?: { pathname: string } })?.from?.pathname;

    function switchMode(nextMode: AuthMode, preserveNotice = false) {
        setMode(nextMode);
        setError(null);
        if (!preserveNotice) setNotice(null);
        setPassword("");
        setConfirmPassword("");
        if (nextMode !== "reset") setResetCode("");
    }

    async function handleLogin(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);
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

    async function handleRegister(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);

        if (password.length < 8) {
            setError("Password must be at least 8 characters long.");
            return;
        }
        if (password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        setSubmitting(true);
        try {
            await postAuthJson<{ access_token: string }>("/auth/register", {
                full_name: fullName.trim(),
                email: email.trim(),
                password,
            });
            // Sign in through AuthContext so user profile & roles hydrate cleanly
            const profile = await login({ email: email.trim(), password });
            const userIsStaff = profile.roles.some((r) => STAFF_ROLES.has(r));
            navigate(from || (userIsStaff ? "/admin" : "/"), { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not create account.");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleForgotPassword(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);
        setSubmitting(true);

        try {
            const res = await postAuthJson<{ message: string }>("/auth/forgot-password", {
                email: email.trim(),
            });
            setNotice(res.message);
            switchMode("reset", true);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to send reset code.");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleResetPassword(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);

        if (!/^\d{6}$/.test(resetCode.trim())) {
            setError("Enter the 6-digit verification code sent to your email.");
            return;
        }
        if (password.length < 8) {
            setError("New password must be at least 8 characters long.");
            return;
        }
        if (password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        setSubmitting(true);
        try {
            const res = await postAuthJson<{ message: string }>("/auth/reset-password", {
                email: email.trim(),
                code: resetCode.trim(),
                new_password: password,
            });
            setNotice(res.message);
            switchMode("login", true);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Invalid or expired reset code.");
        } finally {
            setSubmitting(false);
        }
    }

    const headings: Record<AuthMode, { title: string; subtitle: string }> = {
        login: {
            title: "Sign in to your account",
            subtitle: "Track your orders or access the operations console.",
        },
        register: {
            title: "Create your account",
            subtitle: "Save your details, track deliveries, and manage returns.",
        },
        forgot: {
            title: "Reset your password",
            subtitle: "Enter your account email and we will send a 6-digit reset code.",
        },
        reset: {
            title: "Enter verification code",
            subtitle: `We sent a 6-digit code to ${email || "your email"}. It expires in 15 minutes.`,
        },
    };

    return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F5F9] px-4 py-8 text-zinc-900">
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
                        {headings[mode].title}
                    </h1>
                    <p className="mt-1 text-xs text-zinc-500">{headings[mode].subtitle}</p>
                </div>

                {error && (
                    <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                {notice && (
                    <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{notice}</span>
                    </div>
                )}

                {/* 1. SIGN IN FORM */}
                {mode === "login" && (
                    <form onSubmit={handleLogin} className="space-y-4">
                        <div>
                            <label htmlFor="email" className="block text-xs font-semibold text-zinc-700">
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
                                    placeholder="you@example.com"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <div className="flex items-center justify-between">
                                <label htmlFor="password" className="block text-xs font-semibold text-zinc-700">
                                    Password
                                </label>
                                <button
                                    type="button"
                                    onClick={() => switchMode("forgot")}
                                    className="text-xs font-semibold text-zinc-500 transition hover:text-zinc-950"
                                >
                                    Forgot password?
                                </button>
                            </div>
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

                        <p className="pt-2 text-center text-xs text-zinc-500">
                            New to Urban Drift?{" "}
                            <button
                                type="button"
                                onClick={() => switchMode("register")}
                                className="font-bold text-zinc-950 underline-offset-2 hover:underline"
                            >
                                Create an account
                            </button>
                        </p>
                    </form>
                )}

                {/* 2. CREATE ACCOUNT FORM */}
                {mode === "register" && (
                    <form onSubmit={handleRegister} className="space-y-4">
                        <div>
                            <label htmlFor="fullName" className="block text-xs font-semibold text-zinc-700">
                                Full name
                            </label>
                            <div className="relative mt-1.5">
                                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="fullName"
                                    type="text"
                                    required
                                    minLength={2}
                                    autoComplete="name"
                                    value={fullName}
                                    onChange={(e) => setFullName(e.target.value)}
                                    placeholder="Jane Mwangi"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="reg-email" className="block text-xs font-semibold text-zinc-700">
                                Email address
                            </label>
                            <div className="relative mt-1.5">
                                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="reg-email"
                                    type="email"
                                    required
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="you@example.com"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="reg-password" className="block text-xs font-semibold text-zinc-700">
                                Password (min. 8 characters)
                            </label>
                            <div className="relative mt-1.5">
                                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="reg-password"
                                    type="password"
                                    required
                                    minLength={8}
                                    autoComplete="new-password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="reg-confirm" className="block text-xs font-semibold text-zinc-700">
                                Confirm password
                            </label>
                            <div className="relative mt-1.5">
                                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="reg-confirm"
                                    type="password"
                                    required
                                    minLength={8}
                                    autoComplete="new-password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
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
                            {submitting ? "Creating account..." : "Create Account"}
                        </button>

                        <p className="pt-2 text-center text-xs text-zinc-500">
                            Already have an account?{" "}
                            <button
                                type="button"
                                onClick={() => switchMode("login")}
                                className="font-bold text-zinc-950 underline-offset-2 hover:underline"
                            >
                                Sign in
                            </button>
                        </p>
                    </form>
                )}

                {/* 3. FORGOT PASSWORD (SEND CODE) FORM */}
                {mode === "forgot" && (
                    <form onSubmit={handleForgotPassword} className="space-y-4">
                        <div>
                            <label htmlFor="forgot-email" className="block text-xs font-semibold text-zinc-700">
                                Email address
                            </label>
                            <div className="relative mt-1.5">
                                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="forgot-email"
                                    type="email"
                                    required
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="you@example.com"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full rounded-xl bg-zinc-950 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {submitting ? "Sending code..." : "Send Reset Code"}
                        </button>

                        <div className="flex items-center justify-between pt-2 text-xs text-zinc-500">
                            <button
                                type="button"
                                onClick={() => switchMode("login")}
                                className="font-semibold hover:text-zinc-950"
                            >
                                Back to sign in
                            </button>
                            <button
                                type="button"
                                onClick={() => switchMode("reset")}
                                className="font-semibold text-zinc-950 hover:underline"
                            >
                                Already have a code?
                            </button>
                        </div>
                    </form>
                )}

                {/* 4. RESET PASSWORD (VERIFY CODE & SET NEW PASSWORD) FORM */}
                {mode === "reset" && (
                    <form onSubmit={handleResetPassword} className="space-y-4">
                        <div>
                            <label htmlFor="reset-email" className="block text-xs font-semibold text-zinc-700">
                                Email address
                            </label>
                            <div className="relative mt-1.5">
                                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="reset-email"
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="you@example.com"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="reset-code" className="block text-xs font-semibold text-zinc-700">
                                6-digit reset code
                            </label>
                            <div className="relative mt-1.5">
                                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="reset-code"
                                    type="text"
                                    inputMode="numeric"
                                    pattern="\d{6}"
                                    maxLength={6}
                                    required
                                    value={resetCode}
                                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ""))}
                                    placeholder="123456"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 font-mono text-sm tracking-[0.25em] text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="new-password" className="block text-xs font-semibold text-zinc-700">
                                New password (min. 8 characters)
                            </label>
                            <div className="relative mt-1.5">
                                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="new-password"
                                    type="password"
                                    required
                                    minLength={8}
                                    autoComplete="new-password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F5F2] py-2.5 pl-10 pr-3 text-sm text-zinc-950 placeholder-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="confirm-new-password" className="block text-xs font-semibold text-zinc-700">
                                Confirm new password
                            </label>
                            <div className="relative mt-1.5">
                                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                                <input
                                    id="confirm-new-password"
                                    type="password"
                                    required
                                    minLength={8}
                                    autoComplete="new-password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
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
                            {submitting ? "Updating password..." : "Reset Password"}
                        </button>

                        <div className="flex items-center justify-between pt-2 text-xs text-zinc-500">
                            <button
                                type="button"
                                onClick={() => switchMode("forgot")}
                                className="font-semibold hover:text-zinc-950"
                            >
                                Resend code
                            </button>
                            <button
                                type="button"
                                onClick={() => switchMode("login")}
                                className="font-semibold text-zinc-950 hover:underline"
                            >
                                Back to sign in
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}