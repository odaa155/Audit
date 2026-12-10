// Platform connections (admin): OAuth app credentials + connect/reconnect per platform.
import { $, el, icon, api, toast, confirmDialog, platChip, busy, PMAP, notice, timeAgo, sallaInvite } from "../lib.js";

const PL = [
  { k: "meta", id: "META_APP_ID", sec: "META_APP_SECRET", idL: "App ID", secL: "App Secret",
    help: ["ادخل إلى developers.facebook.com ← My Apps ← Create App، واختر النوع Business.", "من Add products أضف Marketing API وFacebook Login for Business.", "في Facebook Login ← Settings، الصق رابط Redirect URL الموضح أعلاه في Valid OAuth Redirect URIs.", "من App settings ← Basic، انسخ App ID وApp Secret وأدخلهما هنا."] },
  { k: "snapchat", id: "SNAP_CLIENT_ID", sec: "SNAP_CLIENT_SECRET", idL: "Client ID", secL: "Client Secret",
    help: ["ادخل إلى Snapchat Business Manager ← Business Settings ← Business Details.", "من OAuth Apps اضغط + OAuth App، والصق رابط Redirect URL الموضح أعلاه.", "انسخ Client ID وClient Secret وأدخلهما هنا. يظهر الـ Secret مرة واحدة فقط."] },
  { k: "tiktok", id: "TIKTOK_APP_ID", sec: "TIKTOK_APP_SECRET", idL: "App ID", secL: "Secret",
    help: ["ادخل إلى business-api.tiktok.com ← My Apps ← Create a developer app.", "في Advertiser redirect URL الصق رابط Redirect URL الموضح أعلاه.", "فعّل صلاحيات Ad Account Management وReporting، ثم أرسل التطبيق للمراجعة (من يوم إلى 3 أيام).", "بعد الموافقة انسخ App ID وSecret وأدخلهما هنا."] },
];
let loading = false;

export function init() {}
export function render() {}
export function enter() { if (!loading) load(); }

async function load() {
  loading = true;
  let s, conn;
  try { [s, conn] = await Promise.all([api("/api/settings"), api("/api/connections")]); window.auditConn = conn; }
  catch (e) { loading = false; toast(e.message, "bad"); return; }
  loading = false;
  const box = $("settingsCards"); box.innerHTML = "";
  for (const p of PL) {
    const idv = s.keys[p.id], sv = s.keys[p.sec], c = conn[p.k], ready = idv.set && sv.set;
    const pill = !ready ? el("span", { class: "pill warn" }, el("span", { class: "dot" }), "يحتاج إلى App ID")
      : c.connected && !c.expired ? el("span", { class: "pill good" }, el("span", { class: "dot" }), "مربوط" + (c.name ? " · " + c.name : ""))
      : el("span", { class: "pill neutral" }, el("span", { class: "dot" }), c.expired ? "انتهى الربط" : "جاهز للربط");
    const iid = el("input", { value: idv.value || "", autocomplete: "off", dir: "ltr", id: "s_" + p.id });
    const isec = el("input", { type: "password", dir: "ltr", id: "s_" + p.sec, placeholder: sv.set ? sv.value + "  (اتركه فارغًا إن لم ترغب في تغييره)" : "", autocomplete: "new-password" });
    const save = el("button", { class: "btn-primary", type: "button" }, "حفظ");
    const card = el("section", { class: "card pad-lg", id: p.k, style: "display:grid;gap:16px" },
      el("div", { class: "card-head", style: "margin:0" }, el("h2", {}, platChip(p.k)), pill),
      el("div", { class: "field" }, "Redirect URL (الصقه في إعدادات التطبيق)",
        el("div", { class: "redir" }, el("code", {}, s.redirects[p.k]),
          el("button", { class: "btn-sm", type: "button", onclick: () => { navigator.clipboard?.writeText(s.redirects[p.k]); toast("تم نسخ رابط Redirect URL", "good"); } }, icon("copy", "ic sm"), "نسخ"))),
      el("div", { class: "form-grid" }, el("label", { class: "field", for: iid.id }, p.idL, iid), el("label", { class: "field", for: isec.id }, p.secL, isec)),
      el("div", { class: "actions" }, save,
        ready ? el("a", { href: "/api/connect/" + p.k, class: "btn" }, icon("link", "ic sm"), c.connected ? "إعادة الربط" : "ربط الحساب الآن") : null,
        ready ? el("button", { class: "btn-danger", type: "button", onclick: () => reset(p) }, "مسح الإعدادات") : null),
      el("details", { class: "more" }, el("summary", {}, `كيف أحصل على ${p.idL} و${p.secL}؟`), el("ol", { class: "steps" }, p.help.map(h => el("li", {}, h)))));
    save.addEventListener("click", () => busy(save, async () => {
      const body = { [p.id]: iid.value, [p.sec]: isec.value };
      if (!body[p.id].trim()) { toast(`أدخل ${p.idL}`, "bad"); iid.focus(); return; }
      if (!sv.set && !body[p.sec].trim()) { toast(`أدخل ${p.secL}`, "bad"); isec.focus(); return; }
      try { await api("/api/settings", { method: "PUT", body: JSON.stringify(body) }); toast(`تم حفظ إعدادات ${PMAP[p.k].label}. اضغط "ربط الحساب الآن".`, "good"); load(); } catch (e) { toast(e.message, "bad"); }
    }));
    box.append(card);
  }
  box.append(await sallaCard(s));
  box.append(await telegramCard(s));
}

