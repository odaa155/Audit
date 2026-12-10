// Accounts & clients: manage clients, add ad accounts to the selected client (from connected platforms or manually).
import { api, busy, $, el, icon, slug, initial, platChip, PMAP, FX_DEFAULT, fillPlatSelect, fillCurSelect, toast, openDialog, closeDialog, confirmDialog, emptyState, notice, timeAgo, sallaInvite } from "../lib.js";
import { runSync } from "./performance.js";
import { state, hooks, client, cur, guard, safe, isAdmin, callMcp, mcpErrorText } from "../store.js";

const API_PLATS = ["meta", "tiktok", "snapchat"];
let addTab = null; // current tab in the add-account dialog: a platform key or "manual"

export function init() {
  fillPlatSelect($("mPlat")); for (const id of ["mCur", "newClientCur", "cCur"]) fillCurSelect($(id));
  $("openAddClient").addEventListener("click", () => openDialog("clientDlg"));
  $("addClient").addEventListener("click", addClient);
  $("newClientName").addEventListener("keydown", e => { if (e.key === "Enter") addClient(); });
  $("saveClient").addEventListener("click", saveClient);
  $("delClient").addEventListener("click", delClient);
  $("openAddAcc").addEventListener("click", () => openAddAccount());
  $("addManualAcc").addEventListener("click", addManual);
  for (const id of ["mId", "mName"]) $(id).addEventListener("keydown", e => { if (e.key === "Enter") addManual(); });
}

let sallaLoading = false;
export function enter() { loadSalla(); }
async function loadSalla() {
  if (sallaLoading) return; sallaLoading = true;
  try { state.salla = await api("/api/salla/stores"); } catch (_) { state.salla = state.salla || null; }
  sallaLoading = false; renderSalla(client());
}

export function render() {
  const c = client();
  $("clientEdit").classList.toggle("hidden", !c);
  $("alertCard").classList.toggle("hidden", !c);
  $("linkedSection").classList.toggle("hidden", !c);
  const ncc = $("noClientCard"); ncc.classList.toggle("hidden", !!c || !state.loadedClients); ncc.innerHTML = "";
  if (!c) ncc.append(emptyState("briefcase", "لا يوجد عملاء بعد", isAdmin() ? "أضف أول عميل، ثم أضف حساباته الإعلانية." : "لم يعيّن لك المدير أي عملاء بعد.",
    isAdmin() ? el("button", { class: "btn-primary", type: "button", onclick: () => openDialog("clientDlg") }, icon("plus", "ic sm"), "إضافة عميل") : null));
  if (c) {
    $("clientAvatar").textContent = initial(c.name);
    $("clientTitle").textContent = c.name || c.id;
    $("clientMeta").textContent = `${(c.accounts || []).length} حساب مربوط · عملة التقارير ${c.currency || "SAR"}`;
    if (document.activeElement !== $("cName")) { $("cName").value = c.name || ""; $("cCur").value = c.currency || "SAR"; }
  }
  $("delClient").classList.toggle("hidden", !isAdmin());
  $("openAddClient").classList.toggle("hidden", !isAdmin());
  $("linkedTitle").textContent = c ? `الحسابات الإعلانية لـ ${c.name}` : "الحسابات الإعلانية للعميل";
  $("openAddAcc").disabled = !c || !state.canWrite;
  // ربط الحسابات بالعملاء للمدير فقط؛ مسؤول الحملات يرى حسابات عملائه فقط
  $("openAddAcc").classList.toggle("hidden", !isAdmin());
  $("connSection").classList.toggle("hidden", !isAdmin());

  const t = $("linkedTbl"); t.innerHTML = "";
  const accs = c?.accounts || [];
  if (c && !accs.length) {
    // Empty: make the next step obvious instead of showing an empty table
    t.append(el("tbody", {}, el("tr", {}, el("td", { class: "empty-cell" }, emptyState("link", "لا توجد حسابات إعلانية مربوطة بهذا العميل",
      isAdmin() ? "أضف حسابات العميل من Meta أو TikTok أو Snapchat، أو أضف حسابًا يدويًا. أرقام هذه الحسابات فقط هي التي تظهر في تقاريره." : "لم يربط المدير أي حسابات بهذا العميل بعد.",
      isAdmin() ? el("button", { class: "btn-primary", type: "button", disabled: !state.canWrite, onclick: () => openAddAccount() }, icon("plus", "ic sm"), "إضافة حساب إعلاني") : null)))));
  } else {
    t.append(el("thead", {}, el("tr", {}, el("th", {}, "المنصة"), el("th", {}, "الحساب"), el("th", { class: "n" }, `التحويل لـ ${cur()}`), el("th", {}, "المصدر"), el("th", {}, el("span", { class: "sr-only" }, "إجراءات")))));
    const tb = el("tbody");
    accs.forEach((a, i) => {
      const fx = el("input", { type: "number", step: "any", min: "0", value: a.fx ?? 1, "aria-label": `سعر تحويل ${a.currency || ""} إلى ${cur()} لحساب ${a.name || a.accountId}`, id: "fx_" + i, style: "width:96px;text-align:left", dir: "ltr" });
      fx.disabled = !state.canWrite;
      fx.addEventListener("change", () => updateAccount(i, { fx: +fx.value || 1 }));
      const rm = el("button", { class: "btn-ghost btn-sm", type: "button", "aria-label": `إزالة ${a.name || a.accountId} من العميل` }, icon("x", "ic sm"), "إزالة");
      rm.disabled = !state.canWrite; rm.addEventListener("click", () => removeAccount(i, a));
      if (!isAdmin()) rm.classList.add("hidden");
      const sameCur = a.currency === cur();
      tb.append(el("tr", {}, el("td", {}, platChip(a.platform)),
        el("td", { class: "acc-cell" }, el("b", {}, a.name || "بدون اسم"), el("span", { class: "num" }, a.accountId + (a.currency ? " · " + a.currency : ""))),
        el("td", { class: "n" }, sameCur && (a.fx ?? 1) === 1 ? el("span", { class: "muted small" }, "نفس العملة") : fx),
        el("td", {}, a.via === "api" ? el("span", { class: "pill good" }, icon("link", "ic sm"), "مربوط بالمنصة") : el("span", { class: "pill plain" }, "يدوي")), el("td", { class: "end" }, rm)));
    });
    t.append(tb);
  }
  renderConnectors();
  renderSalla(c);
  if (!state.salla && !sallaLoading) loadSalla();
  if ($("addAccDlg").open) { if (!c) closeDialog("addAccDlg"); else refreshAddList(); }
  if (c && !$("alertRules").contains(document.activeElement)) renderAlertRules(c);
}

