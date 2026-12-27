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
