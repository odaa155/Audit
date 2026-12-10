// Performance: month totals per platform, daily breakdown, manual entry / paste, sync from platform APIs.
import { $, el, icon, api, fmt0, fmt2, pct, div, pad, daysIn, addDays, todayISO, dayLabel, monthLabel, timeAgo, platChip, PLATFORMS, PMAP, ALIASES, MONTHS_EN, fillPlatSelect, openDialog, closeDialog, toast, emptyState } from "../lib.js";
import { state, hooks, client, cur, nameOf, guard, safe, rangeData, mcpErrorText } from "../store.js";
import { monthsIn, rangeDates, setRange } from "../range.js";

// Columns of the month and daily tables. CPA = cost per order (same meaning as on the overview page).
const COLS = [
  { k: "spend",  t: "الصرف",       cur: true, tip: "إجمالي الصرف الإعلاني" },
  { k: "sales",  t: "المبيعات",     cur: true, tip: "قيمة المبيعات المسجلة" },
  { k: "orders", t: "الطلبات",      tip: "عدد الطلبات" },
  { k: "roas",   t: "ROAS",         tip: "العائد على الإنفاق = المبيعات ÷ الصرف" },
  { k: "cpa",    t: "تكلفة الطلب",  cur: true, tip: "CPA = الصرف ÷ عدد الطلبات" },
  { k: "aov",    t: "متوسط الطلب",  cur: true, tip: "AOV = المبيعات ÷ عدد الطلبات" },
  { k: "visits", t: "الزيارات",     visits: true, tip: "عدد الزيارات" },
  { k: "conv",   t: "التحويل",      visits: true, tip: "معدل التحويل = الطلبات ÷ الزيارات" }
];
const DASH = () => el("span", { class: "na", "aria-label": "لا يوجد" }, "—");
const numOrZero = v => v ? fmt0(v) : el("span", { class: "zero" }, "0");
// One row of metric cells. showVisits=false drops the visits/conversion columns (no visits data in range).
function metricCells(spend, sales, orders, visits, { hasVisits = true, showVisits = true } = {}) {
  const roas = div(sales, spend), cpa = div(spend, orders), aov = div(sales, orders), conv = div(orders, visits);
  const v = {
    spend: numOrZero(spend), sales: numOrZero(sales), orders: numOrZero(orders),
    roas: spend ? (sales ? el("span", { class: roas < 1 ? "roas low" : "roas" }, fmt2(roas)) : el("span", { class: "roas low" }, "0.00")) : DASH(),
    cpa: orders ? fmt0(cpa) : DASH(), aov: orders ? fmt0(aov) : DASH(),
    visits: hasVisits && visits ? fmt0(visits) : DASH(), conv: hasVisits && visits ? pct(conv) : DASH()
  };
  return COLS.filter(c => showVisits || !c.visits).map(c => el("td", { class: "n" }, v[c.k]));
}
const metricHeads = (C, showVisits) => COLS.filter(c => showVisits || !c.visits).map(c => el("th", { class: "n", title: c.tip, scope: "col" }, c.t, c.cur ? el("small", { class: "unit" }, C) : null));
const DAYS_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const dayCell = iso => { const [y, m, d] = iso.split("-").map(Number); return [el("b", { class: "ltr" }, dayLabel(iso)), el("span", { class: "wd" }, DAYS_AR[new Date(y, m - 1, d).getDay()])]; };
const dailyPath = (cid, date, platform) => `daily/${cid}_${date}_${platform}`;

export function init() {
  fillPlatSelect($("dPlat"));
  $("dDate").value = todayISO(); $("sDate").value = todayISO();
  $("openEntry").addEventListener("click", () => { setEntryTab("plat"); openDialog("entryDlg"); });
  $("openPaste").addEventListener("click", () => { $("pasteMsg").textContent = ""; openDialog("pasteDlg"); });
  for (const b of document.querySelectorAll("#entryTabs button")) b.addEventListener("click", () => setEntryTab(b.dataset.tab));
  $("saveDaily").addEventListener("click", saveDaily);
  $("delDaily").addEventListener("click", delDaily);
  $("saveStore").addEventListener("click", saveStore);
  $("doPaste").addEventListener("click", doPaste);
  $("syncBtn").addEventListener("click", sync);
  $("closeSync").addEventListener("click", () => $("syncBox").classList.add("hidden"));
}

function setEntryTab(tab) {
  for (const b of document.querySelectorAll("#entryTabs button")) b.setAttribute("aria-pressed", String(b.dataset.tab === tab));
  $("entryPlat").classList.toggle("hidden", tab !== "plat");
  $("entryStore").classList.toggle("hidden", tab !== "store");
}

