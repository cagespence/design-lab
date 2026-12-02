/* Tally, approval inbox: waiting expenses on the left, the open one on the right. */
(function () {
  const T = window.Tally;
  const { esc, money } = T;
  const SUMMARY = {
    'x-4101': 'Train, Lisbon–Porto, €62.80, within policy',
    'x-4103': 'Hotel, Porto, €312, €32 over the limit',
  };
  const summary = (x) => SUMMARY[x.id] || `${x.what}, ${money(x.amount)}, ${x.flag || 'within policy'}`;

  function monday(s) {
    const waiting = T.waiting();
    const done = T.Q.filter((x) => s.done[x.id]);
    const rows = waiting.map((x) => `<li><button class="rw${x.id === s.sel ? ' sel' : ''}" data-act="sel" data-arg="${x.id}" data-id="${x.id}" aria-current="${x.id === s.sel}">`
      + `<span class="ini" aria-hidden="true">${esc(T.initials(x.who))}</span>`
      + `<span class="w">${esc(T.firstName(x.who))} · ${esc(x.what)}</span>`
      + `${x.flag ? '<span class="fl" title="Flagged">Flag</span>' : ''}<span class="amt">${money(x.amount)}</span></button></li>`).join('');
    const doneRows = done.length
      ? `<h2 class="list-sub">Done (${done.length})</h2><ul class="plain">` + done.map((x) => `<li class="rw done" data-id="${x.id}"><span class="w">${esc(T.firstName(x.who))} · ${esc(x.what)}</span><span class="st">${T.statusWord(s.done[x.id])}</span></li>`).join('') + '</ul>'
      : '';

    const x = s.sel && !s.done[s.sel] ? T.byId(s.sel) : null;
    const pane = x
      ? `<article class="detail" data-id="${x.id}"><p class="sum">${esc(summary(x))}</p>`
        + `<h2>${esc(T.person(x.who).name)} · ${esc(x.what)}</h2>`
        + `<p class="sub">${money(x.amount)} · submitted ${T.shortDate(x.submitted)}</p>`
        + (x.flag ? `<p class="flag">${esc(x.flag)}</p>` : '')
        + `<div class="receipt" aria-label="Receipt image">Receipt</div>`
        + `<div class="actions"><button class="btn primary" data-act="approve">${x.flag ? 'Approve with exception' : 'Approve'}</button>`
        + `<button class="btn" data-act="back">Send back</button></div></article>`
      : `<div class="empty"><h2>${waiting.length ? 'Pick an expense on the left.' : 'Nothing waiting on you.'}</h2></div>`;
    const toast = s.last
      ? `<div class="toast" role="status"><span>${esc(s.last.label)}</span> · <button class="btn small" data-act="undo">Undo</button></div>`
      : '';

    return T.appBar('Approvals')
      + `<main class="split"><aside class="list" aria-label="Waiting expenses">`
      + `<div class="list-head rw-head">${waiting.length} waiting · ${money(T.sum(waiting))}</div>`
      + `<ul class="plain">${rows}</ul>${doneRows}</aside>`
      + `<section class="pane" aria-label="Open expense">${pane}${toast}</section></main>`;
  }

  T.boot({ style: 'inbox', monday });
})();
