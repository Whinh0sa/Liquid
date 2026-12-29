import { ApiError } from "@workspace/api-client-react";

/**
 * Returns true when an error represents an HTTP 401 Unauthorized response.
 */
export function isUnauthorizedError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof ApiError) {
    return error.status === 401;
  }
  if (typeof error === "object" && "status" in error) {
    return (error as { status?: unknown }).status === 401;
  }
  return false;
}

/**
 * Converts an API or network error into a concise, plain-language message
 * suitable for mobile alerts and error banners.
 */
export function getPlainErrorMessage(error: unknown, fallback: string): string {
  if (isUnauthorizedError(error)) {
    return "Your session has expired or you are not signed in. Sign in again or switch to Guest Preview.";
  }

  if (error instanceof ApiError) {
    if (error.status >= 500) {
      return "The server encountered an error. Please try again in a moment.";
    }
    if (error.data && typeof error.data === "object") {
      const data = error.data as Record<string, unknown>;
      if (typeof data.error === "string" && data.error.trim()) {
        return data.error.trim();
      }
      if (typeof data.message === "string" && data.message.trim()) {
        return data.message.trim();
      }
    }
    return error.message || fallback;
  }

  if (error instanceof Error) {
    const msg = error.message.trim();
    if (
      msg.toLowerCase().includes("network request failed") ||
      msg.toLowerCase().includes("failed to fetch")
    ) {
      return "Unable to reach the server. Check your internet connection and try again.";
    }
    if (msg) return msg;
  }

  return fallback;
}
