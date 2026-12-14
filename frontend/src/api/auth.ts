import { apiClient, TOKEN_STORAGE_KEY } from "./client";
import type { AuthUser, LoginRequest, TokenResponse } from "../types/api";

export { TOKEN_STORAGE_KEY };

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

export async function loginRequest(credentials: LoginRequest): Promise<TokenResponse> {
    const { data } = await apiClient.post<TokenResponse>("/auth/login", credentials);
    return data;
}

export async function registerRequest(payload: RegisterRequest): Promise<TokenResponse> {
    const { data } = await apiClient.post<TokenResponse>("/auth/register", payload);
    return data;
}

export async function forgotPasswordRequest(
    payload: ForgotPasswordRequest
): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>(
        "/auth/forgot-password",
        payload
    );
    return data;
}

export async function resetPasswordRequest(
    payload: ResetPasswordRequest
): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>(
        "/auth/reset-password",
        payload
    );
    return data;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
    const { data } = await apiClient.get<AuthUser>("/auth/me");
    return data;
}