// ---------- Salla store for this client: its real orders fill "إجمالي المتجر" every day ----------
function renderSalla(c) {
  const box = $("sallaClientCard"); if (!box) return;
  box.classList.toggle("hidden", !c); box.innerHTML = ""; if (!c) return;
  const st = state.salla, linked = c.salla, admin = isAdmin();
  const head = el("div", { class: "card-head", style: "margin:0" }, el("div", {}, el("h3", {}, platChip("salla"), " · متجر العميل"),
    el("p", { class: "sub" }, "تُسجَّل مبيعات وطلبات المتجر الفعلية يوميًا في \"إجمالي المتجر\"، ويُحسب منها ROAS المتجر. تُستبعد الطلبات الملغاة والمسترجعة وبانتظار الدفع.")));
  box.append(head);
  if (linked?.merchantId) {
    const conn = st?.stores?.find(x => String(x.merchantId) === String(linked.merchantId));
    head.append(!st ? el("span", { class: "pill plain" }, "…") : conn && !conn.expired ? el("span", { class: "pill good" }, el("span", { class: "dot" }), "مربوط")
      : el("span", { class: "pill bad" }, el("span", { class: "dot" }), conn ? "انتهى الربط" : "الربط غير موجود"));
    const sameCur = !linked.currency || linked.currency === cur();
    const fx = el("input", { type: "number", step: "any", min: "0", value: linked.fx ?? 1, dir: "ltr", style: "width:96px;text-align:left", id: "sallaFx", "aria-label": `سعر تحويل ${linked.currency || ""} إلى ${cur()}` });
    fx.disabled = !admin || !state.canWrite;
    fx.addEventListener("change", async () => { if (await saveSalla({ ...linked, fx: +fx.value || 1 })) toast("تم حفظ سعر التحويل", "good"); });
    const rm = el("button", { type: "button", class: "btn-ghost btn-sm" }, icon("x", "ic sm"), "فك ربط المتجر");
    rm.disabled = !state.canWrite; if (!admin) rm.classList.add("hidden");
    rm.addEventListener("click", async () => {
      if (!await confirmDialog({ title: "فك ربط المتجر عن العميل؟", body: `لن تُجلب مبيعات "${linked.name}" لـ ${c.name} بعد الآن، ولن تُحذف الأرقام المسجلة سابقًا.`, ok: "فك الربط" })) return;
      if (await saveSalla(null)) toast("تم فك ربط المتجر", "good");
    });
    const sync = el("button", { type: "button", class: "btn-sm" }, icon("refresh", "ic sm"), "جلب المبيعات الآن");
    sync.disabled = !state.canWrite; sync.addEventListener("click", () => busy(sync, () => runSync()));
    box.append(el("div", { class: "acc" }, el("div", { class: "meta" }, el("b", {}, linked.name || linked.merchantId), el("span", { dir: "ltr" }, [linked.domain, "#" + linked.merchantId, linked.currency].filter(Boolean).join(" · "))),
      el("div", { class: "tags" }, sameCur && (linked.fx ?? 1) === 1 ? null : el("label", { class: "field", style: "display:flex;align-items:center;gap:8px" }, `التحويل لـ ${cur()}`, fx)), el("div", { class: "actions" }, sync, rm)));
    if (st && !conn && admin) box.append(notice("warn", "ربط هذا المتجر غير موجود أو تم حذفه. أعد ربطه من ", el("a", { href: "#settings" }, "ربط المنصات"), "."));
    if (c.lastSync?.at) box.append(el("p", { class: "muted small" }, "آخر جلب: " + timeAgo(c.lastSync.at)));
    return;
  }
  if (!admin) { box.append(el("p", { class: "muted small" }, "لم يربط المدير متجر سلة بهذا العميل. أرقام المتجر تُدخل يدويًا من الأداء اليومي.")); return; }
  if (!st) { box.append(el("div", { class: "skel", style: "height:54px" })); return; }
  if (!st.configured && !st.webhook) { box.append(notice("info", "لربط متجر سلة، أدخل بيانات تطبيق سلة أولًا. ", el("a", { href: "#settings", class: "btn btn-sm" }, icon("sliders", "ic sm"), "افتح ربط المنصات"))); return; }
  const taken = {}; for (const oc of state.clients) if (oc.id !== c.id && oc.salla?.merchantId) taken[oc.salla.merchantId] = oc.name;
  const sel = el("select", { id: "sallaPick", "aria-label": "اختر متجر سلة" }, el("option", { value: "" }, st.stores.length ? "اختر متجر العميل…" : "لا توجد متاجر مربوطة"),
    ...st.stores.map(x => el("option", { value: x.merchantId }, `${x.name}${x.domain ? " · " + x.domain : ""}${taken[x.merchantId] ? " (مع " + taken[x.merchantId] + ")" : ""}`)));
  const add = el("button", { type: "button", class: "btn-primary" }, icon("plus", "ic sm"), "ربط بالعميل");
  add.disabled = !state.canWrite;
  add.addEventListener("click", () => busy(add, async () => {
    const x = st.stores.find(z => String(z.merchantId) === sel.value); if (!x) { toast("اختر متجرًا", "bad"); sel.focus(); return; }
    const fxv = x.currency && x.currency !== cur() ? (FX_DEFAULT[cur()]?.[x.currency] ?? 1) : 1;
    if (await saveSalla({ merchantId: String(x.merchantId), name: x.name || "", domain: x.domain || "", currency: x.currency || null, fx: fxv })) { toast(`تم ربط متجر "${x.name}" بـ ${c.name}، وجارٍ جلب المبيعات`, "good"); runSync({ silent: true }); }
  }));
  const inv = el("button", { type: "button", class: "btn" }, icon("send", "ic sm"), "رابط ربط لصاحب المتجر");
  inv.addEventListener("click", () => busy(inv, async () => { try { await sallaInvite(c.id, box); } catch (e) { toast(e.message, "bad"); } }));
  box.append(el("div", { class: "form-grid" }, el("label", { class: "field span2", for: "sallaPick" }, "متجر سلة", sel), el("div", { class: "actions", style: "align-self:end" }, add,
    st.configured ? inv : null, st.configured ? el("a", { href: "/api/connect/salla", class: "btn-ghost btn-sm", title: "إذا كانت صلاحيتك على المتجر تسمح بتثبيت التطبيقات" }, icon("link", "ic sm"), "ربط بحسابي") : null)),
    el("p", { class: "muted small" }, "المتجر ملك العميل؟ أرسل له \"رابط ربط لصاحب المتجر\": يوافق مرة واحدة من حسابه في سلة، ويُربط المتجر بهذا العميل تلقائيًا. الربط قراءة فقط."));
}
async function saveSalla(v) { const c = client(); if (!c || !guard()) return false; return await safe(state.db.doc("clients/" + c.id).update({ salla: v }), null); }

