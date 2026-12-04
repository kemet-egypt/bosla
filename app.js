/* Bosla — AI marketing agent (client) */
const SKEY = 'bosla.v1';
const FREE_CREDITS = 500;

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const hdr = () => ({ 'Content-Type': 'application/json', 'x-bosla-code': (S && S.ws && S.ws.code) || '' });

let S = load();
let view = 'chat';
let busy = false;

function load() {
  try { const raw = localStorage.getItem(SKEY); if (raw) return JSON.parse(raw); } catch (e) {}
  return null;
}
function save() { if (S) S.updatedAt = Date.now(); try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) {} pushStore(); }
let STORE_ON = null, pushT = null;
async function storeEnabled() {
  if (STORE_ON !== null) return STORE_ON;
  try { const r = await fetch('/api/store/status'); const j = await r.json(); STORE_ON = !!j.enabled; } catch (e) { STORE_ON = false; }
  return STORE_ON;
}
function pushStore() {
  if (!S || !S.ws || !S.ws.id || !S.ws.token) return;
  clearTimeout(pushT);
  pushT = setTimeout(async () => {
    if (!(await storeEnabled())) return;
    try {
      await fetch('/api/workspace', { method: 'POST', headers: hdr(), body: JSON.stringify({ id: S.ws.id, token: S.ws.token, workspace: S }) });
    } catch (e) {}
  }, 1200);
}
async function loadStore() {
  if (!(await storeEnabled())) return null;
  if (!S || !S.ws || !S.ws.id || !S.ws.token) return null;
  try {
    const r = await fetch('/api/workspace?id=' + encodeURIComponent(S.ws.id) + '&token=' + encodeURIComponent(S.ws.token), { headers: hdr() });
    if (!r.ok) return null;
    const j = await r.json();
    return j.workspace || null;
  } catch (e) { return null; }
}
async function createStore(code) {
  if (!(await storeEnabled())) return null;
  try {
    const r = await fetch('/api/ws/new', { method: 'POST', headers: hdr(), body: JSON.stringify({ code: code }) });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}
function saveAndSync() { save(); pushStore(); }
function freshState(code) {
  return {
    ws: { code, name: '', business: '', url: '', createdAt: Date.now(), id: null, token: null },
    credits: FREE_CREDITS, spent: 0,
    profile: null,
    chat: [], tasks: [], deliverables: [], reports: [],
    onboarded: false
  };
}

/* ---------------- landing ---------------- */
function renderLanding() {
  const L = $('#landing');
  L.innerHTML = `
  <div class="top">
    <div class="logo"><span class="mark">ب</span> بوصلة</div>
    <div style="display:flex;gap:10px;align-items:center">
      <span style="color:var(--mut);font-size:13.5px">نسخة تجريبية · مجاني بكود الدعوة</span>
    </div>
  </div>
  <section class="hero">
    <h1>وكيل تسويقك الذكي.<br><span>يشتغل، ما بيسألكش تعلّم أداة جديدة.</span></h1>
    <p>بوصلة يعمل زي فريق التسويق بتاعك: يخطط لنمو نشاطك، يكتب المحتوى بأسلوبك، ويجهّز الشغل على حساباتك — وما يخرجش حاجة باسمك قبل موافقتك.</p>
    <form class="invite" id="inviteForm">
      <input id="code" placeholder="كود الدعوة" maxlength="20" autocomplete="off" aria-label="كود الدعوة">
      <button class="btn" type="submit">ادخل</button>
    </form>
    <p style="color:#5f6f88;font-size:13px;margin-top:14px">التسجيل مجاني بالكامل في النسخة التجريبية · ابدأ بـ ${FREE_CREDITS} كريت</p>
  </section>

  <h2 class="sec-title">إيه اللي بوصلة بيعمله لك</h2>
  <p class="sec-sub">ستة أشياء كانت هتدفع لواحد يعملها لك</p>
  <div class="grid3">
    <div class="feature"><div class="ico">🧭</div><h3>يخطط لنموك</h3><p>خطة أسبوع بأسبوع، وتقرير كل أسبوع بإيه اللي نجح وإيه اللي يتغير.</p></div>
    <div class="feature"><div class="ico">✍️</div><h3>يكتب بأسلوبك</h3><p>منشورات ومقالات وإعلانات وصفحات، بمعلومات نشاطك الحقيقية مش كلام عام.</p></div>
    <div class="feature"><div class="ico">📋</div><h3>يجهّز النشر</h3><p>منشور وريلز جاهزين للنشر على حساباتك، مرتبين على الأسبوع، بعد موافقتك.</p></div>
    <div class="feature"><div class="ico">🔍</div><h3>يوريك سوقك وثغراتك</h3><p>مينافسيك، وإيه اللي ناقص في ظهورك، وقائمة إصلاحات مبنية على حقائق.</p></div>
    <div class="feature"><div class="ico">💬</div><h3>يرد على العملاء</h3><p>يجيب على أسئلة المتوقع في التعليقات والرسايل بأسلوب البراند.</p></div>
    <div class="feature"><div class="ico">✅</div><h3>ما يخرجش حاجة بدون موافقة</h3><p>كل مخرج يقف في قائمة الموافقات: تقرأه، تعدّله، وتوافق أو ترفض.</p></div>
  </div>

  <h2 class="sec-title">لمين؟</h2>
  <p class="sec-sub">لأصحاب المشاريع الصغيرة اللي بيعملوا التسويق بنفسهم</p>
  <div class="grid3">
    <div class="feature"><h3>المؤسس الفردي</h3><p>مساعد تسويق ما كنتش هتوظفه.</p></div>
    <div class="feature"><h3>الفريق الصغير</h3><p>نفس الفريق، شغل أكتر.</p></div>
    <div class="feature"><h3>صاحب متجر أو براند</h3><p>محتوى كل أسبوع بدون ما تقعد تكتب.</p></div>
  </div>

  <h2 class="sec-title">أسئلة شائعة</h2>
  <div class="faq">
    <details><summary>إيه هو بوصلة بالظبط؟</summary><p>وكيل تسويق بالذكاء الاصطناعي: تقول له عايز تنمّي إيه، فيخطط ويكتب ويجهّز الشغل ويوريك النتيجة، ويسجّل كل حاجة في المكتبة.</p></details>
    <details><summary>هل ينشر أو يبعت بدون موافقتي؟</summary><p>لا. أي مخرج بيقف في "الموافقات" لحد ما توافق عليه.</p></details>
    <details><summary>إيه الفرق بينه وبين شات جي بي تي؟</summary><p>الشات بيديك أفكار ونصوص ويسيبك تنفّذ. بوصلة عنده ملف معرفة بنشاطك، ومهام بتكلفة واضحة، وقائمة موافقات، ومكتبة نتائج، وتقرير أسبوعي.</p></details>
    <details><summary>بياناتي فين؟</summary><p>في النسخة التجريبية بيانات مساحة العمل محفوظة في متصفحك على نفس الجهاز، ومفيش حساب سحابي لسه. تقدر تصدّر نسخة JSON من الإعدادات.</p></details>
    <details><summary>هل بيدفع فلوس؟</summary><p>لا. النسخة التجريبية مجانية بالكامل، والكريت رصيد مجاني للاستخدام.</p></details>
  </div>
  <div class="foot">بوصلة · وكيل تسويق بالذكاء الاصطناعي · النسخة التجريبية</div>`;

  $('#inviteForm').addEventListener('submit', async e => {
    e.preventDefault();
    const code = $('#code').value.trim().toUpperCase();
    if (code.length < 4) return toast('اكتب كود دعوة من 4 حروف على الأقل');
    try {
      const r = await fetch('/api/gate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      if (r.status === 403) return toast('الكود مش صح. اسأل عن كود دعوة شغال.');
      if (!r.ok) return toast('السيرفر مش متاح دلوقتي، جرّب تاني');
    } catch (err) { return toast('مش قادر أوصل للسيرفر'); }
    const existing = await loadStore();
    if (existing) {
      const base = freshState(code);
      S = Object.assign(base, existing, { ws: Object.assign(base.ws, existing.ws || {}, { code: existing.ws && existing.ws.code ? existing.ws.code : code }) });
      save(); render(); return;
    }
    const made = await createStore(code);
    if (!made) { toast('مش قادر أفتح مساحة عمل جديدة دلوقتي'); return; }
    S = freshState(code);
    S.ws = Object.assign(S.ws, made.workspace || {}, { code: code, id: made.id, token: made.token });
    save();
    render();
  });
}

/* ---------------- app shell ---------------- */
const NAV = [
  ['chat', '💬', 'المحادثة'],
  ['tasks', '🗂️', 'المهام'],
  ['approvals', '✅', 'الموافقات'],
  ['library', '📚', 'المكتبة'],
  ['reports', '📈', 'التقارير'],
  ['profile', '🧠', 'ملف النشاط'],
  ['settings', '⚙️', 'الإعدادات']
];

function pendingCount() { return S.deliverables.filter(d => d.status === 'pending').length; }

function renderApp() {
  const app = $('#app');
  app.innerHTML = `
  <div class="shell">
    <aside class="side" id="side">
      <div class="logo"><span class="mark">ب</span> بوصلة</div>
      <nav class="nav">
        ${NAV.map(([k, i, t]) => `<button data-v="${k}" class="${view === k ? 'on' : ''}"><span>${i}</span><span>${t}</span>${k === 'approvals' && pendingCount() ? `<span class="badge">${pendingCount()}</span>` : ''}</button>`).join('')}
      </nav>
      <div class="side-foot">
        <div style="margin-bottom:6px">${esc(S.ws.business || 'مساحة عمل جديدة')}</div>
        <div>كود: ${esc(S.ws.code)}</div>
      </div>
    </aside>
    <div class="main">
      <div class="bar">
        <button class="menubtn" id="menuBtn">☰</button>
        <h2>${NAV.find(n => n[0] === view)[2]}</h2>
        <span class="chip">رصيد الكريت <b>${S.credits}</b></span>
      </div>
      <div class="view" id="view"></div>
    </div>
  </div>`;
  app.querySelectorAll('.nav button').forEach(b => b.addEventListener('click', () => {
    view = b.dataset.v; $('#side').classList.remove('open'); renderApp();
  }));
  const mb = $('#menuBtn'); if (mb) mb.addEventListener('click', () => $('#side').classList.toggle('open'));
  ({ chat: viewChat, tasks: viewTasks, approvals: viewApprovals, library: viewLibrary, reports: viewReports, profile: viewProfile, settings: viewSettings }[view])();
}

/* ---------------- chat ---------------- */
function viewChat() {
  const v = $('#view');
  v.innerHTML = `<div class="chatwrap"><div class="msgs" id="msgs"></div>
    <div class="sugg" id="sugg"></div>
    <div class="composer"><textarea id="inp" rows="1" placeholder="اكتب طلبك… مثلاً: اعملي خطة تسويق للأسبوع"></textarea><button class="btn" id="send">ابعت</button></div>
  </div>`;
  if (!S.chat.length) {
    S.chat.push({ who: 'ai', text: welcomeText() });
    save();
  }
  paintChat();
  const inp = $('#inp');
  inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 140) + 'px'; });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(); } });
  $('#send').addEventListener('click', sendMsg);
  inp.focus();
}

