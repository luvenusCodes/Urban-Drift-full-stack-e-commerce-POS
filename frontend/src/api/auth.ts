import type { AuthUser, LoginRequest, TokenResponse } from "../types/api";

export const TOKEN_STORAGE_KEY = "urbandrift_access_token";

const API_BASE_URL = (
    (import.meta.env.VITE_API_URL as string | undefined) ||
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    "https://urban-drift-full-stack-e-commerce-pos-production.up.railway.app"
).replace(/\/$/, "");

export interface RegisterRequest {
    full_name: string;
    email: string;
    password: string;
}

export interface ForgotPasswordRequest {
    email: string;
}

export interface ResetPasswordRequest {
    email: string;
    code: string;
    new_password: string;
}

async function authRequest<T>(
    path: string,
    options: RequestInit = {},
    includeAuth = false
): Promise<T> {
    const headers = new Headers(options.headers);
    if (!headers.has("Content-Type") && options.body) {
        headers.set("Content-Type", "application/json");
    }

    if (includeAuth) {
        const token = localStorage.getItem(TOKEN_STORAGE_KEY);
        if (token) {
            headers.set("Authorization", `Bearer ${token}`);
        }
    }

    const res = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const detail =
            typeof data?.detail === "string"
                ? data.detail
                : Array.isArray(data?.detail) && data.detail[0]?.msg
                    ? String(data.detail[0].msg)
                    : "Request failed. Please check your details and try again.";
        throw new Error(detail);
    }

    return data as T;
}

export async function loginRequest(credentials: LoginRequest): Promise<TokenResponse> {
    return authRequest<TokenResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials),
    });
}

export async function registerRequest(payload: RegisterRequest): Promise<TokenResponse> {
    return authRequest<TokenResponse>("/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
    });
}

export async function forgotPasswordRequest(
    payload: ForgotPasswordRequest
): Promise<{ message: string }> {
    return authRequest<{ message: string }>("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify(payload),
    });
}

export async function resetPasswordRequest(
    payload: ResetPasswordRequest
): Promise<{ message: string }> {
    return authRequest<{ message: string }>("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify(payload),
    });
}

export async function fetchCurrentUser(): Promise<AuthUser> {
    return authRequest<AuthUser>("/auth/me", { method: "GET" }, true);
}