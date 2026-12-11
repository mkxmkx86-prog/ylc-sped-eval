// 學校端填報樣板（測試資料、無後端）。評鑑內容與適用規則全部讀自 data/*.json。
// 2026-12-10 起：班型由承辦在後台設定（學校只能看）；不計分，自評只選符合／不符合／不適用。
import { buildChecklist } from '../src/rules-engine.js?v=202612110321';
import { loadDB, classSummary, okJSON, showLoadError } from '../demo/demo-db.js?v=202612110321';
import { critGridHtml, dataRangeText } from '../src/ui-cards.js?v=202612110321';
import { putFile, delFile, clearFiles, openPreview } from '../src/file-preview.js?v=202612110321';
import { DEMO as IS_DEMO, notYet } from '../src/mode.js?v=202612110321';
if (!IS_DEMO) notYet(document.getElementById('app'), '學校填報');

let rules, ind;
try {
  [rules, ind] = await Promise.all([
    fetch('../data/rules.json?v=202612110321').then(okJSON),
    fetch('../data/indicators.json?v=202612110321').then(okJSON),
  ]);
} catch (e) { showLoadError(e); throw e; }
// 示範：扮演承辦後台名單裡的一所學校（預設癸國小：集中式＋資源班＋資優班），網址可用 ?s=S01 換校
const DEMO_DB = loadDB(rules);
const SID = (q => DEMO_DB.schools[q] ? q : 'S10')(new URLSearchParams(location.search).get('s'));
const DEMO = {
  school: DEMO_DB.schools[SID].name + '（測試資料）',
  year: 116,                                         // 受評學年度（示範）
  deadline: new Date('2028-03-31T23:59:59+08:00'), // 暫定：117 年 3 月底
  maxFileMB: 20,                                     // 暫定：待承辦決定（說明書第 11 節第 4 題）
};
const STORE_KEY = 'ylc-sped-eval-demo-school-v2-' + SID;   // v2：不計分版（2026-12-11），每校分開存
const CRIT = {}, IND_OF = {}, AREA_OF = {};
for (const a of ind.areas) for (const i of a.indicators) for (const c of i.criteria) {
  CRIT[c.code] = c; IND_OF[c.code] = i; AREA_OF[c.code] = a;
}
const RULE = Object.fromEntries(rules.criteria.map(c => [c.code, c]));
const RANGE = dataRangeText(rules, DEMO.year);
const critGrid = (items, info) => critGridHtml(items, info, { AREA_OF, CRIT });
const TRACK_LABEL = { shared: '全校（身障／資優共用 1 份）', disability: '身心障礙類（IEP）', gifted: '資賦優異類（IGP）' };
const SELF = { pass: '符合', fail: '不符合', na: '不適用' };

// ---------- 狀態 ----------
const defaultState = () => ({
  profileSaved: false,   // 學校已確認「承辦設定的班型」正確
  answers: {}, formFile: null, submitted: false, savedAt: null,
  formInfo: defaultFormInfo(),
});
// 自評表第一頁（壹、基本資料）要印的欄位；全部選填。人數、教師數依附件2 欄位。
function defaultFormInfo() {
  return { contact: { title: '', name: '', phone: '', ext: '' }, itCat: '', gCat: '',
           rows: { dis_sc: {}, dis_rs: {}, dis_it: {}, gifted: {}, none: {} } };
}
let state = JSON.parse(localStorage.getItem(STORE_KEY) || 'null') || defaultState();
state.formInfo ??= defaultFormInfo();
// 班型一律以承辦後台設定為準（學校不能改）
Object.defineProperty(state, 'profile', { get: () => DEMO_DB.schools[SID].profile, enumerable: false });
const save = () => { state.savedAt = new Date().toISOString(); localStorage.setItem(STORE_KEY, JSON.stringify(state)); };

const checklist = () => buildChecklist(rules, state.profile);
const ans = (code, track) => {
  state.answers[code] ??= {};
  return state.answers[code][track] ??= {
    mode: RULE[code].evidence_source === 'authority' ? 'authority' : null,
    reason: '', self: null, note: '', files: [],
  };
};
const peek = (code, track) => state.answers[code]?.[track];

const isNA = it => it.status !== 'required';   // 依班型免檢附／不適用（灰色、鎖定）
// 單軌狀態：done 完成／partial 未完成／todo 未填／auto 系統自動免附
function trackStatus(code, t) {
  if (t.status === 'auto_exempt') return { s: 'auto', msg: '系統已自動判定免檢附' };
  const a = peek(code, t.track);
  if (!a || (!a.mode && !a.self && !a.files.length && !a.note)) return { s: 'todo', msg: '還沒開始' };
  const missing = [];
  if (a.mode === 'upload' && !a.files.length) missing.push('上傳佐證檔案');
  if (a.mode === 'exempt' && !a.reason.trim()) missing.push('填寫免檢附理由');
  if (!a.mode) missing.push('選擇佐證方式');
  if (!a.self) missing.push('選擇自評結果');
  return missing.length ? { s: 'partial', msg: '還差：' + missing.join('、') } : { s: 'done', msg: '已完成' };
}
function itemStatus(item) {
  if (isNA(item)) return 'na';
  const ss = item.tracks.map(t => trackStatus(item.code, t).s).filter(s => s !== 'auto');
  if (ss.every(s => s === 'done')) return 'done';
  if (ss.every(s => s === 'todo')) return 'todo';
  return 'partial';
}
const trackFail = (code, t) => t.status !== 'auto_exempt' && peek(code, t.track)?.self === 'fail';
function summary() {
  const cl = checklist();
  const items = cl.items;                                  // 全部 50 項都列出，免檢附的顯示灰色
  const todoItems = items.filter(i => i.status === 'required');
  const done = todoItems.filter(i => itemStatus(i) === 'done').length;
  const fails = todoItems.filter(i => i.tracks.some(t => trackFail(i.code, t))).length;
  return { cl, items, todoItems, done, fails };
}

// ---------- 小工具 ----------
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DOT = { done: '●', partial: '◐', todo: '○', auto: '◎', na: '—' };
const TAG = { done: '<span class="tag done">● 完成</span>', partial: '<span class="tag partial">◐ 未完成</span>',
              todo: '<span class="tag todo">○ 未填</span>', auto: '<span class="tag auto">◎ 自動免檢附</span>',
              na: '<span class="tag na">— 免檢附／不適用</span>' };