// ---------- Telegram alert rules for this client ----------
const RULE_DEFAULTS = { enabled: true, roasMin: null, roasDays: 3, cpaMax: null, budgetPace: true, targetPace: true, spendStop: true, syncFail: true, daily: false };
function renderAlertRules(c) {
  const box = $("alertRules"); box.innerHTML = "";
  const R = { ...RULE_DEFAULTS, ...(c.alerts || {}) }, C = c.currency || "SAR";
  const ym = new Date().toISOString().slice(0, 7), tRoas = state.targets[ym]?.roas;
  const chk = (key, label, hint) => { const i = el("input", { type: "checkbox", "data-k": key }); i.checked = !!R[key]; return el("label", { class: "check-chip", title: hint || "" }, i, label); };
  const en = el("input", { type: "checkbox", id: "arEnabled" }); en.checked = !!R.enabled;
  const roas = el("input", { type: "number", id: "arRoas", min: "0", step: "0.1", dir: "ltr", value: R.roasMin ?? "", placeholder: tRoas ? `تلقائي: ${(tRoas * 0.8).toFixed(2)}` : "مثال: 2" });
  const days = el("select", { id: "arDays" }, ...[1, 2, 3, 5, 7].map(d => el("option", { value: d }, d === 1 ? "أمس فقط" : `آخر ${d} أيام`))); days.value = R.roasDays;
  const cpa = el("input", { type: "number", id: "arCpa", min: "0", step: "1", dir: "ltr", value: R.cpaMax ?? "", placeholder: "اختياري" });
  const preview = el("div", { class: "preview" });
  const save = el("button", { type: "button", class: "btn-primary" }, "حفظ إعدادات التنبيه");
  const prev = el("button", { type: "button" }, icon("bell", "ic sm"), "معاينة التنبيهات الآن");
  save.disabled = !state.canWrite;
  save.addEventListener("click", async () => {
    if (!guard()) return;
    const alerts = { enabled: en.checked, roasMin: roas.value === "" ? null : +roas.value, roasDays: +days.value, cpaMax: cpa.value === "" ? null : +cpa.value };
    for (const i of box.querySelectorAll("[data-k]")) alerts[i.dataset.k] = i.checked;
    document.activeElement?.blur();
    await safe(state.db.doc("clients/" + c.id).update({ alerts }), "تم حفظ إعدادات التنبيه");
  });
  prev.addEventListener("click", () => busy(prev, async () => {
    preview.innerHTML = "";
    try {
      const r = await api("/api/telegram/preview?client=" + encodeURIComponent(c.id));
      preview.append(r.recipients ? el("div", { class: "muted small" }, `سيصل التنبيه إلى ${r.recipients} محادثة مربوطة.`)
        : notice("warn", "لا توجد محادثات مربوطة تستقبل تنبيهات هذا العميل. ", el("button", { type: "button", class: "btn-sm", onclick: () => $("tgMenu").click() }, icon("send", "ic sm"), "ربط تيليجرام")));
      if (!r.alerts.length) preview.append(notice("good", "لا توجد تنبيهات حاليًا بناءً على آخر الأرقام المحفوظة."));
      for (const a of r.alerts) preview.append(el("pre", {}, a.text));
      if (R.daily && r.summary) preview.append(el("div", { class: "muted small" }, "شكل الملخص اليومي:"), el("pre", {}, r.summary));
    } catch (e) { preview.append(notice("bad", e.message)); }
  }));
  box.append(
    el("div", { class: "card-head", style: "margin:0" }, el("div", {}, el("h3", {}, "تنبيهات تيليجرام"), el("p", { class: "sub" }, "تُفحص بعد كل جلب تلقائي للأرقام (كل 3 ساعات)، ويُرسل كل تنبيه مرة واحدة في اليوم.")), el("label", { class: "check-chip" }, en, "مفعّلة لهذا العميل")),
    el("div", { class: "form-grid" },
      el("label", { class: "field", for: "arRoas" }, "نبّهني إذا قل ROAS عن", roas, el("span", { class: "hint" }, tRoas ? "اتركه فارغًا لاستخدام 80% من ROAS المستهدف" : "اتركه فارغًا للإيقاف")),
      el("label", { class: "field", for: "arDays" }, "على مدى", days),
      el("label", { class: "field", for: "arCpa" }, `أو زادت تكلفة الطلب أمس عن (${C})`, cpa)),
    el("div", { class: "checks" },
      chk("budgetPace", "الصرف أسرع من الميزانية", "عندما تتجاوز نسبة الصرف من الميزانية نسبة الأيام المنقضية بأكثر من 15%"),
      chk("targetPace", "التأخر عن هدف المبيعات", "عندما يقل المحقق عن 85% من المتوقع حسب الأيام المنقضية"),
      chk("spendStop", "توقف الصرف على منصة", "منصة كان عليها صرف ثم أصبح صفرًا أمس"),
      chk("syncFail", "فشل جلب الأرقام أو انتهاء الربط", "تصل للمدير فقط"),
      chk("daily", "ملخص يومي الساعة 9 صباحًا", "أرقام أمس لكل منصة مع نسبة تحقيق الهدف")),
    el("div", { class: "actions" }, save, prev), preview);
}

