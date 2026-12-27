import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  authState,
  confirmSignUp,
  forgotPassword,
  refreshAuth,
  resetPassword,
  signIn,
  signOut,
  signUp,
  startAuthListener,
  takeLinkToken,
} from "./auth";
import { readBoot } from "./boot";
import {
  IconActivity,
  IconAlert,
  IconCheck,
  IconLogOut,
  IconMoon,
  IconPencil,
  IconPlus,
  IconRefresh,
  IconSun,
  IconTrash,
  IconX,
} from "./icons";
import { type PageMetrics, readPageMetrics, traces } from "./perf";
import {
  createTodo,
  deleteTodo,
  listTodos,
  renameTodo,
  RpcError,
  type Todo,
  toggleTodo,
} from "./rpc";

type AuthTab = "sign-in" | "sign-up" | "forgot";

interface Notice {
  kind: "ok" | "err";
  text: string;
}

const fmtMs = (n: number | null | undefined) => (typeof n === "number" ? `${n.toFixed(2)}ms` : "—");
const fmtB = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)}KB` : `${n}B`);

export default function App() {
  const boot = readBoot();
  const [theme, setTheme] = createSignal<"light" | "dark">(
    document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
  );
  const [pathname, setPathname] = createSignal(window.location.pathname);
  const [authTab, setAuthTab] = createSignal<AuthTab>("sign-in");
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [linkToken, setLinkToken] = createSignal<string | null>(null);
  const [authNotice, setAuthNotice] = createSignal<Notice | null>(null);
  const [authBusy, setAuthBusy] = createSignal(false);

  const [todos, setTodos] = createSignal<Todo[]>(boot?.todos ?? []);
  const [todosLoaded, setTodosLoaded] = createSignal(Boolean(boot?.user));
  const [todosLoading, setTodosLoading] = createSignal(false);
  const [todoError, setTodoError] = createSignal<string | null>(null);
  const [newTitle, setNewTitle] = createSignal("");
  const [todoBusy, setTodoBusy] = createSignal(false);
  const [editingId, setEditingId] = createSignal<number | null>(null);
  const [editingTitle, setEditingTitle] = createSignal("");
  const [pageMetrics, setPageMetrics] = createSignal<PageMetrics | null>(null);

  let perfDlg: HTMLDialogElement | undefined;

  const toggleTheme = () => {
    const next = theme() === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Ignore storage failures.
    }
  };

  const syncRouteToken = () => {
    const p = window.location.pathname;
    setPathname(p);
    if (p === "/confirm" || p === "/reset" || p === "/new-email") {
      const tok = takeLinkToken();
      if (tok) setLinkToken(tok);
    }
  };

  const navigate = (target: string) => {
    window.history.pushState({}, "", target);
    setAuthNotice(null);
    syncRouteToken();
  };

  const upsertTodo = (todo: Todo) => {
    setTodos((items) =>
      items.some((t) => t.id === todo.id)
        ? items.map((t) => (t.id === todo.id ? todo : t))
        : [todo, ...items],
    );
  };

  const loadTodos = async () => {
    setTodosLoading(true);
    setTodoError(null);
    try {
      const rows = await listTodos();
      const seen = new Set<number>();
      setTodos(
        rows.filter((t) => {
          if (seen.has(t.id)) return false;
          seen.add(t.id);
          return true;
        }),
      );
      setTodosLoaded(true);
    } catch (err) {
      if (err instanceof RpcError && err.code === -32001) {
        await refreshAuth();
        return;
      }
      setTodoError(err instanceof Error ? err.message : "Failed to load tasks.");
    } finally {
      setTodosLoading(false);
    }
  };

  const openPerf = () => {
    setPageMetrics(readPageMetrics());
    perfDlg?.showModal();
  };

  onMount(() => {
    startAuthListener();
    syncRouteToken();
    const onPop = () => syncRouteToken();
    window.addEventListener("popstate", onPop);
    onCleanup(() => window.removeEventListener("popstate", onPop));
    requestAnimationFrame(() => setPageMetrics(readPageMetrics()));
  });

  createEffect(() => {
    const st = authState();
    if (st._tag === "SignedIn") {
      if (!todosLoaded()) {
        void loadTodos();
      }
      if (pathname() === "/confirm" || pathname() === "/reset") {
        window.history.replaceState({}, "", "/");
        setPathname("/");
        setLinkToken(null);
      }
      if (typeof EventSource !== "undefined") {
        const es = new EventSource("/events");
        es.addEventListener("sync", (ev) => {
          try {
            const msg = JSON.parse((ev as MessageEvent<string>).data) as
              | { kind: "upsert"; todo: Todo }
              | { kind: "delete"; id: number };
            if (msg.kind === "upsert") {
              upsertTodo(msg.todo);
            } else if (msg.kind === "delete") {
              setTodos((items) => items.filter((t) => t.id !== msg.id));
              if (editingId() === msg.id) cancelEdit();
            }
          } catch {
            // Ignore malformed sync events.
          }
        });
        onCleanup(() => es.close());
      }
    } else if (st._tag === "SignedOut") {
      setTodos([]);
      setTodosLoaded(false);
      setEditingId(null);
    }
  });

  const handleAuthSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      const tab = authTab();
      const res =
        tab === "sign-in"
          ? await signIn(email(), password())
          : tab === "sign-up"
            ? await signUp(email(), password())
            : await forgotPassword(email());
      setAuthNotice({ kind: res.ok ? "ok" : "err", text: res.message });
      if (res.ok && tab === "sign-in") {
        setPassword("");
        setTodosLoaded(false);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirm = async (e: SubmitEvent) => {
    e.preventDefault();
    const tok = linkToken();
    if (!tok) {
      setAuthNotice({ kind: "err", text: "Missing confirmation token." });
      return;
    }
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      const res = await confirmSignUp(tok, password());
      setAuthNotice({ kind: res.ok ? "ok" : "err", text: res.message });
      if (res.ok) {
        setPassword("");
        setLinkToken(null);
        setTodosLoaded(false);
        navigate("/");
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleReset = async (e: SubmitEvent) => {
    e.preventDefault();
    const tok = linkToken();
    if (!tok) {
      setAuthNotice({ kind: "err", text: "Missing reset token." });
      return;
    }
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      const res = await resetPassword(tok, password());
      setAuthNotice({ kind: res.ok ? "ok" : "err", text: res.message });
      if (res.ok) {
        setPassword("");
        setLinkToken(null);
        setAuthTab("sign-in");
        window.history.replaceState({}, "", "/");
        setPathname("/");
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut();
      setAuthNotice(null);
      setTodoError(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdd = async (e: SubmitEvent) => {
    e.preventDefault();
    if (todoBusy()) return;
    const title = newTitle().trim();
    if (!title) return;
    setTodoBusy(true);
    setTodoError(null);
    try {
      const created = await createTodo(title);
      upsertTodo(created);
      setNewTitle("");
    } catch (err) {
      if (err instanceof RpcError && err.code === -32001) {
        await refreshAuth();
        return;
      }
      setTodoError(err instanceof Error ? err.message : "Failed to add task.");
    } finally {
      setTodoBusy(false);
    }
  };

  const handleToggle = async (todo: Todo) => {
    setTodoError(null);
    const prev = todos();
    setTodos((items) => items.map((t) => (t.id === todo.id ? { ...t, done: !t.done } : t)));
    try {
      const updated = await toggleTodo(todo.id);
      upsertTodo(updated);
    } catch (err) {
      setTodos(prev);
      if (err instanceof RpcError && err.code === -32001) {
        await refreshAuth();
        return;
      }
      setTodoError(err instanceof Error ? err.message : "Failed to update task.");
    }
  };

  const beginEdit = (todo: Todo) => {
    setEditingId(todo.id);
    setEditingTitle(todo.title);
    setTodoError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditingTitle("");
  };

  const handleSaveEdit = async (e: SubmitEvent, id: number) => {
    e.preventDefault();
    const title = editingTitle().trim();
    if (!title) {
      setTodoError("Title cannot be empty.");
      return;
    }
    setTodoError(null);
    try {
      const updated = await renameTodo(id, title);
      upsertTodo(updated);
      cancelEdit();
    } catch (err) {
      if (err instanceof RpcError && err.code === -32001) {
        await refreshAuth();
        return;
      }
      setTodoError(err instanceof Error ? err.message : "Failed to rename task.");
    }
  };

  const handleDelete = async (id: number) => {
    setTodoError(null);
    const prev = todos();
    setTodos((items) => items.filter((t) => t.id !== id));
    if (editingId() === id) cancelEdit();
    try {
      await deleteTodo(id);
    } catch (err) {
      setTodos(prev);
      if (err instanceof RpcError && err.code === -32001) {
        await refreshAuth();
        return;
      }
      setTodoError(err instanceof Error ? err.message : "Failed to delete task.");
    }
  };

  const closeOnBackdrop = (e: MouseEvent, dlg: HTMLDialogElement | undefined) => {
    if (e.target === dlg) dlg?.close();
  };

  return (
    <div class="app">
      <header class="hdr">
        <div class="hdr-in">
          <h1 class="brand">Todos</h1>
          <div class="hdr-r">
            <button type="button" class="btn btn-g btn-sm" onClick={openPerf} aria-label="Performance profiler">
              <IconActivity />
              <Show when={pageMetrics()}>
                {(m) => <span class="mono">{m().ttfbMs.toFixed(1)}ms</span>}
              </Show>
            </button>

            <button
              type="button"
              class="btn btn-g btn-ic"
              onClick={toggleTheme}
              aria-label={theme() === "dark" ? "Light theme" : "Dark theme"}
            >
              <Show when={theme() === "dark"} fallback={<IconMoon />}>
                <IconSun />
              </Show>
            </button>

            <Show when={authState()._tag === "SignedIn"}>
              {(_) => {
                const st = authState();
                const userEmail = st._tag === "SignedIn" ? st.user.email : "";
                return (
                  <>
                    <div class="sep" />
                    <span class="email" title={userEmail}>{userEmail}</span>
                    <button
                      type="button"
                      class="btn btn-g btn-ic"
                      disabled={authBusy()}
                      onClick={() => void handleSignOut()}
                      aria-label="Sign out"
                      title="Sign out"
                    >
                      <IconLogOut />
                    </button>
                  </>
                );
              }}
            </Show>
          </div>
        </div>
      </header>

      <main class="main">
        <Show when={authState()._tag === "Loading"}>
          <div class="empty">Loading…</div>
        </Show>

        <Show when={authState()._tag === "Unknown"}>
          <div class="auth-w">
            <section class="card">
              <div class="c-hd">
                <h2 class="c-t">Offline</h2>
                <p class="c-d">Could not verify your session.</p>
              </div>
              <button type="button" class="btn btn-p btn-w" onClick={() => void refreshAuth()}>Retry</button>
            </section>
          </div>
        </Show>

        <Show when={authState()._tag === "SignedOut" && pathname() === "/confirm"}>
          <div class="auth-w">
            <section class="card">
              <div class="c-hd">
                <h2 class="c-t">Confirm account</h2>
                <p class="c-d">Enter your password to verify your email and sign in.</p>
              </div>
              <Show when={authNotice()}>
                {(n) => <div class={`alrt ${n().kind === "err" ? "alrt-e" : ""}`}>{n().text}</div>}
              </Show>
              <form class="form" onSubmit={(e) => void handleConfirm(e)}>
                <div class="fld">
                  <label class="lbl" for="cp">Password</label>
                  <input
                    id="cp"
                    class="inp"
                    type="password"
                    autocomplete="current-password"
                    minlength={8}
                    maxlength={128}
                    required
                    value={password()}
                    onInput={(e) => setPassword(e.currentTarget.value)}
                    placeholder="Your sign-up password"
                  />
                </div>
                <button type="submit" class="btn btn-p btn-w" disabled={authBusy() || !linkToken()}>
                  {authBusy() ? "Confirming…" : "Confirm & sign in"}
                </button>
                <button type="button" class="btn btn-g btn-w" onClick={() => navigate("/")}>Back to sign in</button>
              </form>
            </section>
          </div>
        </Show>

        <Show when={authState()._tag === "SignedOut" && pathname() === "/reset"}>
          <div class="auth-w">
            <section class="card">
              <div class="c-hd">
                <h2 class="c-t">Reset password</h2>
                <p class="c-d">Choose a new password for your account.</p>
              </div>
              <Show when={authNotice()}>
                {(n) => <div class={`alrt ${n().kind === "err" ? "alrt-e" : ""}`}>{n().text}</div>}
              </Show>
              <form class="form" onSubmit={(e) => void handleReset(e)}>
                <div class="fld">
                  <label class="lbl" for="rp">New password</label>
                  <input
                    id="rp"
                    class="inp"
                    type="password"
                    autocomplete="new-password"
                    minlength={8}
                    maxlength={128}
                    required
                    value={password()}
                    onInput={(e) => setPassword(e.currentTarget.value)}
                    placeholder="At least 8 characters"
                  />
                  <span class="hint">8–128 characters.</span>
                </div>
                <button type="submit" class="btn btn-p btn-w" disabled={authBusy() || !linkToken()}>
                  {authBusy() ? "Updating…" : "Update password"}
                </button>
                <button type="button" class="btn btn-g btn-w" onClick={() => navigate("/")}>Back to sign in</button>
              </form>
            </section>
          </div>
        </Show>

        <Show when={authState()._tag === "SignedOut" && pathname() !== "/confirm" && pathname() !== "/reset"}>
          <div class="auth-w">
            <section class="card">
              <div class="c-hd">
                <h2 class="c-t">
                  {authTab() === "sign-in" ? "Sign in" : authTab() === "sign-up" ? "Create an account" : "Forgot password"}
                </h2>
                <p class="c-d">
                  {authTab() === "sign-in"
                    ? "Enter your email and password to continue."
                    : authTab() === "sign-up"
                      ? "Start managing your tasks."
                      : "A reset link will be logged on the server."}
                </p>
              </div>

              <Show when={authTab() !== "forgot"}>
                <div class="tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    class="tab"
                    aria-selected={authTab() === "sign-in"}
                    onClick={() => { setAuthTab("sign-in"); setAuthNotice(null); }}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    role="tab"
                    class="tab"
                    aria-selected={authTab() === "sign-up"}
                    onClick={() => { setAuthTab("sign-up"); setAuthNotice(null); }}
                  >
                    Sign up
                  </button>
                </div>
              </Show>

              <Show when={authNotice()}>
                {(n) => <div class={`alrt ${n().kind === "err" ? "alrt-e" : ""}`}>{n().text}</div>}
              </Show>

              <form class="form" onSubmit={(e) => void handleAuthSubmit(e)}>
                <div class="fld">
                  <label class="lbl" for="em">Email</label>
                  <input
                    id="em"
                    class="inp"
                    type="email"
                    autocomplete="username"
                    required
                    value={email()}
                    onInput={(e) => setEmail(e.currentTarget.value)}
                    placeholder="you@example.com"
                  />
                </div>

                <Show when={authTab() !== "forgot"}>
                  <div class="fld">
                    <div class="lbl-row">
                      <label class="lbl" for="pw">Password</label>
                      <Show when={authTab() === "sign-in"}>
                        <button type="button" class="lnk" onClick={() => { setAuthTab("forgot"); setAuthNotice(null); }}>
                          Forgot?
                        </button>
                      </Show>
                    </div>
                    <input
                      id="pw"
                      class="inp"
                      type="password"
                      autocomplete={authTab() === "sign-in" ? "current-password" : "new-password"}
                      minlength={8}
                      maxlength={128}
                      required
                      value={password()}
                      onInput={(e) => setPassword(e.currentTarget.value)}
                      placeholder={authTab() === "sign-in" ? "••••••••" : "At least 8 characters"}
                    />
                    <Show when={authTab() === "sign-up"}>
                      <span class="hint">8–128 characters.</span>
                    </Show>
                  </div>
                </Show>

                <button type="submit" class="btn btn-p btn-w" disabled={authBusy()}>
                  {authBusy() ? "Working…" : authTab() === "sign-in" ? "Continue" : authTab() === "sign-up" ? "Create account" : "Send reset link"}
                </button>

                <Show when={authTab() === "forgot"}>
                  <button type="button" class="btn btn-g btn-w" onClick={() => { setAuthTab("sign-in"); setAuthNotice(null); }}>
                    Back to sign in
                  </button>
                </Show>
              </form>
            </section>
          </div>
        </Show>

        <Show when={authState()._tag === "SignedIn"}>
          <div class="work">
            <form class="add-f" onSubmit={(e) => void handleAdd(e)}>
              <input
                class="inp inp-lg"
                type="text"
                maxlength={280}
                placeholder="Add a task..."
                aria-label="New task"
                value={newTitle()}
                onInput={(e) => setNewTitle(e.currentTarget.value)}
                disabled={todoBusy()}
              />
              <button type="submit" class="btn btn-p inp-lg" disabled={todoBusy() || !newTitle().trim()}>
                <IconPlus /> Add
              </button>
            </form>

            <Show when={todoError()}>
              {(msg) => (
                <div class="alrt alrt-e">
                  <div class="alrt-row"><IconAlert /><span>{msg()}</span></div>
                </div>
              )}
            </Show>

            <div class="list-w">
              <Show when={!todosLoading()} fallback={<div class="empty">Loading…</div>}>
                <Show
                  when={todos().length > 0}
                  fallback={<div class="empty">Nothing here yet.</div>}
                >
                  <ul class="list">
                    <For each={todos()}>
                      {(todo) => (
                        <li class="row">
                          <Show
                            when={editingId() === todo.id}
                            fallback={
                              <>
                                <input
                                  type="checkbox"
                                  class="chk"
                                  checked={todo.done}
                                  onChange={() => void handleToggle(todo)}
                                  aria-label={`Mark "${todo.title}" ${todo.done ? "active" : "done"}`}
                                />
                                <span
                                  class={`ttl ${todo.done ? "done" : ""}`}
                                  onDblClick={() => beginEdit(todo)}
                                  title="Double-click to edit"
                                >
                                  {todo.title}
                                </span>
                                <div class="acts">
                                  <button type="button" class="btn btn-g btn-xs" onClick={() => beginEdit(todo)} aria-label="Edit task">
                                    <IconPencil />
                                  </button>
                                  <button type="button" class="btn btn-g btn-xs" onClick={() => void handleDelete(todo.id)} aria-label="Delete task">
                                    <IconTrash />
                                  </button>
                                </div>
                              </>
                            }
                          >
                            <form class="ed-f" onSubmit={(e) => void handleSaveEdit(e, todo.id)}>
                              <input
                                class="inp inp-sm"
                                type="text"
                                maxlength={280}
                                value={editingTitle()}
                                onInput={(e) => setEditingTitle(e.currentTarget.value)}
                                onKeyDown={(e) => { if (e.key === "Escape") cancelEdit(); }}
                                autofocus
                              />
                              <button type="submit" class="btn btn-p btn-xs" aria-label="Save task"><IconCheck /></button>
                              <button type="button" class="btn btn-g btn-xs" onClick={cancelEdit} aria-label="Cancel editing"><IconX /></button>
                            </form>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </Show>
            </div>
          </div>
        </Show>
      </main>

      <dialog class="dlg" ref={perfDlg} onClick={(e) => closeOnBackdrop(e, perfDlg)}>
        <div class="dlg-hd">
          <div>
            <h2 class="dlg-t">Performance</h2>
            <p class="dlg-d">Page load timing, wire size, and live RPC server breakdown.</p>
          </div>
          <div class="dlg-a">
            <button type="button" class="btn btn-o btn-sm" onClick={() => setPageMetrics(readPageMetrics())}>
              <IconRefresh /> Refresh
            </button>
            <button type="button" class="btn btn-g btn-xs" onClick={() => perfDlg?.close()} aria-label="Close">
              <IconX />
            </button>
          </div>
        </div>
        <Show when={pageMetrics()}>
          {(m) => (
            <>
              <div class="p-grid">
                <div class="stat"><div class="stat-l">TTFB</div><div class="stat-v">{fmtMs(m().ttfbMs)}</div></div>
                <div class="stat"><div class="stat-l">FCP</div><div class="stat-v">{fmtMs(m().fcpMs)}</div></div>
                <div class="stat"><div class="stat-l">DOM Ready</div><div class="stat-v">{fmtMs(m().domInteractiveMs)}</div></div>
                <div class="stat"><div class="stat-l">Protocol</div><div class="stat-v">{m().protocol}</div></div>
                <div class="stat"><div class="stat-l">HTML Wire</div><div class="stat-v">{fmtB(m().htmlTransferBytes)}</div></div>
                <div class="stat"><div class="stat-l">JS Wire</div><div class="stat-v">{fmtB(m().jsTransferBytes)}</div></div>
              </div>
              <Show when={Object.keys(m().docServerTiming).length > 0}>
                <p class="p-sub">Document Server-Timing</p>
                <div class="tbl-w">
                  <table class="tbl">
                    <thead><tr><th>Stage</th><th class="r">Duration</th></tr></thead>
                    <tbody>
                      <For each={Object.entries(m().docServerTiming)}>
                        {([k, v]) => <tr><td>{k}</td><td class="r">{v.toFixed(3)}ms</td></tr>}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Show>
            </>
          )}
        </Show>

        <p class="p-sub">Live RPC & Auth Traces ({traces().length})</p>
        <Show when={traces().length > 0} fallback={<div class="empty empty-b">No requests yet (initial load used embedded __boot).</div>}>
          <div class="tbl-w">
            <table class="tbl">
              <thead>
                <tr>
                  <th>Operation</th>
                  <th class="r">RTT</th>
                  <th class="r">Srv</th>
                  <th class="r">Auth</th>
                  <th class="r">DB</th>
                  <th class="r">Bytes</th>
                </tr>
              </thead>
              <tbody>
                <For each={traces()}>
                  {(t) => (
                    <tr>
                      <td>{t.op}</td>
                      <td class="r">{t.rttMs.toFixed(2)}ms</td>
                      <td class="r">{fmtMs(t.serverTimings.total)}</td>
                      <td class="r">{fmtMs(t.serverTimings.auth)}</td>
                      <td class="r">{fmtMs(t.serverTimings.db)}</td>
                      <td class="r">{fmtB(t.resBytes)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </dialog>
    </div>
  );
}
