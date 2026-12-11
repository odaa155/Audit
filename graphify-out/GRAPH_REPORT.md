# Knowledge graph — audit

Generated 2026-12-06 by `graphify-out/build.mjs` (static analysis, no code executed).
Open **graph.html** for the interactive view; **graph.json** holds the raw nodes and edges.

## Size
- **380 nodes**: 27 file, 305 function, 6 library, 24 route, 6 table, 6 collection, 6 external
- **1636 edges**: 1114 calls, 305 defines, 54 imports, 51 uses, 30 http, 24 serves, 21 reads, 15 requests, 11 writes, 6 stored_in, 2 loads, 1 bridge:db, 1 bridge:user, 1 bridge:mcp
- 27 source files, 3652 lines

## Architecture in one picture
```
 browser                                   server (node:http, one process)             outside
 ───────                                   ───────────────────────────────             ───────
 index.html ─ shim.js (window.claude) ──►  /api/query /api/doc /api/add  ──► docs table (JSON docs:
     │                                     /api/version (poll every 3 s)      clients, daily, edits,
 main.js ─ store / range / lib / charts    /api/mcp ──► platforms.callTool    targets, tasks, store)
     │                                     /api/sync ─► sync.syncClient ─────► Meta / TikTok / Snap APIs
 views/ overview performance changelog        └► edits-sync.syncEdits
        tasks accounts targets users       /api/telegram* ─► telegram.js ────► Telegram Bot API
        settings ── tg.js                  /api/users /api/audit /api/settings ► users, audit, settings
                                           startAutoSync (every 3 h) ─► syncClient ─► tg.runClient alerts
```

## Communities
- **Client views** — 122 nodes
- **Client core** — 103 nodes
- **Telegram alerts** — 36 nodes
- **HTTP API (server.js)** — 24 nodes
- **Ad-platform clients** — 23 nodes
- **Sync jobs** — 22 nodes
- **Server core** — 19 nodes
- **Storage (SQLite)** — 12 nodes
- **Pages** — 7 nodes
- **Node built-ins** — 6 nodes
- **External services** — 6 nodes

## Most connected functions ("god nodes")
| function | degree | community |
|---|---|---|
| `$` — public/js/lib.js:46 | 104 | Client core |
| `state` — public/js/store.js:4 | 78 | Client core |
| `el` — public/js/lib.js:47 | 54 | Client core |
| `client` — public/js/store.js:12 | 41 | Client core |
| `toast` — public/js/lib.js:71 | 30 | Client core |
| `icon` — public/js/lib.js:59 | 25 | Client core |
| `div` — public/js/lib.js:22 | 24 | Client core |
| `send` — server.js:90 | 24 | Server core |
| `render` — public/js/views/performance.js:32 | 23 | Client views |
| `drawPlanner` — public/js/views/targets.js:73 | 23 | Client views |
| `guard` — public/js/store.js:20 | 21 | Client core |
| `renderEdits` — public/js/views/changelog.js:105 | 21 | Client views |

## Most imported files
| file | imported by | imports |
|---|---|---|
| public/js/lib.js | 13 | 0 |
| public/js/store.js | 9 | 1 |
| public/js/range.js | 4 | 2 |
| public/js/views/performance.js | 3 | 3 |
| public/js/views/tasks.js | 3 | 2 |
| public/js/views/changelog.js | 2 | 3 |
| edits-sync.js | 1 | 1 |
| platforms.js | 1 | 1 |
| public/js/charts.js | 1 | 1 |
| public/js/tg.js | 1 | 1 |
| public/js/views/accounts.js | 1 | 3 |
| public/js/views/overview.js | 1 | 6 |