function welcomeText() {
  const b = S.profile && S.profile.brand ? S.profile.brand : (S.ws.business || 'نشاطك');
  return 'أهلاً 👋 أنا بوصلة، وكيل التسويق بتاعك.\nعرفت على ' + b + '. قوللي عايز تنمّي إيه: خطة أسبوع، منشور، مقال، إعلان، أو تحليل لسوقك — وأنا أجهّز الشغل وأحطه في الموافقات.';
}

function suggFor() {
  return ['اعملي خطة تسويق للأسبوع', 'اكتب لي بوست لإنستجرام', 'حلل منافسيّ', 'إيه اللي ناقص في ظهوري على جوجل'];
}

function paintChat() {
  const m = $('#msgs'); if (!m) return;
  m.innerHTML = '';
  S.chat.forEach(item => {
    if (item.who === 'tasks') {
      (item.ids || []).forEach(id => {
        const t = S.tasks.find(x => x.id === id); if (t) m.appendChild(taskCard(t));
      });
      return;
    }
    m.appendChild(el('div', 'msg ' + (item.who === 'me' ? 'me' : item.who === 'sys' ? 'sys' : 'ai'), esc(item.text)));
  });
  if (busy) m.appendChild(el('div', 'msg ai', '<span class="typing"><i></i><i></i><i></i></span> <span style="font-size:13px;color:var(--mut)">بيفكر… الرد ممكن ياخد لحد دقيقة</span>'));
  const sg = $('#sugg');
  if (sg) {
    sg.innerHTML = '';
    if (!busy && S.chat.filter(c => c.who === 'me').length < 4) {
      suggFor().forEach(s => {
        const b = el('button', null, esc(s));
        b.addEventListener('click', () => { $('#inp').value = s; sendMsg(); });
        sg.appendChild(b);
      });
    }
  }
  m.scrollTop = m.scrollHeight;
}