function toast(msg) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
  document.body.append(d); setTimeout(() => d.remove(), 2200);
}
const fmtTime = iso => iso ? new Date(iso).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }) : '';
const lockAttr = () => state.submitted ? 'disabled' : '';

// ---------- 外框 ----------
function renderChrome(route) {
  document.getElementById('schoolName').textContent = DEMO.school;
  const days = Math.ceil((DEMO.deadline - new Date()) / 86400000);
  document.getElementById('countdown').textContent =
    `上傳截止：${DEMO.deadline.getFullYear() - 1911}/${DEMO.deadline.getMonth() + 1}/${DEMO.deadline.getDate()}（還有 ${days} 天）`;
  const { todoItems, done } = summary();
  const steps = [
    ['home', '首頁', false],
    ['profile', '基本資料（班型確認）', state.profileSaved],
    ['fill', `逐項填寫（${done}/${todoItems.length}）`, todoItems.length > 0 && done === todoItems.length],
    ['submit', '自評表與送出', state.submitted],
  ];
  document.getElementById('steps').innerHTML = steps.map(([r, label, ok], i) =>
    `<a href="#${r}" class="${route === r ? 'active' : ''} ${ok ? 'done' : ''}"><span class="n">${i === 0 ? '⌂' : ok ? '✓' : i}</span>${label}</a>`).join('');
}

function lockedBanner() {
  return state.submitted ? `<div class="locked"><strong>✓ 已送出，資料已鎖定。</strong> 如需修改，請聯絡承辦學校解鎖。
    <button class="btn" style="margin-left:12px" data-act="unlock">解鎖（示範用；正式版由承辦端操作）</button></div>` : '';
}

