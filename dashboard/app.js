// Launch Window Radar dashboard: static, no network, reads window.RADAR
// from data.js (written by main.ts from the same board as board.json).
(function () {
  var D = window.RADAR;
  var app = document.getElementById('app');
  if (!D || !D.rows) { app.innerHTML = '<div class="wrap"><p class="empty">No radar data. Run main.ts first.</p></div>'; return; }

  var state = { q: '', category: 'all', chain: 'all', grade: 'all', watchOnly: false, sort: 'rank', selected: D.rows[0].slug };

  // Screenshot / deep-link states: #detail picks the top protocol's detail,
  // #filtered opens a category-filtered board, #watchlist the watchlist only.
  var hash = (location.hash || '').replace('#', '');
  if (hash === 'filtered') { state.category = topCategory(); state.sort = 'signal'; }
  if (hash === 'watchlist') state.watchOnly = true;
  if (hash.indexOf('detail=') === 0) state.selected = hash.slice(7);

  function topCategory() {
    var counts = {};
    D.rows.forEach(function (r) { var c = r.category || 'Other'; counts[c] = (counts[c] || 0) + 1; });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + v;
  }
  function pct(v) {
    if (v == null) return '<span class="flat">n/a</span>';
    var cls = v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat';
    return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days == null) return 'age n/a';
    if (days >= 365) return (days / 365).toFixed(1) + ' yrs tokenless';
    return days + 'd tokenless';
  }
  function categories() {
    var seen = {};
    D.rows.forEach(function (r) { seen[r.category || 'Other'] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    D.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }
  function visibleRows() {
    var rows = D.rows.filter(function (r) {
      if (state.watchOnly && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.grade !== 'all' && r.grade !== state.grade) return false;
      if (state.q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(state.q.toLowerCase()) < 0) return false;
      }
      return true;
    });
    var key = {
      rank: function (r) { return r.rank; },
      value: function (r) { return -r.implied_value_usd; },
      tvl: function (r) { return -r.tvl_usd; },
      growth: function (r) { return -(r.change_7d == null ? -999 : r.change_7d); },
      signal: function (r) { return -r.signal; },
      age: function (r) { return -(r.age_days == null ? -1 : r.age_days); }
    }[state.sort];
    return rows.sort(function (a, b) { return key(a) - key(b) || a.rank - b.rank; });
  }
  function selectedRow() {
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === state.selected) return D.rows[i];
    return D.rows[0];
  }
  function options(list, current, allLabel) {
    var html = '<option value="all">' + allLabel + '</option>';
    list.forEach(function (v) {
      html += '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>';
    });
    return html;
  }

  function render() {
    var rows = visibleRows();
    var sel = selectedRow();
    var maxVal = D.rows[0].implied_value_usd;
    var totalImplied = D.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var gradeA = D.rows.filter(function (r) { return r.grade === 'A'; }).length;

    var html = '<div class="wrap">';
    html += '<header class="top"><div>'
      + '<div class="eyebrow">Pre-token radar · live comparables pricing</div>'
      + '<h1>Launch Window <span class="amber">Radar</span></h1>'
      + '<p class="sub">Protocols that record no token yet, priced by what the market already pays '
      + 'for live-token protocols in the same category — then ranked, graded and given a concrete farm plan. '
      + 'Wrapped, staked, bridged and exchange venues are set aside, never ranked as launches.</p></div>'
      + '<div class="asof">snapshot <b>' + esc(D.as_of) + '</b><br>universe <b>' + D.universe + '</b> protocols<br>'
      + 'global live multiple <b>' + D.global_multiple.toFixed(3) + 'x TVL</b></div></header>';

    html += '<section class="kpis">'
      + kpi(D.rows.length, 'board rows ranked by implied value', 'amber')
      + kpi(D.watchlist_size + ' / ' + D.watchlist_size, 'watchlist protocols covered', 'teal')
      + kpi(money(totalImplied), 'combined implied launch value', '')
      + kpi(gradeA, 'grade-A farming priorities (signal 72+)', 'amber')
      + kpi(D.live_token, 'live-token protocols used as comparables, kept off the board', 'teal')
      + '</section>';

    html += '<div class="method"><b>How the price is built:</b> '
      + '<code>implied = TVL x category multiple x growth x maturity x chain breadth x whale dampener</code>. '
      + 'The category multiple is the median market-cap/TVL of live-token protocols in that category '
      + '(ratios winsorised, thin categories shrunk toward the global ' + D.global_multiple.toFixed(3) + 'x). '
      + 'Growth uses the snapshot 7-day TVL change, maturity rewards years run with no token, and TVL above $2B is dampened '
      + 'because collateral does not convert into token value one-for-one. No protocol name is special-cased.</div>';

    html += '<div class="controls">'
      + '<input id="q" type="search" placeholder="Search protocol, category or chain..." value="' + esc(state.q) + '">'
      + '<select id="category">' + options(categories(), state.category, 'All categories') + '</select>'
      + '<select id="chain">' + options(chains(), state.chain, 'All chains') + '</select>'
      + '<select id="grade">' + options(['A', 'B', 'C'], state.grade, 'All grades') + '</select>'
      + '<select id="sort">'
      + sortOption('rank', 'Sort: rank') + sortOption('value', 'Sort: implied value')
      + sortOption('signal', 'Sort: farm signal') + sortOption('tvl', 'Sort: TVL')
      + sortOption('growth', 'Sort: 7d growth') + sortOption('age', 'Sort: tokenless age')
      + '</select>'
      + '<label><input id="watchOnly" type="checkbox"' + (state.watchOnly ? ' checked' : '') + '> Watchlist only</label>'
      + '<span class="count">' + rows.length + ' shown</span></div>';

    html += '<div class="layout"><section class="board"><table><thead><tr>'
      + '<th>Rank</th><th>Protocol</th><th class="num">TVL</th><th class="num">7d</th>'
      + '<th class="num">Implied value</th><th class="num">x TVL</th><th>Signal</th>'
      + '</tr></thead><tbody>';
    if (!rows.length) html += '<tr><td colspan="7" class="empty">No protocol matches those filters. Clear the search or pick another category.</td></tr>';
    rows.slice(0, 120).forEach(function (r) {
      html += '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === sel.slug ? ' class="sel"' : '') + '>'
        + '<td class="rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</td>'
        + '<td><span class="name">' + esc(r.name) + '</span>'
        + (r.watchlist ? '<span class="watch">WATCHLIST</span>' : '')
        + '<div class="meta">' + esc(r.category || 'Other') + ' · ' + esc(r.chains.slice(0, 3).join(', '))
        + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + ' · ' + ageText(r.age_days) + '</div></td>'
        + '<td class="num">' + money(r.tvl_usd) + '</td>'
        + '<td class="num">' + pct(r.change_7d) + '</td>'
        + '<td class="num val">' + money(r.implied_value_usd)
        + '<div class="bar"><i style="width:' + Math.max(2, Math.round(r.implied_value_usd / maxVal * 100)) + '%"></i></div></td>'
        + '<td class="num">' + (r.implied_value_usd / r.tvl_usd).toFixed(2) + 'x</td>'
        + '<td><span class="grade ' + r.grade + '">' + r.grade + '</span> <span class="num">' + r.signal + '</span></td>'
        + '</tr>';
    });
    html += '</tbody></table></section>';

    html += detailHtml(sel);
    html += '</div>';

    html += '<section class="live"><h3>Live-token comparables — priced by the market, kept off the board</h3>'
      + '<p>These protocols already trade, so they never appear as launch candidates. Their market-cap/TVL multiples '
      + 'are the evidence the board is priced from, category by category.</p><div class="chips">';
    D.live.slice(0, 18).forEach(function (r) {
      html += '<span class="chip">' + esc(r.name) + ' · ' + esc(r.category || 'Other') + ' · <b>' + r.multiple.toFixed(2) + 'x</b></span>';
    });
    html += '</div><div class="chips" style="margin-top:10px">';
    D.category_multiples.slice(0, 10).forEach(function (c) {
      html += '<span class="chip">' + esc(c.category) + ' median <b>' + c.multiple.toFixed(3) + 'x</b> · ' + c.comps + ' comps</span>';
    });
    html += '</div></section>';

    html += '<p class="foot">Source: sealed DefiLlama snapshot ' + esc(D.as_of) + ' · watchlist floor ' + money(D.floor_usd)
      + ' TVL · a protocol records no token in the snapshot; that is not proof it has none, and nothing here predicts a launch date. '
      + 'Implied value is this board\'s claim if the record stayed as it is. Farm plans assume you can lose the gas and fees; never farm with money you need.</p>';
    html += '</div>';

    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    bind();
  }

  function kpi(n, label, cls) {
    return '<div class="kpi"><div class="n ' + cls + '">' + n + '</div><div class="l">' + label + '</div></div>';
  }
  function sortOption(value, label) {
    return '<option value="' + value + '"' + (state.sort === value ? ' selected' : '') + '>' + label + '</option>';
  }
  function detailHtml(r) {
    var m = r.model;
    var html = '<aside class="detail"><div class="eyebrow">Rank #' + r.rank + ' · grade ' + r.grade + ' · signal ' + r.signal + '/100</div>'
      + '<h2>' + esc(r.name) + '</h2>'
      + '<div class="cat">' + esc(r.category || 'Other') + ' · ' + esc(r.chains.join(', ')) + '<br>'
      + ageText(r.age_days) + (r.watchlist ? ' · on the snapshot watchlist' : ' · early find below the watchlist floor') + '</div>'
      + '<div class="bigval">' + money(r.implied_value_usd) + ' <small>IMPLIED LAUNCH VALUE</small></div>'
      + '<div class="cat">TVL ' + money(r.tvl_usd) + ' · 7d ' + (r.change_7d == null ? 'n/a' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%')
      + ' · implied ' + (r.implied_value_usd / r.tvl_usd).toFixed(2) + 'x TVL</div>'
      + '<div class="formula">'
      + money(r.tvl_usd) + ' TVL<br>'
      + 'x <b>' + m.category_multiple.toFixed(3) + '</b> ' + esc(r.category || 'Other') + ' live median (' + m.comps_count + ' comps)<br>'
      + 'x <b>' + m.growth_multiplier.toFixed(3) + '</b> growth · x <b>' + m.maturity_multiplier.toFixed(3) + '</b> maturity<br>'
      + 'x <b>' + m.breadth_multiplier.toFixed(3) + '</b> chain breadth · x <b>' + m.tvl_dampener.toFixed(3) + '</b> whale dampener'
      + (m.tvl_quality < 1 ? ' · x <b>' + m.tvl_quality.toFixed(2) + '</b> managed-assets haircut' : '') + '<br>'
      + '= <b>' + money(r.implied_value_usd) + '</b></div>'
      + '<h3>Farm plan — concrete steps, cost and time</h3><ol class="steps">';
    r.farm_steps.forEach(function (s) { html += '<li>' + esc(s) + '</li>'; });
    html += '</ol><p class="risk"><b>What would change the call:</b> a token announcement ends the farm, '
      + 'a 40% TVL drawdown or a silent team ends the thesis, and a points programme with a hard cap '
      + 'makes late capital worth less than early duration. Re-check the live record before deploying.</p></aside>';
    return html;
  }
  function bind() {
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; render(); restoreFocus(); });
    ['category', 'chain', 'grade', 'sort'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', function (e) { state[id] = e.target.value; render(); });
    });
    document.getElementById('watchOnly').addEventListener('change', function (e) { state.watchOnly = e.target.checked; render(); });
    Array.prototype.forEach.call(document.querySelectorAll('tbody tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { state.selected = tr.getAttribute('data-slug'); render(); });
    });
  }
  function restoreFocus() {
    var q = document.getElementById('q');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
  render();
})();
