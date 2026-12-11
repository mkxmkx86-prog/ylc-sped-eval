// 承辦管理端樣板：進度看板、委員分派與迴避、期限、主管機關佐證、匯出、操作紀錄。
import { loadData, loadDB, saveDB, checklistOf, activeItems, schoolProgress, selfFails, reviewProgress, resultText,
         judgment, esc, fmt, fsize, rocDate, RESULT, TRACK_LABEL, classSummary, toast, isEmail, MAX_SCHOOL_ACCOUNTS,
         AREAS, areaOfCode, areasOf, fullyAssigned, isFinal, areaDone } from '../demo/demo-db.js?v=202612110256';
import { putFile, delFile, openPreview } from '../src/file-preview.js?v=202612110256';
import { DEMO, requireRole } from '../src/mode.js?v=202612110256';

const { rules, ind, CRIT, AREA_OF } = await loadData();
const AREA_NAME = Object.fromEntries(ind.areas.map(a => [a.code, a.name]));
const $app = document.getElementById('app');
// 示範版：假資料存在瀏覽器；正式版：登入後從 Firebase 讀寫
let db, ME, save, B = null;
if (DEMO) { db = loadDB(rules); ME = '承辦（示範）'; save = saveDB; }
else {
  $app.innerHTML = '<div class="card">讀取資料中…</div>';
  const r = await requireRole('admin', $app);
  B = r.B; ME = r.user.displayName || r.who.email;
  db = await B.loadAdminDB();
  save = (d, w, what) => B.saveLive(d, w, what).catch(e => alert('存檔失敗，請重新整理後再試：' + (e.code || e.message)));
}
const TABS = [['board', '進度看板'], ['profiles', '學校班型'], ['accounts', '帳號名單'], ['assign', '委員分派與迴避'], ['final', '確認會議與定案'], ['phases', '期限設定'], ['authority', '主管機關佐證'], ['export', '匯出'], ['log', '操作紀錄']];
const AUTH_CODES = rules.criteria.filter(c => c.evidence_source === 'authority').map(c => c.code);

function chrome(tab) {
  document.getElementById('yearInfo').textContent = `${db.year} 學年度・${db.group}`;
  const ph = db.phases.find(p => p.key === db.currentPhase);
  document.getElementById('phaseNow').textContent = `目前階段：${ph.name}`;
  document.getElementById('tabs').innerHTML = TABS.map(([k, l]) => `<a href="#${k}" class="${tab === k ? 'active' : ''}">${l}</a>`).join('');
}
const reviewerName = id => db.reviewers[id]?.name || '—';

// ---------- 進度看板（卡片式） ----------
let boardFilter = '';
const STAGE = {
  fill:   { label: '填報中（未送出）', tag: '<span class="tag partial">填報中</span>' },
  sub:    { label: '已送出・待分派', tag: '<span class="tag todo">待分派委員</span>' },
  review: { label: '委員審閱中', tag: '<span class="tag partial">審閱中</span>' },
  pass:   { label: '已判定・通過（試算）', tag: '<span class="tag done">通過（試算）</span>' },
  fail:   { label: '已判定・未通過（試算）', tag: '<span class="tag fail">未通過（試算）</span>' },
  final:  { label: '已定案', tag: '' },
};
function stageOf(x) {
  if (isFinal(db, x.sid)) return 'final';
  if (!x.sub.submitted) return 'fill';
  if (!x.a) return 'sub';
  if (!x.rp.complete) return 'review';
  return x.rp.pass ? 'pass' : 'fail';
}
// 正式版第一次使用：資料庫是空的，提供「匯入示範學校」做測試
function renderEmpty() {
  $app.innerHTML = `<div class="card" style="max-width:720px"><h1>資料庫還是空的</h1>
    <p class="muted">正式名單（附件1 的 44 校）之後會從這裡匯入。測試階段可以先匯入 10 所<strong>測試用示範學校</strong>與 4 位示範委員，看看各畫面運作。</p>
    <div class="btn-row"><button class="btn primary big" id="seed">匯入示範學校（測試資料）</button></div></div>`;
  document.getElementById('seed').onclick = async () => {
    const { generateDB } = await import('../demo/demo-db.js?v=202612110256');
    const g = generateDB(rules);
    await seedDemo();
    toast('已匯入'); route();
  };
}
async function seedDemo() {
  const { generateDB } = await import('../demo/demo-db.js?v=202612110256');
  const g = generateDB(rules);
  for (const k of ['schools', 'submissions', 'reviewers', 'assignments']) Object.assign(db[k], g[k]);   // 合併，不刪現有資料
  Object.assign(db.conflicts, g.conflicts);
  db.panel = { ...g.panel, ...db.panel };
  await save(db, ME, '匯入示範學校（測試資料）');
}
const seedCard = () => DEMO || Object.keys(db.schools).some(s => /^S\d\d$/.test(s)) ? '' : `<div class="card" style="margin-top:24px">
  <h3>🧪 測試工具</h3><p class="muted">正式名單（附件1）之後會從這裡匯入。測試階段可以先加入 10 所<strong>測試用示範學校</strong>與 4 位示範委員（不會刪掉現有資料）。</p>
  <button class="btn" id="seed2">匯入示範學校（測試資料）</button></div>`;