function taskCard(t) {
  const c = el('div', 'taskcard');
  const done = t.status === 'delivered';
  c.innerHTML = '<h4>' + esc(t.title) + ' <span class="kind">' + kindLabel(t.kind) + '</span></h4>' +
    '<p>' + esc(t.desc) + '</p>' +
    '<div class="row"><span class="cost">' + t.cost + ' كريت</span>' +
    '<button class="btn sm" ' + (done ? 'disabled' : '') + '>' + (done ? 'اتنفذت ✓' : 'نفّذ المهمة') + '</button></div>';
  const btn = c.querySelector('button');
  if (!done) btn.addEventListener('click', () => openTask(t));
  return c;
}

function kindLabel(k) {
  return ({ post: 'منشور', article: 'مقال', email: 'إيميل', plan: 'خطة', research: 'بحث', report: 'تقرير', ad: 'إعلان' })[k] || 'مخرج';
}

async function sendMsg() {
  if (busy) return;
  const inp = $('#inp'); if (!inp) return;
  const text = inp.value.trim(); if (!text) return;
  inp.value = ''; inp.style.height = 'auto';
  S.chat.push({ who: 'me', text }); save(); busy = true; paintChat();
  const history = S.chat.filter(c => c.who === 'me' || c.who === 'ai').map(c => ({ role: c.who === 'me' ? 'user' : 'assistant', content: c.text }));
  try {
    const r = await fetch('/api/llm', {
      method: 'POST', headers: hdr(),
      body: JSON.stringify({ messages: history, profile: S.profile })
    });
    if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json();
    S.chat.push({ who: 'ai', text: j.reply || 'حصلت مشكلة، جرّب تاني.' });
    if (j.tasks && j.tasks.length) {
      const ids = j.tasks.map(t => {
        const task = { id: uid(), title: t.title, desc: t.desc, kind: t.kind, cost: t.cost, inputs: t.inputs || [], status: 'proposed', createdAt: Date.now() };
        S.tasks.push(task); return task.id;
      });
      S.chat.push({ who: 'tasks', ids });
    }
  } catch (e) {
    S.chat.push({ who: 'sys', text: 'الوكيل مش متاح دلوقتي. جرّب تاني بعد شوية.' });
  }
  busy = false; save(); paintChat();
}

