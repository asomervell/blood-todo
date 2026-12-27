import { parseServerTiming, recordTrace } from "./perf";

export interface Todo {
  id: number;
  title: string;
  done: boolean;
  created_at: number;
}

export class RpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "RpcError";
    this.code = code;
    this.data = data;
  }
}

type JsonRpcResponse<T> =
  | { jsonrpc: "2.0"; result: T; id: number }
  | { jsonrpc: "2.0"; error: { code: number; message: string; data?: unknown }; id: number | string | null };

let nextId = 1;

async function callRpc<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  const id = nextId++;
  const reqBody = JSON.stringify(
    params === undefined
      ? { jsonrpc: "2.0", id, method }
      : { jsonrpc: "2.0", id, method, params },
  );

  const t0 = performance.now();
  const res = await fetch("/rpc", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: reqBody,
  });
  const raw = await res.text();
  recordTrace({
    op: method,
    status: res.status,
    rttMs: performance.now() - t0,
    serverTimings: parseServerTiming(res.headers.get("Server-Timing")),
    reqBytes: reqBody.length,
    resBytes: raw.length,
    encoding: res.headers.get("Content-Encoding") || "raw",
  });

  if (!res.ok) {
    throw new RpcError(res.status, `HTTP ${res.status}`);
  }

  const envelope = JSON.parse(raw) as JsonRpcResponse<T>;
  if ("error" in envelope) {
    throw new RpcError(envelope.error.code, envelope.error.message, envelope.error.data);
  }
  return envelope.result;
}

export const listTodos = async (): Promise<Todo[]> =>
  (await callRpc<{ todos: Todo[] }>("todos.list")).todos;

export const createTodo = async (title: string): Promise<Todo> =>
  (await callRpc<{ todo: Todo }>("todos.create", { title })).todo;

export const toggleTodo = async (id: number): Promise<Todo> =>
  (await callRpc<{ todo: Todo }>("todos.toggle", { id })).todo;

export const renameTodo = async (id: number, title: string): Promise<Todo> =>
  (await callRpc<{ todo: Todo }>("todos.rename", { id, title })).todo;

export const deleteTodo = async (id: number): Promise<boolean> =>
  (await callRpc<{ deleted: boolean }>("todos.delete", { id })).deleted;
