// Builds a knowledge graph of this repository: files, functions, HTTP routes,
// SQLite tables, document collections and external services, with the edges
// between them. Run from the repo root:  node graphify-out/build.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'graphify-out');
const rel = f => path.relative(ROOT, f).split(path.sep).join('/');

const nodes = new Map();
const edges = new Map();
const addNode = (id, kind, label, extra = {}) => { if (!nodes.has(id)) nodes.set(id, { id, kind, label, ...extra }); return id; };
const addEdge = (from, to, type, extra = {}) => {
  if (from === to || !nodes.has(from) || !nodes.has(to)) return;
  const k = `${from}|${to}|${type}`;
  if (edges.has(k)) edges.get(k).weight++; else edges.set(k, { from, to, type, weight: 1, ...extra });
};

// ---------- files ----------
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
  if (['.git', 'node_modules', 'graphify-out'].includes(e.name)) return [];
  const f = path.join(d, e.name); return e.isDirectory() ? walk(f) : [f];
});
const files = walk(ROOT).filter(f => /\.(m?js|html)$/.test(f)).map(rel).sort();
const src = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
const layerOf = f => f.startsWith('public/js/views/') ? 'client-view'
  : f.startsWith('public/js/') ? 'client-core'
  : f === 'public/shim.js' ? 'client-core'
  : f.endsWith('.html') ? 'page' : 'server';
for (const f of files) addNode('file:' + f, 'file', f, { layer: layerOf(f), file: f, loc: src[f].split('\n').length });