// ---------- Salla: one app, many stores (each client's store is connected once, then linked to the client) ----------
const copyRow = (label, url) => el("div", { class: "field" }, label,
  el("div", { class: "redir" }, el("code", {}, url),
    el("button", { class: "btn-sm", type: "button", onclick: () => { navigator.clipboard?.writeText(url); toast("تم النسخ", "good"); } }, icon("copy", "ic sm"), "نسخ")));
async function sallaCard(s) {
  const idv = s.keys.SALLA_CLIENT_ID, sv = s.keys.SALLA_CLIENT_SECRET, wv = s.keys.SALLA_WEBHOOK_SECRET, ready = idv.set && sv.set;
  let st = { stores: [] }; try { st = await api("/api/salla/stores"); } catch (_) {}
  const n = st.stores.length;
  const pill = !ready && !wv.set ? el("span", { class: "pill warn" }, el("span", { class: "dot" }), "يحتاج إلى Client ID")
    : n ? el("span", { class: "pill good" }, el("span", { class: "dot" }), `${n} متجر مربوط`) : el("span", { class: "pill neutral" }, el("span", { class: "dot" }), "جاهز للربط");
  const iid = el("input", { value: idv.value || "", autocomplete: "off", dir: "ltr", id: "s_SALLA_CLIENT_ID" });
  const isec = el("input", { type: "password", dir: "ltr", id: "s_SALLA_CLIENT_SECRET", placeholder: sv.set ? sv.value + "  (اتركه فارغًا إن لم ترغب في تغييره)" : "", autocomplete: "new-password" });
  const iwh = el("input", { type: "password", dir: "ltr", id: "s_SALLA_WEBHOOK_SECRET", placeholder: wv.set ? wv.value + "  (اتركه فارغًا إن لم ترغب في تغييره)" : "اختياري: لطريقة Easy Mode", autocomplete: "new-password" });
  const save = el("button", { class: "btn-primary", type: "button" }, "حفظ");
  save.addEventListener("click", () => busy(save, async () => {
    const body = { SALLA_CLIENT_ID: iid.value, SALLA_CLIENT_SECRET: isec.value, SALLA_WEBHOOK_SECRET: iwh.value };
    if (!body.SALLA_CLIENT_ID.trim() && !wv.set && !body.SALLA_WEBHOOK_SECRET.trim()) { toast("أدخل Client ID", "bad"); iid.focus(); return; }
    if (body.SALLA_CLIENT_ID.trim() && !sv.set && !body.SALLA_CLIENT_SECRET.trim()) { toast("أدخل Client Secret", "bad"); isec.focus(); return; }
    try { await api("/api/settings", { method: "PUT", body: JSON.stringify(body) }); toast('تم حفظ إعدادات سلة. اضغط "ربط متجر سلة".', "good"); load(); } catch (e) { toast(e.message, "bad"); }
  }));
  const list = el("div", { class: "acc-list" });
  if (!n) list.append(el("p", { class: "muted small" }, "لا توجد متاجر مربوطة بعد. اربط متجر كل عميل مرة واحدة، ثم اختره للعميل من صفحة الحسابات والعملاء."));
  for (const x of st.stores) {
    const rm = el("button", { type: "button", class: "btn-ghost btn-sm", "aria-label": `فك ربط ${x.name}` }, icon("x", "ic sm"), "فك الربط");
    rm.addEventListener("click", async () => {
      if (!await confirmDialog({ title: `فك ربط متجر ${x.name}؟`, body: "سيتوقف جلب مبيعات هذا المتجر. الأرقام المسجلة سابقًا لن تُحذف.", ok: "فك الربط" })) return;
      try { await api("/api/salla/stores?id=" + encodeURIComponent(x.merchantId), { method: "DELETE" }); toast("تم فك الربط", "good"); load(); } catch (e) { toast(e.message, "bad"); }
    });
    list.append(el("div", { class: "acc" }, el("div", { class: "meta" }, el("b", {}, x.name || x.merchantId),
      el("span", { dir: "ltr" }, [x.domain, "#" + x.merchantId, x.currency].filter(Boolean).join(" · "))),
      el("div", { class: "tags" }, x.expired ? el("span", { class: "pill bad" }, "انتهى الربط") : el("span", { class: "pill good" }, "مربوط"), x.at ? el("span", { class: "muted small" }, timeAgo(x.at)) : null), rm));
  }
  return el("section", { class: "card pad-lg", id: "salla", style: "display:grid;gap:16px" },
    el("div", { class: "card-head", style: "margin:0" }, el("h2", {}, platChip("salla"), el("span", { class: "muted small", style: "font-weight:400" }, " · مبيعات المتجر الفعلية")), pill),
    el("p", { class: "muted small" }, "تُجلب طلبات المتجر كل 3 ساعات وتُسجَّل في \"إجمالي المتجر\" لكل يوم، لتقارن مبيعات المتجر الحقيقية بما تسجله المنصات ويُحسب ROAS المتجر. لا تُحسب الطلبات الملغاة والمسترجعة وبانتظار الدفع."),
    copyRow("Callback URL (الصقه في إعدادات تطبيق سلة)", s.redirects.salla),
    el("div", { class: "form-grid" }, el("label", { class: "field", for: iid.id }, "Client ID", iid), el("label", { class: "field", for: isec.id }, "Client Secret", isec)),
    el("div", { class: "actions" }, save,
      ready ? el("a", { href: "/api/connect/salla", class: "btn" }, icon("link", "ic sm"), "ربط متجر سلة") : null,
      ready ? (() => { const b = el("button", { type: "button", class: "btn" }, icon("send", "ic sm"), "رابط ربط لصاحب المتجر"); b.addEventListener("click", () => busy(b, async () => { try { await sallaInvite(null, b.closest("section")); } catch (e) { toast(e.message, "bad"); } })); return b; })() : null,
      ready || wv.set ? el("button", { class: "btn-danger", type: "button", onclick: () => reset({ k: "salla" }) }, "مسح الإعدادات") : null),
    el("div", { style: "display:grid;gap:8px" }, el("h3", {}, "المتاجر المربوطة"), list),
    el("details", { class: "more" }, el("summary", {}, "كيف أنشئ تطبيق سلة وأحصل على Client ID؟"), el("ol", { class: "steps" },
      el("li", {}, "ادخل إلى portal.salla.partners وسجّل حساب شريك (مجاني)، ثم My Apps ← Create App واختر Private App (تطبيق خاص)."),
      el("li", {}, "في App Scopes اختر صلاحية القراءة فقط (Read) للطلبات Orders ولبيانات المتجر Store/Settings."),
      el("li", {}, "في App Settings اختر طريقة الربط Custom Mode، والصق Callback URL الموضح أعلاه في OAuth Redirect URL."),
      el("li", {}, "انسخ Client ID وClient Secret وأدخلهما هنا."),
      el("li", {}, "المتجر ملك العميل: من الحسابات والعملاء اضغط \"رابط ربط لصاحب المتجر\" وأرسله له؛ يوافق من حسابه في سلة ويُربط المتجر بالعميل تلقائيًا. لو صلاحيتك على المتجر تسمح بتثبيت التطبيقات، تقدر تضغط \"ربط متجر سلة\" بنفسك."),
      el("li", {}, "كرر \"ربط متجر سلة\" لكل متجر عميل، ثم من الحسابات والعملاء اختر متجر كل عميل."))),
    el("details", { class: "more" }, el("summary", {}, "طريقة بديلة: Easy Mode (عبر Webhook)"),
      el("p", { class: "muted small" }, "إذا اخترت Easy Mode في تطبيق سلة، ترسل سلة توكن المتجر تلقائيًا عند تثبيت التطبيق على المتجر. الصق الرابط التالي في Webhook URL، وانسخ Webhook Secret من إعدادات التطبيق والصقه هنا."),
      copyRow("Webhook URL", s.redirects.sallaWebhook),
      el("label", { class: "field", for: iwh.id }, "Webhook Secret", iwh)));
}

