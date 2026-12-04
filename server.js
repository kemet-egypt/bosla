'use strict';
/* Bosla — AI marketing agent. Zero-dependency Node server. */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const GROQ_KEY = process.env.GROQ_API_KEY || '';
const SUPA_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPA_KEY = process.env.SUPABASE_KEY || '';
const WA_TOKEN = process.env.WHATSAPP_TOKEN || '';
const WA_PHONE_ID = process.env.WHATSAPP_PHONE_ID || '';
const WA_VERIFY = process.env.WHATSAPP_VERIFY_TOKEN || 'bosla-verify-2026';
const WA_APP_SECRET = process.env.WHATSAPP_APP_SECRET || '';
const crypto = require('crypto');
const STORE_ON = !!(SUPA_URL && SUPA_KEY);
const CODES = (process.env.BOSLA_CODES || 'BOSLA2026,DEMO2026,AULA2026').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const MODEL = process.env.BOSLA_MODEL || (GROQ_KEY ? 'llama-3.3-70b-versatile' : 'openai');

/* ---------- static assets (cached at boot) ---------- */
const ASSETS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8']
};
const cache = {};
function asset(p) {
  if (!cache[p]) {
    const [file, type] = ASSETS[p];
    try { cache[p] = { body: fs.readFileSync(path.join(__dirname, file)), type }; } catch (e) { cache[p] = null; }
  }
  return cache[p];
}

/* ---------- helpers ---------- */
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '', size = 0;
    req.on('data', c => { size += c.length; if (size > 1e6) { reject(new Error('too_large')); req.destroy(); } else data += c; });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error('bad_json')); } });
    req.on('error', reject);
  });
}
const buckets = new Map();
function rateLimited(ip) {
  const now = Date.now(), win = 10 * 60 * 1000, max = 45;
  const b = buckets.get(ip) || { start: now, n: 0 };
  if (now - b.start > win) { b.start = now; b.n = 0; }
  b.n++;
  buckets.set(ip, b);
  return b.n > max;
}

/* ---------- LLM ---------- */
async function callGroq(messages, jsonMode, temperature, maxTokens) {
  const body = { model: MODEL, messages, temperature, max_tokens: maxTokens };
  if (jsonMode) body.response_format = { type: 'json_object' };
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + GROQ_KEY },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('groq_' + r.status);
  const j = await r.json();
  const t = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!t) throw new Error('groq_empty');
  return t.trim();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let nextSlot = 0;
async function waitForSlot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + 46000;
  const delay = at - now;
  if (delay > 0) await sleep(Math.min(delay, 75000));
}
const replyCache = new Map();
function cacheKey(messages, jsonMode, ns) { return JSON.stringify([ns || '', jsonMode ? 1 : 0, messages.map(m => m.content)]); }

async function callFallback(messages, jsonMode, ns) {
  const key = cacheKey(messages, jsonMode, ns);
  if (replyCache.has(key)) return replyCache.get(key);
  const prompt = messages.map(m => m.content).join('\n\n').slice(0, 6000);
  const url = 'https://text.pollinations.ai/' + encodeURIComponent(prompt) + '?model=openai' + (jsonMode ? '&json=true' : '') + '&referrer=bosla-fmgg.onrender.com';
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    await waitForSlot();
    try {
      const r = await fetch(url);
      if (r.ok) {
        const t = (await r.text()).trim();
        if (t) { if (replyCache.size > 300) replyCache.clear(); replyCache.set(key, t); return t; }
        lastErr = new Error('fb_empty');
      } else {
        const body = await r.text();
        const m = body.match(/[Rr]etry after (\d+)\s*s/);
        lastErr = new Error('fb_' + r.status);
        if (m) { const wait = Math.min(Number(m[1]) + 3, 60) * 1000; await sleep(wait); }
        else await sleep(8000);
      }
    } catch (e) { lastErr = e; await sleep(5000); }
  }
  throw lastErr || new Error('fb_failed');
}
async function llm(messages, opts) {
  const o = opts || {};
  const jsonMode = !!o.json, temperature = o.temperature == null ? 0.7 : o.temperature, maxTokens = o.max_tokens || 1400;
  if (GROQ_KEY) {
    try { return await callGroq(messages, jsonMode, temperature, maxTokens); } catch (e) { /* fall through */ }
  }
  return callFallback(messages, jsonMode, o.ns);
}
function safeJson(txt) {
  if (!txt) return null;
  let s = String(txt).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) s = s.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) { return null; }
}