// Connection status per platform. Picking accounts happens in the add-account dialog.
function connState(key) {
  const cs = (window.auditConn || {})[key], p = PMAP[key];
  if (!cs || (cs.connected && !cs.expired)) return { ok: true, cs };
  const pill = !cs.configured ? "غير مُعد" : cs.expired ? "انتهى الربط" : "غير مربوط";
  const note = !cs.configured ? `ربط ${p.label} يحتاج إلى App ID وSecret من صفحة ربط المنصات.`
    : !cs.isAdmin ? `يجب أن يربط المدير حساب ${p.label} أولًا.` : (cs.expired ? `صلاحية ربط ${p.label} انتهت. أعد الربط لتظهر الحسابات.` : `اربط حسابك على ${p.label} مرة واحدة، وستظهر هنا جميع الحسابات التي تملك صلاحية عليها.`);
  const action = !cs.configured && cs.isAdmin ? el("a", { href: "#settings", class: "btn btn-sm" }, icon("sliders", "ic sm"), "افتح ربط المنصات")
    : cs.configured && cs.isAdmin ? el("a", { href: "/api/connect/" + key, class: "btn btn-primary btn-sm" }, icon("link", "ic sm"), cs.expired ? "إعادة الربط" : `ربط ${p.label}`) : null;
  return { ok: false, cs, pill, kind: cs.expired ? "bad" : "warn", note, action };
}

