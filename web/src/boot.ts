export interface BootTodo {
  id: number;
  title: string;
  done: boolean;
  created_at: number;
}

export interface BootPayload {
  user: { id: string; email: string } | null;
  todos: BootTodo[];
}

let cached: BootPayload | null | undefined;

export function readBoot(): BootPayload | null {
  if (cached !== undefined) return cached;
  const el = document.getElementById("__boot");
  if (!el || !el.textContent || el.textContent.trim() === "") {
    cached = null;
    return null;
  }
  try {
    cached = JSON.parse(el.textContent) as BootPayload;
  } catch {
    cached = null;
  }
  return cached;
}