/* ---------- prompts ---------- */
const AGENT_SYSTEM = 'أنت "بوصلة" — وكيل تسويق ذكي لنشاط تجاري صغير. تتكلم مع صاحب النشاط بالعربي المصري البسيط (أو بالإنجليزي لو كتب بالإنجليزي)، وتشتغل زي فريق تسويق: تخطط، وتكتب، وتجهّز الشغل، وتسلّم النتيجة بعد موافقته.\n\n' +
'قواعد صارمة:\n- ما تنشرش ولا تبعت حاجة باسمه قبل موافقته. أي شغل جاهز يتحول لـ "مسودة للموافقة".\n- اطلب بس المعلومات الناقصة اللي محتاجها فعلًا لتنفيذ المهمة، مش أكتر. لو عندك معلومات من ملف المعرفة، استخدمها وما تسألش عنها.\n- كل مهمة ليها تكلفة بالكريت (10 لـ 60). المهام الكبيرة أغلى.\n- ردودك قصيرة وعملية، من غير حشو.\n- متخترعش أرقام أو مصادر.\n\n' +
'أرجع ردك بصيغة JSON فقط بالشكل ده:\n{"reply":"رد قصير للمستخدم","tasks":[{"title":"اسم المهمة","desc":"وصف سطرين","kind":"post|article|email|plan|research|report|ad","cost":25,"inputs":[{"name":"key","label":"سؤال للمستخدم","type":"text|textarea"}]}],"deliverable":null}\n' +
'- ضع tasks فقط لو فيه شغل جديد مقترح. لو المستخدم بيوافق على شغل قديم أو بيسأل سؤال، خليها [].\n- deliverable يكون null دايمًا في المحادثة العادية.';

function profilePrompt(siteText, url) {
  return 'اقرأ محتوى الموقع ده واستخرج ملف معرفة للنشاط التجاري.\nالرابط: ' + url + '\nالمحتوى:\n"""\n' + siteText + '\n"""\n' +
    'أرجع JSON فقط:\n{"brand":"اسم النشاط","what":"إيه اللي بيبيعه في سطر","audience":"العميل المستهدف","tone":"أسلوب الكلام المناسب","offer":"أقوى عرض/ميزة عنده","keywords":["كلمة","كلمة"],"channels":["قناة مقترحة"],"gaps":["ثغرة تسويقية واضحة"]}\n' +
    'لو المحتوى مش واضح، استنتج المعقول وما تخترعش تفاصيل مالية.';
}
function taskPrompt(task, profile, inputs, lang) {
  return 'اكتب المحتوى النهائي للمهمة دي، جاهز للنشر بعد موافقة صاحب النشاط.\n' +
    'ملف المعرفة: ' + JSON.stringify(profile || {}) + '\n' +
    'المهمة: ' + (task.title || '') + ' — ' + (task.desc || '') + '\n' +
    'نوع المخرج: ' + (task.kind || 'post') + '\n' +
    'إجابات المستخدم: ' + JSON.stringify(inputs || {}) + '\n' +
    'اكتب بأسلوب ملف المعرفة. ممنوع تخترع أرقام أو شهادات عملاء.\n' +
    'أرجع JSON فقط: {"title":"عنوان المخرج","content":"النص الكامل جاهز للنشر","notes":"ملاحظة قصيرة عن أي افتراض استخدمته"}';
}
function reportPrompt(ws) {
  return 'اكتب تقرير أسبوعي مختصر لصاحب نشاط تجاري عن شغل وكيل التسويق.\nبيانات الأسبوع: ' + JSON.stringify(ws) + '\n' +
    'أرجع JSON فقط:\n{"headline":"عنوان التقرير","worked":["اللي اتعمل ونجح"],"didnt":["اللي محتاج تعديل"],"next":["خطة الأسبوع الجاي"],"focus":"أهم حاجة يعملها الأسبوع الجاي"}';
}


