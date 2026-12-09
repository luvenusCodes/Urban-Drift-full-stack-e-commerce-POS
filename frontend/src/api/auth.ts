import { apiClient } from "./client";
import type { AuthUser, LoginRequest, TokenResponse } from "../types/api";

export const TOKEN_STORAGE_KEY = "ud_access_token";

export async function loginRequest(payload: LoginRequest): Promise<TokenResponse> {
    const { data } = await apiClient.post<TokenResponse>("/auth/login", payload);
    return data;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
    const { data } = await apiClient.get<AuthUser>("/auth/me");
    return {
        ...data,
        roles: data.roles ?? [],
        permissions: data.permissions ?? [],
    };
}