function renderConnectors() {
  const c = client();
  for (const box of document.querySelectorAll(".conn")) {
    const key = box.dataset.plat, p = PMAP[key], st = connState(key);
    box.innerHTML = "";
    const head = el("div", { class: "conn-head" }, el("h3", {}, platChip(key)));
    box.append(head);
    if (!st.ok) {
      head.append(el("span", { class: "pill " + st.kind }, el("span", { class: "dot" }), st.pill));
      box.append(el("p", { class: "muted small" }, st.note));
      if (st.action) box.append(el("div", {}, st.action));
      continue;
    }
    head.append(el("span", { class: "pill good" }, el("span", { class: "dot" }), "مربوط"));
    if (st.cs?.connected) box.append(el("div", { class: "conn-state" }, st.cs.name ? `بحساب ${st.cs.name}` : "", st.cs.isAdmin ? el("a", { href: "/api/connect/" + key, class: "small" }, "إعادة الربط") : null));
    const n = (c?.accounts || []).filter(a => a.platform === key).length;
    box.append(el("p", { class: "muted small" }, c ? (n ? `${n} حساب من ${p.label} مربوط بـ ${c.name}.` : `لا توجد حسابات ${p.label} مربوطة بـ ${c.name}.`) : "اختر عميلًا أولًا."));
    const btn = el("button", { type: "button", class: "btn-sm" }, icon("plus", "ic sm"), `إضافة حساب ${p.label}`);
    btn.disabled = !c || !state.canWrite || !state.mcp;
    btn.addEventListener("click", () => openAddAccount(key));
    box.append(el("div", {}, btn));
  }
}

// ---------- add-account dialog ----------
function openAddAccount(tab) {
  const c = client(); if (!c) { toast("اختر عميلًا أولًا", "bad"); return; }
  $("addAccT").textContent = `إضافة حساب إعلاني لـ ${c.name}`;
  // Default: the requested platform, else the last one used, else the first connected platform
  addTab = tab || addTab || (state.mcp ? API_PLATS.find(k => connState(k).ok) : null) || "manual";
  if (!state.mcp && addTab !== "manual") addTab = "manual";
  openDialog("addAccDlg");
  showAddTab(addTab, true);
}

