import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import {
    fetchCurrentUser,
    loginRequest,
    TOKEN_STORAGE_KEY,
} from "../api/auth";
import type { AuthUser, LoginRequest } from "../types/api";

interface AuthContextValue {
    user: AuthUser | null;
    token: string | null;
    isLoading: boolean;
    isAuthenticated: boolean;
    isStaff: boolean;
    login: (credentials: LoginRequest) => Promise<AuthUser>;
    logout: () => void;
    hasPermission: (permissionCode: string) => boolean;
    hasRole: (roleName: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const STAFF_ROLES = new Set(["owner", "admin", "manager", "staff"]);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [token, setToken] = useState<string | null>(() =>
        localStorage.getItem(TOKEN_STORAGE_KEY)
    );
    const [user, setUser] = useState<AuthUser | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(Boolean(token));

    const logout = useCallback(() => {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken(null);
        setUser(null);
    }, []);

    useEffect(() => {
        let active = true;

        async function hydrateSession() {
            if (!token) {
                setIsLoading(false);
                return;
            }
            try {
                const profile = await fetchCurrentUser();
                if (active) setUser(profile);
            } catch {
                if (active) logout();
            } finally {
                if (active) setIsLoading(false);
            }
        }

        hydrateSession();
        return () => {
            active = false;
        };
    }, [token, logout]);

    const login = useCallback(async (credentials: LoginRequest): Promise<AuthUser> => {
        const res = await loginRequest(credentials);
        localStorage.setItem(TOKEN_STORAGE_KEY, res.access_token);
        setToken(res.access_token);

        const profile = res.user
            ? {
                ...res.user,
                roles: res.user.roles ?? [],
                permissions: res.user.permissions ?? [],
            }
            : await fetchCurrentUser();

        setUser(profile);
        return profile;
    }, []);

    const hasPermission = useCallback(
        (permissionCode: string) => {
            if (!user) return false;
            if (user.roles.includes("owner")) return true;
            return user.permissions.includes(permissionCode);
        },
        [user]
    );

    const hasRole = useCallback(
        (roleName: string) => Boolean(user?.roles.includes(roleName)),
        [user]
    );

    const isStaff = useMemo(
        () => Boolean(user?.roles.some((r) => STAFF_ROLES.has(r))),
        [user]
    );

    const value = useMemo<AuthContextValue>(
        () => ({
            user,
            token,
            isLoading,
            isAuthenticated: Boolean(user && token),
            isStaff,
            login,
            logout,
            hasPermission,
            hasRole,
        }),
        [user, token, isLoading, isStaff, login, logout, hasPermission, hasRole]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
    const ctx = useContext(AuthContext);
    if (!ctx) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return ctx;
}