// ---------- 首頁 ----------
function renderHome() {
  const { cl, todoItems, done, fails } = summary();
  const pct = todoItems.length ? Math.round(done / todoItems.length * 100) : 0;
  const next = todoItems.find(i => itemStatus(i) !== 'done');
  $app.innerHTML = `
    ${lockedBanner()}
    <div class="card">
      <h1>${esc(DEMO.school)}，您好</h1>
      <p class="muted">照著下面三個步驟做就可以完成評鑑資料上傳。每一格填完會自動儲存，可以分好幾天慢慢做。</p>
      ${RANGE ? `<div class="range-note">📅 <span>佐證資料時間範圍：<strong>${RANGE}</strong><br><span class="small">（${DEMO.year} 學年度受評，請準備前一學年度起到送件期限前的資料；超出範圍的資料不列入評鑑）</span></span></div>` : ''}
    </div>
    <div class="stats">
      <div class="stat"><div class="label">應填效標完成度</div><div class="value">${done} / ${todoItems.length}</div>
        <div class="bar"><div style="width:${pct}%"></div></div></div>
      <div class="stat"><div class="label">依班型免檢附／不適用</div><div class="value">${cl.counts.exempt} 項</div>
        <div class="small muted">灰色顯示，不用處理</div></div>
      <div class="stat"><div class="label">自評「不符合」</div>
        <div class="value" style="color:${fails ? 'var(--bad)' : 'var(--ok)'}">${fails} 項</div>
        <div class="small muted">應評效標全部「符合」（或「不適用」）才通過</div></div>
    </div>
    <div class="card" style="margin-top:18px">
      <h2>要做的事</h2>
      <div class="task-list">
        ${todoRow(1, state.profileSaved, '確認班型、填寫基本資料', '班型由教育處設定，請確認是否正確；系統依班型決定貴校要填哪些效標。', '#profile', state.profileSaved ? '查看／修改' : '開始')}
        ${todoRow(2, todoItems.length && done === todoItems.length, `逐項填寫效標（已完成 ${done}／${todoItems.length} 項）`,
                  '每一項：上傳佐證 PDF（或勾免檢附），再選自評結果。', next ? `#fill/${next.code}` : '#fill', next ? (done ? '接著填下一項' : '開始填寫') : '查看')}
        ${todoRow(3, state.submitted, '列印自評表核章、掃描上傳，然後送出', '全部完成後，按「一鍵列印」印出官方格式的自評表，核章後掃描成 PDF 上傳並送出。', '#submit', state.submitted ? '查看' : '前往')}
      </div>
    </div>
    <h2 style="margin-top:8px">各大項填寫進度 <span class="small muted">（點卡片可直接去填那一項）</span></h2>
    ${critGrid(summary().items, it => {
      const st = itemStatus(it);
      return { st, href: `#fill/${it.code}`, sub: { done: '✓ 已完成', partial: '◐ 還沒填完', todo: '○ 還沒開始', na: '— 免檢附／不適用' }[st] };
    })}`;
}
const todoRow = (n, ok, title, desc, href, btn) => `
  <div class="task ${ok ? 'done' : ''}"><div class="n">${ok ? '✓' : n}</div>
    <div class="body"><strong>${title}</strong><div class="small muted">${desc}</div></div>
    <a class="btn ${ok ? '' : 'primary'}" href="${href}">${btn}</a></div>`;

// ---------- 基本資料（班型由承辦設定，學校只確認） ----------
function renderProfile() {
  const p = state.profile, d = p.disability || {}, g = p.gifted || {}, L = lockAttr();
  const row = (label, v, unit = '班') => `<tr><th style="width:55%">${label}</th><td>${v ? `<strong>${v}</strong> ${unit}` : '<span class="muted">無</span>'}</td></tr>`;
  $app.innerHTML = `
    ${lockedBanner()}
    <div class="card">
      <h1>① 確認班型、填寫基本資料</h1>
      <p class="muted">貴校的學制與班型由<strong>教育處依核定班級設定</strong>，學校不用填。系統依班型決定貴校要填哪些效標，
      其他效標會顯示為灰色的「免檢附／不適用」。<strong>如果班型不對，請聯絡承辦學校修改</strong>，不要自行勾免檢附。</p>
    </div>
    <div class="form-grid">
      <div class="card">
        <h2>教育處設定的班型 <span class="small muted">（唯讀）</span></h2>
        <table class="sum">
          ${row('學制', [p.levels?.elementary && '國小部', p.levels?.junior && '國中部', p.levels?.senior && (p.levels?.vocational ? '高中部（含服務群科）' : '高中部')].filter(Boolean).join('、'), '')}
          ${row('身心障礙類：集中式特教班', d.self_contained)}${row('身心障礙類：分散式資源班', d.resource)}${row('身心障礙類：巡迴輔導班', d.itinerant)}
          ${row('資賦優異類：分散式資源班', g.resource)}${row('資賦優異類：巡迴輔導班', g.itinerant)}
          ${row('身心障礙學生', p.disabled_students, '人')}${row('雙重特殊需求學生', p.twice_exceptional, '人')}
        </table>
      </div>
      <div class="card" id="profileResult"></div>
    </div>
    <div class="card" id="formInfo"></div>
    <div class="btn-row"><button class="btn primary big" data-act="saveProfile" ${L}>班型正確，下一步：逐項填寫 →</button>
      <span class="hint">班型不對請先聯絡承辦學校，不要按這個按鈕。</span></div>`;
  showProfileResult();
  showFormInfo();
}

// 自評表「壹、基本資料」的班型列（依附件2）
const FORM_ROWS = {
  dis_sc: '身心障礙類：集中式特教班', dis_rs: '身心障礙類：分散式資源班', dis_it: '身心障礙類：巡迴輔導班',
  gifted: '資賦優異類', none: '未設特殊教育班',
};
function activeRows() {
  const p = state.profile, d = p.disability, g = p.gifted, out = [];
  if (d.self_contained) out.push('dis_sc');
  if (d.resource) out.push('dis_rs');
  if (d.itinerant) out.push('dis_it');
  if (g.resource || g.itinerant) out.push('gifted');
  if (!out.length) out.push('none');
  return out;
}
let shownRows = '';
/** 受評學年度學生數：沒另外填時，若只有一種身障班型（或未設特教班），帶入上方「身心障礙學生人數」 */
function curStudents(k) {
  const x = state.formInfo.rows[k]?.cur;
  if (x !== '' && x != null) return x;
  const dis = activeRows().filter(r => r !== 'gifted');
  return dis.length === 1 && dis[0] === k ? state.profile.disabled_students : '';
}
function showFormInfo() {
  const fi = state.formInfo, L = lockAttr(), rows = activeRows();
  shownRows = rows.join();
  const txt = (path, label, val, w = 200) => `<label class="field" style="justify-content:flex-start"><span style="width:90px">${label}</span>
    <input data-fi="${path}" value="${esc(val || '')}" style="width:${w}px;height:48px;border:2px solid #c3ccd6;border-radius:8px;padding:0 10px" ${L}></label>`;
  const n = (path, label, val) => `<label class="field" style="justify-content:flex-start;gap:8px;border:none"><span>${label}</span>
    <input type="number" min="0" data-fi="${path}" value="${val ?? ''}" ${L}> 人</label>`;
  const sel = (path, label, val, opts) => `<label class="field" style="justify-content:flex-start;gap:8px;border:none"><span>${label}</span>
    <select data-fi="${path}" style="height:48px;font-size:1rem;border:2px solid #c3ccd6;border-radius:8px" ${L}><option value="">（請選）</option>
    ${opts.map(o => `<option ${val === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
  document.getElementById('formInfo').innerHTML = `
    <h2>🖨 自評表要印的資料 <span class="small muted">（選填，會印在自評表第一頁「壹、基本資料」）</span></h2>
    <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div><h3>業務承辦人</h3>${txt('contact.title', '職稱', fi.contact.title)}${txt('contact.name', '姓名', fi.contact.name)}
        ${txt('contact.phone', '電話', fi.contact.phone)}${txt('contact.ext', '分機', fi.contact.ext, 100)}</div>
      ${rows.map(k => `<div><h3>${FORM_ROWS[k]}</h3>
        ${k === 'dis_it' ? sel('itCat', '巡迴類別', fi.itCat, ['不分類', '聽語障', '視障', '情障', '自閉症', '在家教育']) : ''}
        ${k === 'gifted' ? sel('gCat', '資優類別', fi.gCat, ['一般智能', '學術性向', '其他']) : ''}
        ${n(`rows.${k}.prev`, '前一學年度學生', fi.rows[k].prev)}${n(`rows.${k}.cur`, '受評學年度學生', fi.rows[k].cur)}
        ${fi.rows[k].cur === '' || fi.rows[k].cur == null ? (curStudents(k) !== '' ? `<div class="hint">受評學年度沒填時，會印上方的身心障礙學生人數（${curStudents(k)} 人）。</div>` : '') : ''}
        ${k === 'none' ? '' : n(`rows.${k}.ft`, k === 'gifted' ? '正式資優教師' : '正式特教教師', fi.rows[k].ft) + n(`rows.${k}.sub`, k === 'gifted' ? '代理資優教師' : '代理特教教師', fi.rows[k].sub)}
      </div>`).join('')}
    </div>`;
  document.querySelectorAll('[data-fi]').forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
    const keys = el.dataset.fi.split('.'), last = keys.pop();
    const obj = keys.reduce((o, k) => (o[k] ??= {}), state.formInfo);
    obj[last] = el.type === 'number' ? (el.value === '' ? '' : Math.max(0, parseInt(el.value, 10) || 0)) : el.value;
    save();
  }));
}
function showProfileResult() {
  const cl = checklist();
  const na = cl.items.filter(isNA);
  document.getElementById('profileResult').innerHTML = `
    <h2>貴校的填報範圍</h2>
    <p>系統判定為：<strong>${esc(cl.profileLabel)}</strong></p>
    <p style="font-size:1.3rem">要填 <strong>${cl.counts.required}</strong> 項效標</p>
    <p class="small">免檢附／不適用 ${na.length} 項（灰色，不用處理）：</p>
    <details><summary class="small" style="cursor:pointer;min-height:44px">點開看是哪些、為什麼</summary>
    <ul class="small muted" style="margin-top:0">${na.map(i => `<li>${i.code}：${esc(i.reason)}</li>`).join('') || '<li>無</li>'}</ul></details>`;
}

// ---------- 逐項填寫 ----------
function renderFill(code) {
  const { cl, items } = summary();
  const list = items;
  if (!code || !list.find(i => i.code === code)) code = (list.find(i => i.status === 'required' && itemStatus(i) !== 'done') || list.find(i => i.status === 'required') || list[0]).code;
  const idx = list.findIndex(i => i.code === code);
  const item = list[idx];
  $app.innerHTML = `${lockedBanner()}
    <div class="fill">
      <aside class="toc" id="toc"></aside>
      <section id="panel"></section>
    </div>`;
  renderToc(code, list);
  renderPanel(item, list[idx - 1], list[idx + 1], cl);
}

let tocFilter = false;
function renderToc(code, list) {
  const shown = tocFilter ? list.filter(i => i.code === code || !['done', 'auto', 'na'].includes(itemStatus(i))) : list;
  let html = `<div class="toc-head"><strong>效標目錄</strong>
    <div class="small muted">● 完成　◐ 未完成　○ 未填　灰色斜紋＝免檢附，不用填</div>
    <label class="check small" style="min-height:44px"><input type="checkbox" id="tocFilter" ${tocFilter ? 'checked' : ''}> 只顯示還沒完成的</label></div>`;
  let lastA, lastI;
  for (const it of shown) {
    const a = AREA_OF[it.code], i = IND_OF[it.code], st = itemStatus(it);
    if (a !== lastA) { html += `<div class="area">${a.code}、${esc(a.name)}</div>`; lastA = a; }
    if (i !== lastI) { html += `<div class="ind">指標 ${i.code}</div>`; lastI = i; }
    html += `<button class="item ${it.code === code ? 'current' : ''} ${st === 'na' ? 'na' : ''}" data-go="${it.code}">
      <span class="dot ${st}">${DOT[st]}</span><span class="code">${it.code}</span><span class="snip">${esc(CRIT[it.code].text)}</span></button>`;
  }
  const toc = document.getElementById('toc');
  const scroll = toc.scrollTop;
  toc.innerHTML = html;
  toc.scrollTop = scroll;
  document.getElementById('tocFilter').onchange = e => { tocFilter = e.target.checked; renderToc(code, list); };
  if (!scroll) {
    const cur = toc.querySelector('.current');
    if (cur) toc.scrollTop = cur.offsetTop - toc.clientHeight / 3;
  }
}

function renderPanel(item, prev, next, cl) {
  const c = CRIT[item.code], r = RULE[item.code], i = IND_OF[item.code];
  const st = itemStatus(item);
  const tracksHtml = isNA(item)
    ? `<div class="track na"><strong>— 依貴校班型：免檢附／不適用</strong><br>${esc(item.reason)}。<br>本項不用上傳、不用自評，委員也不會判定。
       <div class="small" style="margin-top:6px">如果貴校其實有這個班型或個案，請聯絡承辦學校修改班型設定。</div></div>`
    : item.tracks.map(t => trackHtml(item, t)).join('');
  document.getElementById('panel').innerHTML = `
    <div class="card">
      <div class="crit-head">
        <div class="code">${item.code}</div>
        <div style="flex:1">
          <div class="small muted">指標 ${i.code}　${esc(i.text)}</div>
          <div class="crit-text">${esc(c.text)}</div>
        </div>
        <div style="text-align:right">${TAG[st]}</div>
      </div>
      <div class="small muted" style="margin:8px 0">${esc(r.type_label)}${r.evidence_source === 'authority' ? '　★佐證由主管機關提供' : ''}</div>
      <div class="evidence"><strong>📋 需要準備的佐證資料（檢核資料）</strong>
        <ul>${c.evidence.map(e => `<li>${esc(e.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ul>${(c.evidence_notes || []).map(e => `<p class="small" style="margin:6px 0 0"><strong>${esc(e)}</strong></p>`).join('')}</div>
      ${tracksHtml}
      <div class="pager">
        ${prev ? `<button class="btn big" data-go="${prev.code}">← 上一項 ${prev.code}</button>` : '<span></span>'}
        <span class="saved" id="savedAt">${state.savedAt ? '✓ 已自動儲存 ' + fmtTime(state.savedAt) : ''}</span>
        ${next ? `<button class="btn primary big" data-go="${next.code}">下一項 ${next.code} →</button>`
               : `<a class="btn primary big" href="#submit">全部看完，前往送出 →</a>`}
      </div>
    </div>`;
  bindPanel(item);
}

function trackHtml(item, t) {
  const code = item.code, L = lockAttr();
  const showTitle = t.track !== 'shared' || item.tracks.length > 1;
  const title = `<div class="track-title"><h3>${TRACK_LABEL[t.track]}</h3>
      <span data-tstatus="${t.track}"></span></div>`;
  if (t.status === 'auto_exempt') {
    return `<div class="track na">${showTitle ? title : ''}
      — 依貴校班型：免檢附／不適用（${esc(t.reason)}），這一欄不用填。</div>`;
  }
  const a = ans(code, t.track), auth = RULE[code].evidence_source === 'authority';
  const name = `${code}-${t.track}`;
  const radio = (field, val, label, cls = '') =>
    `<label class="choice ${cls}"><input type="radio" name="${name}-${field}" value="${val}" data-field="${field}" data-track="${t.track}" ${a[field] === val ? 'checked' : ''} ${L}><span>${label}</span></label>`;
  const hint = RULE[code].manual_exempt_hint;
  return `<div class="track" data-track-box="${t.track}">
    ${showTitle ? title : `<div class="track-title"><span data-tstatus="${t.track}"></span></div>`}
    <div class="q"><span class="num">1</span>佐證資料</div>
    <div class="choices">
      ${auth ? radio('mode', 'authority', '由主管機關提供佐證') : ''}
      ${radio('mode', 'upload', auth ? '本校自行上傳 PDF' : '我要上傳佐證 PDF')}
      ${radio('mode', 'exempt', '免檢附／不適用')}
    </div>
    ${!a.mode ? `<p class="hint">請先選一種：有佐證資料就選「上傳」；本學年度確實無個案才選「免檢附／不適用」，並寫理由。</p>` : ''}
    ${a.mode === 'authority' ? `<p class="hint">這一題的佐證由教育處（主管機關）提供，學校不用上傳檔案，只要在下面選自評結果。</p>` : ''}
    ${a.mode === 'upload' ? uploadHtml(code, t.track, a) : ''}
    ${a.mode === 'exempt' ? `<div style="margin-top:10px"><label class="hint">請寫免檢附的理由（必填）${hint ? `，例如：${esc(hint)}` : ''}</label>
        <textarea data-field="reason" data-track="${t.track}" placeholder="例如：本學年度無此類個案" ${L}>${esc(a.reason)}</textarea></div>` : ''}
    <div class="q"><span class="num">2</span>學校自評結果</div>
    ${a.mode === 'exempt' ? `<div class="choices"><label class="choice"><input type="radio" checked disabled><span>不適用</span></label></div>
      <p class="hint">已選「免檢附／不適用」，自評結果自動為「不適用」。</p>`
    : `<div class="choices">${radio('self', 'pass', '符合', 'pass')}${radio('self', 'fail', '不符合', 'fail')}${radio('self', 'na', '不適用')}</div>`}
    <div class="q"><span class="num">3</span>自評補充說明 <span class="hint">（選填）</span></div>
    <textarea data-field="note" data-track="${t.track}" placeholder="可簡短說明辦理情形，讓委員更容易看懂佐證" ${L}>${esc(a.note)}</textarea>
  </div>`;
}

function privacyHtml(code, track, a) {
  const P = rules.privacy, L = lockAttr();
  if (!P) return '';
  return `<div class="privacy ${RULE[code].student_data ? 'strong' : ''}">
    <div class="privacy-title">🔒 ${esc(P.title)}</div>
    ${RULE[code].student_data ? `<p class="privacy-hint">${esc(P.student_data_hint)}</p>` : ''}
    <details ${RULE[code].student_data && !a.privacyOk ? 'open' : ''}><summary>怎麼遮蔽？（點開看）</summary><ul>${P.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>
    <label class="privacy-ok"><input type="checkbox" data-pok="${track}" ${a.privacyOk ? 'checked' : ''} ${L}><span>${esc(P.confirm_text)}</span></label>
  </div>`;
}

function uploadHtml(code, track, a) {
  const L = lockAttr(), need = rules.privacy && !a.privacyOk;
  return `<div style="margin-top:12px">
    ${privacyHtml(code, track, a)}
    <label class="drop ${need ? 'off' : ''}" data-drop="${track}">
      <span class="big">${need ? '☝ 請先勾選上面的個資確認，才能選檔案' : '📄 點這裡選擇 PDF 檔案'}</span>
      <span class="hint">也可以把檔案拖曳到這個框裡｜只收 PDF，每個檔案 ${DEMO.maxFileMB} MB 以內，可一次選多個</span>
      ${RANGE ? `<span class="hint">📅 資料時間範圍：<strong>${RANGE}</strong></span>` : ''}
      <input type="file" accept="application/pdf,.pdf" multiple hidden data-file="${track}" ${L} ${need ? 'disabled' : ''}>
    </label>
    <ul class="files">${a.files.map((f, k) => `<li>
      <span>📄</span><span class="fname">${esc(f.name)}</span><span class="hint">${f.size < 1048576 ? Math.max(1, Math.round(f.size / 1024)) + " KB" : (f.size / 1048576).toFixed(1) + " MB"}</span>
      <input placeholder="一句話說明這個檔案（選填），例如：${DEMO.year - 1} 學年度第 1 次會議紀錄" value="${esc(f.desc)}" data-fdesc="${k}" data-track="${track}" ${L}>
      <button class="btn pv-btn" data-fprev="${k}" data-track="${track}">👁 預覽</button>
      <button class="btn danger" data-fdel="${k}" data-track="${track}" ${L}>刪除</button></li>`).join('')}</ul>
    ${a.files.length ? '' : '<p class="hint" style="margin-top:6px">尚未上傳任何檔案。</p>'}
  </div>`;
}

function bindPanel(item) {
  const panel = document.getElementById('panel');
  const refresh = (full) => {
    save();
    if (full) return renderFill(item.code);
    // 只更新狀態，不重畫輸入框（避免打字時游標跳掉）
    for (const t of item.tracks) {
      const el = panel.querySelector(`[data-tstatus="${t.track}"]`);
      if (el && t.status !== 'auto_exempt') {
        const ts = trackStatus(item.code, t);
        el.innerHTML = `<span class="tag ${ts.s}">${DOT[ts.s]} ${esc(ts.msg)}</span>`;
        panel.querySelector(`[data-track-box="${t.track}"]`)?.classList.toggle('done', ts.s === 'done');
      }
    }
    const { items } = summary();
    renderToc(item.code, items);
    renderChrome('fill');
    const sa = document.getElementById('savedAt'); if (sa) sa.textContent = '✓ 已自動儲存 ' + fmtTime(state.savedAt);
    const tag = panel.querySelector('.crit-head .tag'); if (tag) tag.outerHTML = TAG[itemStatus(item)];
  };
  panel.querySelectorAll('input[type=radio]').forEach(el => el.addEventListener('change', () => {
    const a = ans(item.code, el.dataset.track);
    a[el.dataset.field] = el.value;
    if (el.dataset.field === 'mode') a.self = el.value === 'exempt' ? 'na' : (a.self === 'na' ? null : a.self);
    refresh(el.dataset.field === 'mode');
  }));
  panel.querySelectorAll('[data-pok]').forEach(el => el.addEventListener('change', () => {
    ans(item.code, el.dataset.pok).privacyOk = el.checked; refresh(true);
  }));
  panel.querySelectorAll('textarea').forEach(el => el.addEventListener('input', () => {
    ans(item.code, el.dataset.track)[el.dataset.field] = el.value; refresh(false);
  }));
  panel.querySelectorAll('[data-fdesc]').forEach(el => el.addEventListener('input', () => {
    ans(item.code, el.dataset.track).files[+el.dataset.fdesc].desc = el.value; refresh(false);
  }));
  panel.querySelectorAll('[data-fdel]').forEach(el => el.addEventListener('click', e => {
    e.preventDefault();
    const a = ans(item.code, el.dataset.track), f = a.files[+el.dataset.fdel];
    if (!confirm(`確定要刪除「${f.name}」嗎？`)) return;
    delFile(f.id); a.files.splice(+el.dataset.fdel, 1); refresh(true); toast('已刪除');
  }));
  panel.querySelectorAll('[data-fprev]').forEach(el => el.addEventListener('click', e => {
    e.preventDefault(); openPreview(ans(item.code, el.dataset.track).files[+el.dataset.fprev]);
  }));
  const addFiles = async (track, fileList) => {
    const a = ans(item.code, track), bad = [];
    if (rules.privacy && !a.privacyOk) return alert('請先勾選「' + rules.privacy.confirm_text + '」，再上傳檔案。');
    for (const f of [...fileList]) {
      if (!/\.pdf$/i.test(f.name)) { bad.push(`「${f.name}」不是 PDF`); continue; }
      if (f.size > DEMO.maxFileMB * 1048576) { bad.push(`「${f.name}」超過 ${DEMO.maxFileMB} MB`); continue; }
      const id = await putFile(f);
      if (!id) { bad.push(`「${f.name}」沒有存進去（瀏覽器空間可能不足）`); continue; }
      a.files.push({ id, name: f.name, size: f.size, desc: '' });
    }
    refresh(true);
    if (bad.length) alert('以下檔案沒有收進來：\n' + bad.join('\n') + '\n\nWord 或圖片請先另存成 PDF 再上傳。');
    else toast('已加入檔案');
  };
  panel.querySelectorAll('[data-file]').forEach(el => el.addEventListener('change', () => addFiles(el.dataset.file, el.files)));
  panel.querySelectorAll('[data-drop]').forEach(el => {
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); if (!state.submitted) addFiles(el.dataset.drop, e.dataTransfer.files); });
  });
  refresh(false);
}

// ---------- 總表與送出 ----------
function renderSubmit() {
  const { cl, items, todoItems, done, fails } = summary();
  const undone = todoItems.filter(i => itemStatus(i) !== 'done');
  const canSubmit = !undone.length && state.formFile && state.profileSaved && state.committeeOk && !state.submitted;
  const grid = critGrid(items, it => {
    const st = itemStatus(it);
    if (st === 'na') return { st, href: `#fill/${it.code}`, sub: '— 免檢附／不適用' };
    const selfs = it.tracks.map(t => {
      const pre = it.tracks.length > 1 ? (t.track === 'gifted' ? '資優：' : '身障：') : '';
      if (t.status === 'auto_exempt') return pre + '免檢附';
      const x = peek(it.code, t.track);
      return pre + (x?.self ? (x.self === 'fail' ? `<span class="err">${SELF[x.self]}</span>` : SELF[x.self]) : '未自評');
    }).join('｜');
    const fail = it.tracks.some(t => trackFail(it.code, t));
    return { st: fail && st === 'done' ? 'fail' : st, href: `#fill/${it.code}`, sub: selfs };
  });
  const L = lockAttr();
  $app.innerHTML = `
    ${lockedBanner()}
    <div class="card">
      <h1>③ 自評表與送出</h1>
      <p class="muted">確認下面的自評結果總表，再上傳<strong>簽核後的自評表 PDF</strong>，就可以送出。送出後資料會鎖定。</p>
    </div>
    <div class="stats">
      <div class="stat"><div class="label">應填效標</div><div class="value">${done} / ${todoItems.length}</div></div>
      <div class="stat"><div class="label">自評「不符合」</div><div class="value" style="color:${fails ? 'var(--bad)' : 'var(--ok)'}">${fails} 項</div>
        <div class="small muted">應評效標全部「符合」（或「不適用」）才通過</div></div>
    </div>
    <div class="card" style="margin-top:18px">
      <h2>送出前檢查</h2>
      <ul style="font-size:1.05rem">
        <li>${state.profileSaved ? '✅' : '⬜'} 已確認班型、基本資料已儲存 ${state.profileSaved ? '' : '<a href="#profile">（去確認）</a>'}</li>
        <li>${undone.length ? '⬜' : '✅'} 應填效標全部完成
          ${undone.length ? `<div class="small">還沒完成：${undone.map(i => `<a href="#fill/${i.code}">${i.code}</a>`).join('、')}</div>` : ''}</li>
        <li>${state.formFile ? '✅' : '⬜'} 已上傳簽核後的自評表（必交）</li>
        <li><label class="check" style="min-height:44px"><input type="checkbox" data-act="committee" ${state.committeeOk ? 'checked' : ''} ${L}>
          <span>上傳資料已提經<strong>校內特殊教育推行委員會</strong>審查（有分班、分校者已併同辦理）<span class="small muted">　依實施計畫伍、三</span></span></label></li>
      </ul>
      <h3 style="margin-top:14px">列印自評表 → 核章 → 掃描上傳</h3>
      <div class="task" style="margin-bottom:12px"><div class="n">🖨</div>
        <div class="body"><strong>一鍵列印自評表</strong><div class="small muted">系統會把您填的基本資料、每一項的上傳狀態與自評結果，套進官方自評表格式（附件2），直接印出來給承辦人、處室主任、校長核章。</div></div>
        <a class="btn primary" href="#print/auto">🖨 一鍵列印</a></div>
      ${undone.length ? `<p class="hint" style="margin-top:-4px">⚠ 還有 ${undone.length} 項沒填完，現在印出的會標示「草稿」，建議全部填完再印正式版。</p>` : ''}
      ${state.formFile ? `<ul class="files"><li>📄 <span class="fname">${esc(state.formFile.name)}</span>
          <button class="btn pv-btn" data-act="prevForm">👁 預覽</button>
          <button class="btn danger" data-act="delForm" ${L}>刪除</button></li></ul>` : `
        <label class="drop"><span class="big">📄 點這裡選擇自評表 PDF</span><span class="hint">請上傳校長核章後掃描的 PDF</span>
          <input type="file" accept="application/pdf,.pdf" hidden id="formFile" ${L}></label>`}
      <div class="btn-row" style="margin-top:20px">
        <button class="btn primary big" data-act="submit" ${canSubmit ? '' : 'disabled'}>確認送出</button>
        ${canSubmit || state.submitted ? '' : '<span class="hint">上面四項都打勾後才能送出。</span>'}
      </div>
    </div>
    <h2 style="margin-top:8px">自評結果總表 <span class="small muted">（點卡片可回去修改那一項）</span></h2>
    <div class="legend"><span><i style="background:var(--ok)"></i>完成</span><span><i style="background:var(--bad)"></i>自評不符合</span>
      <span><i style="background:#e59a2f"></i>還沒填完</span><span><i style="background:#c3ccd6"></i>還沒開始</span><span><i style="background:repeating-linear-gradient(135deg,#e4e7eb 0 4px,#b8bec6 4px 8px);border:1px dashed #5b6470"></i>免檢附／不適用（灰色斜紋）</span></div>
    ${grid}`;
  document.getElementById('formFile')?.addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!/\.pdf$/i.test(f.name)) return alert('只收 PDF 檔，請先另存成 PDF。');
    if (f.size > DEMO.maxFileMB * 1048576) return alert(`這個檔案 ${(f.size / 1048576).toFixed(1)} MB，超過 ${DEMO.maxFileMB} MB 上限。`);
    const id = await putFile(f);
    if (!id) return alert('檔案沒有存進去，請檢查瀏覽器空間後再傳一次。');
    state.formFile = { id, name: f.name, size: f.size }; save(); route(); toast('已加入自評表');
  });
}

