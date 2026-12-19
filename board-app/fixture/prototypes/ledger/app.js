/* Tally, ledger with live totals: a table of waiting expenses, tick rows, approve them in bulk. */
(function () {
  const T = window.Tally;
  const { esc, money } = T;

  function monday(s) {
    const waiting = T.waiting();
    const ticked = waiting.filter((x) => s.ticked[x.id]);
    const rows = T.Q.map((x) => {
      const d = s.done[x.id];
      const flag = d ? T.statusWord(d) : x.flag ? x.flag.split(' (')[0] : '';
      return `<tr class="rw${d ? ' done' : ''}${s.ticked[x.id] && !d ? ' ticked' : ''}" data-id="${x.id}">`
        + `<td class="ck"><input type="checkbox" data-act="tick" data-arg="${x.id}" aria-label="Select ${esc(x.what)}"${s.ticked[x.id] && !d ? ' checked' : ''}${d ? ' disabled' : ''}></td>`
        + `<td>${T.shortDate(x.submitted)}</td><td>${esc(T.firstName(x.who))}</td><td>${esc(x.what)}</td>`
        + `<td class="n">${money(x.amount)}</td><td class="flagcell${x.flag && !d ? ' has' : ''}">${esc(flag)}</td></tr>`;
    }).join('');
    const bulk = ticked.length ? `<button class="btn primary" data-act="bulk">Approve ${ticked.length} (${money(T.sum(ticked))})</button>` : '';
    const undo = s.last ? `<span class="last">${esc(s.last.label)}</span><button class="btn small" data-act="undo">Undo</button>` : '';

    return T.appBar('Approvals')
      + `<main class="sheet"><div class="situation"><h1>Approvals · week of 16 Nov</h1><p class="caption">Monday, Dario, oldest first</p></div>`
      + `<div class="scroll"><table class="ledger list"><thead><tr><th class="ck"><span class="sr">Select</span></th><th>Date</th><th>Person</th><th>What</th><th class="n">Amount</th><th>Flag</th></tr></thead>`
      + `<tbody>${rows}</tbody></table></div>`
      + `<footer class="tot" role="status"><span class="tot-sum">${waiting.length} waiting · ${money(T.sum(waiting))}</span>${bulk}${undo}</footer></main>`;
  }

  T.boot({ style: 'ledger', monday });
})();
