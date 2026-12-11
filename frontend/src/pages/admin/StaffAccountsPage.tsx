import { useEffect, useState, type FormEvent } from "react";
import {
    AlertCircle,
    CheckCircle2,
    KeyRound,
    Shield,
    UserCheck,
    UserPlus,
    UserX,
} from "lucide-react";
import {
    createStaffUser,
    fetchStaffUsers,
    updateStaffUser,
    type StaffUser,
} from "../../api/admin";
import { useAuth } from "../../context/AuthContext";
import { AdminLayout } from "../../components/layout/AdminLayout";

export function StaffAccountsPage() {
    const { user: currentUser } = useAuth();
    const [staffList, setStaffList] = useState<StaffUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    // New Staff Form
    const [fullName, setFullName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [roleName, setRoleName] = useState<"staff" | "owner">("staff");
    const [creating, setCreating] = useState(false);

    // Password Reset Modal
    const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
    const [newPassword, setNewPassword] = useState("");
    const [savingPassword, setSavingPassword] = useState(false);

    async function loadUsers() {
        setLoading(true);
        setError(null);
        try {
            const list = await fetchStaffUsers();
            setStaffList(list);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to load staff accounts."
            );
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadUsers();
    }, []);

    async function handleCreateStaff(e: FormEvent) {
        e.preventDefault();
        setCreating(true);
        setError(null);
        setFeedback(null);
        try {
            const created = await createStaffUser({
                full_name: fullName.trim(),
                email: email.trim().toLowerCase(),
                password,
                role_name: roleName,
            });
            setStaffList((prev) => [created, ...prev]);
            setFullName("");
            setEmail("");
            setPassword("");
            setRoleName("staff");
            setFeedback(
                `Created ${created.roles.join(", ")} account for ${created.full_name} (${created.email}).`
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to create staff account."
            );
        } finally {
            setCreating(false);
        }
    }

    async function handleToggleStatus(target: StaffUser) {
        const nextStatus = target.status === "active" ? "suspended" : "active";
        setError(null);
        setFeedback(null);
        try {
            const updated = await updateStaffUser(target.user_id, {
                status: nextStatus,
            });
            setStaffList((prev) =>
                prev.map((u) => (u.user_id === target.user_id ? updated : u))
            );
            setFeedback(
                `${updated.full_name} is now ${updated.status.toUpperCase()}.`
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to update account status."
            );
        }
    }

    async function handleRoleChange(
        target: StaffUser,
        nextRole: "staff" | "owner"
    ) {
        setError(null);
        setFeedback(null);
        try {
            const updated = await updateStaffUser(target.user_id, {
                role_name: nextRole,
            });
            setStaffList((prev) =>
                prev.map((u) => (u.user_id === target.user_id ? updated : u))
            );
            setFeedback(
                `Updated ${updated.full_name}'s role to ${nextRole.toUpperCase()}.`
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to update user role."
            );
        }
    }

    async function handleResetPassword(e: FormEvent) {
        e.preventDefault();
        if (!resetTarget) return;
        setSavingPassword(true);
        setError(null);
        setFeedback(null);
        try {
            await updateStaffUser(resetTarget.user_id, {
                password: newPassword,
            });
            setFeedback(`Password updated for ${resetTarget.full_name}.`);
            setResetTarget(null);
            setNewPassword("");
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to reset password."
            );
        } finally {
            setSavingPassword(false);
        }
    }

    return (
        <AdminLayout>
            <div className="mx-auto max-w-6xl">
                <div>
                    <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950">
                        Staff Accounts &amp; Access
                    </h1>
                    <p className="mt-1 text-xs text-zinc-500">
                        Create shop attendant or co-owner logins, assign RBAC roles, and
                        suspend inactive accounts.
                    </p>
                </div>

                {feedback && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{feedback}</span>
                    </div>
                )}

                {error && (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                        <span>{error}</span>
                    </div>
                )}

                {/* Create New Staff Account Form */}
                <form
                    onSubmit={handleCreateStaff}
                    className="mt-6 rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-2xs"
                >
                    <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                        Create Staff / Operations Account
                    </h2>

                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Full Name
                            </label>
                            <input
                                type="text"
                                required
                                minLength={2}
                                value={fullName}
                                onChange={(e) => setFullName(e.target.value)}
                                placeholder="e.g., Grace Wanjiku"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Work Email
                            </label>
                            <input
                                type="email"
                                required
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="grace@urbandrift.ke"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Temporary Password (min 8 chars)
                            </label>
                            <input
                                type="password"
                                required
                                minLength={8}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-zinc-600">
                                Access Role
                            </label>
                            <select
                                value={roleName}
                                onChange={(e) =>
                                    setRoleName(e.target.value as "staff" | "owner")
                                }
                                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-xs font-semibold text-zinc-900 focus:border-[#3B5BFD] focus:bg-white focus:outline-none"
                            >
                                <option value="staff">Staff (POS, Orders &amp; Stock)</option>
                                <option value="owner">Owner (Full Access + P&amp;L)</option>
                            </select>
                        </div>

                        <div className="flex items-end">
                            <button
                                type="submit"
                                disabled={creating}
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#3B5BFD] px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                                <UserPlus className="h-3.5 w-3.5" />
                                {creating ? "Creating..." : "Create Account"}
                            </button>
                        </div>
                    </div>
                </form>

                {/* Accounts Directory Table */}
                <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200/70 bg-white shadow-2xs">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                            <tr>
                                <th className="px-5 py-3.5">Team Member</th>
                                <th className="px-5 py-3.5">Role</th>
                                <th className="px-5 py-3.5">Status</th>
                                <th className="px-5 py-3.5">Created</th>
                                <th className="px-5 py-3.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                            {loading ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        Loading staff accounts...
                                    </td>
                                </tr>
                            ) : staffList.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-5 py-8 text-center text-zinc-400"
                                    >
                                        No staff accounts found.
                                    </td>
                                </tr>
                            ) : (
                                staffList.map((member) => {
                                    const isSelf = member.user_id === currentUser?.user_id;
                                    const primaryRole = member.roles.includes("owner")
                                        ? "owner"
                                        : "staff";
                                    const isActive = member.status === "active";

                                    return (
                                        <tr
                                            key={member.user_id}
                                            className="hover:bg-[#F4F5F9]/60"
                                        >
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-bold text-zinc-950">
                                                        {member.full_name}
                                                    </span>
                                                    {isSelf && (
                                                        <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-[#3B5BFD]">
                                                            You
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-zinc-500">{member.email}</p>
                                            </td>

                                            <td className="px-5 py-3.5">
                                                <div className="inline-flex items-center gap-1.5">
                                                    <Shield className="h-3.5 w-3.5 text-[#3B5BFD]" />
                                                    <select
                                                        disabled={isSelf}
                                                        value={primaryRole}
                                                        onChange={(e) =>
                                                            handleRoleChange(
                                                                member,
                                                                e.target.value as "staff" | "owner"
                                                            )
                                                        }
                                                        className="rounded-lg border border-zinc-200 bg-[#F4F5F9] px-2.5 py-1 text-xs font-semibold capitalize text-zinc-800 disabled:opacity-60"
                                                    >
                                                        <option value="staff">Staff</option>
                                                        <option value="owner">Owner</option>
                                                    </select>
                                                </div>
                                            </td>

                                            <td className="px-5 py-3.5">
                                                <span
                                                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${isActive
                                                        ? "bg-emerald-100 text-emerald-700"
                                                        : "bg-red-50 text-red-700"
                                                        }`}
                                                >
                                                    {member.status}
                                                </span>
                                            </td>

                                            <td className="px-5 py-3.5 text-xs text-zinc-500">
                                                {new Date(member.created_at).toLocaleDateString(
                                                    "en-KE"
                                                )}
                                            </td>

                                            <td className="px-5 py-3.5 text-right">
                                                <div className="inline-flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setResetTarget(member);
                                                            setNewPassword("");
                                                        }}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:border-[#3B5BFD] hover:text-[#3B5BFD]"
                                                    >
                                                        <KeyRound className="h-3 w-3" />
                                                        Password
                                                    </button>

                                                    {!isSelf && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleToggleStatus(member)}
                                                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${isActive
                                                                ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                                                : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                                                }`}
                                                        >
                                                            {isActive ? (
                                                                <>
                                                                    <UserX className="h-3 w-3" />
                                                                    Suspend
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <UserCheck className="h-3 w-3" />
                                                                    Activate
                                                                </>
                                                            )}
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Reset Password Modal */}
                {resetTarget && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-xs">
                        <form
                            onSubmit={handleResetPassword}
                            className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
                        >
                            <h2 className="text-lg font-extrabold text-zinc-950">
                                Reset Password
                            </h2>
                            <p className="mt-1 text-xs text-zinc-500">
                                Set a new login password for {resetTarget.full_name} (
                                {resetTarget.email}).
                            </p>

                            <div className="mt-4">
                                <label className="block text-xs font-semibold text-zinc-700">
                                    New Password (min 8 characters)
                                </label>
                                <input
                                    type="password"
                                    required
                                    minLength={8}
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#F4F5F9] px-3 py-2 text-sm text-zinc-900"
                                />
                            </div>

                            <div className="mt-6 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setResetTarget(null)}
                                    className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingPassword}
                                    className="rounded-xl bg-[#3B5BFD] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {savingPassword ? "Updating..." : "Save Password"}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </AdminLayout>
    );
}