function showAddTab(tab, opening) {
  addTab = tab;
  const tabs = $("addAccTabs"); tabs.innerHTML = "";
  for (const k of [...API_PLATS, "manual"]) {
    const on = k === tab, b = el("button", { type: "button", role: "tab", "aria-selected": String(on), "aria-pressed": String(on), "aria-controls": k === "manual" ? "manualPane" : "addAccPane" },
      k === "manual" ? icon("pencil", "ic sm") : el("i", { class: "pdot", style: `background:${PMAP[k].color}` }), k === "manual" ? "يدوي / Google" : PMAP[k].label);
    if (k !== "manual" && !state.mcp) b.disabled = true;
    b.addEventListener("click", () => showAddTab(k));
    tabs.append(b);
  }
  const manual = tab === "manual";
  $("manualPane").classList.toggle("hidden", !manual);
  $("addAccPane").classList.toggle("hidden", manual);
  $("addManualAcc").classList.toggle("hidden", !manual);
  if (manual) { if (!opening) setTimeout(() => $("mId").focus(), 30); return; }
  // Load the list the first time, and again if it's stale, so newly created accounts show up
  const f = state.found[tab];
  if (!f || f.error || (!f.loading && Date.now() - (f.at || 0) > 60e3)) { if (connState(tab).ok) { loadAccounts(tab); return; } }
  renderAddPane();
}

function renderAddPane() {
  const pane = $("addAccPane"), key = addTab; if (!key || key === "manual") return;
  const p = PMAP[key], found = state.found[key], st = connState(key);
  pane.innerHTML = "";
  if (!st.ok) { pane.append(notice(st.kind, st.note), st.action ? el("div", {}, st.action) : null); return; }
  if (!found || found.loading) {
    pane.append(el("div", { class: "acc-list", "aria-busy": "true" }, el("p", { class: "muted small", role: "status" }, `جارٍ تحميل حساباتك على ${p.label}…`), ...[0, 1, 2].map(() => el("div", { class: "skel", style: "height:54px" }))));
    return;
  }
  if (found.error) { pane.append(notice("bad", found.error), el("div", {}, el("button", { type: "button", class: "btn-sm", onclick: () => loadAccounts(key) }, icon("refresh", "ic sm"), "حاول مرة أخرى"))); return; }
  const q = el("input", { type: "search", placeholder: "ابحث بالاسم أو رقم الحساب…", "aria-label": `البحث في حسابات ${p.label}`, value: found.q || "" });
  const refresh = el("button", { type: "button", class: "btn-sm", title: "إعادة تحميل الحسابات من المنصة" }, icon("refresh", "ic sm"), "تحديث القائمة");
  refresh.addEventListener("click", () => loadAccounts(key));
  const count = el("div", { class: "muted small", id: "addAccCount", "aria-live": "polite" });
  const list = el("div", { class: "acc-list", id: "addAccList" });
  q.addEventListener("input", () => { found.q = q.value; refreshAddList(); });
  pane.append(el("div", { class: "acc-tools" }, el("div", { class: "search" }, icon("search", "ic sm"), q), refresh), count, list,
    el("p", { class: "muted small add-help" }, "عملت حسابًا جديدًا ولا يظهر؟ اضغط \"تحديث القائمة\"، وتأكد أن حسابك على المنصة له صلاحية عليه. أو ",
      el("button", { type: "button", class: "link-btn", onclick: () => showAddTab("manual") }, "أضفه يدويًا"), "."));
  refreshAddList();
  if (window.matchMedia("(pointer:fine)").matches) setTimeout(() => q.focus(), 30);
}