// ---------- 一鍵列印自評表（套附件2 版面） ----------
const BOX = on => on ? '☑' : '☐';
const RAD = on => on ? '●' : '○';
function renderPrint(auto) {
  const { cl, items, todoItems, done, fails } = summary();
  const p = state.profile, d = p.disability, g = p.gifted, fi = state.formInfo, rows = activeRows();
  const draft = todoItems.length !== done || !state.profileSaved;
  const v = x => (x === '' || x == null) ? '　　' : x;
  const r = k => fi.rows[k] || {};
  const stu = k => `前一學年度：${v(r(k).prev)} 人<br>受評學年度：${v(curStudents(k))} 人`;
  const tch = (k, word) => `正式${word}教師：${v(r(k).ft)} 人<br>代理${word}教師：${v(r(k).sub)} 人`;
  const IT = ['不分類', '聽語障', '視障', '情障', '自閉症', '在家教育'], GC = ['一般智能', '學術性向', '其他'];

  // 參、明細：印出全部效標（高中服務群科專屬 3-5 只有本校要評時才印）
  const all = cl.items.filter(i => RULE[i.code].type !== 'senior_vocational' || i.status === 'required');
  // 總表統計（不計分，2026-12-10）：應評效標的上傳／免檢附件數，以及自評符合／不符合
  let nUp = 0, nEx = 0, nPass = 0, nNa = 0;
  for (const it of all) {
    if (isNA(it)) { nEx++; continue; }
    const ts = it.tracks.filter(t => t.status !== 'auto_exempt');
    if (itemStatus(it) !== 'done') continue;
    if (ts.some(t => peek(it.code, t.track)?.mode === 'upload')) nUp++; else nEx++;
    if (ts.some(t => trackFail(it.code, t))) continue;
    if (ts.every(t => peek(it.code, t.track)?.self === 'na')) nNa++; else nPass++;
  }
  const pass = !draft && fails === 0;

  let detail = '', lastA, lastI;
  for (const it of all) {
    const a = AREA_OF[it.code], ix = IND_OF[it.code], c = CRIT[it.code], ru = RULE[it.code];
    if (a !== lastA) { if (lastA) detail += '</tbody></table>'; detail += `<h3>${'一二三四'[a.code - 1] || a.code}、${esc(a.name)}</h3>
      <table class="pt"><thead><tr><th style="width:34%">評鑑指標／參考效標</th><th style="width:30%">檢核資料（佐證文件）</th><th>學校自評與說明</th></tr></thead><tbody>`; lastA = a; lastI = null; }
    if (ix !== lastI) { detail += `<tr><td colspan="3" class="ind">【評鑑指標】${ix.code} ${esc(ix.text)}</td></tr>`; lastI = ix; }
    detail += `<tr><td><strong>${it.code}</strong> ${esc(c.text)}<div class="sm">【${esc(ru.type_label)}】</div></td>
      <td>${c.evidence.map(e => `<div>□ ${esc(e)}</div>`).join('')}${(c.evidence_notes || []).map(e => `<div>${esc(e)}</div>`).join('')}
        ${isNA(it) ? '<div class="sm">本校：免檢附／不適用</div>' : ''}</td>
      <td>${printTracks(it, ru)}</td></tr>`;
  }
  detail += '</tbody></table>';

  $app.innerHTML = `
    <div class="no-print card">
      <h1>🖨 自評表（列印預覽）</h1>
      <p class="muted">內容由系統依您填的資料自動帶入，格式依「附件2 學校自評表」。印出後請<strong>承辦人、處室主任、校長核章</strong>，掃描成 PDF，回到「自評表與送出」上傳。</p>
      ${draft ? `<p class="err">⚠ 還有 ${todoItems.length - done} 項沒填完${state.profileSaved ? '' : '、基本資料還沒儲存'}，所以這份會標示「草稿」。全部完成後再印正式版。</p>` : ''}
      <div class="btn-row"><button class="btn primary big" data-act="print">🖨 列印（或另存 PDF）</button>
        <a class="btn big" href="#submit">← 回自評表與送出</a>
        <a class="btn" href="#profile">修改第一頁的承辦人、人數資料</a></div>
      <p class="hint">小提醒：列印視窗的「目的地」可選印表機，也可選「另存為 PDF」。建議紙張 A4、直向。</p>
    </div>
    <div class="paper ${draft ? 'draft' : ''}">
      <div class="ptitle">雲林縣 116-119 學年度國民中小學特殊教育評鑑學校自評表</div>
      <div class="psub">受評學年度：${DEMO.year} 學年度　　列印日期：${new Date().getFullYear() - 1911}/${new Date().getMonth() + 1}/${new Date().getDate()}</div>
      <h3>壹、基本資料與班型概況</h3>
      <table class="pt">
        <tr><th style="width:12%">校名</th><td style="width:30%">${esc(DEMO.school)}</td><th style="width:14%">業務承辦人及電話</th>
          <td>職稱：${esc(fi.contact.title) || '　　　'}　姓名：${esc(fi.contact.name) || '　　　'}<br>電話：${esc(fi.contact.phone) || '　　　'}　分機：${esc(fi.contact.ext) || '　　'}</td></tr>
      </table>
      <table class="pt">
        <tr><th style="width:42%">設置班型／班級數（可複選）</th><th style="width:22%">特教學生人數</th><th>特教教師員額</th></tr>
        <tr><td>${BOX(d.self_contained)} 身心障礙類：集中式特教班，共 ${d.self_contained || '　'} 班。</td><td>${rows.includes('dis_sc') ? stu('dis_sc') : ''}</td><td>${rows.includes('dis_sc') ? tch('dis_sc', '特教') : ''}</td></tr>
        <tr><td>${BOX(d.resource)} 身心障礙類：分散式資源班，共 ${d.resource || '　'} 班。</td><td>${rows.includes('dis_rs') ? stu('dis_rs') : ''}</td><td>${rows.includes('dis_rs') ? tch('dis_rs', '特教') : ''}</td></tr>
        <tr><td>${BOX(d.itinerant)} 身心障礙類：巡迴輔導班，共 ${d.itinerant || '　'} 班。<br>（${IT.map(x => `${RAD(d.itinerant && fi.itCat === x)}${x}`).join(' ')}）</td><td>${rows.includes('dis_it') ? stu('dis_it') : ''}</td><td>${rows.includes('dis_it') ? tch('dis_it', '特教') : ''}</td></tr>
        <tr><td>${BOX(g.resource || g.itinerant)} 資賦優異類：<br>　${BOX(g.resource)}分散式資源班，共 ${g.resource || '　'} 班。<br>　${BOX(g.itinerant)}巡迴輔導班，共 ${g.itinerant || '　'} 班<br>（${GC.map(x => `${RAD((g.resource || g.itinerant) && fi.gCat === x)}${x}`).join(' ')}）<br>※校內雙重特殊需求學生：（${p.twice_exceptional || 0}）人</td>
          <td>${rows.includes('gifted') ? stu('gifted') : ''}</td><td>${rows.includes('gifted') ? tch('gifted', '資優') : ''}</td></tr>
        <tr><td>${BOX(rows.includes('none'))} 未設特殊教育班（僅普通班接受巡迴輔導或實施特教方案）</td><td>${rows.includes('none') ? stu('none') : ''}</td><td></td></tr>
      </table>
      <p class="sm">班型由教育處設定，系統判定：${esc(cl.profileLabel)}｜應評效標 ${cl.counts.required} 項、免檢附／不適用 ${all.length - cl.counts.required} 項。</p>

      <h3>貳、自評結果總表</h3>
      <table class="pt"><tr><td>
        ${BOX(true)} 本校為「${esc(cl.profileLabel)}」學校，${all.length} 項參考效標自評統計：<br>
        1. 本校應評效標：計 <u>&nbsp;${cl.counts.required}&nbsp;</u> 項（其中已上傳佐證 <u>&nbsp;${nUp}&nbsp;</u> 項）<br>
        2. 免檢附／不適用（含非本校班型、無個案及主管機關提供佐證資料）：計 <u>&nbsp;${nEx}&nbsp;</u> 項參考效標<br>
        3. 應評效標自評結果：符合 <u>&nbsp;${nPass}&nbsp;</u> 項、不適用 <u>&nbsp;${nNa}&nbsp;</u> 項、不符合 <u>&nbsp;${fails}&nbsp;</u> 項<br>
        4. 上傳本自評表：${BOX(true)} 已完成（本表核章後上傳）<br>
        ★ 自評整體結果：${RAD(pass)} 通過　　${RAD(!pass && !draft)} 未通過　<span class="sm">（應評效標全部「符合」或「不適用」才通過，任一項不符合即未通過）</span>
        ${draft ? `<br><span class="sm">（草稿：尚有 ${todoItems.length - done} 項未填完）</span>` : ''}
      </td></tr></table>
      <table class="sign"><tr><td>特教業務承辦人</td><td>特教業務處室主任</td><td>校長</td></tr>
        <tr><td class="stamp"></td><td class="stamp"></td><td class="stamp"></td></tr></table>

      <h3 class="pb">參、評鑑指標自評明細表</h3>
      ${detail}
    </div>`;
  if (auto) setTimeout(() => window.print(), 400);
}
function printTracks(it, ru) {
  const heads = (CRIT[it.code].self_eval_form.match(/【[^】]*】/g) || []).filter(h => !/自評結果|補充說明/.test(h));
  const headOf = t => `<div class="tk">${esc(ru.type === 'dual' ? heads[t.track === 'gifted' ? 1 : 0] || '' : heads[0] || '')}</div>`;
  if (isNA(it)) return `${BOX(false)} 已上傳　${BOX(true)} 免檢附／不適用<div class="sm">依班型判定：${esc(it.reason)}</div>`;
  return it.tracks.map(t => {
    const head = headOf(t);
    if (t.status === 'auto_exempt') return `${head}${BOX(false)} 已上傳　${BOX(true)} 免檢附／不適用<div class="sm">依班型判定：${esc(t.reason)}</div>`;
    const a = peek(it.code, t.track);
    if (!a || !a.mode) return `${head}<span class="miss">（尚未填寫）</span>`;
    const src = ru.evidence_source === 'authority'
      ? `${BOX(a.mode === 'authority')} 由主管機關提供佐證資料　${BOX(a.mode === 'upload')} 本校自行上傳　${BOX(a.mode === 'exempt')} 免檢附／不適用`
      : `${BOX(a.mode === 'upload' && a.files.length)} 已上傳　${BOX(a.mode === 'exempt')} 免檢附／不適用`;
    return `${head}${src}
      ${a.mode === 'exempt' ? `<div class="sm">理由：${esc(a.reason)}</div>` : ''}
      <div>自評：${RAD(a.self === 'pass')} 符合　${RAD(a.self === 'fail')} 不符合　${RAD(a.self === 'na')} 不適用${a.self ? '' : ' <span class="miss">（未選）</span>'}</div>
      ${a.note ? `<div class="sm">補充說明：${esc(a.note)}</div>` : ''}
      ${a.mode === 'upload' && a.files.length ? `<div class="sm">佐證檔案：${a.files.map(f => esc(f.name)).join('、')}</div>` : ''}`;
  }).join('');
}