/* ---------------- task execution ---------------- */
function openTask(t) {
  const box = el('div', 'modal');
  box.innerHTML = '<div class="box"><h3>' + esc(t.title) + '</h3>' +
    '<div class="meta">' + kindLabel(t.kind) + ' · ' + t.cost + ' كريت · رصيدك ' + S.credits + '</div>' +
    '<p style="color:var(--mut);font-size:14px">' + esc(t.desc) + '</p>' +
    '<form id="tf">' +
    (t.inputs || []).map(i => '<label>' + esc(i.label) + '</label>' + (i.type === 'textarea' ? '<textarea name="' + esc(i.name) + '" rows="3"></textarea>' : '<input name="' + esc(i.name) + '">')).join('') +
    ((t.inputs && t.inputs.length) ? '' : '<p style="color:var(--mut);font-size:13.5px">عندي كل المعلومات اللي محتاجها من ملف النشاط — مش محتاج منك حاجة.</p>') +
    '<div style="display:flex;gap:10px;margin-top:18px"><button class="btn" type="submit">شغّل (' + t.cost + ' كريت)</button>' +
    '<button class="btn ghost" type="button" id="cx">إلغاء</button></div></form></div>';
  $('#modal-root').appendChild(box);
  const close = () => box.remove();
  box.querySelector('#cx').addEventListener('click', close);
  box.addEventListener('click', e => { if (e.target === box) close(); });
  box.querySelector('#tf').addEventListener('submit', async e => {
    e.preventDefault();
    if (S.credits < t.cost) { close(); return toast('الرصيد مش كافي'); }
    const inputs = {};
    new FormData(e.target).forEach((v, k) => { inputs[k] = v; });
    close();
    await runTask(t, inputs);
  });
}

