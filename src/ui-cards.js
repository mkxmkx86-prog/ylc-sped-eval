// 效標小卡：依四大項分組，每項一張卡（學校端總表、委員端學校總覽共用）。
// info(item) 回傳 { st: done|partial|todo|auto|na|fail, href, sub }（na＝依班型免檢附，灰色）
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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
    // 灰色的免檢附／不適用（auto、na）不算進度分母
    const act = list.filter(x => !['auto', 'na'].includes(x.st)), nEx = list.length - act.length;
    const finished = act.filter(x => ['done', 'fail'].includes(x.st)).length;
    return `<div class="area-block">
      <div class="area-head"><h2>${a.code}、${esc(a.name)}</h2><span>${act.length ? `${finished} / ${act.length} 項` : '本大項全部免檢附'}${nEx ? `<span class="small" style="font-weight:400">（另 ${nEx} 項免檢附）</span>` : ''}</span>
        <div class="bar"><div style="width:${act.length ? finished / act.length * 100 : 100}%"></div></div></div>
      <div class="area-body">${list.map(x => `<a class="ccard ${x.st}" href="${x.href}">
        <div class="top"><span class="code">${x.it.code}</span></div>
        <div class="txt">${esc(CRIT[x.it.code].text)}</div>
        <div class="sub">${x.sub}</div></a>`).join('')}</div>
    </div>`;
  }).join('');
}
