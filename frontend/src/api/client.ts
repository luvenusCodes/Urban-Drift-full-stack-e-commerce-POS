import axios from "axios";

export const TOKEN_STORAGE_KEY = "ud_access_token";

export const apiClient = axios.create({
    baseURL:
        import.meta.env.VITE_API_BASE_URL ||
        import.meta.env.VITE_API_URL ||
        "https://urban-drift-full-stack-e-commerce-pos-production.up.railway.app",
    headers: {
        "Content-Type": "application/json",
    },
});

const DB_LEAK_PATTERN =
    /sqlalchemy|asyncpg|psycopg|mysql|postgres|syntax error at or near|violates .* constraint|column .* does not exist|relation .* does not exist|select .* from|update .* set|delete from|insert into|traceback|pg_|sqlite/i;

function sanitizeErrorMessage(status: number | undefined, rawMessage: string): string {
    const trimmed = (rawMessage || "").trim();
    if ((status !== undefined && status >= 500) || DB_LEAK_PATTERN.test(trimmed) || !trimmed) {
        return "Something went wrong on our server. Please try again in a moment.";
    }
    return trimmed;
}

apiClient.interceptors.request.use((config) => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
        const status: number | undefined = error.response?.status;
        const detail = error.response?.data?.detail;
        const rawMessage =
            typeof detail === "string"
                ? detail
                : Array.isArray(detail)
                    ? detail.map((d: { msg: string }) => d.msg).join(", ")
                    : error.message || "Unexpected server error";

        return Promise.reject(new Error(sanitizeErrorMessage(status, rawMessage)));
    }
);