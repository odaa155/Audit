// ربط متاجر سلة: OAuth (Custom Mode) أو Webhook (Easy Mode)، ثم جلب الطلبات يوميًا إلى أرقام المتجر
// كل متجر له ربط مستقل محفوظ في جدول connections بالمفتاح salla:<merchantId>
import crypto from 'node:crypto';

const BASE = (process.env.PUBLIC_URL || 'https://audit.mahmoudbedier.com').replace(/\/$/, '');
const ACCOUNTS = (process.env.SALLA_ACCOUNTS || 'https://accounts.salla.sa/oauth2').replace(/\/$/, '');
const API = (process.env.SALLA_API || 'https://api.salla.dev/admin/v2').replace(/\/$/, '');
// حالات لا تُحسب مبيعات: ملغي، مسترجع، قيد الاسترجاع، بانتظار الدفع
const EXCLUDED = new Set(['canceled', 'cancelled', 'restored', 'restoring', 'payment_pending', 'draft', 'deleted']);

let cfg = () => null;
export const setConfigSource = fn => { cfg = fn; };
const env = k => String(cfg(k) ?? process.env[k] ?? '').trim();
export const configured = () => !!(env('SALLA_CLIENT_ID') && env('SALLA_CLIENT_SECRET'));
export const callbackUrl = () => `${BASE}/api/oauth/salla/callback`;
export const webhookUrl = () => `${BASE}/api/salla/webhook`;
export const authUrl = state => `${ACCOUNTS}/auth?` + new URLSearchParams({
  client_id: env('SALLA_CLIENT_ID'), response_type: 'code', redirect_uri: callbackUrl(), scope: 'offline_access', state });

class SErr extends Error { constructor(code, message) { super(message); this.code = code; } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function j(url, opts = {}) {
  let r, t;
  for (let i = 0; i < 4; i++) {
    try { r = await fetch(url, { ...opts, signal: AbortSignal.timeout(60000) }); t = await r.text(); }
    catch (e) { if (i === 3) throw new SErr('tool_error', 'سلة لا تستجيب: ' + e.message); await sleep(1500 * (i + 1)); continue; }
    if ((r.status === 429 || r.status >= 500) && i < 3) { await sleep((+r.headers.get('retry-after') || 2 * (i + 1)) * 1000); continue; }
    break;
  }
  let body; try { body = JSON.parse(t); } catch { body = { raw: String(t).slice(0, 300) }; }
  return { status: r.status, body };
}
const errMsg = b => b?.error?.message || b?.error_description || (typeof b?.error === 'string' ? b.error : '') || b?.message || b?.raw || 'خطأ غير معروف';
const tokenForm = o => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(o) });

// ---------- قراءة بيانات المتجر بعد الحصول على التوكن ----------
async function storeInfo(access_token) {
  const { status, body } = await j(`${API}/store/info`, { headers: { Authorization: 'Bearer ' + access_token, Accept: 'application/json' } });
  if (status === 401) throw new SErr('needs_reauth', 'سلة رفضت التوكن');
  if (status >= 400) {
    // بعض التطبيقات لا تملك صلاحية قراءة بيانات المتجر: نكتفي ببيانات المستخدم
    const u = await j(`${ACCOUNTS}/user/info`, { headers: { Authorization: 'Bearer ' + access_token, Accept: 'application/json' } });
    const m = u.body?.data?.merchant; if (!m?.id) throw new SErr('tool_error', 'تعذّر قراءة بيانات المتجر: ' + errMsg(body));
    return { merchantId: String(m.id), name: m.name || m.username || String(m.id), domain: m.domain || '', currency: null };
  }
  const d = body.data || {};
  return { merchantId: String(d.id), name: d.name || String(d.id), domain: d.domain || '', currency: d.currency || null };
}
const tokenRecord = (b, extra = {}) => ({
  access_token: b.access_token, refresh_token: b.refresh_token,
  expires_at: b.expires_in ? Date.now() + b.expires_in * 1000 : (b.expires ? b.expires * 1000 : Date.now() + 14 * 864e5), scope: b.scope || '', ...extra });

// ---------- OAuth: تبديل الكود بتوكن ----------
export async function exchange(q) {
  const code = q.get('code'); if (!code) throw new SErr('denied', q.get('error_description') || q.get('error') || 'تم إلغاء الربط');
  const { body } = await j(`${ACCOUNTS}/token`, tokenForm({ client_id: env('SALLA_CLIENT_ID'), client_secret: env('SALLA_CLIENT_SECRET'),
    grant_type: 'authorization_code', code, redirect_uri: callbackUrl(), scope: 'offline_access' }));
  if (!body.access_token) throw new SErr('tool_error', 'سلة رفضت الربط: ' + errMsg(body));
  const info = await storeInfo(body.access_token);
  return { ...tokenRecord(body), ...info, mode: 'oauth' };
}

// ---------- Easy Mode: سلة ترسل التوكن عبر Webhook عند تثبيت التطبيق ----------
export function verifyWebhook(raw, headers) {
  const secret = env('SALLA_WEBHOOK_SECRET'); if (!secret) return false;
  const sig = String(headers['x-salla-signature'] || '');
  if (sig) {
    const h = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    return sig.length === h.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(h));
  }
  // استراتيجية Token: سلة ترسل السر نفسه في ترويسة Authorization
  const tok = String(headers.authorization || '').replace(/^Bearer\s+/i, '');
  return !!tok && tok.length === secret.length && crypto.timingSafeEqual(Buffer.from(tok), Buffer.from(secret));
}
export async function fromWebhook(evt) {
  const d = evt.data || {};
  if (!d.access_token) throw new SErr('tool_error', 'webhook without token');
  let info; try { info = await storeInfo(d.access_token); } catch { info = { merchantId: String(evt.merchant), name: String(evt.merchant), domain: '', currency: null }; }
  return { ...tokenRecord(d), ...info, merchantId: String(evt.merchant || info.merchantId), mode: 'webhook' };
}

