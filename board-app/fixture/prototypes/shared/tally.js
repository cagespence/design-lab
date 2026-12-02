/* Shared core of the two Tally fixture prototypes: data helpers, the state of one screen,
   actions, the start hashes, the screen string, and the screens both apps show the same way.
   Each app calls Tally.boot({ style, monday }) where monday(state) returns the #s02-monday markup. */
(function () {
  const D = window.TALLY;
  const Q = D.queue.expenses;
  const STARTS = D.starts.map((s) => s.hash);
  const MAIN = '#s02-monday';

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => {
    const [i, d] = Number(v).toFixed(2).split('.');
    return '€' + i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + d;
  };
  const sum = (xs) => xs.reduce((a, x) => a + Math.round(Number(x.amount) * 100), 0) / 100;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const shortDate = (iso) => { const [, m, d] = iso.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]}`; };
  const person = (id) => D.people[id] || { name: id, role: '' };
  const firstName = (id) => {
    const n = person(id).name;
    if (id === 'emp-minh') return 'Minh';
    if (id === 'emp-lijing') return 'Li Jing';
    return n.split(' ')[0];
  };
  const initials = (id) => { const n = firstName(id); return n.slice(0, 1).toUpperCase(); };
  const byId = (id) => Q.find((x) => x.id === id);
  const caption = (hash) => (D.starts.find((s) => s.hash === hash) || {}).caption || '';

  /* ---------- state ---------- */
  let style = 'inbox';
  let render = null;
  let st = null;

  function fresh(start) {
    return { start: STARTS.includes(start) ? start : MAIN, sel: Q[0].id, done: {}, ticked: {}, last: null, chased: {}, phase: 'a', text: '' };
  }
  const waiting = () => Q.filter((x) => !st.done[x.id]);

  function act(name, arg) {
    const s = st;
    if (name === 'sel') { s.sel = arg; }
    else if (name === 'approve' || name === 'back') {
      const x = byId(s.sel); if (!x || s.done[x.id] || s.start !== MAIN) return;
      s.done[x.id] = name;
      s.last = { ids: [x.id], label: `${name === 'approve' ? 'Approved' : 'Sent back'} ${x.what}` };
      const next = waiting()[0]; s.sel = next ? next.id : null;
    } else if (name === 'tick') {
      if (s.done[arg]) return;
      s.ticked[arg] = !s.ticked[arg];
      if (!s.ticked[arg]) delete s.ticked[arg];
    } else if (name === 'bulk') {
      const ids = Q.filter((x) => s.ticked[x.id] && !s.done[x.id]).map((x) => x.id);
      if (!ids.length) return;
      ids.forEach((id) => { s.done[id] = 'approve'; delete s.ticked[id]; });
      s.last = { ids, label: `Approved ${ids.length} (${money(sum(ids.map(byId)))})` };
    } else if (name === 'undo') {
      if (!s.last) return;
      s.last.ids.forEach((id) => { delete s.done[id]; });
      s.sel = s.last.ids[0]; s.last = null;
    } else if (name === 'chase') s.chased[arg] = true;
    else if (name === 'phase') s.phase = arg;
    draw();
  }

  /* ---------- screen string ----------
     <start>[:key=value;key=value...]
       open=<id>|none                       inbox only, on #s02-monday
       done=<id>:approve|back,<id>:...      #s02-monday, queue order
       ticked=<id>,<id>                     #s02-monday, queue order, waiting rows only
       chased=<id>,<id>                     #s04-close
       phase=b|c                            #s01-capture, #s06-sent-back, #s10-first-day (omitted at a) */
  function screen() {
    const s = st; const parts = [];
    if (s.start === MAIN) {
      if (style === 'inbox') parts.push('open=' + (s.sel || 'none'));
      const done = Q.filter((x) => s.done[x.id]).map((x) => `${x.id}:${s.done[x.id]}`);
      if (done.length) parts.push('done=' + done.join(','));
      const tk = Q.filter((x) => s.ticked[x.id] && !s.done[x.id]).map((x) => x.id);
      if (tk.length) parts.push('ticked=' + tk.join(','));
    }
    const ch = Q.filter((x) => s.chased[x.id]).map((x) => x.id);
    if (ch.length) parts.push('chased=' + ch.join(','));
    if (s.phase !== 'a') parts.push('phase=' + s.phase);
    return parts.length ? `${s.start}:${parts.join(';')}` : s.start;
  }

  function applyScreen(str) {
    str = String(str || '');
    const i = str.indexOf(':');
    const start = i < 0 ? str : str.slice(0, i);
    st = fresh(start);
    const rest = i < 0 ? '' : str.slice(i + 1);
    for (const p of rest.split(';').filter(Boolean)) {
      const j = p.indexOf('='); const key = p.slice(0, j); const val = p.slice(j + 1);
      const list = val ? val.split(',') : [];
      if (key === 'open') st.sel = val === 'none' ? null : val;
      else if (key === 'done') list.forEach((x) => { const [id, how] = x.split(':'); if (byId(id)) st.done[id] = how === 'back' ? 'back' : 'approve'; });
      else if (key === 'ticked') list.forEach((id) => { if (byId(id)) st.ticked[id] = true; });
      else if (key === 'chased') list.forEach((id) => { if (byId(id)) st.chased[id] = true; });
      else if (key === 'phase') st.phase = val || 'a';
    }
    if (location.hash !== st.start) history.replaceState(null, '', st.start);
    draw();
    return screen();
  }

  /* ---------- markup shared by both apps ---------- */
  const WHO = {
    '#s01-capture': 'emp-zoe', '#s02-monday': 'mgr-dario', '#s04-close': 'fin-ana',
    '#s06-sent-back': 'emp-minh', '#s10-first-day': 'emp-oscar', '#s12-auditor': 'aud-hendrik',
  };
  function appBar(view) {
    const p = person(WHO[st.start]);
    const ro = st.start === '#s12-auditor' ? ' <span class="badge">Read only</span>' : '';
    return `<header class="appbar"><span class="brand">Tally</span><span class="view">${esc(view)}</span>`
      + `<span class="who"><span class="who-name">${esc(p.name)}</span>${ro}<span class="who-role">${esc(p.role)}</span></span></header>`;
  }
  function situation(title) {
    return `<div class="situation"><h1>${esc(title)}</h1><p class="caption">${esc(caption(st.start))}</p></div>`;
  }
  const statusWord = (how) => (how === 'back' ? 'Sent back' : 'Approved');

  function capture() {
    const s = st; let body;
    if (s.phase === 'a') {
      body = `<section class="phone">${situation('New expense')}<div class="viewfinder" aria-label="Camera viewfinder">Point at the receipt</div>`
        + `<div class="actions center"><button class="btn primary" data-act="phase" data-arg="b">Take photo</button>`
        + `<button class="btn link" data-act="phase" data-arg="b">Type it in instead</button></div></section>`;
    } else if (s.phase === 'b') {
      const x = byId('x-4104');
      body = `<section class="phone">${situation('Taxi receipt')}<dl class="fields">`
        + `<dt>Amount</dt><dd>${money(x.amount)}</dd><dt>Date</dt><dd>${shortDate(x.submitted)} 2026</dd>`
        + `<dt>Category</dt><dd>Taxi</dd><dt>Project</dt><dd>Porto showroom fit-out</dd><dt>Goes to</dt><dd>${esc(person('mgr-dario').name)}</dd></dl>`
        + `<div class="actions"><button class="btn primary wide" data-act="phase" data-arg="c">Send to Dario</button></div></section>`;
    } else {
      const mine = ['x-4104', 'x-4101', 'x-4106'].map(byId);
      body = `<section class="phone">${situation('Sent to Dario')}<ul class="list plain">`
        + mine.map((x) => `<li class="rw"><span class="w">${esc(x.what)}</span><span class="amt">${money(x.amount)}</span><span class="st">Pending</span></li>`).join('')
        + `</ul></section>`;
    }
    return appBar('My expenses') + `<main class="gen">${body}</main>`;
  }

  function close() {
    const blockers = [['x-4103', "Waiting on Ana's second approval"], ['x-4105', 'Software needs finance approval'], ['x-4109', 'Receipt missing']];
    const rows = blockers.map(([id, why]) => {
      const x = byId(id); const c = st.chased[id];
      return style === 'ledger'
        ? `<tr class="rw" data-id="${id}"><td>${shortDate(x.submitted)}</td><td>${esc(firstName(x.who))}</td><td>${esc(x.what)}</td><td class="n">${money(x.amount)}</td><td>${esc(why)}</td><td><button class="btn" data-act="chase" data-arg="${id}" ${c ? 'disabled' : ''}>${c ? 'Chased' : 'Chase'}</button></td></tr>`
        : `<li class="rw blk" data-id="${id}"><span class="w"><b>${esc(firstName(x.who))} · ${esc(x.what)}</b> · ${money(x.amount)}<br><span class="sub">${esc(why)}</span></span><button class="btn" data-act="chase" data-arg="${id}" ${c ? 'disabled' : ''}>${c ? 'Chased' : 'Chase'}</button></li>`;
    }).join('');
    const list = style === 'ledger'
      ? `<table class="ledger list"><thead><tr><th>Date</th><th>Person</th><th>What</th><th class="n">Amount</th><th>Blocking because</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
      : `<ul class="list plain">${rows}</ul>`;
    return appBar('Month close') + `<main class="gen">${situation('November close · 3 blocking')}${list}`
      + `<div class="actions"><button class="btn" disabled>Export November</button><span class="sub">Export opens when nothing blocks.</span></div></main>`;
  }

  function sentBack() {
    const x = byId('x-4103'); const s = st;
    const body = s.phase === 'a'
      ? `<div class="msg"><b>Your hotel is back with you.</b> Dario asked why it's over the limit.</div>`
        + `<h2>${esc(x.what)} · ${money(x.amount)}</h2><p class="sub">${esc(x.flag)}</p>`
        + `<label class="field"><span>Why it cost more</span><textarea data-input="text" rows="3">${esc(s.text)}</textarea></label>`
        + `<div class="actions"><button class="btn primary" data-act="phase" data-arg="b">Resubmit</button></div>`
      : `<div class="msg"><b>With Dario since today.</b></div><h2>${esc(x.what)} · ${money(x.amount)}</h2>`
        + `<p class="sub">Your reason: “${esc(s.text || 'Trade fair week, everything nearby was full.')}”</p>`;
    const table = style === 'ledger'
      ? `<table class="ledger list"><thead><tr><th>Date</th><th>What</th><th class="n">Amount</th><th>Where it is</th></tr></thead><tbody><tr class="rw" data-id="${x.id}"><td>${shortDate(x.submitted)}</td><td>${esc(x.what)}</td><td class="n">${money(x.amount)}</td><td>${s.phase === 'a' ? 'Back with you' : 'With Dario'}</td></tr></tbody></table>`
      : '';
    return appBar('My expenses') + `<main class="gen">${situation('Hotel sent back')}<section class="card">${body}</section>${table}</main>`;
  }

  function firstDay() {
    const body = st.phase === 'a'
      ? `<section class="empty"><h2>No expenses yet</h2><p class="sub">Snap a receipt and it goes to Dario for approval.</p><button class="btn primary" data-act="phase" data-arg="b">New expense</button></section>`
      : `<section class="card"><h2>New expense</h2><label class="field"><span>Amount</span><input type="text" inputmode="decimal" placeholder="€0.00"></label>`
        + `<label class="field"><span>Date</span><input type="text" placeholder="dd mm yyyy"></label><div class="actions"><button class="btn" data-act="phase" data-arg="a">Cancel</button></div></section>`;
    return appBar('My expenses') + `<main class="gen">${situation('First day, nothing yet')}${body}</main>`;
  }

  function auditor() {
    const rows = Q.map((x) => `<tr class="rw" data-id="${x.id}"><td>${shortDate(x.submitted)}</td><td>${esc(person(x.who).name)}</td><td>${esc(x.what)}</td><td class="n">${money(x.amount)}</td><td>${x.flag ? 'Approved with exception' : 'Approved'}</td><td>${esc(firstName('mgr-dario'))}</td></tr>`).join('');
    return appBar('Audit') + `<main class="gen">${situation('Approval trail · October')}`
      + `<table class="ledger list"><thead><tr><th>Date</th><th>Person</th><th>What</th><th class="n">Amount</th><th>Outcome</th><th>By</th></tr></thead><tbody>${rows}</tbody></table>`
      + `<p class="sub">Read only. Nothing here can be changed.</p></main>`;
  }

  /* ---------- boot ---------- */
  function draw() {
    const root = document.getElementById('app');
    const k = st.start;
    root.dataset.start = k;
    root.innerHTML = k === MAIN ? render(st)
      : k === '#s01-capture' ? capture()
      : k === '#s04-close' ? close()
      : k === '#s06-sent-back' ? sentBack()
      : k === '#s10-first-day' ? firstDay()
      : auditor();
  }

  function boot(opts) {
    style = opts.style; render = opts.monday;
    const root = document.getElementById('app');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled || !root.contains(b)) return;
      if (b.type === 'checkbox') return; // handled on change
      act(b.dataset.act, b.dataset.arg);
    });
    root.addEventListener('change', (e) => {
      const b = e.target.closest('input[type=checkbox][data-act]');
      if (b) act(b.dataset.act, b.dataset.arg);
    });
    root.addEventListener('input', (e) => {
      const t = e.target.closest('[data-input]');
      if (t) st[t.dataset.input] = t.value;
    });
    window.addEventListener('hashchange', () => { st = fresh(location.hash); draw(); });
    st = fresh(location.hash);
    draw();
  }

  window.gateScreen = () => screen();
  window.gateApplyScreen = (s) => applyScreen(s);
  window.Tally = { boot, esc, money, sum, shortDate, person, firstName, initials, byId, Q, D, appBar, statusWord, waiting: () => waiting() };
})();