const hasApiAcc = c => (c?.accounts || []).some(a => a.via === "api") || !!c?.salla?.merchantId;

export function render() {
  const c = client(), md = rangeData(state.range.from, state.range.to), C = cur();
  $("perfSub").textContent = c ? `${c.name} · ${rangeDates()} · المبالغ بـ ${C}` : "";
  const ls = c?.lastSync;
  $("lastSync").textContent = ls?.at ? `آخر جلب ${timeAgo(ls.at)}${ls.by === "system" ? " (تلقائي)" : " بواسطة " + nameOf(ls.by)}${ls.failed ? ` · تعذّر جلب ${ls.failed} حساب` : ""}` : (hasApiAcc(c) ? "لم يتم جلب الأرقام بعد" : "");
  drawSyncResult();
  const hasApi = hasApiAcc(c);
  $("syncBtn").disabled = !state.mcp || !state.canWrite || !hasApi || !!state.syncing;
  $("syncBtn").title = !hasApi ? "اربط حسابات المنصات بالعميل أولًا (من صفحة الحسابات والعملاء)" : "";

  const showV = md.rows.some(r => +r.visits > 0), nCols = 2 + COLS.filter(c => showV || !c.visits).length;
  const mOpt = { showVisits: showV }, sOpt = { hasVisits: false, showVisits: showV };

  renderPace(C);

  // month totals
  const mt = $("monthTbl"); mt.innerHTML = ""; mt.classList.add("metrics-tbl");
  mt.append(el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "المنصة"), ...metricHeads(C, showV))));
  const mtb = el("tbody");
  const plats = Object.keys(md.byPlat).sort((a, b) => md.byPlat[b].spend - md.byPlat[a].spend);
  for (const k of plats) { const v = md.byPlat[k]; mtb.append(el("tr", {}, el("td", {}, platChip(k)), ...metricCells(v.spend, v.sales, v.orders, v.visits, mOpt))); }
  if (plats.length) {
    mtb.append(el("tr", { class: "total" }, el("td", {}, "إجمالي المنصات"), ...metricCells(md.tot.spend, md.tot.sales, md.tot.orders, md.tot.visits, mOpt)));
    if (md.storeTot.days) mtb.append(el("tr", { class: "store" }, el("td", {}, "إجمالي المتجر ", el("span", { class: "muted small" }, `(${md.storeTot.days} يوم)`)), ...metricCells(md.spendOnStoreDays, md.storeTot.sales, md.storeTot.orders, 0, sOpt)));
  } else mtb.append(el("tr", {}, el("td", { colspan: nCols - 1, class: "muted-cell" }, `لا توجد أرقام في الفترة ${rangeDates()} بعد. اجلبها من المنصات أو أدخلها يدويًا.`)));
  mt.append(mtb);

  $("monthTotal").innerHTML = "";
  if (plats.length) $("monthTotal").append(el("div", { class: "total-line" }, el("span", {}, "إجمالي الشهر"),
    el("div", { class: "parts" },
      el("span", {}, "صرف ", el("b", { class: "num" }, fmt0(md.tot.spend))),
      el("span", {}, "مبيعات منصات ", el("b", { class: "num" }, fmt0(md.tot.sales))),
      md.storeTot.days ? el("span", {}, "مبيعات متجر ", el("b", { class: "num" }, fmt0(md.storeTot.sales))) : null,
      el("span", {}, C))));

  // daily breakdown
  const dt = $("dailyTbl"); dt.innerHTML = ""; dt.classList.add("metrics-tbl");
  dt.append(el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "اليوم"), el("th", { scope: "col" }, "المنصة"), ...metricHeads(C, showV))));
  const tb = el("tbody"), order = PLATFORMS.map(p => p.key);
  for (const d of [...md.dates].reverse()) {
    const rows = md.rows.filter(r => r.date === d).sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform));
    const s = md.store.find(x => x.date === d);
    // The total row only adds information when there's more than one platform that day
    const showTotal = rows.length > 1;
    const span = rows.length + (showTotal ? 1 : 0) + (s ? 1 : 0);
    let first = true;
    const dateCell = () => { if (!first) return null; first = false; return el("td", { class: "date", rowspan: span }, ...dayCell(d)); };
    const rowClass = base => (first ? "day-start " : "") + base;
    let sp = 0, sa = 0, or = 0, vi = 0;
    for (const r of rows) {
      sp += +r.spend || 0; sa += +r.sales || 0; or += +r.orders || 0; vi += +r.visits || 0;
      const tr = el("tr", { class: rowClass("click"), tabindex: "0", title: r.source === "api" ? "مجلوب من المنصة · اضغط للتعديل" : "مُدخل يدويًا · اضغط للتعديل" }, dateCell(),
        el("td", {}, platChip(r.platform), r.source === "api" ? null : el("span", { class: "pill plain src" }, "يدوي")),
        ...metricCells(+r.spend, +r.sales, +r.orders, +r.visits, mOpt));
      const load = () => loadDaily(r); tr.addEventListener("click", load); tr.addEventListener("keydown", e => { if (e.key === "Enter") load(); });
      tb.append(tr);
    }
    if (showTotal) tb.append(el("tr", { class: rowClass("total") }, dateCell(), el("td", {}, "إجمالي اليوم"), ...metricCells(sp, sa, or, vi, mOpt)));
    if (s) {
      const tr = el("tr", { class: rowClass("store click"), tabindex: "0", title: s.source === "salla" ? "مجلوب من سلة · أي تعديل يدوي يُستبدل في الجلب التالي" : "اضغط للتعديل" }, dateCell(), el("td", {}, "إجمالي المتجر", s.source === "salla" ? el("span", { class: "pill plain src", title: "مجلوب من متجر سلة" }, "سلة") : null), ...metricCells(sp, +s.sales, +s.orders, 0, sOpt));
      const load = () => loadStore(s); tr.addEventListener("click", load); tr.addEventListener("keydown", e => { if (e.key === "Enter") load(); }); tb.append(tr);
    }
  }
  if (!md.dates.length) tb.append(el("tr", {}, el("td", { colspan: nCols, class: "muted-cell" }, "لا توجد أيام مسجلة في هذه الفترة.")));
  dt.append(tb);
}