// ---------- top-level functions (and createTelegram's inner functions) ----------
const DEF = [
  /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/,
  /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
  /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?function\b/,
];
const INNER = [/^ {2}(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/, /^ {2}const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/];
const EXPORT_CONST = /^export\s+const\s+([A-Za-z_$][\w$]*)\s*=/;
const defs = {}; // file -> [{name, line, end, exported}]
for (const f of files.filter(f => f.endsWith('.js') || f.endsWith('.mjs'))) {
  const lines = src[f].split('\n'); const list = [];
  const inner = f === 'telegram.js';
  lines.forEach((ln, i) => {
    let m = null; for (const r of DEF) if ((m = ln.match(r))) break;
    if (!m && inner) for (const r of INNER) if ((m = ln.match(r))) break;
    let isConst = false;
    if (!m) { m = ln.match(EXPORT_CONST); isConst = !!m; }
    if (m) list.push({ name: m[1], line: i + 1, exported: /^export\b/.test(ln), isConst, indent: ln.match(/^ */)[0].length });
  });
  // a definition ends where the next statement at the same or lower indent begins
  list.forEach((d, i) => {
    const cap = (list[i + 1]?.line ?? lines.length + 1) - 1;
    const stop = new RegExp(`^ {0,${d.indent}}[A-Za-z_$/]`);
    let end = cap;
    for (let k = d.line; k < cap; k++) if (stop.test(lines[k])) { end = k; break; }
    d.end = end;
  });
  defs[f] = list;
  for (const d of list) {
    const id = `fn:${f}#${d.name}`;
    addNode(id, 'function', d.name, { file: f, line: d.line, layer: layerOf(f), exported: d.exported, isConst: d.isConst });
    addEdge('file:' + f, id, 'defines');
  }
}
const bodyOf = (f, d) => src[f].split('\n').slice(d.line - 1, d.end).join('\n');
const fnAt = (f, line) => (defs[f] || []).find(d => line >= d.line && line <= d.end);
const ownerOf = (f, line) => { const d = fnAt(f, line); return d ? `fn:${f}#${d.name}` : 'file:' + f; };
const lineOf = (s, idx) => s.slice(0, idx).split('\n').length;

// ---------- imports ----------
const resolveImport = (from, spec) => {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
  const base = spec.startsWith('/') ? path.posix.join('public', spec) : path.posix.join(path.posix.dirname(from), spec);
  return files.includes(base) ? base : null;
};
const scope = {}; // file -> Map(localName -> fnId | {ns:file})
for (const f of Object.keys(defs)) {
  const sc = new Map(defs[f].map(d => [d.name, `fn:${f}#${d.name}`]));
  for (const m of src[f].matchAll(/import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const target = resolveImport(f, m[2]);
    if (!target) { const mod = m[2]; addNode('lib:' + mod, 'library', mod); addEdge('file:' + f, 'lib:' + mod, 'imports'); continue; }
    addEdge('file:' + f, 'file:' + target, 'imports');
    const clause = m[1];
    const ns = clause.match(/\*\s+as\s+([\w$]+)/); if (ns) sc.set(ns[1], { ns: target });
    const named = clause.match(/\{([^}]*)\}/);
    if (named) for (const part of named[1].split(',').map(s => s.trim()).filter(Boolean)) {
      const [orig, alias] = part.split(/\s+as\s+/).map(s => s.trim());
      const d = (defs[target] || []).find(x => x.name === orig);
      if (d) sc.set(alias || orig, `fn:${target}#${orig}`);
    }
  }
  if (!f.startsWith('public/') && f !== 'platforms.js' && !sc.has('P')) sc.set('P', { ns: 'platforms.js' });
  scope[f] = sc;
}
// html <script src>
for (const f of files.filter(f => f.endsWith('.html')))
  for (const m of src[f].matchAll(/<script[^>]*src=["']([^"']+)["']/g)) {
    const t = resolveImport(f, m[1]); if (t) addEdge('file:' + f, 'file:' + t, 'loads');
  }

// ---------- call edges (identifier references inside function bodies) ----------
const ident = /(?<![\w$])(?<![^.]\.)([A-Za-z_$][\w$]*)(?:\s*\.\s*([A-Za-z_$][\w$]*))?/g;
for (const f of Object.keys(defs)) {
  const sc = scope[f];
  const units = defs[f].map(d => ({ id: `fn:${f}#${d.name}`, self: d.name, text: bodyOf(f, d).replace(/^[^\n]*?(=>|\{|=)/, '') }));
  const lines = src[f].split('\n'), covered = new Set();
  for (const d of defs[f]) for (let k = d.line; k <= d.end; k++) covered.add(k);
  const fileLevel = lines.filter((_, k) => !covered.has(k + 1) && !/^\s*import\b/.test(lines[k])).join('\n');
  units.push({ id: 'file:' + f, self: null, text: fileLevel, fileLevel: true });
  for (const u of units) for (const m of u.text.matchAll(ident)) {
    const hit = sc.get(m[1]);
    if (!hit) continue;
    if (typeof hit === 'string') { if (u.fileLevel && hit.startsWith(`fn:${f}#`) && !new RegExp(`\\b${m[1]}\\s*\\(`).test(u.text)) continue; if (m[1] !== u.self || hit !== u.id) addEdge(u.id, hit, 'calls'); }
    else if (m[2]) { const t = `fn:${hit.ns}#${m[2]}`; addEdge(u.id, t, 'calls'); }
  }
}
// main.js wires every view's init/render/enter through the namespace imports
for (const [local, hit] of scope['public/js/main.js'] || []) if (hit?.ns?.startsWith('public/js/views/'))
  for (const d of defs[hit.ns]) if (['init', 'render', 'enter'].includes(d.name)) addEdge('file:public/js/main.js', `fn:${hit.ns}#${d.name}`, 'calls');

// server.js holds the telegram API object as \`tg\`
for (const m of src['server.js'].matchAll(/\btg\.([A-Za-z_$][\w$]*)/g)) { const line = lineOf(src['server.js'], m.index); const t = `fn:telegram.js#${m[1]}`; if (nodes.has(t)) addEdge(ownerOf('server.js', line), t, 'calls'); }

// ---------- HTTP routes (server.js) ----------
const S = src['server.js'];
const routeRx = /p === '(\/[^']+)'|p\.match\(\/\^((?:\\\/|[^/$])+)/g;
const routeHits = [];
for (const m of S.matchAll(routeRx)) {
  const r = m[1] || m[2].replace(/\\\//g, '/').replace(/\((meta\|tiktok\|snapchat)\)/, ':platform');
  routeHits.push({ route: r, line: lineOf(S, m.index) });
}
const routeLines = new Map();
for (const h of routeHits) if (!routeLines.has(h.route)) routeLines.set(h.route, h.line);
const sorted = [...routeLines].sort((a, b) => a[1] - b[1]);
const serverLines = S.split('\n');
const endOfServer = serverLines.findIndex(l => /^server\.listen|^}\);/.test(l)) + 1 || serverLines.length;
sorted.forEach(([r, line], i) => {
  const id = 'route:' + r;
  addNode(id, 'route', r, { file: 'server.js', line, layer: 'api' });
  addEdge('file:server.js', id, 'serves');
  const end = (sorted[i + 1]?.[1] ?? endOfServer) - 1;
  routeLines.set(r, [line, end]);
});
const routeAt = line => { for (const [r, v] of routeLines) if (Array.isArray(v) && line >= v[0] && line <= v[1]) return 'route:' + r; return null; };

