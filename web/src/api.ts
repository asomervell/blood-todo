import { createSignal } from "solid-js";
import { tracedFetch } from "./perf";

export interface Todo {
  id: number;
  title: string;
  done: boolean;
}

export class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

type JsonRpcResponse<T> =
  | { jsonrpc: "2.0"; result: T }
  | { jsonrpc: "2.0"; error: { code: number; message: string } };

let nextId = 1;

async function callRpc<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  const payload = params === undefined
    ? { jsonrpc: "2.0", id: nextId++, method }
    : { jsonrpc: "2.0", id: nextId++, method, params };
  const { res, raw } = await tracedFetch(method, "/rpc", "POST", payload);
  if (!res.ok) throw new RpcError(res.status, `HTTP ${res.status}`);
  const env = JSON.parse(raw) as JsonRpcResponse<T>;
  if ("error" in env) throw new RpcError(env.error.code, env.error.message);
  return env.result;
}

export const listTodos = async () => (await callRpc<{ todos: Todo[] }>("todos.list")).todos;
export const createTodo = async (title: string) => (await callRpc<{ todo: Todo }>("todos.create", { title })).todo;
export const toggleTodo = async (id: number) => (await callRpc<{ todo: Todo }>("todos.toggle", { id })).todo;
export const renameTodo = async (id: number, title: string) => (await callRpc<{ todo: Todo }>("todos.rename", { id, title })).todo;
export const deleteTodo = async (id: number) => (await callRpc<{ deleted: boolean }>("todos.delete", { id })).deleted;

export interface BootPayload {
  user: { id: string; email: string } | null;
  todos: Todo[];
}

export type AuthState =
  | { _tag: "Loading" }
  | { _tag: "SignedIn"; user: { id: string; email: string } }
  | { _tag: "SignedOut" }
  | { _tag: "Unknown" };

export interface AuthResult {
  ok: boolean;
  message: string;
}

let cachedBoot: BootPayload | null | undefined;

export function readBoot(): BootPayload | null {
  if (cachedBoot !== undefined) return cachedBoot;
  const text = document.getElementById("__boot")?.textContent?.trim();
  if (!text) return (cachedBoot = null);
  try {
    return (cachedBoot = JSON.parse(text) as BootPayload);
  } catch {
    return (cachedBoot = null);
  }
}

const boot = readBoot();
const [authState, setAuthState] = createSignal<AuthState>(
  boot ? (boot.user ? { _tag: "SignedIn", user: boot.user } : { _tag: "SignedOut" }) : { _tag: "Loading" },
);
export { authState };

const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("blood-oath") : null;
let started = false;

const announce = () => {
  try {
    channel?.postMessage("changed");
  } catch {
    // Ignore closed channel.
  }
};

const ERRORS: Record<string, string> = {
  InvalidCredentials: "Wrong email or password.",
  WeakPassword: "Password must be 8–128 characters.",
  InvalidToken: "This link is invalid, expired, or already used.",
  EmailTaken: "That email is already in use.",
  OriginNotAllowed: "Request origin was rejected.",
  NotAllowed: "Action not allowed.",
  InvalidRequest: "Please check your input.",
};

function errorFromBody(raw: string): string {
  try {
    const j = JSON.parse(raw) as { _tag?: string; retryAfterSeconds?: number };
    if (j._tag === "RateLimited") {
      return typeof j.retryAfterSeconds === "number"
        ? `Too many attempts. Try again in ${j.retryAfterSeconds}s.`
        : "Too many attempts. Wait a moment.";
    }
    return (j._tag && ERRORS[j._tag]) || "Request failed. Please try again.";
  } catch {
    return "Request failed. Please try again.";
  }
}

async function postAuth(
  path: string,
  body: Record<string, unknown>,
  onOk: (raw: string) => AuthResult,
): Promise<AuthResult> {
  try {
    const { res, raw } = await tracedFetch(`auth ${path}`, `/api/auth${path}`, "POST", body);
    return res.ok ? onOk(raw) : { ok: false, message: errorFromBody(raw) };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function refreshAuth(): Promise<void> {
  try {
    const { res, raw } = await tracedFetch("auth /session", "/api/auth/session", "GET");
    if (res.status === 401) return void setAuthState({ _tag: "SignedOut" });
    if (!res.ok) return void setAuthState({ _tag: "Unknown" });
    setAuthState({ _tag: "SignedIn", user: (JSON.parse(raw) as { user: { id: string; email: string } }).user });
  } catch {
    setAuthState({ _tag: "Unknown" });
  }
}

export function startAuthListener(): void {
  if (started) return;
  started = true;
  if (!boot) void refreshAuth();
  channel?.addEventListener("message", () => void refreshAuth());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshAuth();
  });
}

export function takeLinkToken(): string | null {
  const hash = window.location.hash;
  if (!hash) return null;
  const tok = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash).get("token");
  if (tok) window.history.replaceState({}, "", window.location.pathname + window.location.search);
  return tok;
}

const signInFromRaw = (raw: string, message: string): AuthResult => {
  const { user } = JSON.parse(raw) as { user?: { id: string; email: string } };
  if (user) {
    setAuthState({ _tag: "SignedIn", user });
    announce();
  }
  return { ok: true, message };
};

export const signUp = (email: string, password: string) =>
  postAuth("/sign-up/email", { email: email.trim(), password }, () => ({ ok: true, message: "Confirmation link logged on server." }));
export const confirmSignUp = (token: string, password: string) =>
  postAuth("/sign-up/confirm", { token, password }, (raw) => signInFromRaw(raw, "Account confirmed."));
export const signIn = (email: string, password: string) =>
  postAuth("/sign-in/email", { email: email.trim(), password }, (raw) => signInFromRaw(raw, "Signed in."));
export const signOut = () =>
  postAuth("/sign-out", {}, () => {
    setAuthState({ _tag: "SignedOut" });
    announce();
    return { ok: true, message: "Signed out." };
  });
export const forgotPassword = (email: string) =>
  postAuth("/password/forgot", { email: email.trim() }, () => ({
    ok: true,
    message: "If an account exists, a reset link was logged on server.",
  }));
export const resetPassword = (token: string, password: string) =>
  postAuth("/password/reset", { token, password }, () => {
    setAuthState({ _tag: "SignedOut" });
    announce();
    return { ok: true, message: "Password updated. You can now sign in." };
  });