function refreshAddList() {
  const list = $("addAccList"), count = $("addAccCount"), key = addTab, found = state.found[key], c = client();
  if (!list || !found?.list || !c) return;
  const mine = new Set((c.accounts || []).filter(a => a.platform === key).map(a => a.accountId));
  const others = {}; for (const oc of state.clients) if (oc.id !== state.cid) for (const a of oc.accounts || []) if (a.platform === key) others[a.accountId] = oc.name;
  const q = (found.q || "").trim().toLowerCase();
  // Not-yet-added accounts first (new accounts are what people look for), then the ones already added
  const shown = found.list
    .filter(a => !q || (a.name || "").toLowerCase().includes(q) || String(a.accountId).toLowerCase().includes(q))
    .sort((a, b) => (mine.has(a.accountId) ? 1 : 0) - (mine.has(b.accountId) ? 1 : 0) || (others[a.accountId] ? 1 : 0) - (others[b.accountId] ? 1 : 0));
  count.textContent = `${found.list.length} حساب على ${PMAP[key].label} · ${mine.size} مضاف لـ ${c.name}` + (q ? ` · يظهر ${shown.length}` : "");
  list.innerHTML = "";
  if (!found.list.length) { list.append(el("p", { class: "muted small", style: "text-align:center;padding:16px" }, "لا توجد حسابات ظاهرة على هذا الربط.")); return; }
  if (!shown.length) { list.append(el("p", { class: "muted small", style: "text-align:center;padding:16px" }, "لا توجد حسابات تطابق البحث.")); return; }
  for (const a of shown) {
    const added = mine.has(a.accountId);
    const meta = el("div", { class: "meta" }, el("b", {}, a.name || a.accountId), el("span", {}, `${a.accountId}${a.currency ? " · " + a.currency : ""}`));
    const tags = el("div", { class: "tags" });
    if (a.bad) tags.append(el("span", { class: "pill bad" }, a.bad));
    if (others[a.accountId]) tags.append(el("span", { class: "pill warn", title: `هذا الحساب مضاف أيضًا لعميل آخر: ${others[a.accountId]}` }, "مع " + others[a.accountId]));
    let action;
    if (added) action = el("span", { class: "pill good added" }, icon("check", "ic sm"), "مُضاف");
    else {
      action = el("button", { type: "button", class: "btn-sm" + (a.bad || others[a.accountId] ? "" : " btn-primary"), "aria-label": `إضافة ${a.name || a.accountId} إلى ${c.name}` }, icon("plus", "ic sm"), "إضافة");
      action.disabled = !state.canWrite || !isAdmin();
      action.addEventListener("click", () => busy(action, () => toggleAccount(key, a, true)));
    }
    list.append(el("div", { class: "acc" + (added ? " is-added" : "") }, meta, tags, action));
  }
}

async function loadAccounts(key) {
  const p = PMAP[key], q = state.found[key]?.q; state.found[key] = { loading: true, q }; if (addTab === key) renderAddPane();
  try {
    let list = [];
    if (key === "meta") {
      let cursor = null, guard_ = 0;
      do {
        const input = { limit: 50, advertiser_job: "set_up_and_fix_ad_account" }; if (cursor) input.cursor = cursor;
        const pl = (await callMcp(p.server, "ads_get_ad_accounts", input)).payload || {};
        for (const a of pl.ad_accounts || []) list.push({ accountId: String(a.ad_account_id), name: a.ad_account_name, currency: a.currency, bad: (a.is_queryable === false || a.is_ads_mcp_enabled === false) ? (a.account_status && a.account_status !== "ACTIVE" ? a.account_status : "غير متاح للتقارير") : null });
        cursor = pl.next_cursor; guard_++;
      } while (cursor && guard_ < 10);
    } else if (key === "tiktok") {
      const pl = (await callMcp(p.server, "auth_advertiser_get", {})).payload || {};
      for (const a of pl?.data?.list || []) list.push({ accountId: String(a.advertiser_id), name: a.advertiser_name, currency: a.currency || null, bad: a.status && a.status !== "STATUS_ENABLE" ? a.status : null });
    } else if (key === "snapchat") {
      for (const rel of ["owned", "shared"]) {
        let cursor = null, guard_ = 0;
        do {
          const input = { return_fields: ["id", "name", "currency", "timezone", "status"] }; if (rel === "shared") input.account_relationship = "shared"; else input.limit = 100; if (cursor) input.cursor = cursor;
          let pl; try { pl = (await callMcp(p.server, "snap_ads_get_my_ad_accounts", input)).payload || {}; } catch (e) { if (rel === "shared") break; throw e; }
          for (const w of pl.adaccounts || []) { const a = w.adaccount || w; const v = x => x && typeof x === "object" ? x.value : x; if (!a?.id) continue; if (!list.some(z => z.accountId === a.id)) list.push({ accountId: a.id, name: v(a.name), currency: v(a.currency), timezone: v(a.timezone), bad: a.status && a.status !== "ACTIVE" ? a.status : null }); }
          const nl = pl.paging?.next_link; cursor = pl.paging?.next_cursor || (nl ? new URL(nl).searchParams.get("cursor") : null); guard_++;
        } while (cursor && guard_ < 10);
      }
    }
    list.sort((a, b) => (a.bad ? 1 : 0) - (b.bad ? 1 : 0) || (a.name || "").localeCompare(b.name || ""));
    state.found[key] = { list, q, at: Date.now() };
  } catch (e) { state.found[key] = { error: mcpErrorText(e, p.label) }; }
  if (addTab === key && $("addAccDlg").open) renderAddPane();
}