## HTTP API surface
| route | called from (client) | server side |
|---|---|---|
| `/api/setup` | public/login.html | userCount() |
| `/api/login` | public/login.html | writes users, reads users, checkPw(), userCount(), audit() |
| `/api/logout` | public/index.html | audit() |
| `/healthz` | — | — |
| `/api/telegram/hook` | — | checkSecret(), receive() |
| `/api/me` | public/shim.js | — |
| `/api/profiles` | public/shim.js | reads users |
| `/api/users` | load(), submit(), del() | reads users, writes users, getUser(), audit(), bump() |
| `/api/telegram` | refreshMenuState(), draw(), startPolling(), telegramCard() | me(), links(), getSetting() |
| `/api/telegram/link` | draw() | me(), newCode() |
| `/api/telegram/test` | draw() | links(), send() |
| `/api/telegram/chat` | draw() | audit() |
| `/api/telegram/preview` | renderAlertRules() | evaluate(), summaryFor(), chatsForClient() |
| `/api/audit` | loadActivity() | reads audit |
| `/api/settings` | load(), telegramCard(), reset() | writes settings, reads settings, reads connections, cb(), audit(), getSetting() |
| `/api/connections` | load(), public/shim.js | PLATFORMS |
| `/api/connect/:platform` | renderConnectors(), load() | PLATFORMS, newState() |
| `/api/oauth/:platform/callback` | — | exchange(), audit() |
| `/api/sync` | runSync() | onSynced(), bump(), syncClient() |
| `/api/mcp` | public/shim.js | reads docs, uses clients/*, callTool() |
| `/api/version` | public/shim.js | version() |
| `/api/doc` | public/shim.js | reads docs, writes docs, uses clients/*, bump(), split(), auditDoc() |
| `/api/add` | public/shim.js | writes docs, bump() |
| `/api/query` | public/shim.js | reads docs, version() |

## Storage: who reads and writes what
| store | touched by |
|---|---|
| `docs` (table) | edits-sync.js, server.js, sync.js, telegram.js |
| `meta` (table) | server.js |
| `settings` (table) | server.js |
| `connections` (table) | server.js |
| `audit` (table) | server.js |
| `users` (table) | server.js |
| `clients/*` (collection) | edits-sync.js, public/js/main.js, public/js/views/accounts.js, server.js, sync.js, telegram.js |
| `edits/*` (collection) | edits-sync.js, public/js/main.js, public/js/views/changelog.js, server.js |
| `targets/*` (collection) | public/index.html, public/js/main.js, public/js/views/targets.js, server.js, telegram.js |
| `daily/*` (collection) | public/js/main.js, public/js/views/accounts.js, public/js/views/performance.js, server.js, sync.js, telegram.js |
| `store/*` (collection) | public/index.html, public/js/main.js, public/js/store.js, public/js/views/overview.js, public/js/views/performance.js, server.js |
| `tasks/*` (collection) | public/index.html, public/js/main.js, public/js/views/tasks.js, server.js |

## Surprising or worth-knowing connections
- **Views depend on each other**, not only on core modules: accounts.js → runSync() in performance.js; changelog.js → openTask() in tasks.js; overview.js → taskCard() in tasks.js; overview.js → editCard() in changelog.js; targets.js → runSync() in performance.js. Changing `runSync`, `editCard`, `taskCard` or `openTask` ripples across tabs.
- **Two copies of date helpers**: `addDays`, `daysIn`, `isoOf`, `pad` exist in public/js/lib.js and again in sync.js / telegram.js (server cannot import the browser module). Keep them in step when changing date logic.
- **Two `PLATFORMS` definitions**: platforms.js (server: OAuth + API config) and public/js/lib.js (client: labels and colours). Adding a platform means editing both.
- **Everything persists through one `docs` table** — clients, daily, edits, targets, tasks and store are JSON documents keyed by path; `/api/version` (meta.version, bumped on every write) is what makes all open tabs refresh.
- **Telegram alerts are triggered by sync, not by the UI**: syncClient → onSynced → tg.runClient → evaluate (only when the synced month is the current or previous one). A changed alert rule takes effect at the next sync (manual, or the auto-sync every 3 h). The 9:00 Riyadh daily summary runs separately, from a 10-minute timer started by tg.start().
- **Route handlers live in one closure**: every endpoint is an `if (p === …)` branch inside `http.createServer` in server.js; in the graph each branch is its own route node, attributed by line range.
- **Routes with no caller found in public/**: `/healthz`, `/api/telegram/hook`, `/api/oauth/:platform/callback` (OAuth callbacks, the Telegram webhook and the health check are called by third parties or redirects, not by the browser code).
- **Exported but never referenced inside the repo** (may be dead, or used only from HTML/console): `CONV_ID` (public/js/lib.js), `latestDataMonth` (public/js/store.js).

## How to read the graph
Node kinds: **file**, **function**, **route** (HTTP endpoint), **table** (SQLite), **collection** (JSON docs inside `docs`), **external** (third-party API), **library** (node built-in).
Edge types: `imports`, `loads` (HTML script tag), `defines`, `calls`, `http` (client fetch → route), `serves`, `reads`/`writes` (SQL), `uses` (doc collection), `stored_in`, `requests` (outbound HTTPS), `bridge:*` (window.claude shim).

Limits: edges come from regex-based static analysis. Dynamic calls (computed property names, callbacks passed through objects such as `hooks.renderAll`) are not traced, and an identifier that shadows an imported name can create a false `calls` edge.
