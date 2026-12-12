import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

interface ProtectedRouteProps {
    requireStaff?: boolean;
    requireOwner?: boolean;
    requiredPermission?: string;
}

export function ProtectedRoute({
    requireStaff = false,
    requireOwner = false,
    requiredPermission,
}: ProtectedRouteProps) {
    const { user, isAuthenticated, isLoading, isStaff, hasPermission } = useAuth();
    const location = useLocation();

    const isOwner = Boolean(
        user?.roles?.some((r) => r.toLowerCase() === "owner")
    );

    if (isLoading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-300">
                <span className="text-sm tracking-wide">Verifying session...</span>
            </div>
        );
    }
    if (!isAuthenticated) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    if (requireStaff && !isStaff) {
        return <Navigate to="/" replace />;
    }

    if (requireOwner && !isOwner) {
        return <Navigate to="/admin/pos" replace />;
    }

    if (requiredPermission && !hasPermission(requiredPermission)) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4 text-center text-zinc-200">
                <h1 className="text-xl font-semibold text-white">Access Restricted</h1>
                <p className="mt-2 text-sm text-zinc-400">
                    Missing required permission:{" "}
                    <code className="rounded bg-zinc-900 px-1.5 py-0.5 text-amber-400">
                        {requiredPermission}
                    </code>
                </p>
            </div>
        );
    }

    return <Outlet />;
}