// ---------- SQLite tables & doc collections ----------
for (const m of S.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)) addNode('table:' + m[1], 'table', m[1], { layer: 'storage' });
const COLLECTIONS = new Set();
for (const f of files) for (const m of src[f].matchAll(/(?:collection\(|col\s*[=!]==?\s*|\.all\(|'SELECT data FROM docs WHERE col=\?'\)\.all\(|rows\()\s*['"`]([a-z]+)\/?['"`]/g)) COLLECTIONS.add(m[1]);
for (const f of files) for (const m of src[f].matchAll(/['"`](clients|targets|edits|daily|tasks|store)\/\$?\{?/g)) COLLECTIONS.add(m[1]);
for (const c of COLLECTIONS) { addNode('col:' + c, 'collection', c + '/*', { layer: 'storage' }); addEdge('col:' + c, 'table:docs', 'stored_in'); }

const scanStorage = f => {
  const s = src[f];
  for (const m of s.matchAll(/\b(FROM|INTO|UPDATE|JOIN)\s+(docs|meta|settings|connections|audit|users)\b/g)) {
    const line = lineOf(s, m.index); const owner = (f === 'server.js' && routeAt(line)) || ownerOf(f, line);
    addEdge(owner, 'table:' + m[2], m[1] === 'FROM' || m[1] === 'JOIN' ? 'reads' : 'writes');
  }
  for (const m of s.matchAll(/['"`](clients|targets|edits|daily|tasks|store)(?:\/|['"`])/g)) {
    const line = lineOf(s, m.index); const owner = (f === 'server.js' && routeAt(line)) || ownerOf(f, line);
    addEdge(owner, 'col:' + m[1], 'uses');
  }
};
files.forEach(scanStorage);

// server route -> backend module function calls (P.x, syncClient, tg.x)
const tgInner = new Set((defs['telegram.js'] || []).map(d => d.name));
for (const [r, v] of routeLines) {
  const text = serverLines.slice(v[0] - 1, v[1]).join('\n');
  for (const m of text.matchAll(/\bP\.([A-Za-z_$][\w$]*)/g)) addEdge('route:' + r, `fn:platforms.js#${m[1]}`, 'calls');
  for (const m of text.matchAll(/\btg\.([A-Za-z_$][\w$]*)/g)) if (tgInner.has(m[1])) addEdge('route:' + r, `fn:telegram.js#${m[1]}`, 'calls');
  const code = text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");
  for (const [n, hit] of scope['server.js']) if (typeof hit === 'string' && new RegExp(`(?<![\\w$.])${n.replace('$', '\\$')}\\b`).test(code)) addEdge('route:' + r, hit, 'calls');
}

// ---------- client -> route ----------
for (const f of files.filter(f => f.startsWith('public/'))) {
  const callLines = [...src[f].matchAll(/^.*(?:\b(?:api|fetch)\(|href=).*$/gm)];
  for (const m of callLines.flatMap(l => [...l[0].matchAll(/['"`](\/api\/[^'"`?$]*)/g)].map(x => ({ 1: x[1], index: l.index })))) {
    let r = m[1].replace(/\/$/, '');
    if (!routeLines.has(r)) { const best = [...routeLines.keys()].filter(k => r.startsWith(k)).sort((a, b) => b.length - a.length)[0]; if (!best) continue; r = best; }
    addEdge(ownerOf(f, lineOf(src[f], m.index)), 'route:' + r, 'http');
  }
  // window.claude.use('db'/'mcp') bridge: pages call the shim, which calls the API
  if (/claude\.use\(|callMcp|\bdb\(\)|state\.db/.test(src[f]) && f !== 'public/shim.js') {
    for (const m of src[f].matchAll(/claude\.use\(\s*['"](db|mcp|user)['"]/g)) addEdge(ownerOf(f, lineOf(src[f], m.index)), 'file:public/shim.js', 'bridge:' + m[1]);
  }
}
// OAuth links in the client
for (const f of files.filter(f => f.startsWith('public/'))) for (const m of src[f].matchAll(/\/api\/connect\//g)) addEdge(ownerOf(f, lineOf(src[f], m.index)), 'route:/api/connect/:platform', 'http');

// ---------- external services ----------
const EXT = { 'graph.facebook.com': 'Meta Graph API', 'www.facebook.com': 'Meta OAuth', 'business-api.tiktok.com': 'TikTok Business API', 'accounts.snapchat.com': 'Snap OAuth', 'adsapi.snapchat.com': 'Snap Ads API', 'api.telegram.org': 'Telegram Bot API' };
for (const f of files) for (const m of src[f].matchAll(/https:\/\/([a-z0-9.-]+)/g)) {
  const host = m[1]; if (!EXT[host]) continue;
  addNode('ext:' + host, 'external', EXT[host], { host, layer: 'external' });
  addEdge(ownerOf(f, lineOf(src[f], m.index)), 'ext:' + host, 'requests');
}
// telegram.js routes every call through API const -> tg api helper
for (const d of defs['telegram.js'] || []) if (/\$\{API\}/.test(bodyOf('telegram.js', d))) addEdge(`fn:telegram.js#${d.name}`, 'ext:api.telegram.org', 'requests');

// ---------- communities: one per layer+directory ----------
const community = n => n.kind === 'route' ? 'HTTP API (server.js)'
  : n.kind === 'table' || n.kind === 'collection' ? 'Storage (SQLite)'
  : n.kind === 'external' ? 'External services'
  : n.kind === 'library' ? 'Node built-ins'
  : ({ 'server.js': 'Server core', 'platforms.js': 'Ad-platform clients', 'sync.js': 'Sync jobs', 'edits-sync.js': 'Sync jobs', 'telegram.js': 'Telegram alerts' })[n.file]
    || (n.file?.startsWith('public/js/views/') ? 'Client views' : n.file?.startsWith('public/') ? (n.file.endsWith('.html') ? 'Pages' : 'Client core') : 'Other');
for (const n of nodes.values()) n.community = community(n);

// ---------- degree, export ----------
const E = [...edges.values()];
for (const n of nodes.values()) n.degree = 0;
for (const e of E) { nodes.get(e.from).degree++; nodes.get(e.to).degree++; }
const N = [...nodes.values()];
fs.writeFileSync(path.join(OUT, 'graph.json'), JSON.stringify({ generated: new Date().toISOString(), nodes: N, edges: E }, null, 1));

// ---------- report ----------
const by = (arr, k) => arr.reduce((m, x) => ((m[x[k]] = (m[x[k]] || 0) + 1), m), {});
const fnName = n => n.isConst ? n.label : n.label + '()';
const label = id => { const n = nodes.get(id); return n.kind === 'function' ? `${fnName(n)} — ${n.file}:${n.line}` : n.kind === 'file' ? n.label : `${n.label}`; };
const god = N.filter(n => n.kind === 'function').sort((a, b) => b.degree - a.degree).slice(0, 12);
const fileDeg = N.filter(n => n.kind === 'file').map(n => ({ n, inn: E.filter(e => e.to === n.id && e.type === 'imports').length, out: E.filter(e => e.from === n.id && e.type === 'imports').length })).sort((a, b) => b.inn - a.inn);
const routeUse = N.filter(n => n.kind === 'route').map(n => ({ n, callers: E.filter(e => e.to === n.id && e.type === 'http').map(e => e.from), touches: E.filter(e => e.from === n.id && ['reads', 'writes', 'uses'].includes(e.type)).map(e => `${e.type} ${nodes.get(e.to).label}`), calls: E.filter(e => e.from === n.id && e.type === 'calls').map(e => nodes.get(e.to)).filter(t => !['send', 'body', 'sessionUser', 'pub'].includes(t.label) || t.file !== 'server.js').map(fnName) }));
const crossView = E.filter(e => e.type === 'calls' && nodes.get(e.from).file?.startsWith('public/js/views/') && nodes.get(e.to).file?.startsWith('public/js/views/') && nodes.get(e.from).file !== nodes.get(e.to).file);
const tableUse = N.filter(n => n.kind === 'table' || n.kind === 'collection').map(n => ({ n, r: [...new Set(E.filter(e => e.to === n.id && e.type !== 'stored_in').map(e => nodes.get(e.from).file || 'server.js'))] }));
const unused = N.filter(n => n.kind === 'function' && n.exported && !E.some(e => e.to === n.id && e.type === 'calls'));
const orphanRoutes = routeUse.filter(r => !r.callers.length);

const md = `# Knowledge graph — audit

Generated ${new Date().toISOString().slice(0, 10)} by \`graphify-out/build.mjs\` (static analysis, no code executed).
Open **graph.html** for the interactive view; **graph.json** holds the raw nodes and edges.

## Size
- **${N.length} nodes**: ${Object.entries(by(N, 'kind')).map(([k, v]) => `${v} ${k}`).join(', ')}
- **${E.length} edges**: ${Object.entries(by(E, 'type')).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(', ')}
- ${files.length} source files, ${files.reduce((s, f) => s + src[f].split('\n').length, 0)} lines

## Architecture in one picture
\`\`\`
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
\`\`\`

## Communities
${Object.entries(by(N, 'community')).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- **${k}** — ${v} nodes`).join('\n')}

## Most connected functions ("god nodes")
| function | degree | community |
|---|---|---|
${god.map(n => `| \`${n.label}\` — ${n.file}:${n.line} | ${n.degree} | ${n.community} |`).join('\n')}

## Most imported files
| file | imported by | imports |
|---|---|---|
${fileDeg.filter(x => x.inn || x.out).slice(0, 12).map(x => `| ${x.n.label} | ${x.inn} | ${x.out} |`).join('\n')}

## HTTP API surface
| route | called from (client) | server side |
|---|---|---|
${routeUse.map(r => `| \`${r.n.label}\` | ${r.callers.map(label).map(s => s.replace(/ — .*/, '')).filter((v, i, a) => a.indexOf(v) === i).join(', ') || '—'} | ${[...new Set([...r.touches, ...r.calls])].join(', ') || '—'} |`).join('\n')}

## Storage: who reads and writes what
| store | touched by |
|---|---|
${tableUse.map(t => `| \`${t.n.label}\` (${t.n.kind}) | ${t.r.join(', ') || '—'} |`).join('\n')}

## Surprising or worth-knowing connections
- **Views depend on each other**, not only on core modules: ${[...new Set(crossView.map(e => `${nodes.get(e.from).file.split('/').pop()} → ${nodes.get(e.to).label}() in ${nodes.get(e.to).file.split('/').pop()}`))].join('; ')}. Changing \`runSync\`, \`editCard\`, \`taskCard\` or \`openTask\` ripples across tabs.
- **Two copies of date helpers**: \`addDays\`, \`daysIn\`, \`isoOf\`, \`pad\` exist in public/js/lib.js and again in sync.js / telegram.js (server cannot import the browser module). Keep them in step when changing date logic.
- **Two \`PLATFORMS\` definitions**: platforms.js (server: OAuth + API config) and public/js/lib.js (client: labels and colours). Adding a platform means editing both.
- **Everything persists through one \`docs\` table** — clients, daily, edits, targets, tasks and store are JSON documents keyed by path; \`/api/version\` (meta.version, bumped on every write) is what makes all open tabs refresh.
- **Telegram alerts are triggered by sync, not by the UI**: syncClient → onSynced → tg.runClient → evaluate (only when the synced month is the current or previous one). A changed alert rule takes effect at the next sync (manual, or the auto-sync every 3 h). The 9:00 Riyadh daily summary runs separately, from a 10-minute timer started by tg.start().
- **Route handlers live in one closure**: every endpoint is an \`if (p === …)\` branch inside \`http.createServer\` in server.js; in the graph each branch is its own route node, attributed by line range.
${orphanRoutes.length ? `- **Routes with no caller found in public/**: ${orphanRoutes.map(r => '`' + r.n.label + '`').join(', ')} (OAuth callbacks, the Telegram webhook and the health check are called by third parties or redirects, not by the browser code).` : ''}
${unused.length ? `- **Exported but never referenced inside the repo** (may be dead, or used only from HTML/console): ${unused.map(n => '`' + n.label + '` (' + n.file + ')').join(', ')}.` : ''}

## How to read the graph
Node kinds: **file**, **function**, **route** (HTTP endpoint), **table** (SQLite), **collection** (JSON docs inside \`docs\`), **external** (third-party API), **library** (node built-in).
Edge types: \`imports\`, \`loads\` (HTML script tag), \`defines\`, \`calls\`, \`http\` (client fetch → route), \`serves\`, \`reads\`/\`writes\` (SQL), \`uses\` (doc collection), \`stored_in\`, \`requests\` (outbound HTTPS), \`bridge:*\` (window.claude shim).

Limits: edges come from regex-based static analysis. Dynamic calls (computed property names, callbacks passed through objects such as \`hooks.renderAll\`) are not traced, and an identifier that shadows an imported name can create a false \`calls\` edge.
`;
fs.writeFileSync(path.join(OUT, 'GRAPH_REPORT.md'), md);

// ---------- interactive HTML ----------
const tpl = fs.readFileSync(path.join(OUT, 'template.html'), 'utf8');
fs.writeFileSync(path.join(OUT, 'graph.html'), tpl.replace('/*__DATA__*/null', JSON.stringify({ nodes: N, edges: E })));
console.log(`nodes ${N.length}, edges ${E.length}`);
console.log(by(N, 'kind'), by(E, 'type'));