async function telegramCard(s) {
  const k = s.keys.TELEGRAM_BOT_TOKEN || { set: false, value: "" };
  let st = {}; try { st = await api("/api/telegram"); } catch (_) {}
  const pill = st.bot ? el("span", { class: "pill good" }, el("span", { class: "dot" }), "@" + st.bot)
    : k.set ? el("span", { class: "pill bad" }, el("span", { class: "dot" }), "التوكن غير صالح") : el("span", { class: "pill warn" }, el("span", { class: "dot" }), "غير مُعد");
  const tok = el("input", { type: "password", dir: "ltr", id: "s_TELEGRAM_BOT_TOKEN", autocomplete: "new-password", placeholder: k.set ? k.value + "  (اتركه فارغًا إن لم ترغب في تغييره)" : "123456789:AA…" });
  const save = el("button", { class: "btn-primary", type: "button" }, "حفظ");
  save.addEventListener("click", () => busy(save, async () => {
    if (!tok.value.trim()) { toast("أدخل توكن البوت", "bad"); tok.focus(); return; }
    if (!/^\d+:[\w-]{30,}$/.test(tok.value.trim())) { toast("صيغة التوكن غير صحيحة. انسخه كما هو من BotFather.", "bad"); return; }
    try { await api("/api/settings", { method: "PUT", body: JSON.stringify({ TELEGRAM_BOT_TOKEN: tok.value.trim() }) }); const t = await api("/api/telegram"); toast(t.bot ? `تم ربط البوت @${t.bot}` : `تم الحفظ، لكن تعذّر الوصول للبوت: ${t.error || ""}`, t.bot ? "good" : "bad"); load(); } catch (e) { toast(e.message, "bad"); }
  }));
  return el("section", { class: "card pad-lg", id: "telegram", style: "display:grid;gap:16px" },
    el("div", { class: "card-head", style: "margin:0" }, el("h2", {}, el("span", { class: "plat" }, el("i", { style: "background:#2aa3df" }), "Telegram (التنبيهات)")), pill),
    el("p", { class: "muted small" }, "بوت واحد للفريق كله. بعد إعداده، يربط كل عضو تيليجرام الخاص به من قائمة حسابه (الصورة أعلى الصفحة) ← ربط تيليجرام."),
    el("label", { class: "field", for: tok.id }, "Bot Token", tok),
    el("div", { class: "actions" }, save, k.set ? el("button", { class: "btn-danger", type: "button", onclick: () => reset({ k: "telegram" }) }, "حذف البوت") : null,
      st.bot ? el("a", { class: "btn", href: `https://t.me/${st.bot}`, target: "_blank", rel: "noopener" }, "فتح البوت") : null),
    st.error && k.set ? notice("bad", "تعذّر الوصول للبوت: " + st.error) : null,
    st.bot && st.diag ? el("p", { class: "muted small" }, `طريقة الاستقبال: ${st.diag.mode === "webhook" ? "Webhook" : st.diag.mode === "polling" ? "Polling" : "جارٍ الاتصال…"}`, st.diag.lastUpdateAt ? ` · آخر رسالة من تيليجرام ${new Date(st.diag.lastUpdateAt).toLocaleString("en-GB")}` : " · لم تصل رسائل بعد") : null,
    st.diag?.lastError ? notice("warn", "آخر خطأ في الاتصال بتيليجرام: " + st.diag.lastError) : null,
    el("details", { class: "more" }, el("summary", {}, "كيف أنشئ البوت؟"), el("ol", { class: "steps" },
      el("li", {}, "افتح تيليجرام وابحث عن @BotFather ثم أرسل /newbot."),
      el("li", {}, "اختر اسمًا للبوت (مثل: audit تنبيهات)، ثم اسم مستخدم ينتهي بـ bot (مثل: myagency_audit_bot)."),
      el("li", {}, "سيرسل لك BotFather التوكن (مثل 123456789:AA…). انسخه والصقه هنا واضغط حفظ."),
      el("li", {}, "لاستقبال التنبيهات في مجموعة: أضف البوت للمجموعة، ثم استخدم \"ربط مجموعة\" من قائمة حسابك."))));
}

async function reset(p) {
  if (!await confirmDialog({ title: "مسح إعدادات الربط؟", body: p.k === "salla" ? "سيُحذف Client ID وSecret وربط كل متاجر سلة، وسيتوقف جلب مبيعات المتاجر حتى تعيد ربطها." : `سيُحذف App ID وSecret وربط ${PMAP[p.k]?.label || "Telegram"}، وسيتوقف جلب الأرقام من هذه المنصة حتى تعيد ربطها.`, ok: "مسح" })) return;
  try { await api("/api/settings?platform=" + p.k, { method: "DELETE" }); toast("تم الحذف", "good"); load(); } catch (e) { toast(e.message, "bad"); }
}
