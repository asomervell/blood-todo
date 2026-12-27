import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  authState,
  confirmSignUp,
  forgotPassword,
  readBoot,
  refreshAuth,
  resetPassword,
  signIn,
  signOut,
  signUp,
  startAuthListener,
  takeLinkToken,
} from "./auth";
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
import { createTodo, deleteTodo, listTodos, renameTodo, RpcError, type Todo, toggleTodo } from "./rpc";

type AuthTab = "sign-in" | "sign-up" | "forgot";
type AuthMode = AuthTab | "confirm" | "reset";

const AUTH_COPY: Record<AuthMode, { title: string; desc: string; cta: string; busy: string }> = {
  "sign-in": { title: "Sign in", desc: "Enter your email and password to continue.", cta: "Continue", busy: "Working…" },
  "sign-up": { title: "Create an account", desc: "Start managing your tasks.", cta: "Create account", busy: "Working…" },
  forgot: { title: "Forgot password", desc: "A reset link will be logged on the server.", cta: "Send reset link", busy: "Working…" },
  confirm: { title: "Confirm account", desc: "Enter your password to verify your email and sign in.", cta: "Confirm & sign in", busy: "Confirming…" },
  reset: { title: "Reset password", desc: "Choose a new password for your account.", cta: "Update password", busy: "Updating…" },
};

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
  const [authNotice, setAuthNotice] = createSignal<{ kind: "ok" | "err"; text: string } | null>(null);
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

  const signedInUser = () => {
    const st = authState();
    return st._tag === "SignedIn" ? st.user : null;
  };
  const authMode = (): AuthMode => {
    const p = pathname();
    return p === "/confirm" ? "confirm" : p === "/reset" ? "reset" : authTab();
  };
  const isLink = () => authMode() === "confirm" || authMode() === "reset";
  const isNewPw = () => authMode() === "sign-up" || authMode() === "reset";
  const copy = () => AUTH_COPY[authMode()];
  const switchTab = (tab: AuthTab) => {
    setAuthTab(tab);
    setAuthNotice(null);
  };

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
    if (p === "/confirm" || p === "/reset") {
      const tok = takeLinkToken();
      if (tok) setLinkToken(tok);
    }
  };

  const goHome = () => {
    window.history.replaceState({}, "", "/");
    setPathname("/");
    setLinkToken(null);
  };

  const upsertTodo = (todo: Todo) => {
    setTodos((items) => (items.some((t) => t.id === todo.id) ? items.map((t) => (t.id === todo.id ? todo : t)) : [todo, ...items]));
  };

  const handleRpcErr = async (err: unknown, fallback: string) => {
    if (err instanceof RpcError && err.code === -32001) {
      await refreshAuth();
      return;
    }
    setTodoError(err instanceof Error ? err.message : fallback);
  };

  const loadTodos = async () => {
    setTodosLoading(true);
    setTodoError(null);
    try {
      setTodos(await listTodos());
      setTodosLoaded(true);
    } catch (err) {
      await handleRpcErr(err, "Failed to load tasks.");
    } finally {
      setTodosLoading(false);
    }
  };

  onMount(() => {
    startAuthListener();
    syncRouteToken();
    window.addEventListener("popstate", syncRouteToken);
    onCleanup(() => window.removeEventListener("popstate", syncRouteToken));
    requestAnimationFrame(() => setPageMetrics(readPageMetrics()));
  });

  createEffect(() => {
    const st = authState();
    if (st._tag === "SignedIn") {
      if (!todosLoaded()) void loadTodos();
      if (pathname() === "/confirm" || pathname() === "/reset") goHome();
      if (typeof EventSource !== "undefined") {
        const es = new EventSource("/events");
        es.addEventListener("sync", (ev) => {
          try {
            const msg = JSON.parse((ev as MessageEvent<string>).data) as
              | { kind: "upsert"; todo: Todo }
              | { kind: "delete"; id: number };
            if (msg.kind === "upsert") upsertTodo(msg.todo);
            else if (msg.kind === "delete") {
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
    const mode = authMode();
    if ((mode === "confirm" || mode === "reset") && !linkToken()) {
      setAuthNotice({ kind: "err", text: mode === "confirm" ? "Missing confirmation token." : "Missing reset token." });
      return;
    }
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      const res =
        mode === "confirm"
          ? await confirmSignUp(linkToken()!, password())
          : mode === "reset"
            ? await resetPassword(linkToken()!, password())
            : mode === "sign-in"
              ? await signIn(email(), password())
              : mode === "sign-up"
                ? await signUp(email(), password())
                : await forgotPassword(email());
      setAuthNotice({ kind: res.ok ? "ok" : "err", text: res.message });
      if (res.ok && (mode === "sign-in" || mode === "confirm" || mode === "reset")) {
        setPassword("");
        if (mode === "sign-in" || mode === "confirm") setTodosLoaded(false);
        if (mode === "reset") setAuthTab("sign-in");
        if (mode === "confirm" || mode === "reset") goHome();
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
    const title = newTitle().trim();
    if (todoBusy() || !title) return;
    setTodoBusy(true);
    setTodoError(null);
    try {
      upsertTodo(await createTodo(title));
      setNewTitle("");
    } catch (err) {
      await handleRpcErr(err, "Failed to add task.");
    } finally {
      setTodoBusy(false);
    }
  };

  const handleToggle = async (todo: Todo) => {
    setTodoError(null);
    const prev = todos();
    setTodos((items) => items.map((t) => (t.id === todo.id ? { ...t, done: !t.done } : t)));
    try {
      upsertTodo(await toggleTodo(todo.id));
    } catch (err) {
      setTodos(prev);
      await handleRpcErr(err, "Failed to update task.");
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
    if (!title) return void setTodoError("Title cannot be empty.");
    setTodoError(null);
    try {
      upsertTodo(await renameTodo(id, title));
      cancelEdit();
    } catch (err) {
      await handleRpcErr(err, "Failed to rename task.");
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
      await handleRpcErr(err, "Failed to delete task.");
    }
  };

  return (
    <div class="app">
      <header class="hdr">
        <div class="hdr-in">
          <h1 class="brand">Todos</h1>
          <div class="hdr-r">
            <button
              type="button"
              class="btn btn-g btn-sm"
              onClick={() => {
                setPageMetrics(readPageMetrics());
                perfDlg?.showModal();
              }}
              aria-label="Performance profiler"
            >
              <IconActivity />
              <Show when={pageMetrics()}>{(m) => <span class="mono">{m().ttfbMs.toFixed(1)}ms</span>}</Show>
            </button>
            <button
              type="button"
              class="btn btn-g btn-ic"
              onClick={toggleTheme}
              aria-label={theme() === "dark" ? "Light theme" : "Dark theme"}
            >
              <Show when={theme() === "dark"} fallback={<IconMoon />}><IconSun /></Show>
            </button>
            <Show when={signedInUser()}>
              {(u) => (
                <>
                  <div class="sep" />
                  <span class="email" title={u().email}>{u().email}</span>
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
              )}
            </Show>
          </div>
        </div>
      </header>

      <main class="main">
        <Show when={authState()._tag === "Loading"}><div class="empty">Loading…</div></Show>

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

        <Show when={authState()._tag === "SignedOut"}>
          <div class="auth-w">
            <section class="card">
              <div class="c-hd">
                <h2 class="c-t">{copy().title}</h2>
                <p class="c-d">{copy().desc}</p>
              </div>

              <Show when={authMode() === "sign-in" || authMode() === "sign-up"}>
                <div class="tabs" role="tablist">
                  <button type="button" role="tab" class="tab" aria-selected={authMode() === "sign-in"} onClick={() => switchTab("sign-in")}>
                    Sign in
                  </button>
                  <button type="button" role="tab" class="tab" aria-selected={authMode() === "sign-up"} onClick={() => switchTab("sign-up")}>
                    Sign up
                  </button>
                </div>
              </Show>

              <Show when={authNotice()}>
                {(n) => <div class={`alrt ${n().kind === "err" ? "alrt-e" : ""}`}>{n().text}</div>}
              </Show>

              <form class="form" onSubmit={(e) => void handleAuthSubmit(e)}>
                <Show when={!isLink()}>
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
                </Show>

                <Show when={authMode() !== "forgot"}>
                  <div class="fld">
                    <div class="lbl-row">
                      <label class="lbl" for="pw">{authMode() === "reset" ? "New password" : "Password"}</label>
                      <Show when={authMode() === "sign-in"}>
                        <button type="button" class="lnk" onClick={() => switchTab("forgot")}>Forgot?</button>
                      </Show>
                    </div>
                    <input
                      id="pw"
                      class="inp"
                      type="password"
                      autocomplete={isNewPw() ? "new-password" : "current-password"}
                      minlength={8}
                      maxlength={128}
                      required
                      value={password()}
                      onInput={(e) => setPassword(e.currentTarget.value)}
                      placeholder={
                        authMode() === "confirm"
                          ? "Your sign-up password"
                          : authMode() === "sign-in"
                            ? "••••••••"
                            : "At least 8 characters"
                      }
                    />
                    <Show when={isNewPw()}><span class="hint">8–128 characters.</span></Show>
                  </div>
                </Show>

                <button type="submit" class="btn btn-p btn-w" disabled={authBusy() || (isLink() && !linkToken())}>
                  {authBusy() ? copy().busy : copy().cta}
                </button>

                <Show when={isLink() || authMode() === "forgot"}>
                  <button
                    type="button"
                    class="btn btn-g btn-w"
                    onClick={() => {
                      setAuthNotice(null);
                      if (isLink()) goHome();
                      else setAuthTab("sign-in");
                    }}
                  >
                    Back to sign in
                  </button>
                </Show>
              </form>
            </section>
          </div>
        </Show>

        <Show when={signedInUser()}>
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
              {(msg) => <div class="alrt alrt-e"><div class="alrt-row"><IconAlert /><span>{msg()}</span></div></div>}
            </Show>

            <div class="list-w">
              <Show when={!todosLoading()} fallback={<div class="empty">Loading…</div>}>
                <Show when={todos().length > 0} fallback={<div class="empty">Nothing here yet.</div>}>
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

      <dialog class="dlg" ref={perfDlg} onClick={(e) => { if (e.target === perfDlg) perfDlg?.close(); }}>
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
                <tr><th>Operation</th><th class="r">RTT</th><th class="r">Srv</th><th class="r">Auth</th><th class="r">DB</th><th class="r">Bytes</th></tr>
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