async function runTask(t, inputs) {
  busy = true; S.chat.push({ who: 'sys', text: 'بوصلة بيشتغل على: ' + t.title + '…' }); save(); paintChat();
  try {
    const r = await fetch('/api/task', {
      method: 'POST', headers: hdr(),
      body: JSON.stringify({ task: t, profile: S.profile, inputs })
    });
    if (!r.ok) throw new Error('fail');
    const j = await r.json();
    t.status = 'delivered';
    S.credits -= t.cost; S.spent += t.cost;
    S.deliverables.push({ id: uid(), taskId: t.id, title: j.title || t.title, kind: t.kind, content: j.content, notes: j.notes || '', status: 'pending', createdAt: Date.now() });
    S.chat.push({ who: 'ai', text: 'خلصت المهمة ✅\nالمخرج جاهز في «الموافقات» — راجعه، عدّل لو عايز، وبعدها اعتمده.' });
  } catch (e) {
    S.chat.push({ who: 'ai', text: 'المهمة وقفت قبل ما تخلص. جرّب تنفّذها تاني.' });
  }
  busy = false; save(); renderApp();
  if (view === 'chat') viewChat();
}

/* ---------------- tasks view ---------------- */
function viewTasks() {
  const v = $('#view');
  const rows = S.tasks.slice().reverse();
  v.innerHTML = rows.length ? '' : '<div class="empty">مفيش مهام لسه. اطلب من بوصلة شغل في المحادثة وهو هيقترح مهام بتكلفتها.</div>';
  rows.forEach(t => {
    const c = el('div', 'card');
    c.innerHTML = '<div style="display:flex;justify-content:space-between;gap:10px;align-items:start">' +
      '<div><h3>' + esc(t.title) + '</h3><div class="meta">' + kindLabel(t.kind) + ' · ' + t.cost + ' كريت · ' + new Date(t.createdAt).toLocaleDateString('ar-EG') + '</div></div>' +
      '<span class="tag ' + (t.status === 'delivered' ? 'ok' : 'wait') + '">' + (t.status === 'delivered' ? 'اتنفذت' : 'مقترحة') + '</span></div>' +
      '<p style="color:var(--mut);font-size:14px;margin:10px 0 0">' + esc(t.desc) + '</p>';
    if (t.status !== 'delivered') {
      const b = el('button', 'btn sm', 'نفّذ');
      b.style.marginTop = '12px';
      b.addEventListener('click', () => openTask(t));
      c.appendChild(b);
    }
    v.appendChild(c);
  });
}

/* ---------------- approvals ---------------- */
function viewApprovals() {
  const v = $('#view');
  const pend = S.deliverables.filter(d => d.status === 'pending').slice().reverse();
  if (!pend.length) { v.innerHTML = '<div class="empty">مفيش حاجة مستنية موافقتك. أي مخرج جديد هيقف هنا الأول.</div>'; return; }
  pend.forEach(d => v.appendChild(deliverableCard(d, true)));
}

function deliverableCard(d, actionable) {
  const c = el('div', 'card');
  c.innerHTML = '<div style="display:flex;justify-content:space-between;gap:10px;align-items:start">' +
    '<div><h3>' + esc(d.title) + '</h3><div class="meta">' + kindLabel(d.kind) + ' · ' + new Date(d.createdAt).toLocaleString('ar-EG') + '</div></div>' +
    '<span class="tag ' + (d.status === 'approved' ? 'ok' : d.status === 'rejected' ? 'rej' : 'wait') + '">' +
    (d.status === 'approved' ? 'معتمد' : d.status === 'rejected' ? 'مرفوض' : 'مستني موافقتك') + '</span></div>' +
    '<div class="pre" contenteditable="' + (actionable ? 'true' : 'false') + '" data-id="' + d.id + '" style="margin-top:12px">' + esc(d.content) + '</div>' +
    (d.notes ? '<p style="color:#6d7c95;font-size:13px;margin:8px 0 0">ملاحظة الوكيل: ' + esc(d.notes) + '</p>' : '');
  if (actionable) {
    const row = el('div');
    row.style.cssText = 'display:flex;gap:10px;margin-top:14px;flex-wrap:wrap';
    const ok = el('button', 'btn sm', 'اعتمد');
    const no = el('button', 'btn sm danger', 'ارفض');
    const cp = el('button', 'btn sm ghost', 'انسخ');
    ok.addEventListener('click', () => {
      d.content = c.querySelector('.pre').innerText.trim() || d.content;
      d.status = 'approved'; d.approvedAt = Date.now(); save(); renderApp();
      toast('اتعتمد ✓ راح للمكتبة');
    });
    no.addEventListener('click', () => { d.status = 'rejected'; save(); renderApp(); toast('اترفض — تقدر تطلب نسخة تانية'); });
    cp.addEventListener('click', () => { navigator.clipboard.writeText(c.querySelector('.pre').innerText); toast('اتنسخ'); });
    row.append(ok, no, cp);
    c.appendChild(row);
    const hint = el('p', null, 'النشر التلقائي على LinkedIn/فيسبوك/إنستجرام محتاج ربط حساباتك — لسه مش متوصل في النسخة دي، فالمخرج بيتسلّم هنا جاهز للنسخ.');
    hint.style.cssText = 'color:#6d7c95;font-size:12.5px;margin:10px 0 0';
    c.appendChild(hint);
  }
  return c;
}