/* ---------- workspace store (Supabase REST) ---------- */
function storeHeaders(extra) {
  return Object.assign({ apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' }, extra || {});
}
async function storeGet(wsId) {
  const r = await fetch(SUPA_URL + '/rest/v1/workspaces?id=eq.' + encodeURIComponent(wsId) + '&select=id,data,updated_at', { headers: storeHeaders() });
  if (!r.ok) throw new Error('store_get_' + r.status);
  const rows = await r.json();
  return rows && rows[0] ? rows[0] : null;
}
async function storePut(wsId, data) {
  const body = JSON.stringify([{ id: wsId, data: data, updated_at: new Date().toISOString() }]);
  const r = await fetch(SUPA_URL + '/rest/v1/workspaces?on_conflict=id', {
    method: 'POST',
    headers: storeHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: body
  });
  if (!r.ok) throw new Error('store_put_' + r.status + '_' + (await r.text()).slice(0, 120));
  return true;
}
function randHex(n) { return crypto.randomBytes(n).toString('hex'); }
function readRaw(req) {
  return new Promise((resolve, reject) => {
    let d = '', size = 0;
    req.on('data', c => { size += c.length; if (size > 1e6) { reject(new Error('too_large')); req.destroy(); } else d += c; });
    req.on('end', () => resolve(d));
    req.on('error', reject);
  });
}
async function storeFindByJson(key, val) {
  const r = await fetch(SUPA_URL + '/rest/v1/workspaces?select=id,data&data->>' + key + '=eq.' + encodeURIComponent(val), { headers: storeHeaders() });
  if (!r.ok) throw new Error('store_find_' + r.status);
  const rows = await r.json();
  return rows && rows[0] ? rows[0] : null;
}
function emptyWs(wsId) {
  return { id: wsId, credits: 500, spent: 0, profile: null, chat: [], tasks: [], deliverables: [], reports: [], onboarded: false, updatedAt: Date.now() };
}

/* ---------- WhatsApp Cloud API ---------- */
async function waSend(to, body) {
  if (!WA_TOKEN || !WA_PHONE_ID) return false;
  const r = await fetch('https://graph.facebook.com/v21.0/' + WA_PHONE_ID + '/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + WA_TOKEN },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: to, type: 'text', text: { body: body.slice(0, 4000) } })
  });
  return r.ok;
}

/* ---------- agent turn shared by web + WhatsApp ---------- */
async function agentTurn(ws, text) {
  const history = (ws.chat || []).filter(c => c.who === 'me' || c.who === 'ai').slice(-10).map(c => ({ role: c.who === 'me' ? 'user' : 'assistant', content: c.text }));
  history.push({ role: 'user', content: text });
  const sys = AGENT_SYSTEM + (ws.profile ? '\n\nملف معرفة النشاط: ' + JSON.stringify(ws.profile) : '');
  const raw = await llm([{ role: 'system', content: sys }].concat(history), { json: true, temperature: 0.8, ns: ws.id });
  const parsed = safeJson(raw);
  const reply = parsed && typeof parsed.reply === 'string' ? parsed.reply : String(raw).slice(0, 1500);
  const tasks = parsed && Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 3).map(t => ({
    id: Math.random().toString(36).slice(2, 9),
    title: String(t.title || 'مهمة').slice(0, 120),
    desc: String(t.desc || '').slice(0, 400),
    kind: String(t.kind || 'post'),
    cost: Math.max(5, Math.min(80, Number(t.cost) || 25)),
    inputs: Array.isArray(t.inputs) ? t.inputs.slice(0, 3).map(i => ({ name: String(i.name || 'x').slice(0, 40), label: String(i.label || '').slice(0, 160), type: i.type === 'textarea' ? 'textarea' : 'text' })) : [],
    status: 'proposed',
    createdAt: Date.now()
  })) : [];
  ws.chat = (ws.chat || []).concat([{ who: 'me', text: text, channel: 'whatsapp' }, { who: 'ai', text: reply, channel: 'whatsapp' }]);
  if (tasks.length) { ws.tasks = (ws.tasks || []).concat(tasks); ws.chat.push({ who: 'tasks', ids: tasks.map(t => t.id), channel: 'whatsapp' }); }
  ws.updatedAt = Date.now();
  return { reply: reply, tasks: tasks };
}

