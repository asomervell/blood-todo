# blood-todo

A minimal, fast full-stack Todo app built in [Blood](https://blood-lang.org) + [SolidJS](https://www.solidjs.com).

## Quick start (paste into your coding agent)

```text
Clone https://github.com/asomervell/blood-todo, install Blood (https://github.com/anomalyco/blood) if it isn't installed yet, build the SolidJS frontend in web/ with npm (not pnpm), run `blood pkg lock && blood test`, then build and start the server on http://localhost:3000. Show me the terminal output so I can grab the sign-up confirmation link.
```

## What is Blood?

- A fast, memory-safe systems language from [Anomaly](https://github.com/anomalyco/blood) that compiles to native binaries (and WebAssembly) with no garbage collector, no `unsafe`, and no lifetime annotations.
- **Explicit capabilities (`needs` / `provide`):** functions declare the services they touch (database, clock, stdio), and `package.blood` caps what each dependency can access—making integration tests trivial with in-memory SQLite.
- **Batteries included:** this single native binary uses Blood's own HTTP server, JSON-RPC 2.0, pure-Blood SQLite (`bsqlite`), real-time SSE hub, and [Blood Oath](https://oath.bloodpkgs.org) for accounts and sessions—no external database or Redis needed.

## What's inside

- `main.blood` — HTTP server, SQLite (`bsqlite`) migrations, pre-compressed Brotli/gzip delivery, 1-RTT initial state bootstrap, and live SSE sync (`/events`).
- `rpc.blood` — Authenticated JSON-RPC 2.0 (`POST /rpc`, with batching) and `Server-Timing` headers.
- `todos_tests.blood` — In-memory integration tests (`blood test`).
- `web/` — Lean black-and-white SolidJS UI (~11.5 KB Brotli JS, inlined CSS, built-in Perf viewer).

## Run it manually

Requires macOS (Apple Silicon) or Linux (x86-64/arm64), Clang 16+, and Node.js 22+ with `npm`.

```sh
# Install Blood (skip if already installed)
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh
export PATH="$HOME/.blood/bin:$PATH"

# Clone, build, test, and run
git clone https://github.com/asomervell/blood-todo && cd blood-todo
(cd web && npm install && npm run build)
blood pkg lock && blood test
blood build todo.main --release --opt 3 --lto thin -o todo-server
./todo-server
```

Open **http://localhost:3000** (use `localhost`, not `127.0.0.1` — Blood Oath requires `localhost` for plain HTTP). Confirmation and password-reset links print to the server terminal.

Optional env vars: `PORT` (default `3000`), `DB_PATH` (default `todo.db`), `ORIGIN` (for HTTPS behind a proxy such as Tailscale Serve), `CLIENT_HEADER` (proxy IP header for rate limiting).

---

*Blood and Blood Oath are early pre-alpha software with unaudited cryptography — for demos and learning only. Licensed under [Apache-2.0](LICENSE).*