// ---------- 事件與路由 ----------
document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) { location.hash = '#fill/' + go.dataset.go; return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'saveProfile') {
    if (!state.profile.levels.elementary && !state.profile.levels.junior && !state.profile.levels.senior) return alert('請至少勾選一個學制。');
    state.profileSaved = true; save(); toast('基本資料已儲存'); location.hash = '#fill';
  }
  if (act === 'delForm' && confirm('確定要刪除自評表檔案嗎？')) { delFile(state.formFile.id); state.formFile = null; save(); route(); }
  if (act === 'prevForm') openPreview(state.formFile);
  if (act === 'submit' && confirm('送出後資料會鎖定，不能再修改。確定要送出嗎？')) { state.submitted = true; save(); route(); toast('已送出，謝謝！'); }
  if (act === 'print') window.print();
  if (act === 'committee') { state.committeeOk = e.target.checked; save(); renderSubmit(); }
  if (act === 'unlock') { state.submitted = false; save(); route(); toast('已解鎖'); }
});

function route() {
  const [r, arg] = (location.hash.slice(1) || 'home').split('/');
  const name = ['home', 'profile', 'fill', 'submit', 'print'].includes(r) ? r : 'home';
  renderChrome(name === 'print' ? 'submit' : name);
  if (name === 'home') renderHome();
  if (name === 'profile') renderProfile();
  if (name === 'fill') renderFill(arg);
  if (name === 'submit') renderSubmit();
  if (name === 'print') { renderPrint(arg === 'auto'); if (arg === 'auto') history.replaceState(null, '', '#print'); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();

// 示範用：在網址後面加 ?reset 可清空資料重來
if (location.search.includes('reset')) { localStorage.removeItem(STORE_KEY); await clearFiles(); location.replace(location.pathname + location.search.replace(/[&?]reset\b/, '').replace(/^&/, '?')); }