// ---------- average daily spend: last 7 days, last 3 days, this month ----------
// Independent of the date-range picker. Windows end on the last complete day with data
// (yesterday at most: today is still partial), and never start before the client's first day of data.
const dayDiff = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 864e5);
const shortDay = iso => dayLabel(iso).replace(/ \d{4}$/, "");
function spendWindow(from, to) {
  const rows = state.daily.filter(r => r.date >= from && r.date <= to);
  const byPlat = {}; let tot = 0;
  for (const r of rows) { const v = +r.spend || 0; tot += v; byPlat[r.platform] = (byPlat[r.platform] || 0) + v; }
  const days = dayDiff(from, to) + 1;
  return { from, to, days, avg: tot / days, tot, byPlat: Object.fromEntries(Object.entries(byPlat).map(([k, v]) => [k, v / days])) };
}
function renderPace(C) {
  const box = $("paceStrip"); box.innerHTML = "";
  const dates = state.daily.filter(r => +r.spend > 0 && r.date).map(r => r.date).sort();
  const yesterday = addDays(todayISO(), -1);
  const end = dates.filter(d => d <= yesterday).pop();
  if (!end) { $("paceSection").classList.add("hidden"); return; }
  $("paceSection").classList.remove("hidden");
  const first = dates[0], clampStart = d => d < first ? first : d;
  const w7 = spendWindow(clampStart(addDays(end, -6)), end), w3 = spendWindow(clampStart(addDays(end, -2)), end);
  const ym = todayISO().slice(0, 7), mStart = clampStart(ym + "-01");
  const wm = end >= mStart ? spendWindow(mStart, end) : null;
  $("paceSub").replaceChildren("حتى ", el("span", { class: "ltr" }, dayLabel(end)), ` (آخر يوم مكتمل فيه أرقام) · بعملة ${C}`);

  // "أعلى بـ 12% من <ref>" / "أقل بـ 5% من <ref>" / "نفس <ref>"
  const cmp = (a, b, ref) => {
    const ch = div(a, b); if (ch == null || !isFinite(ch)) return null;
    const n = Math.round((ch - 1) * 100);
    return el("span", { class: "cmp" }, n === 0 ? `نفس ${ref}` : [el("span", { class: "pill plain" }, `${n > 0 ? "أعلى" : "أقل"} بـ `, el("span", { class: "num" }, `${Math.abs(n)}%`)), `من ${ref}`]);
  };
  const cell = (label, w, note, compare) => {
    const c = el("div", { class: "kpi-cell" }, el("span", { class: "label" }, label));
    if (!w) { c.append(el("span", { class: "val num" }, "—"), el("span", { class: "sub" }, note)); return c; }
    c.append(el("span", { class: "val num" }, fmt0(w.avg), el("small", {}, C)),
      el("span", { class: "sub" }, el("span", { class: "ltr" }, `${shortDay(w.from)} – ${shortDay(w.to)}`), ` · ${w.days} ${w.days === 1 ? "يوم" : w.days === 2 ? "يومان" : w.days <= 10 ? "أيام" : "يومًا"} · إجمالي `, el("span", { class: "num" }, fmt0(w.tot))));
    if (compare) c.append(compare);
    const plats = Object.entries(w.byPlat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    if (plats.length > 1) c.append(el("ul", { class: "pace-plats", "aria-label": `${label} حسب المنصة` }, ...plats.map(([k, v]) => el("li", {}, platChip(k), el("b", { class: "num" }, fmt0(v))))));
    return c;
  };
  const t = state.targets[ym], planned = t?.budget ? t.budget / daysIn(ym) : null;
  box.append(
    cell("آخر 7 أيام", w7, ""),
    cell("آخر 3 أيام", w3, "", cmp(w3.avg, w7.avg, "متوسط آخر 7 أيام")),
    cell(`الشهر الحالي (${monthLabel(ym)})`, wm, "لا يوجد يوم مكتمل في هذا الشهر بعد.",
      planned && wm ? cmp(wm.avg, planned, `الميزانية اليومية المخططة (${fmt0(planned)})`) : null));
}

function loadDaily(r) {
  setEntryTab("plat");
  $("dDate").value = r.date; $("dPlat").value = r.platform; $("dSpend").value = r.spend ?? ""; $("dSales").value = r.sales ?? ""; $("dOrders").value = r.orders ?? ""; $("dVisits").value = r.visits ?? "";
  openDialog("entryDlg"); setTimeout(() => $("dSpend").focus(), 40);
}
function loadStore(s) {
  setEntryTab("store");
  $("sDate").value = s.date; $("sSales").value = s.sales ?? ""; $("sOrders").value = s.orders ?? "";
  openDialog("entryDlg"); setTimeout(() => $("sSales").focus(), 40);
}

async function saveDaily() {
  const c = client(); if (!c || !guard()) return;
  const date = $("dDate").value, platform = $("dPlat").value; if (!date) { toast("اختر التاريخ", "bad"); return; }
  const data = { clientId: c.id, date, platform, spend: +$("dSpend").value || 0, sales: +$("dSales").value || 0, orders: +$("dOrders").value || 0, visits: $("dVisits").value === "" ? null : +$("dVisits").value, source: "manual", updatedBy: state.uid, updatedAt: new Date().toISOString() };
  if (await safe(state.db.doc(dailyPath(c.id, date, platform)).set(data), "تم الحفظ")) closeDialog("entryDlg");
}
async function delDaily() {
  const c = client(); if (!c || !guard()) return; const date = $("dDate").value; if (!date) return;
  if (await safe(state.db.doc(dailyPath(c.id, date, $("dPlat").value)).delete(), "تم حذف السطر")) closeDialog("entryDlg");
}
async function saveStore() {
  const c = client(); if (!c || !guard()) return; const date = $("sDate").value; if (!date) { toast("اختر التاريخ", "bad"); return; }
  if (await safe(state.db.doc(`store/${c.id}_${date}`).set({ clientId: c.id, date, sales: +$("sSales").value || 0, orders: +$("sOrders").value || 0, updatedBy: state.uid, updatedAt: new Date().toISOString() }), "تم الحفظ")) closeDialog("entryDlg");
}

function parseDate(s) {
  s = s.trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})$/); if (m) { const i = MONTHS_EN.findIndex(x => x.toLowerCase() === m[2].toLowerCase()); if (i >= 0) return `${m[3]}-${pad(i + 1)}-${m[1].padStart(2, "0")}`; }
  return null;
}
const numv = s => { if (s == null) return 0; const v = String(s).replace(/[,%\s]/g, ""); return v === "" || v === "-" ? 0 : +v || 0; };
async function doPaste() {
  const c = client(); if (!c || !guard()) return;
  const lines = $("pasteBox").value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) { toast("الصق السطور أولًا", "bad"); return; }
  let ok = 0, bad = 0, lastDate = null; const btn = $("doPaste"); btn.disabled = true; btn.classList.add("loading");
  for (const line of lines) {
    const col = line.split(/\t|,(?=\S)|;/).map(x => x.trim());
    const date = parseDate(col[0] || ""); const pk = (col[1] || "").toLowerCase(); if (!date) { bad++; continue; }
    try {
      if (pk === "store" || pk === "total store") { await state.db.doc(`store/${c.id}_${date}`).set({ clientId: c.id, date, sales: numv(col[3]), orders: numv(col[4]), updatedBy: state.uid, updatedAt: new Date().toISOString() }); ok++; lastDate = date; continue; }
      const platform = ALIASES[pk]; if (!platform) { bad++; continue; }
      await state.db.doc(dailyPath(c.id, date, platform)).set({ clientId: c.id, date, platform, spend: numv(col[2]), sales: numv(col[3]), orders: numv(col[4]), visits: col[5] ? numv(col[5]) : null, source: "manual", updatedBy: state.uid, updatedAt: new Date().toISOString() }); ok++; lastDate = date;
    } catch (_) { bad++; }
  }
  btn.disabled = false; btn.classList.remove("loading");
  $("pasteMsg").textContent = `تم تسجيل ${ok} سطر` + (bad ? ` · ${bad} سطر لم تتم قراءته` : "");
  if (ok) { $("pasteBox").value = ""; toast(`تم تسجيل ${ok} سطر`, "good"); if (lastDate && (lastDate < state.range.from || lastDate > state.range.to)) { setRange("m:" + lastDate.slice(0, 7)); hooks.renderAll(); } if (!bad) closeDialog("pasteDlg"); }
}

