import { createSignal } from "solid-js";
import { readBoot } from "./boot";
import { parseServerTiming, recordTrace } from "./perf";

export type AuthState =
  | { _tag: "Loading" }
  | { _tag: "SignedIn"; user: { id: string; email: string } }
  | { _tag: "SignedOut" }
  | { _tag: "Unknown" };

export interface AuthResult {
  ok: boolean;
  message: string;
}

const boot = readBoot();
const initial: AuthState = boot
  ? boot.user
    ? { _tag: "SignedIn", user: boot.user }
    : { _tag: "SignedOut" }
  : { _tag: "Loading" };

const [authState, setAuthState] = createSignal<AuthState>(initial);
export { authState };

const BASE = "/api/auth";
const channel =
  typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("blood-oath") : null;
let started = false;

function announce() {
  try {
    channel?.postMessage("changed");
  } catch {
    // Ignore closed channel.
  }
}

function errorMessage(tag: string | undefined, retryAfter?: number): string {
  switch (tag) {
    case "InvalidCredentials":
      return "Wrong email or password.";
    case "WeakPassword":
      return "Password must be 8–128 characters.";
    case "InvalidToken":
      return "This link is invalid, expired, or already used.";
    case "EmailTaken":
      return "That email is already in use.";
    case "OriginNotAllowed":
      return "Request origin was rejected.";
    case "RateLimited":
      return typeof retryAfter === "number"
        ? `Too many attempts. Try again in ${retryAfter}s.`
        : "Too many attempts. Wait a moment.";
    case "NotAllowed":
      return "Action not allowed.";
    case "InvalidRequest":
      return "Please check your input.";
    default:
      return "Request failed. Please try again.";
  }
}

async function authFetch(
  path: string,
  method: "GET" | "POST",
  body?: Record<string, unknown>,
): Promise<{ res: Response; raw: string }> {
  const op = `auth ${path}`;
  const reqText = body ? JSON.stringify(body) : "";
  const t0 = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: "same-origin",
    headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
    body: method === "POST" ? reqText : undefined,
  });
  const raw = await res.text();
  recordTrace({
    op,
    status: res.status,
    rttMs: performance.now() - t0,
    serverTimings: parseServerTiming(res.headers.get("Server-Timing")),
    reqBytes: reqText.length,
    resBytes: raw.length,
    encoding: res.headers.get("Content-Encoding") || "raw",
  });
  return { res, raw };
}

function parseTag(raw: string): { tag?: string; retryAfter?: number } {
  try {
    const j = JSON.parse(raw) as { _tag?: unknown; retryAfterSeconds?: unknown };
    return {
      tag: typeof j._tag === "string" ? j._tag : undefined,
      retryAfter: typeof j.retryAfterSeconds === "number" ? j.retryAfterSeconds : undefined,
    };
  } catch {
    return {};
  }
}

export async function refreshAuth(): Promise<void> {
  try {
    const { res, raw } = await authFetch("/session", "GET");
    if (res.status === 401) {
      setAuthState({ _tag: "SignedOut" });
      return;
    }
    if (!res.ok) {
      setAuthState({ _tag: "Unknown" });
      return;
    }
    const data = JSON.parse(raw) as { user: { id: string; email: string } };
    setAuthState({ _tag: "SignedIn", user: data.user });
  } catch {
    setAuthState({ _tag: "Unknown" });
  }
}

export function startAuthListener(): void {
  if (started) return;
  started = true;
  if (!boot) {
    void refreshAuth();
  }
  channel?.addEventListener("message", () => {
    void refreshAuth();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshAuth();
  });
}

export function takeLinkToken(): string | null {
  const hash = window.location.hash;
  if (!hash) return null;
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const tok = params.get("token");
  if (tok) {
    window.history.replaceState({}, "", window.location.pathname + window.location.search);
  }
  return tok;
}

export async function signUp(email: string, password: string): Promise<AuthResult> {
  try {
    const { res, raw } = await authFetch("/sign-up/email", "POST", {
      email: email.trim(),
      password,
    });
    if (res.ok) return { ok: true, message: "Confirmation link logged on server." };
    const { tag, retryAfter } = parseTag(raw);
    return { ok: false, message: errorMessage(tag, retryAfter) };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function confirmSignUp(token: string, password: string): Promise<AuthResult> {
  try {
    const { res, raw } = await authFetch("/sign-up/confirm", "POST", { token, password });
    if (res.ok) {
      const data = JSON.parse(raw) as { user: { id: string; email: string } };
      setAuthState({ _tag: "SignedIn", user: data.user });
      announce();
      return { ok: true, message: "Account confirmed." };
    }
    const { tag, retryAfter } = parseTag(raw);
    return { ok: false, message: errorMessage(tag, retryAfter) };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  try {
    const { res, raw } = await authFetch("/sign-in/email", "POST", {
      email: email.trim(),
      password,
    });
    if (res.ok) {
      const data = JSON.parse(raw) as {
        user?: { id: string; email: string };
        secondStep?: unknown;
      };
      if (data.secondStep) {
        return { ok: false, message: "Second verification step required." };
      }
      if (data.user) {
        setAuthState({ _tag: "SignedIn", user: data.user });
        announce();
      }
      return { ok: true, message: "Signed in." };
    }
    const { tag, retryAfter } = parseTag(raw);
    return { ok: false, message: errorMessage(tag, retryAfter) };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function signOut(): Promise<AuthResult> {
  try {
    const { res } = await authFetch("/sign-out", "POST", {});
    if (res.ok) {
      setAuthState({ _tag: "SignedOut" });
      announce();
      return { ok: true, message: "Signed out." };
    }
    return { ok: false, message: "Failed to sign out." };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function forgotPassword(email: string): Promise<AuthResult> {
  try {
    const { res, raw } = await authFetch("/password/forgot", "POST", { email: email.trim() });
    if (res.ok) {
      return { ok: true, message: "If an account exists, a reset link was logged on server." };
    }
    const { tag, retryAfter } = parseTag(raw);
    return { ok: false, message: errorMessage(tag, retryAfter) };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function resetPassword(token: string, password: string): Promise<AuthResult> {
  try {
    const { res, raw } = await authFetch("/password/reset", "POST", { token, password });
    if (res.ok) {
      setAuthState({ _tag: "SignedOut" });
      announce();
      return { ok: true, message: "Password updated. You can now sign in." };
    }
    const { tag, retryAfter } = parseTag(raw);
    return { ok: false, message: errorMessage(tag, retryAfter) };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}