function suggestFx(accCur) { const c = cur(); if (!accCur || accCur === c) return 1; return FX_DEFAULT[c]?.[accCur] ?? 1; }
async function saveAccounts(accounts) { const c = client(); if (!c || !guard()) return false; return await safe(state.db.doc("clients/" + c.id).update({ accounts }), null); }
async function toggleAccount(key, a, on) {
  const c = client(); if (!c) return;
  let accounts = [...(c.accounts || [])];
  if (on && !accounts.some(x => x.platform === key && x.accountId === a.accountId)) accounts.push({ platform: key, accountId: a.accountId, name: a.name || "", currency: a.currency || null, timezone: a.timezone || null, fx: suggestFx(a.currency), via: "api" });
  if (!on) accounts = accounts.filter(x => !(x.platform === key && x.accountId === a.accountId));
  if (await saveAccounts(accounts)) { toast(on ? `تمت إضافة "${a.name || a.accountId}" لـ ${c.name}، وجارٍ جلب أرقامه` : "تمت إزالة الحساب", "good"); if (on) runSync({ silent: true }); }
}
async function updateAccount(i, patch) { const c = client(); const accounts = (c.accounts || []).map((a, j) => j === i ? { ...a, ...patch } : a); if (await saveAccounts(accounts)) toast("تم حفظ سعر التحويل", "good"); }
async function removeAccount(i, a) {
  if (!await confirmDialog({ title: "إزالة الحساب من العميل؟", body: `"${a.name || a.accountId}" لن يدخل في تقارير ${client()?.name || "العميل"} بعد الآن، ولن تُحذف الأرقام المسجلة سابقًا.`, ok: "إزالة" })) return;
  const c = client(); const accounts = (c.accounts || []).filter((_, j) => j !== i); if (await saveAccounts(accounts)) toast("تمت إزالة الحساب", "good");
}
async function addManual() {
  const c = client(); if (!c) { toast("اختر عميلًا أولًا", "bad"); return; }
  const id = $("mId").value.trim(); if (!id) { toast("أدخل رقم الحساب", "bad"); $("mId").focus(); return; }
  const platform = $("mPlat").value, currency = $("mCur").value;
  if ((c.accounts || []).some(a => a.platform === platform && a.accountId === id)) { toast("هذا الحساب مضاف بالفعل", "bad"); return; }
  const accounts = [...(c.accounts || []), { platform, accountId: id, name: $("mName").value.trim(), currency, fx: suggestFx(currency), via: "manual" }];
  if (await saveAccounts(accounts)) { $("mId").value = ""; $("mName").value = ""; toast("تمت إضافة الحساب", "good"); closeDialog("addAccDlg"); }
}
async function addClient() {
  if (!guard()) return;
  const name = $("newClientName").value.trim(); if (!name) { toast("أدخل اسم العميل", "bad"); $("newClientName").focus(); return; }
  const id = (slug(name).replace(/^-+|-+$/g, "").toLowerCase() || "client") + "-" + Math.random().toString(36).slice(2, 6);
  if (await safe(state.db.doc("clients/" + id).set({ name, currency: $("newClientCur").value, accounts: [], createdBy: state.uid, createdAt: new Date().toISOString() }), "تمت إضافة العميل")) {
    $("newClientName").value = ""; closeDialog("clientDlg"); hooks.selectClient(id);
  }
}
async function saveClient() { const c = client(); if (!c || !guard()) return; const name = $("cName").value.trim(); if (!name) { toast("أدخل اسم العميل", "bad"); return; } await safe(state.db.doc("clients/" + c.id).update({ name, currency: $("cCur").value }), "تم الحفظ"); }
async function delClient() {
  const c = client(); if (!c || !guard()) return;
  if (!await confirmDialog({ title: `حذف ${c.name}؟`, body: "سيُحذف العميل من القائمة لدى جميع أعضاء الفريق، ولا يمكن التراجع عن هذه الخطوة.", ok: "حذف العميل" })) return;
  if (await safe(state.db.doc("clients/" + c.id).delete(), "تم حذف العميل")) { const next = state.clients.find(x => x.id !== c.id); hooks.selectClient(next?.id || null); }
}