/* ---------------- library ---------------- */
function viewLibrary() {
  const v = $('#view');
  const items = S.deliverables.filter(d => d.status === 'approved').slice().reverse();
  if (!items.length) { v.innerHTML = '<div class="empty">المكتبة فاضية. المخرجات اللي تعتمدها بتنزل هنا.</div>'; return; }
  items.forEach(d => {
    const c = deliverableCard(d, false);
    const row = el('div'); row.style.cssText = 'display:flex;gap:10px;margin-top:12px';
    const cp = el('button', 'btn sm ghost', 'انسخ');
    const dl = el('button', 'btn sm ghost', 'نزّل .txt');
    cp.addEventListener('click', () => { navigator.clipboard.writeText(d.content); toast('اتنسخ'); });
    dl.addEventListener('click', () => {
      const blob = new Blob([d.content], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = (d.title || 'bosla') + '.txt'; a.click();
      URL.revokeObjectURL(a.href);
    });
    row.append(cp, dl); c.appendChild(row);
    v.appendChild(c);
  });
}

/* ---------------- reports ---------------- */
function viewReports() {
  const v = $('#view');
  v.innerHTML = '<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap">' +
    '<div><h3 style="margin:0">تقرير الأسبوع</h3><div class="meta">إيه اللي اتعمل، إيه اللي محتاج تعديل، وخطة الأسبوع الجاي</div></div>' +
    '<button class="btn" id="genReport">اعمل تقرير دلوقتي</button></div><div id="repList"></div>';
  $('#genReport').addEventListener('click', genReport);
  const list = $('#repList');
  if (!S.reports.length) { list.appendChild(el('div', 'empty', 'مفيش تقارير لسه.')); return; }
  S.reports.slice().reverse().forEach(r => {
    const c = el('div', 'card');
    const d = r.data || {};
    c.innerHTML = '<h3>' + esc(d.headline || 'تقرير') + '</h3><div class="meta">' + new Date(r.createdAt).toLocaleString('ar-EG') + '</div>' +
      '<div style="margin-top:12px"><b>اللي اتعمل</b><ul>' + (d.worked || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
      '<b>محتاج تعديل</b><ul>' + (d.didnt || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
      '<b>الأسبوع الجاي</b><ul>' + (d.next || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
      (d.focus ? '<p style="color:var(--acc);margin:10px 0 0"><b>أهم خطوة:</b> ' + esc(d.focus) + '</p>' : '') + '</div>';
    list.appendChild(c);
  });
}

async function genReport() {
  const btn = $('#genReport'); btn.disabled = true; btn.textContent = 'بيشتغل…';
  const summary = {
    business: S.ws.business || (S.profile && S.profile.brand) || '',
    tasks: S.tasks.length,
    delivered: S.deliverables.length,
    approved: S.deliverables.filter(d => d.status === 'approved').length,
    pending: S.deliverables.filter(d => d.status === 'pending').length,
    titles: S.deliverables.slice(-6).map(d => d.title),
    profile: S.profile || null
  };
  try {
    const r = await fetch('/api/report', { method: 'POST', headers: hdr(), body: JSON.stringify(summary) });
    if (!r.ok) throw new Error('fail');
    const data = await r.json();
    S.reports.push({ id: uid(), data, createdAt: Date.now() }); save(); viewReports();
  } catch (e) {
    btn.disabled = false; btn.textContent = 'اعمل تقرير دلوقتي';
    toast('التقرير مش جاهز دلوقتي، جرّب تاني');
  }
}

/* ---------------- profile ---------------- */
function viewProfile() {
  const v = $('#view');
  const p = S.profile || {};
  v.innerHTML = '<div class="card"><h3>ملف معرفة النشاط</h3>' +
    '<div class="meta">بوصلة بيستخدم الملف ده في كل شغل بيعمله. عدّله وقت ما تحب.</div>' +
    '<div class="two" style="margin-top:16px">' +
    '<div class="field"><label>اسم البراند</label><input id="p_brand" value="' + esc(p.brand || S.ws.business || '') + '"></div>' +
    '<div class="field"><label>الموقع</label><input id="p_url" value="' + esc(S.ws.url || '') + '" placeholder="https://..."></div></div>' +
    '<div class="field"><label>إيه اللي بتبيعه</label><input id="p_what" value="' + esc(p.what || '') + '"></div>' +
    '<div class="field"><label>العميل المستهدف</label><input id="p_aud" value="' + esc(p.audience || '') + '"></div>' +
    '<div class="field"><label>أسلوب الكلام</label><input id="p_tone" value="' + esc(p.tone || '') + '"></div>' +
    '<div class="field"><label>أقوى عرض عندك</label><input id="p_offer" value="' + esc(p.offer || '') + '"></div>' +
    '<div class="field"><label>كلمات مفتاحية (فاصلة بينهم)</label><input id="p_kw" value="' + esc((p.keywords || []).join(', ')) + '"></div>' +
    '<div class="field"><label>ثغرات تسويقية</label><textarea id="p_gaps" rows="3">' + esc((p.gaps || []).join('\n')) + '</textarea></div>' +
    '<div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="saveP">حفظ</button>' +
    '<button class="btn ghost" id="rebuild">أعد بناء الملف من الموقع</button></div></div>';
  $('#saveP').addEventListener('click', () => {
    S.profile = {
      brand: $('#p_brand').value.trim(), what: $('#p_what').value.trim(), audience: $('#p_aud').value.trim(),
      tone: $('#p_tone').value.trim(), offer: $('#p_offer').value.trim(),
      keywords: $('#p_kw').value.split(',').map(s => s.trim()).filter(Boolean),
      gaps: $('#p_gaps').value.split('\n').map(s => s.trim()).filter(Boolean)
    };
    S.ws.url = $('#p_url').value.trim();
    S.ws.business = S.profile.brand || S.ws.business;
    save(); toast('اتحفظ ✓');
  });
  $('#rebuild').addEventListener('click', async () => {
    const url = $('#p_url').value.trim();
    if (!/^https?:\/\//.test(url)) return toast('اكتب رابط الموقع الأول');
    await analyzeSite(url, true);
  });
}

/* ---------------- settings ---------------- */
function viewSettings() {
  const v = $('#view');
  v.innerHTML = '<div class="card"><h3>مساحة العمل</h3>' +
    '<div class="meta">كود الدعوة ' + esc(S.ws.code) + ' · اتعملت ' + new Date(S.ws.createdAt).toLocaleDateString('ar-EG') + '</div>' +
    '<p style="color:var(--mut);font-size:14px">الرصيد ' + S.credits + ' كريت · اتصرف ' + S.spent + '</p>' +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">' +
    '<button class="btn sm ghost" id="exp">صدّر نسخة JSON</button>' +
    '<label class="btn sm ghost" style="cursor:pointer">استورد نسخة<input id="imp" type="file" accept="application/json" hidden></label>' +
    '<button class="btn sm danger" id="reset">امسح مساحة العمل</button></div></div>' +
    '<div class="card"><h3>ربط واتساب</h3>' +
    '<p style="color:var(--mut);font-size:14px;margin:6px 0 10px">' + (S.ws.phone ? ('متربط بالرقم ' + esc(S.ws.phone) + ' ✓') : 'اربط رقمك عشان تكمل نفس مساحة العمل من واتساب.') + '</p>' +
    '<button class="btn sm ghost" id="walink">' + (S.ws.phone ? 'كود ربط جديد' : 'اعمل كود ربط') + '</button>' +
    '<div id="wacode" style="margin-top:10px;font-size:15px"></div></div>' +
    '<div class="card"><h3>اللي لسه مش متوصل</h3><ul style="color:var(--mut);font-size:14px;margin:8px 0 0">' +
    '<li>ربط حسابات LinkedIn / Facebook / Instagram للنشر التلقائي بعد الموافقة.</li>' +
    '<li>إرسال الإيميل من Gmail أو Outlook.</li>' +
    '<li>حساب سحابي: البيانات حاليًا في المتصفح ده بس.</li></ul></div>';
  const wa = $('#walink');
  if (wa) wa.addEventListener('click', async () => {
    try {
      const r = await fetch('/api/link/start', { method: 'POST', headers: hdr(), body: JSON.stringify({ id: S.ws.id, token: S.ws.token }) });
      if (!r.ok) return toast('مش قادر أعمل كود ربط دلوقتي');
      const j = await r.json();
      $('#wacode').innerHTML = 'ابعت من واتساب على رقم بوصلة الرسالة دي:<br><b style="font-size:20px;letter-spacing:2px">LINK ' + esc(j.code) + '</b><br><span style="color:var(--mut);font-size:13px">الكود صالح 10 دقايق.</span>';
    } catch (e) { toast('مش قادر أعمل كود ربط دلوقتي'); }
  });
  $('#exp').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'bosla-workspace.json'; a.click(); URL.revokeObjectURL(a.href);
  });
  $('#imp').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    const fr = new FileReader();
    fr.onload = () => { try { S = JSON.parse(fr.result); save(); renderApp(); toast('اتستورد ✓'); } catch (err) { toast('الملف مش مظبوط'); } };
    fr.readAsText(f);
  });
  $('#reset').addEventListener('click', () => {
    if (!confirm('هتمسح مساحة العمل وكل المهام والمخرجات من المتصفح. متأكد؟')) return;
    localStorage.removeItem(SKEY); S = null; render();
  });
}

/* ---------------- onboarding ---------------- */
function renderOnboarding() {
  const box = el('div', 'modal');
  box.innerHTML = '<div class="box"><h3>خلينا نعرّف بوصلة على نشاطك</h3>' +
    '<div class="meta">دقيقتين، وبعدها الوكيل يبقى فاهم شغلك.</div>' +
    '<form id="of" style="margin-top:14px">' +
    '<div class="field"><label>اسم النشاط</label><input name="business" required placeholder="مثال: Aula Gifts"></div>' +
    '<div class="field"><label>رابط الموقع (لو موجود)</label><input name="url" placeholder="https://example.com"></div>' +
    '<div class="field"><label>بتبيع إيه؟ لمين؟</label><textarea name="what" rows="3" placeholder="هدايا مخصصة للطلبة والمدارس…"></textarea></div>' +
    '<div style="display:flex;gap:10px;margin-top:8px"><button class="btn" type="submit" id="obBtn">ابني ملف النشاط</button>' +
    '<button class="btn ghost" type="button" id="skip">تخطّى دلوقتي</button></div></form></div>';
  $('#modal-root').appendChild(box);
  box.querySelector('#skip').addEventListener('click', () => { S.onboarded = true; save(); box.remove(); render(); });
  box.querySelector('#of').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    S.ws.business = fd.get('business').toString().trim();
    S.ws.url = fd.get('url').toString().trim();
    const what = fd.get('what').toString().trim();
    const btn = box.querySelector('#obBtn'); btn.disabled = true; btn.textContent = 'بيقرأ ويجهّز…';
    let ok = false;
    if (/^https?:\/\//.test(S.ws.url)) ok = await analyzeSite(S.ws.url, false);
    if (!ok && what) S.profile = { brand: S.ws.business, what, audience: '', tone: '', offer: '', keywords: [], gaps: [] };
    S.onboarded = true; save(); box.remove(); render();
  });
}

