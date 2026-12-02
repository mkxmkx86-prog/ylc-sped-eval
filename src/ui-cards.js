// 效標小卡：依四大項分組，每項一張卡（學校端總表、委員端學校總覽共用）。
// info(item) 回傳 { st: done|partial|todo|auto|fail, href, sub, pts }
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = x => Number.isInteger(x) ? String(x) : x.toFixed(1);

/** 佐證資料時間範圍（讀 rules.json 的 data_range）。找不到該學年度就回傳空字串。 */
export function dataRangeText(rules, year) {
  const r = rules.data_range?.[String(year)];
  return r ? `${r.from}～${r.to}` : '';
}

export function critGridHtml(items, info, { AREA_OF, CRIT }) {
  const groups = [];
  for (const it of items) {
    const a = AREA_OF[it.code];
    let g = groups.find(x => x.a === a);
    if (!g) groups.push(g = { a, list: [] });
    g.list.push({ it, ...info(it) });
  }
  return groups.map(({ a, list }) => {
    const finished = list.filter(x => ['done', 'fail', 'auto'].includes(x.st)).length;
    return `<div class="area-block">
      <div class="area-head"><h2>${a.code}、${esc(a.name)}</h2><span>${finished} / ${list.length} 項</span>
        <div class="bar"><div style="width:${finished / list.length * 100}%"></div></div></div>
      <div class="area-body">${list.map(x => `<a class="ccard ${x.st}" href="${x.href}">
        <div class="top"><span class="code">${x.it.code}</span>${x.pts != null ? `<span class="small muted">${fmt(x.pts)} 分</span>` : ''}</div>
        <div class="txt">${esc(CRIT[x.it.code].text)}</div>
        <div class="sub">${x.sub}</div></a>`).join('')}</div>
    </div>`;
  }).join('');
}