// ---------- sync from platforms (runs on the server) ----------
const ERR_TEXT = (r) => mcpErrorText({ code: r.code, message: r.message }, PMAP[r.platform]?.label || r.platform);
export async function runSync({ silent = false, months } = {}) {
  const c = client(); if (!c) return null;
  const cm = todayISO().slice(0, 7);
  months = (months || monthsIn(state.range.from, state.range.to)).filter(m => m <= cm);
  if (!months.length) { if (!silent) toast("هذه الفترة لم تبدأ بعد", "bad"); return null; }
  const btn = $("syncBtn"); btn.disabled = true; btn.classList.add("loading");
  setSyncing(true);
  const label = months.map(monthLabel).join(" و");
  if (!silent) { $("syncBox").classList.remove("hidden"); $("syncLog").innerHTML = ""; $("syncTitle").textContent = `جارٍ جلب أرقام ${label}…`; }
  let out = null;
  for (const ym of months) {
    try {
      const o = await api("/api/sync", { method: "POST", body: JSON.stringify({ clientId: c.id, month: ym }) });
      if (!out) out = { results: o.results.map(r => ({ ...r })), writes: o.writes };
      else { out.writes += o.writes; o.results.forEach((r, k) => { const t = out.results[k]; if (!t) return; if (r.ok && t.ok) { t.spend += r.spend; if (r.platform === "salla") { t.sales += r.sales; t.orders += r.orders; } } else if (!r.ok) Object.assign(t, r); }); }
    } catch (e) { if (!silent) toast(e.message, "bad"); }
  }
  btn.classList.remove("loading"); setSyncing(false);
  if (out) {
    state.syncResult = { cid: c.id, label, ...out };
    if (silent && out.results.some(r => !r.ok)) $("syncBox").classList.remove("hidden");
    drawSyncResult();
    if (!silent) toast(`تم تحديث ${out.writes} سطر`, "good");
  }
  hooks.renderAll();
  return out;
}
function setSyncing(on) { state.syncing = on; const s = $("liveState"); if (s) { s.lastChild.textContent = on ? "جارٍ تحديث الأرقام…" : "تحديث مباشر"; s.classList.toggle("busy", on); } }
function drawSyncResult() {
  const r = state.syncResult; if (!r || r.cid !== state.cid) return;
  const logBox = $("syncLog"); logBox.innerHTML = "";
  $("syncTitle").textContent = r.results.length ? `آخر جلب لأرقام ${r.label}: تم تحديث ${r.writes} سطر` : "لا توجد حسابات مربوطة بالمنصات لهذا العميل";
  for (const x of r.results) logBox.append(el("div", {}, platChip(x.platform), el("span", {}, x.name || x.accountId),
    x.ok ? el("span", { class: "pill good" }, icon("check", "ic sm"), x.platform === "salla" ? `تم · مبيعات ${fmt0(x.sales)} ${cur()} · ${fmt0(x.orders)} طلب` : `تم · الصرف ${fmt0(x.spend)} ${cur()}`) : el("span", { class: "pill bad", style: "white-space:normal" }, ERR_TEXT(x))));
  if (r.results.some(x => x.platform === "snapchat")) logBox.append(el("p", { class: "muted small" }, "تُحسب أرقام Snapchat على 28 يومًا للسحب ويوم واحد للمشاهدة، وأرقام Meta حسب إعداد الإسناد في الحساب."));
}
async function sync() { if (!guard()) return; await runSync(); }