async function analyzeSite(url, fromProfile) {
  toast('بيقرأ الموقع…');
  try {
    const r = await fetch('/api/site', { method: 'POST', headers: hdr(), body: JSON.stringify({ url }) });
    if (!r.ok) throw new Error('fail');
    const j = await r.json();
    S.profile = j.profile; S.ws.url = url;
    if (!S.ws.business && j.profile.brand) S.ws.business = j.profile.brand;
    save(); toast('ملف النشاط جاهز ✓');
    if (fromProfile) renderApp();
    return true;
  } catch (e) {
    toast('مش عارف يقرأ الموقع ده — تقدر تكتب بياناتك بنفسك في ملف النشاط');
    return false;
  }
}

/* ---------------- utils ---------------- */
let toastT;
function toast(msg) {
  const old = $('.toast'); if (old) old.remove();
  const t = el('div', 'toast', esc(msg)); document.body.appendChild(t);
  clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200);
}

function render() {
  if (!S) { $('#app').innerHTML = ''; $('#landing').classList.remove('hide'); renderLanding(); return; }
  $('#landing').classList.add('hide');
  renderApp();
  if (!S.onboarded) renderOnboarding();
}

(async function boot() {
  if (S && S.ws && S.ws.code) {
    const remote = await loadStore();
    if (remote && (remote.updatedAt || 0) >= (S.updatedAt || 0)) {
      const base = freshState(S.ws.code);
      S = Object.assign(base, remote, { ws: Object.assign(base.ws, remote.ws || {}, { code: S.ws.code }) });
      try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) {}
    }
  }
  render();
})();