function renderBoard() {
  const ids = Object.keys(db.schools);
  if (!DEMO && !ids.length) return renderEmpty();
  const stat = ids.map(sid => {
    const x = { sid, sp: schoolProgress(rules, db, sid), rp: reviewProgress(rules, db, sid), sub: db.submissions[sid], a: fullyAssigned(db, sid) };
    x.stage = stageOf(x); return x;
  });
  const count = k => stat.filter(x => x.stage === k).length;
  const nSub = stat.filter(x => x.sub.submitted).length, nAsg = stat.filter(x => x.a).length;
  const nArea = stat.filter(x => x.a).reduce((n, x) => n + AREAS.filter(k => areaDone(db, x.sid, k)).length, 0), nAreaAll = nAsg * AREAS.length;
  const nFin = stat.filter(x => isFinal(db, x.sid)).length;
  const nOk = stat.filter(x => x.rp.complete && x.rp.pass).length, nNo = stat.filter(x => x.rp.complete && !x.rp.pass).length;
  const shown = stat.filter(x => !boardFilter || x.stage === boardFilter);
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  $app.innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="label">受評學校</div><div class="value">${ids.length} 校</div></div>
      <div class="kpi ${nSub === ids.length ? 'ok' : 'warn'}"><div class="label">學校已送出</div><div class="value">${nSub} / ${ids.length}</div><div class="bar"><div style="width:${pct(nSub, ids.length)}%"></div></div></div>
      <div class="kpi ${nAsg === ids.length ? 'ok' : 'warn'}"><div class="label">已分派委員</div><div class="value">${nAsg} / ${ids.length}</div><div class="bar"><div style="width:${pct(nAsg, ids.length)}%"></div></div></div>
      <div class="kpi ${nAreaAll && nArea === nAreaAll ? 'ok' : 'warn'}"><div class="label">委員已完成（校×大項）</div><div class="value">${nArea} / ${nAreaAll}</div><div class="bar"><div style="width:${pct(nArea, nAreaAll)}%"></div></div></div>
      <div class="kpi ${nFin === ids.length ? 'ok' : 'gray'}"><div class="label">已定案</div><div class="value">${nFin} / ${ids.length}</div></div>
      <div class="kpi ${nNo ? 'bad' : 'ok'}"><div class="label">通過／未通過</div><div class="value">${nOk} ／ <span style="color:${nNo ? 'var(--bad)' : 'inherit'}">${nNo}</span></div><div class="small muted">只算已判定完的學校（含試算）｜全部效標符合（或不適用）才通過</div></div>
    </div>
    <p class="hint" style="margin:0 0 8px">點下面的按鈕，只看某一種狀態的學校：</p>
    <div class="pills">
      <button class="pill ${!boardFilter ? 'on' : ''}" data-bf="">全部 <b>${ids.length}</b></button>
      ${Object.entries(STAGE).map(([k, v]) => `<button class="pill ${boardFilter === k ? 'on' : ''}" data-bf="${k}">${v.label} <b>${count(k)}</b></button>`).join('')}
    </div>
    <div class="cards">
      ${shown.map(schoolCard).join('') || '<div class="card muted">沒有符合的學校。</div>'}
    </div>
    <h2 style="margin:28px 0 12px">委員審閱進度</h2>
    <div class="cards">${Object.values(db.reviewers).map(reviewerCard).join('')}</div>${seedCard()}`;
  document.getElementById('seed2')?.addEventListener('click', async () => { await seedDemo(); toast('已匯入'); renderBoard(); });
  $app.querySelectorAll('[data-bf]').forEach(b => b.onclick = () => { boardFilter = b.dataset.bf; renderBoard(); });
  $app.querySelectorAll('[data-unlock]').forEach(b => b.onclick = () => {
    const sid = b.dataset.unlock;
    if (!confirm(`確定要解鎖「${db.schools[sid].name}」嗎？解鎖後學校可以再修改，修改完要重新送出。`)) return;
    db.submissions[sid].submitted = false; save(db, ME, `解鎖 ${db.schools[sid].name} 的填報`); toast('已解鎖'); renderBoard();
  });
}
function schoolCard({ sid, sp, rp, sub, a, stage }) {
  const s = db.schools[sid], asg = db.assignments[sid]?.areas || {};
  const tag = stage === 'final' ? (rp.pass ? '<span class="tag done">定案・通過</span>' : '<span class="tag fail">定案・未通過</span>') : STAGE[stage].tag;
  return `<div class="scard s-${stage}">
    <div class="head"><div class="name">${esc(s.name)}<div class="meta">${s.district}｜${classSummary(s.profile)}</div></div>${tag}</div>
    <div class="prog"><div class="row"><span>① 學校填報</span><span>${sp.done} / ${sp.total} 項</span></div>
      <div class="bar"><div style="width:${sp.total ? sp.done / sp.total * 100 : 0}%"></div></div>
      <div class="meta">${sub.submitted ? `✅ 已送出 ${rocDate(sub.submittedAt)}` : '⏳ 尚未送出'}｜自評表${sub.formFile ? '已上傳' : '未上傳'}</div></div>
    <div class="prog"><div class="row"><span>② 委員審閱</span><span>${a ? `${rp.judged} / ${rp.total} 項` : '—'}</span></div>
      <div class="bar blue"><div style="width:${a && rp.total ? rp.judged / rp.total * 100 : 0}%"></div></div>
      <div class="meta">${AREAS.map(k => `${k}.${asg[k] ? esc(reviewerName(asg[k])) : '<span class="err">未分派</span>'}${areaDone(db, sid, k) ? ' ✓' : ''}`).join('｜')}</div></div>
    <div class="scores">
      <div><div class="label">學校自評不符合</div><div class="v">${selfFails(rules, db, sid)} 項</div></div>
      <div><div class="label">委員判定不符合</div><div class="v" style="color:${rp.allFails ? 'var(--bad)' : a && rp.complete ? 'var(--ok)' : 'inherit'}">${a && rp.judged ? rp.allFails + ' 項' : '—'}</div>${a && rp.judged && !rp.complete ? '<div class="label">（審閱中）</div>' : ''}</div>
    </div>
    <div class="foot">
      ${!a ? '<a class="btn" href="#assign">去分派委員</a>' : ''}
      ${sub.submitted ? `<button class="btn" data-unlock="${sid}">解鎖填報</button>` : ''}
      ${a ? `<a class="btn ${rp.complete && stage !== 'final' ? 'primary' : ''}" href="#final/${sid}">${stage === 'final' ? '看定案內容' : '會議調整與定案'}</a>` : ''}
      ${a ? `<a class="btn" href="#export" data-rep="${sid}">看報告初稿</a>` : ''}
    </div>
  </div>`;
}
function reviewerCard(r) {
  const ids = Object.keys(db.schools);
  const mine = ids.flatMap(sid => areasOf(db, sid, r.id).map(a => ({ sid, a })));
  const done = mine.filter(x => areaDone(db, x.sid, x.a)).length;
  const areas = [...new Set(mine.map(x => x.a))].sort();
  const avoid = db.conflicts[r.id] || [];
  return `<div class="scard ${mine.length && done === mine.length ? 's-pass' : mine.length ? 's-review' : ''}">
    <div class="head"><div class="name">${esc(r.name)}<div class="meta">${esc(r.title)}</div></div>
      ${areas.length ? `<span class="tag todo">負責第 ${areas.join('、')} 大項</span>` : ''}</div>
    <div class="prog"><div class="row"><span>已完成</span><span>${mine.length ? `${done} / ${mine.length} 校` : '未分派'}</span></div>
      <div class="bar"><div style="width:${mine.length ? done / mine.length * 100 : 0}%"></div></div></div>
    <div><div class="meta">負責的學校</div><div class="chips">${mine.map(x => `<span class="chip ${areaDone(db, x.sid, x.a) ? 'ok' : ''}">${areaDone(db, x.sid, x.a) ? '✓ ' : ''}${esc(db.schools[x.sid].name)}${areas.length > 1 ? `（${x.a}）` : ''}</span>`).join('') || '<span class="meta">—</span>'}</div></div>
    ${avoid.length ? `<div class="meta">迴避：${avoid.map(s => esc(db.schools[s]?.name || s)).join('、')}</div>` : ''}
  </div>`;
}

// ---------- 學校班型（2026-12-10：由承辦在後台設定，學校端只能看） ----------
let profSid = null;
const PF = [['lv', 'elementary', '國小'], ['lv', 'junior', '國中'], ['lv', 'senior', '高中'], ['lv', 'vocational', '服務群科']];
const PN = [['d', 'self_contained', '集中式'], ['d', 'resource', '資源班'], ['d', 'itinerant', '巡迴'],
            ['g', 'resource', '資源班'], ['g', 'itinerant', '巡迴'], ['n', 'disabled_students', '身障生'], ['n', 'twice_exceptional', '雙重特殊生']];
const ST_LABEL = { required: '應評', auto_exempt: '免檢附', optional: '免檢附', excluded: '免檢附' };
function renderProfiles() {
  const ids = Object.keys(db.schools);
  profSid = ids.includes(profSid) ? profSid : ids[0];
  const locked = sid => db.submissions[sid]?.submitted || isFinal(db, sid);
  const NUM = 'width:64px;height:44px;font-size:1rem;border:2px solid #c3ccd6;border-radius:8px;text-align:center';
  const val = (p, g, k) => g === 'lv' ? !!p.levels?.[k] : g === 'd' ? p.disability?.[k] || 0 : g === 'g' ? p.gifted?.[k] || 0 : p[k] || 0;
  $app.innerHTML = `
    <div class="card"><h1>學校班型</h1>
      <p class="muted">請依教育處<strong>核定的班級</strong>設定各校學制與班型（縣立高中請勾「高中」；有高中服務群科才勾「服務群科」，3-5 才要評）。系統依班型自動決定每校「要評」哪些效標，其餘效標在學校端一律顯示為灰色的
      <strong>「免檢附／不適用」</strong>，學校不能改，避免填錯。同時設身障班＋資優班的學校，雙軌題會自動分成身障、資優兩欄。</p>
      <p class="hint">「身障生」請填受評學年度全校身心障礙學生人數（含接受他校巡迴輔導的學生）。未設特教班的學校填 0 時，IEP 相關題目會自動免檢附。</p>
      <p class="hint">學校已送出或已定案時不能改（要改請先到進度看板解鎖）。改完自動儲存，學校端重新整理就會看到。</p></div>
    <div class="card" style="padding:0;overflow:auto">
      <table class="sum"><thead>
        <tr><th rowspan="2" style="width:150px">學校</th><th colspan="${PF.length}">學制</th><th colspan="3">身心障礙類（班數）</th><th colspan="2">資賦優異類（班數）</th><th colspan="2">學生人數</th><th rowspan="2" style="width:200px">系統判定</th></tr>
        <tr>${PF.map(x => `<th>${x[2]}</th>`).join('')}${PN.map(x => `<th>${x[2]}</th>`).join('')}</tr></thead><tbody>
      ${ids.map(sid => {
        const p = db.schools[sid].profile, cl = checklistOf(rules, db, sid), L = locked(sid) ? 'disabled' : '';
        return `<tr style="${sid === profSid ? 'background:#eef4ff' : ''}">
          <td><strong>${esc(db.schools[sid].name)}</strong><div class="small muted">${esc(db.schools[sid].district)}${locked(sid) ? '｜<strong>已送出，鎖定</strong>' : ''}</div></td>
          ${PF.map(([g, k]) => `<td style="text-align:center"><input type="checkbox" style="width:24px;height:24px" data-pf="${sid}|${g}|${k}" ${val(p, g, k) ? 'checked' : ''} ${L}></td>`).join('')}
          ${PN.map(([g, k]) => `<td><input type="number" min="0" style="${NUM}" data-pf="${sid}|${g}|${k}" value="${val(p, g, k)}" ${L}></td>`).join('')}
          <td><strong>${esc(cl.profileLabel)}</strong><div class="small">應評 <strong>${cl.counts.required}</strong> 項｜免檢附 ${cl.counts.exempt} 項</div>
            <button class="btn" style="margin-top:4px" data-pview="${sid}">${sid === profSid ? '▼ 清單在下方' : '看清單'}</button></td></tr>`;
      }).join('')}</tbody></table>
    </div>
    <div id="pdetail"></div>
    <details class="card"><summary style="cursor:pointer;min-height:44px;font-size:1.1rem"><strong>📖 規則對照表：三種班型各要評哪些效標</strong>（點開）</summary>${ruleMatrix()}</details>`;
  renderProfileDetail();
  $app.querySelectorAll('[data-pview]').forEach(b => b.onclick = () => { profSid = b.dataset.pview; renderProfiles(); document.getElementById('pdetail').scrollIntoView(); });
  $app.querySelectorAll('[data-pf]').forEach(el => el.onchange = () => {
    const [sid, g, k] = el.dataset.pf.split('|'), p = db.schools[sid].profile;
    const n = Math.max(0, parseInt(el.value, 10) || 0);
    if (g === 'lv') {
      (p.levels ??= {})[k] = el.checked;
      if (k === 'vocational' && el.checked) p.levels.senior = true;    // 服務群科一定是高中部
      if (k === 'senior' && !el.checked) p.levels.vocational = false;
      if (!p.levels.elementary && !p.levels.junior && !p.levels.senior) { p.levels[k] = true; return alert('每校至少要有一個學制（國小、國中或高中）。'); }
    }
    if (g === 'd') (p.disability ??= {})[k] = n;
    if (g === 'g') (p.gifted ??= {})[k] = n;
    if (g === 'n') p[k] = n;
    const cl = checklistOf(rules, db, sid);
    profSid = sid;
    save(db, ME, `${db.schools[sid].name} 班型改為：${classSummary(p)}（應評 ${cl.counts.required} 項）`); toast('已儲存'); renderProfiles();
  });
}
function renderProfileDetail() {
  const sid = profSid, s = db.schools[sid], cl = checklistOf(rules, db, sid);
  let html = '', lastA;
  for (const it of cl.items) {
    const a = AREA_OF[it.code];
    if (a !== lastA) { html += `${lastA ? '</div>' : ''}<h3 style="margin:14px 0 6px">${a.code}、${esc(a.name)}</h3><div class="plist">`; lastA = a; }
    const on = it.status === 'required';
    const tr = on && it.tracks.length > 1 ? `　<span class="small">（${it.tracks.map(t => t.status === 'required' ? TRACK_LABEL[t.track].slice(0, 4) + '要填' : TRACK_LABEL[t.track].slice(0, 4) + '免檢附').join('、')}）</span>` : '';
    html += `<div class="prow ${on ? 'on' : 'off'}"><span class="code">${it.code}</span><span class="st">${ST_LABEL[it.status]}</span>
      <span class="tx">${esc(CRIT[it.code].text)}${tr}${on ? '' : `<div class="small">${esc(it.reason || '')}</div>`}</span></div>`;
  }
  document.getElementById('pdetail').innerHTML = `<div class="card"><h2>${esc(s.name)}：學校端會看到的清單</h2>
    <p class="muted">${esc(classSummary(s.profile))}｜系統判定：<strong>${esc(cl.profileLabel)}</strong>｜應評 <strong>${cl.counts.required}</strong> 項，
    免檢附／不適用 ${cl.counts.exempt} 項（灰色，學校不用填）</p>${html}</div></div>`;
}
function ruleMatrix() {
  const P = Object.keys(rules.profiles);
  const cond = c => [
    ...(c.auto_exempt || []).map(a => `免檢附：${a.reason}`),
    ...(c.type === 'dual' ? ['同時設身障＋資優者分兩欄填'] : []),
    ...Object.entries(c.track_exempt_reason || {}).map(([t, r]) => `${t === 'disability' ? '身障欄' : '資優欄'}免檢附：${r}`),
    ...(c.exclude_reason ? [c.exclude_reason] : []),
    ...(c.manual_exempt_hint ? [`學校可勾免檢附：${c.manual_exempt_hint}`] : []),
  ].join('<br>');
  return `<p class="hint">●＝要評　—＝免檢附／不適用。「條件」欄是同班型內，還會依學制、有無個案再判斷的規則（取自 data/rules.json）。</p>
    <div style="overflow:auto"><table class="sum"><thead><tr><th style="width:70px">效標</th><th>效標內容</th>${P.map(k => `<th style="width:90px">${esc(rules.profiles[k])}</th>`).join('')}<th style="width:28%">條件</th></tr></thead><tbody>
    ${rules.criteria.map(c => `<tr><td><strong>${c.code}</strong></td><td class="small">${esc(CRIT[c.code].text)}</td>
      ${P.map(k => `<td style="text-align:center;font-size:1.2rem">${c.applies_to.includes(k) ? '●' : '<span class="muted">—</span>'}</td>`).join('')}
      <td class="small">${cond(c)}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- 帳號名單（白名單） ----------
function renderAccounts() {
  const acc = db.accounts, ids = Object.keys(db.schools);
  const nOf = sid => (acc.schools[sid] || []).filter(Boolean).length;
  const row = (key, val, label) => `<label class="field" style="gap:8px"><span style="width:70px;flex:none">${label}</span>
    <input type="email" data-acc="${key}" value="${esc(val || '')}" placeholder="（空白）" style="flex:1;min-width:0;height:48px;border:2px solid #c3ccd6;border-radius:8px;padding:0 10px;font-size:1rem"></label>`;
  $app.innerHTML = `
    <div class="card"><h1>帳號名單</h1>
      <p class="muted">登入方式：<strong>Google 帳號＋白名單</strong>。只有列在這裡的 email 能登入，系統依名單決定身分與學校；本系統不經手任何密碼。
      個人 Gmail 也可以，<strong>每校最多 ${MAX_SCHOOL_ACCOUNTS} 個帳號</strong>。人員異動時直接把 email 改掉即可，改完自動儲存。${DEMO ? '（以下都是測試用 email）' : ''}</p>
      <div class="btn-row"><button class="btn" id="imp">⬆ 匯入說明會表單名單（CSV）</button><span class="hint">${DEMO ? '示範版不會真的匯入；正式版讀 Google 表單回覆。' : '匯入功能下一階段接上，目前請直接在下面填 email。'}</span></div>
    </div>
    <h2>受評學校</h2>
    <div class="cards">${ids.map(sid => `<div class="scard ${nOf(sid) ? 's-pass' : 's-fail'}">
      <div class="head"><div class="name">${esc(db.schools[sid].name)}<div class="meta">${db.schools[sid].district}</div></div>
        <span class="tag ${nOf(sid) ? 'done' : 'fail'}">${nOf(sid)} / ${MAX_SCHOOL_ACCOUNTS} 個</span></div>
      ${Array.from({ length: MAX_SCHOOL_ACCOUNTS }, (_, k) => row(`s|${sid}|${k}`, acc.schools[sid]?.[k], `帳號 ${k + 1}`)).join('')}
    </div>`).join('')}</div>
    <h2 style="margin-top:24px">評鑑委員與承辦</h2>
    <div class="cards">
      ${Object.values(db.reviewers).map(r => `<div class="scard s-sub"><div class="head"><div class="name">${esc(r.name)}<div class="meta">${esc(r.title)}</div></div></div>${row(`r|${r.id}`, acc.reviewers[r.id], 'email')}</div>`).join('')}
      <div class="scard s-sub"><div class="head"><div class="name">承辦學校<div class="meta">可進承辦管理</div></div></div>${row('a|0', acc.admins[0], 'email')}</div>
    </div>`;
  $app.querySelectorAll('[data-acc]').forEach(el => el.onchange = () => {
    const v = el.value.trim(), [kind, id, k] = el.dataset.acc.split('|');
    if (v && !isEmail(v)) { alert('email 格式看起來不對，請再檢查一次。'); el.focus(); return; }
    const all = [...Object.values(acc.schools).flat(), ...Object.values(acc.reviewers), ...acc.admins].filter(Boolean);
    const cur = kind === 's' ? acc.schools[id]?.[+k] : kind === 'r' ? acc.reviewers[id] : acc.admins[0];
    if (v && v !== cur && all.includes(v)) { alert('這個 email 已經在名單裡了。'); el.value = cur || ''; return; }
    let who;
    if (kind === 's') { (acc.schools[id] ??= [])[+k] = v; who = db.schools[id].name; }
    if (kind === 'r') { acc.reviewers[id] = v; who = db.reviewers[id].name; }
    if (kind === 'a') { acc.admins[0] = v; who = '承辦'; }
    save(db, ME, `更新 ${who} 的登入帳號`); toast('已儲存'); renderAccounts();
  });
  document.getElementById('imp').onclick = () => toast('匯入功能下一階段接上；目前請直接在下面填 email');
  if (!DEMO) { const a = $app.querySelector('[data-acc="a|0"]'); if (a) { a.disabled = true; a.title = '承辦帳號由系統設定，這裡不能改'; } }
}

// ---------- 委員分派與迴避（每位委員負責一大項，2026-12-03） ----------
function setArea(sid, a, rid) {
  db.assignments[sid] ??= { areas: {} };
  const m = db.assignments[sid].areas ??= {};
  if (rid) m[a] = rid; else delete m[a];
  if (!Object.keys(m).length) delete db.assignments[sid];
}
function renderAssign() {
  const ids = Object.keys(db.schools), revs = Object.values(db.reviewers);
  const avoid = (rid, sid) => db.conflicts[rid]?.includes(sid);
  db.panel ??= {};
  const opts = (sel, sid) => `<option value="">（未指定）</option>` + revs.map(r => {
    const no = sid && avoid(r.id, sid);
    return `<option value="${r.id}" ${sel === r.id ? 'selected' : ''} ${no ? 'disabled' : ''}>${esc(r.name)}${no ? '（迴避）' : ''}</option>`; }).join('');
  const SEL = 'height:48px;font-size:1rem;min-width:140px;border:2px solid #c3ccd6;border-radius:8px';
  $app.innerHTML = `
    <div class="card"><h1>委員分派與迴避</h1>
      <p class="muted">本組固定 4 位委員，<strong>每人負責一個評鑑大項</strong>，審閱全組每一校的這一大項；同校其他大項可以看、不能改。
      遇到要迴避的學校，在 ③ 把那一校的那一大項換給其他委員（例如備援委員）。委員判定完後開「評鑑結果確認會議」，再到「確認會議與定案」定案。</p></div>
    <div class="card">
      <h2>① 本組委員分工</h2>
      <p class="hint">先指定每一大項由哪位委員負責，再按「套用到全組學校」。</p>
      ${AREAS.map(a => `<div style="display:flex;align-items:center;gap:12px;margin:8px 0;flex-wrap:wrap"><span style="min-width:280px"><strong>第 ${a} 大項</strong>　${esc(AREA_NAME[a])}</span>
        <select data-panel="${a}" style="${SEL}">${opts(db.panel[a])}</select></div>`).join('')}
      <div class="btn-row" style="margin-top:12px"><button class="btn primary big" id="apply">套用到全組學校</button>
        <span class="hint">已定案的學校、要迴避的委員會自動略過。</span></div>
    </div>
    <div class="card" style="padding:0;overflow:auto">
      <div style="padding:16px 20px 0"><h2>② 迴避設定</h2><p class="hint">勾選＝這位委員要迴避這所學校（例如曾在該校服務、親屬任職）。設為迴避後，他不能被分派到這所學校的任何大項（評鑑計畫拾參：利益迴避）。</p></div>
      <table class="sum"><thead><tr><th style="width:160px">委員</th><th>要迴避的學校</th></tr></thead><tbody>
      ${revs.map(r => `<tr><td><strong>${esc(r.name)}</strong><div class="small muted">${esc(r.title)}</div></td><td>
        ${ids.map(sid => `<label class="chk"><input type="checkbox" data-avoid="${r.id}|${sid}" ${avoid(r.id, sid) ? 'checked' : ''}>${esc(db.schools[sid].name)}</label>`).join('')}
      </td></tr>`).join('')}</tbody></table>
    </div>
    <div class="card" style="padding:0;overflow:auto">
      <div style="padding:16px 20px 0"><h2>③ 各校分派</h2><p class="hint">黃底＝和本組分工不同（例如迴避後換人）。已定案的學校不能改。</p></div>
      <table class="sum"><thead><tr><th style="width:170px">學校</th>${AREAS.map(a => `<th>第 ${a} 大項<div class="small muted" style="font-weight:400">${esc(AREA_NAME[a])}</div></th>`).join('')}</tr></thead><tbody>
      ${ids.map(sid => { const m = db.assignments[sid]?.areas || {}, fin = isFinal(db, sid); return `<tr>
        <td><strong>${esc(db.schools[sid].name)}</strong><div class="small muted">${esc(db.schools[sid].district)}${fin ? '｜<strong>已定案</strong>' : ''}</div></td>
        ${AREAS.map(a => `<td style="${m[a] && db.panel[a] && m[a] !== db.panel[a] ? 'background:#fff4d6' : ''}">
          <select data-asg="${sid}|${a}" style="${SEL}" ${fin ? 'disabled' : ''}>${opts(m[a], sid)}</select></td>`).join('')}
      </tr>`; }).join('')}</tbody></table>
    </div>`;
  $app.querySelectorAll('[data-panel]').forEach(el => el.onchange = () => {
    const a = el.dataset.panel;
    if (el.value) db.panel[a] = el.value; else delete db.panel[a];
    save(db, ME, `本組第 ${a} 大項委員設為 ${el.value ? reviewerName(el.value) : '（未指定）'}`); toast('已儲存，記得按「套用到全組學校」');
  });
  document.getElementById('apply').onclick = () => {
    if (!AREAS.some(a => db.panel[a])) return alert('請先在 ① 指定至少一個大項的委員。');
    if (!confirm('要把 ① 的分工套用到全組學校嗎？\n各校原本的分派會被換掉（迴避的委員、已定案的學校會略過）。')) return;
    const skip = [];
    for (const sid of ids) {
      if (isFinal(db, sid)) { skip.push(`${db.schools[sid].name}（已定案）`); continue; }
      for (const a of AREAS) {
        const rid = db.panel[a];
        if (!rid) continue;
        if (avoid(rid, sid)) { skip.push(`${db.schools[sid].name} 第 ${a} 大項（${reviewerName(rid)} 迴避，請另外指定）`); continue; }
        setArea(sid, a, rid);
      }
    }
    save(db, ME, '套用本組委員分工到全組學校');
    renderAssign();
    if (skip.length) alert('已套用。以下略過，請在 ③ 個別處理：\n\n' + skip.join('\n')); else toast('已套用到全組學校');
  };
  $app.querySelectorAll('[data-avoid]').forEach(el => el.onchange = () => {
    const [rid, sid] = el.dataset.avoid.split('|');
    db.conflicts[rid] ??= [];
    if (el.checked) {
      const hit = areasOf(db, sid, rid);
      if (hit.length) {
        if (!confirm(`${reviewerName(rid)} 目前負責 ${db.schools[sid].name} 的第 ${hit.join('、')} 大項。設為迴避會把他移除，之後請在 ③ 改派其他委員。確定嗎？`)) { el.checked = false; return; }
        hit.forEach(a => setArea(sid, a, ''));
      }
      db.conflicts[rid].push(sid);
    } else db.conflicts[rid] = db.conflicts[rid].filter(x => x !== sid);
    save(db, ME, `${reviewerName(rid)} 對 ${db.schools[sid].name} ${el.checked ? '設為迴避' : '取消迴避'}`); renderAssign();
  });
  $app.querySelectorAll('[data-asg]').forEach(el => el.onchange = () => {
    const [sid, a] = el.dataset.asg.split('|');
    setArea(sid, a, el.value);
    save(db, ME, `${db.schools[sid].name} 第 ${a} 大項委員設為 ${el.value ? reviewerName(el.value) : '（未指定）'}`); toast('已儲存'); renderAssign();
  });
}

// ---------- 確認會議與定案 ----------
function renderFinal(arg) {
  const ids = Object.keys(db.schools).filter(s => fullyAssigned(db, s));
  if (!ids.length) { $app.innerHTML = '<div class="card"><h1>確認會議與定案</h1><p class="muted">還沒有四大項都分派好委員的學校。請先到「委員分派與迴避」分派。</p></div>'; return; }
  const sid = ids.includes(arg) ? arg : ids[0];
  const s = db.schools[sid], cl = checklistOf(rules, db, sid), rp = reviewProgress(rules, db, sid);
  const fin = isFinal(db, sid), f = db.final[sid] || {}, asg = db.assignments[sid].areas;
  const items = activeItems(cl);
  const areaText = a => db.areaReview[sid]?.[a]?.text || '';
  $app.innerHTML = `
    <div class="card"><h1>確認會議與定案</h1>
      <p class="muted">委員各自判定完後，開「評鑑結果確認會議」。會議如有調整，直接在下面改判定與意見，再按<strong>「定案」</strong>。
      定案後委員不能再改，結果用於報告初稿；需要更正時可以「取消定案」。</p>
      <div class="btn-row"><label>學校：<select id="fs" style="height:48px;font-size:1rem;min-width:220px">${ids.map(x => `<option value="${x}" ${x === sid ? 'selected' : ''}>${isFinal(db, x) ? '✅ ' : ''}${esc(db.schools[x].name)}</option>`).join('')}</select></label>
        ${db.submissions[sid]?.formFile ? '<button class="btn" id="formpv">👁 看學校自評表（核章版）</button>' : '<span class="hint">⚠ 這所學校還沒上傳核章的自評表</span>'}</div>
    </div>
    <div class="stats">
      <div class="stat"><div class="label">已判定</div><div class="value">${rp.judged} / ${rp.total}</div><div class="small muted">本校適用的效標</div></div>
      <div class="stat"><div class="label">判定不符合</div><div class="value" style="color:${rp.fails ? 'var(--bad)' : 'inherit'}">${rp.fails} 項</div><div class="small muted">有任何一項不符合即未通過</div></div>
      <div class="stat"><div class="label">結果</div><div class="value" style="color:${rp.complete ? (rp.pass ? 'var(--ok)' : 'var(--bad)') : 'inherit'}">${resultText(rp, fin)}</div><div class="small muted">${fin ? `已定案 ${rocDate(f.at)}` : '尚未定案'}</div></div>
    </div>
    ${AREAS.map(a => {
      const list = items.filter(i => areaOfCode(i.code) === a);
      return `<div class="card" style="padding:0;overflow:auto">
        <div style="padding:16px 20px 0"><h2>第 ${a} 大項　${esc(AREA_NAME[a])}</h2>
          <p class="small muted">負責委員：<strong>${esc(reviewerName(asg[a]))}</strong>｜${areaDone(db, sid, a) ? '✓ 委員已標記完成' : '委員尚未標記完成'}</p>
          ${areaText(a) ? `<div style="background:#f1f5f9;border-radius:10px;padding:10px 14px;margin-bottom:8px">委員本大項意見：${esc(areaText(a)).replace(/\n/g, '<br>')}</div>` : ''}</div>
        <table class="sum"><thead><tr><th style="width:90px">效標</th><th>效標內容</th><th style="width:170px">判定</th><th style="width:34%">具體意見</th></tr></thead><tbody>
        ${list.flatMap(it => it.tracks.filter(t => t.status !== 'auto_exempt').map(t => {
          const j = judgment(db, sid, it.code, t.track) || {};
          return `<tr style="${j.result === 'fail' ? 'background:#fdecec' : ''}"><td><strong>${it.code}</strong>${it.tracks.length > 1 ? `<div class="small">${TRACK_LABEL[t.track]}</div>` : ''}${j.meeting ? '<div class="small muted">會議調整</div>' : ''}</td>
            <td class="small">${esc(CRIT[it.code].text)}</td>
            <td><select data-jr="${it.code}|${t.track}" ${fin ? 'disabled' : ''} style="height:44px;font-size:1rem;width:100%"><option value="">（未判定）</option>${['pass', 'fail', 'na'].map(v => `<option value="${v}" ${j.result === v ? 'selected' : ''}>${RESULT[v]}</option>`).join('')}</select></td>
            <td><textarea data-jc="${it.code}|${t.track}" ${fin ? 'disabled' : ''} style="width:100%;min-height:44px;font-size:1rem">${esc(j.comment || '')}</textarea></td></tr>`;
        })).join('') || '<tr><td colspan="4" class="muted">這一大項全部自動免檢附。</td></tr>'}
        </tbody></table></div>`;
    }).join('')}
    <div class="card"><h2>綜合意見（寫進報告）</h2>
      <p class="hint">可依會議結論整合四位委員的大項意見。</p>
      <textarea id="finText" ${fin ? 'disabled' : ''} style="width:100%;min-height:160px;font-size:1rem">${esc(f.text || '')}</textarea>
      <div class="btn-row" style="margin-top:12px">
        ${fin ? '' : '<button class="btn" id="pull">把四大項委員意見帶入</button>'}
        ${fin ? '<button class="btn danger big" id="unfin">取消定案</button>'
              : `<button class="btn primary big" id="fin" ${rp.complete ? '' : 'disabled'}>定案</button>${rp.complete ? '' : '<span class="hint">所有效標都判定後才能定案。</span>'}`}
      </div></div>`;
  document.getElementById('fs').onchange = e => { location.hash = '#final/' + e.target.value; };
  document.getElementById('formpv')?.addEventListener('click', () => openPreview({ ...db.submissions[sid].formFile, desc: `${s.name}｜學校上傳的自評表（請確認有承辦人、主任、校長核章）` }));
  const touch = (code, track) => { db.judgments[sid] ??= {}; db.judgments[sid][code] ??= {}; return db.judgments[sid][code][track] ??= { result: null, comment: '' }; };
  $app.querySelectorAll('[data-jr]').forEach(el => el.onchange = () => {
    const [code, track] = el.dataset.jr.split('|'), j = touch(code, track);
    j.result = el.value || null; j.meeting = true;
    save(db, ME, `${s.name} ${code} 會議調整為「${el.value ? RESULT[el.value] : '未判定'}」`); renderFinal(sid);
  });
  $app.querySelectorAll('[data-jc]').forEach(el => el.onchange = () => {
    const [code, track] = el.dataset.jc.split('|'), j = touch(code, track);
    j.comment = el.value; j.meeting = true;
    save(db, ME, `${s.name} ${code} 會議修改意見`); toast('已儲存');
  });
  const saveText = () => { db.final[sid] = { ...(db.final[sid] || {}), text: document.getElementById('finText').value }; };
  document.getElementById('finText').onchange = () => { saveText(); save(db, ME, `${s.name} 修改綜合意見`); toast('已儲存'); };
  document.getElementById('pull')?.addEventListener('click', () => {
    const t = AREAS.filter(a => areaText(a)).map(a => `【${AREA_NAME[a]}】${areaText(a)}`).join('\n');
    if (!t) return alert('四位委員都還沒寫大項意見。');
    const box = document.getElementById('finText');
    box.value = box.value ? box.value + '\n' + t : t; saveText(); save(db, ME, `${s.name} 帶入委員大項意見`);
  });
  document.getElementById('fin')?.addEventListener('click', () => {
    if (!confirm(`確定要將「${s.name}」定案嗎？\n結果：${rp.pass ? '通過' : `未通過（不符合 ${rp.fails} 項，需改善後追蹤評鑑）`}\n定案後委員不能再修改。`)) return;
    saveText(); db.final[sid] = { ...db.final[sid], done: true, at: new Date().toISOString(), by: ME };
    save(db, ME, `${s.name} 定案（${rp.pass ? '通過' : `未通過，不符合 ${rp.fails} 項`}）`); toast('已定案'); renderFinal(sid);
  });
  document.getElementById('unfin')?.addEventListener('click', () => {
    if (!confirm(`確定要取消「${s.name}」的定案嗎？取消後委員可以再修改。`)) return;
    db.final[sid] = { ...db.final[sid], done: false }; save(db, ME, `${s.name} 取消定案`); renderFinal(sid);
  });
}

// ---------- 期限設定 ----------
function renderPhases() {
  $app.innerHTML = `
    <div class="card"><h1>期限設定</h1>
      <p class="muted">設定各階段的開始與結束日期，並選擇「目前階段」。學校填報期結束後，系統會自動鎖定學校填報；審閱期結束後，委員不能再修改判定（承辦可個別解鎖）。</p></div>
    <div class="card">
      ${db.phases.map((p, k) => `<div class="phase-row ${p.key === db.currentPhase ? 'now' : ''}">
        <label class="chk" title="設為目前階段"><input type="radio" name="cur" value="${p.key}" ${p.key === db.currentPhase ? 'checked' : ''}></label>
        <div><strong>${k + 1}. ${p.name}</strong>${p.key === db.currentPhase ? '<span class="tag done" style="margin-left:8px">目前階段</span>' : ''}</div>
        <input type="date" data-k="${k}" data-f="start" value="${p.start}"><span>～</span><input type="date" data-k="${k}" data-f="end" value="${p.end}">
      </div>`).join('')}
      <p class="hint" style="margin-top:12px">左邊圓圈＝目前階段。日期會自動儲存。</p>
    </div>`;
  $app.querySelectorAll('input[type=date]').forEach(el => el.onchange = () => {
    const p = db.phases[+el.dataset.k];
    p[el.dataset.f] = el.value;
    if (p.end < p.start) toast('⚠ 結束日早於開始日，請再確認');
    save(db, ME, `「${p.name}」${el.dataset.f === 'start' ? '開始' : '結束'}日改為 ${rocDate(el.value)}`); toast('已儲存');
  });
  $app.querySelectorAll('input[name=cur]').forEach(el => el.onchange = () => {
    db.currentPhase = el.value; save(db, ME, `目前階段切換為「${db.phases.find(p => p.key === el.value).name}」`); chrome('phases'); renderPhases();
  });
}

// ---------- 主管機關佐證 ----------
function renderAuthority() {
  const ids = Object.keys(db.schools);
  $app.innerHTML = `
    <div class="card"><h1>主管機關提供的佐證</h1>
      <p class="muted">以下效標的佐證由教育處提供，學校不用自己上傳：${AUTH_CODES.map(c => `<strong>${c}</strong>`).join('、')}。
      請在這裡替各校上傳。「—」表示該校依班型或學制不適用。</p>
      ${AUTH_CODES.map(c => `<div class="small"><strong>${c}</strong>　${esc(CRIT[c].text)}</div>`).join('')}
    </div>
    <div class="card" style="padding:0;overflow:auto">
      <table class="sum"><thead><tr><th style="width:170px">學校</th>${AUTH_CODES.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>
      ${ids.map(sid => {
        const cl = checklistOf(rules, db, sid);
        return `<tr><td><strong>${esc(db.schools[sid].name)}</strong></td>${AUTH_CODES.map(c => {
          const it = cl.items.find(i => i.code === c);
          if (!it || it.status !== 'required') return `<td class="muted">—<div class="small">${it?.reason ? esc(it.reason) : '不適用'}</div></td>`;
          const files = db.authorityEvidence[sid]?.[c] || [];
          return `<td>${files.map((f, k) => `<div class="afile"><span class="small">📄 ${esc(f.name)}</span>
            <button class="btn" data-prev="${sid}|${c}|${k}">👁 預覽</button><button class="btn danger" data-del="${sid}|${c}|${k}">刪除</button></div>`).join('')}
            <label class="btn" style="min-height:44px;padding:0 12px;margin-top:4px">${files.length ? '＋再加檔' : '上傳 PDF'}<input type="file" accept=".pdf,application/pdf" hidden data-up="${sid}|${c}"></label></td>`;
        }).join('')}</tr>`;
      }).join('')}</tbody></table>
    </div>`;
  $app.querySelectorAll('[data-up]').forEach(el => el.onchange = async () => {
    if (!DEMO) { el.value = ''; return alert('正式版的主管機關佐證上傳，下一階段才會接上雲端硬碟。'); }
    const [sid, c] = el.dataset.up.split('|'), f = el.files[0];
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) return alert('只收 PDF 檔。');
    if (f.size > 20 * 1048576) return alert(`這個檔案 ${(f.size / 1048576).toFixed(1)} MB，超過 20 MB 上限。`);
    const id = await putFile(f);
    if (!id) return alert('檔案沒有存進去，請檢查瀏覽器空間後再傳一次。');
    db.authorityEvidence[sid] ??= {}; (db.authorityEvidence[sid][c] ??= []).push({ id, name: f.name, size: f.size });
    save(db, ME, `上傳 ${db.schools[sid].name} ${c} 主管機關佐證`); toast('已上傳'); renderAuthority();
  });
  $app.querySelectorAll('[data-prev]').forEach(el => el.onclick = () => {
    const [sid, c, k] = el.dataset.prev.split('|');
    openPreview({ ...db.authorityEvidence[sid][c][+k], desc: `${db.schools[sid].name}｜${c} 主管機關提供` });
  });
  $app.querySelectorAll('[data-del]').forEach(el => el.onclick = e => {
    e.preventDefault();
    const [sid, c, k] = el.dataset.del.split('|');
    if (!confirm('確定刪除這個檔案？')) return;
    delFile(db.authorityEvidence[sid][c][+k].id);
    db.authorityEvidence[sid][c].splice(+k, 1); save(db, ME, `刪除 ${db.schools[sid].name} ${c} 主管機關佐證`); renderAuthority();
  });
}

// ---------- 匯出 ----------
let reportSid = Object.keys(db.assignments)[0];
function renderExport() {
  const assigned = Object.keys(db.schools).filter(s => db.assignments[s]);
  $app.innerHTML = `
    <div class="card"><h1>匯出</h1>
      <div class="btn-row">
        <button class="btn primary big" id="csv">⬇ 下載全縣結果總表（Excel 可開的 CSV）</button>
        <span class="hint">每校一列：班型、自評不符合數、委員判定不符合數、通過與否、待追蹤評鑑的效標。</span>
      </div></div>
    <div class="card">
      <h2>各校評鑑報告初稿（預覽）</h2>
      <div class="btn-row">
        <label>學校：<select id="rs" style="height:48px;font-size:1rem;min-width:200px">${assigned.map(s => `<option value="${s}" ${s === reportSid ? 'selected' : ''}>${esc(db.schools[s].name)}</option>`).join('')}</select></label>
        <button class="btn" id="print">🖨 列印／另存 PDF</button>
        <span class="hint">報告格式待承辦提供範本（說明書第 11 節第 7 題），目前是暫定版面。</span>
      </div>
    </div>
    <div id="report" class="report"></div>`;
  renderReport();
  document.getElementById('rs').onchange = e => { reportSid = e.target.value; renderReport(); };
  document.getElementById('print').onclick = () => window.print();
  document.getElementById('csv').onclick = downloadCSV;
}
function failsOf(sid) {
  const out = [];
  for (const it of activeItems(checklistOf(rules, db, sid))) for (const t of it.tracks) {
    if (t.status === 'auto_exempt') continue;   // 雙軌題依班型免附的那一欄不列入（與 reviewProgress 一致）
    const j = judgment(db, sid, it.code, t.track);
    if (j?.result === 'fail') out.push({ code: it.code, track: t.track, comment: j.comment });
  }
  return out;
}
function renderReport() {
  const sid = reportSid, s = db.schools[sid], rp = reviewProgress(rules, db, sid), asg = db.assignments[sid]?.areas || {}, fin = db.final[sid] || {};
  const areaTexts = AREAS.filter(a => db.areaReview[sid]?.[a]?.text).map(a => `<p><strong>${esc(AREA_NAME[a])}</strong>：${esc(db.areaReview[sid][a].text).replace(/\n/g, '<br>')}</p>`).join('');
  const fails = failsOf(sid);
  document.getElementById('report').innerHTML = `
    <h1>雲林縣 ${db.year} 學年度國民中小學特殊教育評鑑<br>評鑑報告（初稿）</h1>
    <table><tr><th style="width:120px">受評學校</th><td>${esc(s.name)}</td><th style="width:100px">行政區</th><td>${s.district}</td></tr>
      <tr><th>班型</th><td colspan="3">${classSummary(s.profile)}</td></tr>
      <tr><th>評鑑委員</th><td colspan="3">${AREAS.map(a => `${a}. ${esc(AREA_NAME[a])}：${esc(reviewerName(asg[a]))}`).join('<br>')}</td></tr>
      <tr><th>判定不符合</th><td>${rp.allFails} 項</td><th>評鑑結果</th><td><strong>${fin.done ? (rp.pass ? '通過' : '未通過') : rp.complete ? '（尚未定案）' : '（審閱尚未完成）'}</strong></td></tr></table>
    <h3>一、綜合意見</h3>${fin.text ? `<p>${esc(fin.text).replace(/\n/g, '<br>')}</p>` : areaTexts || '<p>（尚未撰寫）</p>'}
    <h3>二、不符合之參考效標與具體意見</h3>
    ${fails.length ? `<table><tr><th style="width:80px">效標</th><th style="width:110px">評鑑項目</th><th>具體意見</th></tr>
      ${fails.map(f => `<tr><td>${f.code}${f.track !== 'shared' ? `<br><span style="font-size:.85rem">${TRACK_LABEL[f.track]}</span>` : ''}</td><td>${esc(AREA_OF[f.code].name)}</td><td>${esc(f.comment || '')}</td></tr>`).join('')}</table>`
      : '<p>無。</p>'}
    ${fails.length ? `<h3>三、追蹤評鑑</h3><p>${esc(rules.result_rule.follow_up_text)}</p>` : ''}
    <p style="margin-top:24px;font-size:.9rem">※ 學校如對初稿有異議，得於收到後 14 日內提出申復（以 1 次為限）。</p>`;
}
function downloadCSV() {
  const head = ['學校', '行政區', '班型', '學校送出', '自評不符合（項）', '委員判定不符合（項）', '評鑑結果', '待追蹤評鑑效標'];
  const lines = [head];
  for (const sid of Object.keys(db.schools)) {
    const s = db.schools[sid], rp = reviewProgress(rules, db, sid), a = db.assignments[sid], fin = isFinal(db, sid);
    lines.push([s.name, s.district, classSummary(s.profile), db.submissions[sid].submitted ? '是' : '否', selfFails(rules, db, sid),
      a ? rp.allFails : '', fin ? (rp.pass ? '通過' : '未通過') : rp.complete ? '尚未定案' : '審閱中', [...new Set(failsOf(sid).map(f => f.code))].join(' ')]);
  }
  const csv = '﻿' + lines.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const el = Object.assign(document.createElement('a'), { href: url, download: `${db.year}學年度特教評鑑結果總表${DEMO ? '_示範' : ''}_${new Date().toISOString().slice(0, 10)}.csv` });
  el.click(); URL.revokeObjectURL(url);
  save(db, ME, '下載全縣結果總表'); toast('已下載');
}

// ---------- 操作紀錄 ----------
function renderLog() {
  $app.innerHTML = `<div class="card"><h1>操作紀錄</h1><p class="muted">記錄誰在什麼時候上傳、修改、判定（說明書第 8 節）。示範版只記這台電腦上的操作。</p></div>
    <div class="card" style="padding:0;overflow:auto"><table class="sum"><thead><tr><th style="width:190px">時間</th><th style="width:150px">誰</th><th>做了什麼</th></tr></thead><tbody>
    ${db.log.map(l => `<tr><td>${new Date(l.at).toLocaleString('zh-TW')}</td><td>${esc(l.who)}</td><td>${esc(l.what)}</td></tr>`).join('')
      || '<tr><td colspan="3" class="muted">目前沒有紀錄。去委員端判定幾題，或在這裡改分派，就會出現。</td></tr>'}
    </tbody></table></div>`;
}

document.addEventListener('click', e => { const r = e.target.closest('[data-rep]'); if (r) reportSid = r.dataset.rep; });
function route() {
  const [tab, arg] = (location.hash.slice(1) || 'board').split('/');
  chrome(tab);
  ({ board: renderBoard, profiles: renderProfiles, accounts: renderAccounts, assign: renderAssign, final: renderFinal, phases: renderPhases, authority: renderAuthority, export: renderExport, log: renderLog }[tab] || renderBoard)(arg);
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