// ---------- توكن صالح (يجدَّد تلقائيًا، والـ refresh token يُستخدم مرة واحدة) ----------
const refreshing = new Map();
export async function token(store, merchantId) {
  const key = 'salla:' + merchantId, c = store.get(key);
  if (!c) throw new SErr('server_not_connected', 'متجر سلة غير مربوط');
  if (c.expires_at && Date.now() < c.expires_at - 3600e3) return c.access_token;
  if (!c.refresh_token || !configured()) { if (c.expires_at && Date.now() > c.expires_at) throw new SErr('needs_reauth', 'انتهت صلاحية ربط سلة'); return c.access_token; }
  if (!refreshing.has(key)) refreshing.set(key, (async () => {
    const { body } = await j(`${ACCOUNTS}/token`, tokenForm({ client_id: env('SALLA_CLIENT_ID'), client_secret: env('SALLA_CLIENT_SECRET'), grant_type: 'refresh_token', refresh_token: c.refresh_token }));
    if (!body.access_token) throw new SErr('needs_reauth', 'انتهت صلاحية ربط سلة: ' + errMsg(body));
    const n = { ...c, ...tokenRecord(body), refresh_token: body.refresh_token || c.refresh_token };
    store.set(key, n); return n.access_token;
  })().finally(() => refreshing.delete(key)));
  return refreshing.get(key);
}

// ---------- الطلبات: مجمّعة يوميًا ----------
const orderDate = o => String(o.date?.date || o.created_at?.date || o.created_at || o.date || '').slice(0, 10);
const orderAmount = o => { const t = o.total ?? o.amounts?.total; return +(t && typeof t === 'object' ? t.amount : t) || 0; };
const orderStatus = o => String(o.status?.slug || o.status?.customized?.slug || '').toLowerCase();

export async function dailyOrders(store, merchantId, since, until) {
  const tok = await token(store, merchantId);
  const byDate = {}; let currency = null, seen = 0;
  for (let page = 1, pages = 1; page <= pages && page <= 400; page++) {
    const { status, body } = await j(`${API}/orders?` + new URLSearchParams({ from_date: since, to_date: until, page, per_page: 50 }),
      { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } });
    if (status === 401) throw new SErr('needs_reauth', 'سلة رفضت التوكن، أعد ربط المتجر');
    if (status === 403) throw new SErr('forbidden', 'التطبيق لا يملك صلاحية قراءة الطلبات (orders.read)');
    if (status >= 400 || body.success === false) throw new SErr('tool_error', 'سلة: ' + errMsg(body));
    const list = body.data || [];
    let older = 0;
    for (const o of list) {
      const date = orderDate(o); seen++;
      if (date < since) { older++; continue; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > until || EXCLUDED.has(orderStatus(o))) continue;
      const b = byDate[date] || (byDate[date] = { date, sales: 0, orders: 0 });
      b.sales += orderAmount(o); b.orders += 1;
      currency = currency || (o.total?.currency ?? o.amounts?.total?.currency ?? null);
    }
    const pg = body.pagination || {};
    pages = +pg.totalPages || +pg.total_pages || (list.length === 50 ? page + 1 : page);
    if (!list.length || (list.length && older === list.length)) break; // تجاوزنا بداية الفترة
  }
  return { days: Object.values(byDate), currency, seen };
}

// ---------- مزامنة عميل واحد: تكتب أرقام المتجر اليومية من سلة ----------
const r2 = x => Math.round(x * 100) / 100;
export async function syncStore({ db, connStore, clientId, client, since, until, month, by }) {
  const s = client.salla; if (!s?.merchantId) return null;
  const res = { platform: 'salla', accountId: s.merchantId, name: s.name || s.merchantId };
  try {
    const { days } = await dailyOrders(connStore, s.merchantId, since, until);
    const fx = +s.fx || 1, map = new Map(days.map(d => [d.date, d]));
    // أيام عليها صرف إعلاني بلا طلبات تُسجَّل صفرًا حتى لا يرتفع ROAS المتجر وهميًا
    const spendDays = new Set(db.prepare('SELECT data FROM docs WHERE col=? AND id LIKE ?').all('daily', clientId + '_' + month + '%')
      .map(r => JSON.parse(r.data)).filter(d => +d.spend > 0).map(d => d.date));
    let writes = 0, sales = 0, orders = 0;
    for (let d = since; d <= until; d = nextDay(d)) {
      const v = map.get(d), key = `store/${clientId}_${d}`;
      const ex = db.prepare('SELECT data FROM docs WHERE path=?').get(key); const old = ex ? JSON.parse(ex.data) : null;
      if (!v && !old && !spendDays.has(d)) continue;
      const data = { clientId, date: d, sales: r2((v?.sales || 0) * fx), orders: v?.orders || 0, source: 'salla', syncedAt: new Date().toISOString(), updatedBy: by };
      sales += data.sales; orders += data.orders;
      if (old && old.source === 'salla' && r2(+old.sales) === data.sales && +old.orders === data.orders) continue;
      db.prepare('INSERT INTO docs(path,col,id,data) VALUES(?,?,?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data').run(key, 'store', `${clientId}_${d}`, JSON.stringify(data)); writes++;
    }
    return { ...res, ok: true, spend: 0, sales, orders, writes };
  } catch (e) { return { ...res, ok: false, code: e.code || 'tool_error', message: e.message, writes: 0 }; }
}
const nextDay = iso => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

export const newState = () => crypto.randomBytes(16).toString('hex');