/* ---------- handlers ---------- */
function codeOk(req) {
  const c = String(req.headers['x-bosla-code'] || '').trim().toUpperCase();
  return CODES.length === 0 || CODES.indexOf(c) >= 0;
}

async function handle(req, res) {
  const url = (req.url || '/').split('?')[0];
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'x').toString().split(',')[0];

  if (req.method === 'GET' && ASSETS[url]) {
    const a = asset(url);
    if (!a) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': a.type, 'Cache-Control': 'public, max-age=300' });
    return res.end(a.body);
  }
  if (req.method === 'GET' && url === '/api/health') return json(res, 200, { ok: true, service: 'bosla', model: MODEL, groq: !!GROQ_KEY });
  if (req.method === 'GET' && url === '/api/store/status') return json(res, 200, { enabled: STORE_ON, whatsapp: !!(WA_TOKEN && WA_PHONE_ID) });
  if (req.method === 'GET' && url === '/webhook/whatsapp') {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === WA_VERIFY) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(q.get('hub.challenge') || '');
    }
    res.writeHead(403); return res.end('forbidden');
  }
  if (req.method === 'GET' && url === '/api/workspace') {
    if (!STORE_ON) return json(res, 503, { error: 'store_off' });
    const q = new URL(req.url, 'http://x').searchParams;
    const id = String(q.get('id') || '').trim();
    const tok = String(req.headers['x-bosla-token'] || q.get('token') || '').trim();
    if (!id || !tok) return json(res, 400, { error: 'bad_request' });
    const row = await storeGet(id);
    if (!row || !row.data || !row.data.token || row.data.token !== tok) return json(res, 403, { error: 'forbidden' });
    return json(res, 200, { workspace: row.data });
  }
  if (req.method === 'POST' && url === '/api/ws/new') {
    if (!STORE_ON) return json(res, 503, { error: 'store_off' });
    const b = await readBody(req);
    const code = String(b.code || '').trim().toUpperCase();
    if (code.length < 4 || (CODES.length && CODES.indexOf(code) < 0)) return json(res, 403, { error: 'bad_code' });
    const id = 'w_' + randHex(8);
    const ws = emptyWs(id);
    ws.code = code; ws.token = randHex(24);
    await storePut(id, ws);
    return json(res, 200, { id: id, token: ws.token, workspace: ws });
  }
  if (req.method === 'POST' && url === '/api/link/start') {
    if (!STORE_ON) return json(res, 503, { error: 'store_off' });
    const b = await readBody(req);
    const id = String(b.id || '').trim();
    const tok = String(req.headers['x-bosla-token'] || b.token || '').trim();
    if (!id || !tok) return json(res, 400, { error: 'bad_request' });
    const row = await storeGet(id);
    if (!row || !row.data || !row.data.token || row.data.token !== tok) return json(res, 403, { error: 'forbidden' });
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const ws = row.data; ws.linkCode = code; ws.linkExpires = Date.now() + 10 * 60 * 1000;
    await storePut(id, ws);
    return json(res, 200, { code: code, expiresInMinutes: 10 });
  }
  if (req.method === 'POST' && url === '/api/workspace') {
    if (!STORE_ON) return json(res, 503, { error: 'store_off' });
    const b = await readBody(req);
    const id = String(b.id || '').trim();
    const tok = String(req.headers['x-bosla-token'] || b.token || '').trim();
    if (!id || !b.workspace || !tok) return json(res, 400, { error: 'bad_request' });
    const row = await storeGet(id);
    if (!row || !row.data || !row.data.token || row.data.token !== tok) return json(res, 403, { error: 'forbidden' });
    const ws = b.workspace; ws.id = id; ws.token = row.data.token;
    await storePut(id, ws);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && url === '/api/gate') {
    const body = await readBody(req);
    const c = String(body.code || '').trim().toUpperCase();
    return json(res, c.length >= 4 && (CODES.length === 0 || CODES.indexOf(c) >= 0) ? 200 : 403, { ok: CODES.length === 0 || CODES.indexOf(c) >= 0 });
  }
  if (req.method === 'POST' && url === '/webhook/whatsapp') {
    const raw = await readRaw(req);
    if (!WA_APP_SECRET) return json(res, 503, { error: 'no_app_secret' });
    const sig = String(req.headers['x-hub-signature-256'] || '');
    const want = 'sha256=' + crypto.createHmac('sha256', WA_APP_SECRET).update(raw).digest('hex');
    const okSig = sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
    if (!okSig) return json(res, 401, { error: 'bad_signature' });
    let payload = {};
    try { payload = JSON.parse(raw || '{}'); } catch (e) { return json(res, 400, { error: 'bad_json' }); }
    json(res, 200, { received: true });
    try {
      const val = payload && payload.entry && payload.entry[0] && payload.entry[0].changes && payload.entry[0].changes[0] && payload.entry[0].changes[0].value;
      const msg = val && val.messages && val.messages[0];
      if (!msg || !msg.from) return;
      const from = String(msg.from);
      const text = (msg.text && msg.text.body) || '';
      const mLink = /^\s*(?:LINK|ربط)\s*(\d{6})\s*$/i.exec(text || '');
      if (mLink) {
        const found = await storeFindByJson('linkCode', mLink[1]);
        if (!found) { await waSend(from, 'الكود مش صح. خُده من إعدادات الموقع تاني.'); return; }
        const ws = found.data;
        if (!ws.linkExpires || ws.linkExpires < Date.now()) { await waSend(from, 'الكود انتهت صلاحيته. اعمل كود جديد من إعدادات الموقع.'); return; }
        ws.phone = from; delete ws.linkCode; delete ws.linkExpires; ws.updatedAt = Date.now();
        await storePut(found.id, ws);
        await waSend(from, 'تم الربط ✓ الرسايل من الرقم ده بقت على نفس مساحة العمل بتاعتك.');
        return;
      }
      if (!text) { await waSend(from, 'مستقبلش غير الرسايل النصية دلوقتي.'); return; }
      if (!STORE_ON) { await waSend(from, 'المخزن مش متظبط على السيرفر لسه.'); return; }
      const linked = await storeFindByJson('phone', from);
      const wsId = linked ? linked.id : ('wa:' + from);
      const row = linked || await storeGet(wsId);
      const ws = row ? row.data : emptyWs(wsId);
      if (!ws.token) ws.token = randHex(24);
      const out = await agentTurn(ws, text);
      await storePut(wsId, ws);
      await waSend(from, out.reply);
    } catch (e) { /* never fail the webhook */ }
    return;
  }
  if (req.method !== 'POST') return json(res, 404, { error: 'not_found' });
  if (!codeOk(req)) return json(res, 403, { error: 'bad_code' });
  if (rateLimited(ip)) return json(res, 429, { error: 'rate_limited' });

  const body = await readBody(req);

  if (url === '/api/llm') {
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    if (!msgs.length) return json(res, 400, { error: 'bad_request' });
    const sys = AGENT_SYSTEM + (body.profile ? '\n\nملف معرفة النشاط: ' + JSON.stringify(body.profile) : '');
    const txt = await llm([{ role: 'system', content: sys }].concat(msgs.slice(-12)), { json: true, temperature: 0.8 });
    const parsed = safeJson(txt);
    if (parsed && typeof parsed.reply === 'string') {
      const tasks = Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 3).map(t => ({
        title: String(t.title || 'مهمة').slice(0, 120),
        desc: String(t.desc || '').slice(0, 400),
        kind: String(t.kind || 'post'),
        cost: Math.max(5, Math.min(80, Number(t.cost) || 25)),
        inputs: Array.isArray(t.inputs) ? t.inputs.slice(0, 3).map(i => ({ name: String(i.name || 'x').slice(0, 40), label: String(i.label || '').slice(0, 160), type: i.type === 'textarea' ? 'textarea' : 'text' })) : []
      })) : [];
      return json(res, 200, { reply: parsed.reply, tasks, deliverable: null });
    }
    return json(res, 200, { reply: String(txt).slice(0, 2000), tasks: [], deliverable: null });
  }

  if (url === '/api/site') {
    const target = String(body.url || '');
    if (!/^https?:\/\//i.test(target)) return json(res, 400, { error: 'bad_url' });
    const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BoslaBot/1.0)' }, redirect: 'follow' });
    if (!r.ok) return json(res, 422, { error: 'site_unreachable' });
    const html = (await r.text()).slice(0, 400000);
    const title = ((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [0, ''])[1] || '').trim();
    const desc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i) || [0, ''])[1] || '';
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
    const txt = await llm([{ role: 'user', content: profilePrompt('العنوان: ' + title + '\nالوصف: ' + desc + '\nالنص: ' + text, target) }], { json: true, temperature: 0.4, max_tokens: 700 });
    const parsed = safeJson(txt);
    if (!parsed) return json(res, 502, { error: 'profile_failed' });
    return json(res, 200, { profile: parsed, source: { url: target, title, chars: text.length } });
  }

  if (url === '/api/task') {
    const task = body.task || {};
    if (!task.title) return json(res, 400, { error: 'bad_request' });
    const txt = await llm([
      { role: 'system', content: 'أنت كاتب محتوى تسويقي محترف. ترد بـ JSON فقط.' + (body.lang === 'en' ? ' Write in English.' : ' اكتب بالعربي.') },
      { role: 'user', content: taskPrompt(task, body.profile, body.inputs, body.lang) }
    ], { json: true, temperature: 0.8, max_tokens: 1600 });
    const parsed = safeJson(txt);
    if (!parsed || !parsed.content) return json(res, 502, { error: 'task_failed' });
    return json(res, 200, { title: parsed.title || task.title, content: parsed.content, notes: parsed.notes || '' });
  }

  if (url === '/api/report') {
    const txt = await llm([{ role: 'user', content: reportPrompt(body) }], { json: true, temperature: 0.6, max_tokens: 900 });
    const parsed = safeJson(txt);
    if (!parsed) return json(res, 502, { error: 'report_failed' });
    return json(res, 200, parsed);
  }

  return json(res, 404, { error: 'not_found' });
}

http.createServer((req, res) => {
  handle(req, res).catch(err => {
    const map = { bad_json: 400, too_large: 413, site_unreachable: 422 };
    const code = map[err && err.message] || 502;
    try { json(res, code, { error: (err && err.message) || 'server_error' }); } catch (e) { try { res.end(); } catch (e2) {} }
  });
}).listen(PORT, () => console.log('Bosla listening on ' + PORT + ' | model=' + MODEL + ' | groq=' + !!GROQ_KEY));
