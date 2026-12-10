// 學校端填報樣板（假資料、無後端）。評鑑內容與配分全部讀自 data/*.json。
import { buildChecklist } from '../src/rules-engine.js?v=202612100418';
import { critGridHtml, dataRangeText } from '../src/ui-cards.js?v=202612100418';
import { putFile, delFile, clearFiles, openPreview } from '../src/file-preview.js?v=202612100418';
import { DEMO as IS_DEMO, notYet } from '../src/mode.js?v=202612100418';
if (!IS_DEMO) notYet(document.getElementById('app'), '學校填報');

const DEMO = {
  school: '示範國小（測試資料）',
  year: 116,                                         // 受評學年度（示範）
  deadline: new Date('2028-03-31T23:59:59+08:00'), // 暫定：117 年 3 月底
  maxFileMB: 20,                                     // 暫定：待承辦決定（說明書第 11 節第 4 題）
};
const STORE_KEY = 'ylc-sped-eval-demo-school-v1';

const [rules, ind] = await Promise.all([
  fetch('../data/rules.json?v=202612100418').then(r => r.json()),
  fetch('../data/indicators.json?v=202612100418').then(r => r.json()),
]);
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
  profile: { levels: { elementary: true, junior: false }, disability: { self_contained: 0, resource: 1, itinerant: 0 },
             gifted: { resource: 0, itinerant: 0 }, disabled_students: 6, twice_exceptional: 0 },
  profileSaved: false,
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
const save = () => { state.savedAt = new Date().toISOString(); localStorage.setItem(STORE_KEY, JSON.stringify(state)); };

const checklist = () => buildChecklist(rules, state.profile, { seniorMode: 'A' }); // 高中先不處理
const ans = (code, track) => {
  state.answers[code] ??= {};
  return state.answers[code][track] ??= {
    mode: RULE[code].evidence_source === 'authority' ? 'authority' : null,
    reason: '', self: null, note: '', files: [],
  };
};
const peek = (code, track) => state.answers[code]?.[track];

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
  if (item.status === 'auto_exempt') return 'auto';
  const ss = item.tracks.map(t => trackStatus(item.code, t).s).filter(s => s !== 'auto');
  if (ss.every(s => s === 'done')) return 'done';
  if (ss.every(s => s === 'todo')) return 'todo';
  return 'partial';
}
function trackScore(code, t) {
  if (t.status === 'auto_exempt') return t.points;
  const a = peek(code, t.track);
  if (!a || trackStatus(code, t).s !== 'done') return 0;
  return a.mode !== 'exempt' && a.self === 'fail' ? 0 : t.points;
}
function summary() {
  const cl = checklist();
  const items = cl.items.filter(i => i.status === 'required' || i.status === 'auto_exempt');
  const todoItems = items.filter(i => i.status === 'required');
  const done = todoItems.filter(i => itemStatus(i) === 'done').length;
  const score = items.reduce((s, i) => s + i.tracks.reduce((x, t) => x + trackScore(i.code, t), 0)
                                        + (i.status === 'auto_exempt' && !i.tracks.length ? i.points : 0), 0)
              + (state.formFile ? cl.formPoints : 0);
  return { cl, items, todoItems, done, score };
}

// ---------- 小工具 ----------
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = x => Number.isInteger(x) ? String(x) : x.toFixed(1);
const DOT = { done: '●', partial: '◐', todo: '○', auto: '◎' };
const TAG = { done: '<span class="tag done">● 完成</span>', partial: '<span class="tag partial">◐ 未完成</span>',
              todo: '<span class="tag todo">○ 未填</span>', auto: '<span class="tag auto">◎ 自動免檢附</span>' };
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
    ['profile', '基本資料與班型', state.profileSaved],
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
  const { cl, todoItems, done, score } = summary();
  const pct = todoItems.length ? Math.round(done / todoItems.length * 100) : 0;
  const pass = score >= rules.pass_score;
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
      <div class="stat"><div class="label">系統自動免檢附</div><div class="value">${cl.counts.auto_exempt} 項</div>
        <div class="small muted">依貴校班型判定，不用處理，自動給分</div></div>
      <div class="stat"><div class="label">自評總分試算（滿分 ${fmt(cl.maxScore)}）</div>
        <div class="value" style="color:${pass ? 'var(--ok)' : 'var(--warn)'}">${fmt(score)} 分</div>
        <div class="small muted">${rules.pass_score} 分以上通過｜未完成的題目先算 0 分</div></div>
    </div>
    <div class="card" style="margin-top:18px">
      <h2>要做的事</h2>
      <div class="task-list">
        ${todoRow(1, state.profileSaved, '填寫基本資料與班型', '系統會依班型自動決定貴校要填哪些效標。', '#profile', state.profileSaved ? '查看／修改' : '開始填寫')}
        ${todoRow(2, todoItems.length && done === todoItems.length, `逐項填寫效標（已完成 ${done}／${todoItems.length} 項）`,
                  '每一項：上傳佐證 PDF（或勾免檢附），再選自評結果。', next ? `#fill/${next.code}` : '#fill', next ? (done ? '接著填下一項' : '開始填寫') : '查看')}
        ${todoRow(3, state.submitted, '列印自評表核章、掃描上傳，然後送出', '全部完成後，按「一鍵列印」印出官方格式的自評表，核章後掃描成 PDF 上傳並送出。', '#submit', state.submitted ? '查看' : '前往')}
      </div>
    </div>
    <h2 style="margin-top:8px">各大項填寫進度 <span class="small muted">（點卡片可直接去填那一項）</span></h2>
    ${critGrid(summary().items, it => {
      const st = itemStatus(it);
      return { st, href: `#fill/${it.code}`, sub: { done: '✓ 已完成', partial: '◐ 還沒填完', todo: '○ 還沒開始', auto: '◎ 自動免檢附' }[st] };
    })}`;
}
const todoRow = (n, ok, title, desc, href, btn) => `
  <div class="task ${ok ? 'done' : ''}"><div class="n">${ok ? '✓' : n}</div>
    <div class="body"><strong>${title}</strong><div class="small muted">${desc}</div></div>
    <a class="btn ${ok ? '' : 'primary'}" href="${href}">${btn}</a></div>`;

// ---------- 基本資料 ----------
function renderProfile() {
  const p = state.profile, L = lockAttr();
  const num = (id, label, val) => `<label class="field"><span>${label}</span><input type="number" min="0" id="${id}" value="${val || 0}" ${L}></label>`;
  $app.innerHTML = `
    ${lockedBanner()}
    <div class="card">
      <h1>① 基本資料與班型</h1>
      <p class="muted">請依貴校<strong>受評學年度</strong>實際設置情形填寫。班數填 0 表示沒有這種班。改完後，右邊會即時顯示貴校要填幾項。</p>
    </div>
    <div class="form-grid">
      <div class="card">
        <h2>學制</h2>
        <label class="check"><input type="checkbox" id="lv_e" ${p.levels.elementary ? 'checked' : ''} ${L}> 國小部</label>
        <label class="check"><input type="checkbox" id="lv_j" ${p.levels.junior ? 'checked' : ''} ${L}> 國中部</label>
        <p class="hint">國中小學校請兩個都勾。</p>
        <h2 style="margin-top:16px">學生人數</h2>
        ${num('n_dis', '身心障礙學生人數', p.disabled_students)}
        ${num('n_twice', '雙重特殊需求學生人數', p.twice_exceptional)}
      </div>
      <div class="card">
        <h2>身心障礙類（班數）</h2>
        ${num('d_sc', '集中式特教班', p.disability.self_contained)}
        ${num('d_rs', '分散式資源班', p.disability.resource)}
        ${num('d_it', '巡迴輔導班', p.disability.itinerant)}
        <h2 style="margin-top:16px">資賦優異類（班數）</h2>
        ${num('g_rs', '分散式資源班', p.gifted.resource)}
        ${num('g_it', '巡迴輔導班', p.gifted.itinerant)}
      </div>
      <div class="card" id="profileResult"></div>
    </div>
    <div class="card" id="formInfo"></div>
    <div class="btn-row"><button class="btn primary big" data-act="saveProfile" ${L}>儲存，下一步：逐項填寫 →</button></div>`;
  const read = () => {
    const n = id => Math.max(0, parseInt(document.getElementById(id).value, 10) || 0);
    state.profile = {
      levels: { elementary: document.getElementById('lv_e').checked, junior: document.getElementById('lv_j').checked },
      disability: { self_contained: n('d_sc'), resource: n('d_rs'), itinerant: n('d_it') },
      gifted: { resource: n('g_rs'), itinerant: n('g_it') },
      disabled_students: n('n_dis'), twice_exceptional: n('n_twice'),
    };
    save(); showProfileResult();
    showFormInfo();   // 班型或身障生人數變了，自評表資料區跟著更新
  };
  $app.querySelectorAll('.form-grid input').forEach(el => el.addEventListener('input', read));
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
  const autos = cl.items.filter(i => i.status === 'auto_exempt');
  document.getElementById('profileResult').innerHTML = `
    <h2>貴校的填報範圍</h2>
    <p>系統判定為：<strong>${esc(cl.profileLabel)}</strong></p>
    <p style="font-size:1.3rem">要填 <strong>${cl.counts.required}</strong> 項效標</p>
    ${cl.counts.optional ? `<p class="small muted">另有 ${cl.counts.optional} 項可自主上傳（不計分）。</p>` : ''}
    <p class="small">自動免檢附 ${autos.length} 項：</p>
    <ul class="small muted" style="margin-top:0">${autos.map(i => `<li>${i.code}：${esc(i.reason)}</li>`).join('') || '<li>無</li>'}</ul>
    ${!state.profile.levels.elementary && !state.profile.levels.junior ? '<p class="err">請至少勾選一個學制。</p>' : ''}`;
}

// ---------- 逐項填寫 ----------
function renderFill(code) {
  const { cl, items } = summary();
  const list = items;
  if (!code || !list.find(i => i.code === code)) code = (list.find(i => i.status === 'required' && itemStatus(i) !== 'done') || list[0]).code;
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
  const shown = tocFilter ? list.filter(i => i.code === code || !['done', 'auto'].includes(itemStatus(i))) : list;
  let html = `<div class="toc-head"><strong>效標目錄</strong>
    <div class="small muted">● 完成　◐ 未完成　○ 未填　◎ 自動免檢附</div>
    <label class="check small" style="min-height:44px"><input type="checkbox" id="tocFilter" ${tocFilter ? 'checked' : ''}> 只顯示還沒完成的</label></div>`;
  let lastA, lastI;
  for (const it of shown) {
    const a = AREA_OF[it.code], i = IND_OF[it.code], st = itemStatus(it);
    if (a !== lastA) { html += `<div class="area">${a.code}、${esc(a.name)}</div>`; lastA = a; }
    if (i !== lastI) { html += `<div class="ind">指標 ${i.code}</div>`; lastI = i; }
    html += `<button class="item ${it.code === code ? 'current' : ''}" data-go="${it.code}">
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
  const tracksHtml = item.tracks.length
    ? item.tracks.map(t => trackHtml(item, t)).join('')
    : `<div class="track auto"><strong>◎ 系統已自動判定「免檢附／不適用」</strong>：${esc(item.reason)}。<br>本項不用上傳、不用自評，自動計 ${fmt(item.points)} 分。</div>`;
  document.getElementById('panel').innerHTML = `
    <div class="card">
      <div class="crit-head">
        <div class="code">${item.code}</div>
        <div style="flex:1">
          <div class="small muted">指標 ${i.code}　${esc(i.text)}</div>
          <div class="crit-text">${esc(c.text)}</div>
        </div>
        <div style="text-align:right">${TAG[st]}<div class="small muted" style="margin-top:4px">本項配分 ${fmt(item.points)} 分</div></div>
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
      ${item.tracks.length > 1 ? `<span class="small muted">占 ${fmt(t.points)} 分</span>` : ''}
      <span data-tstatus="${t.track}"></span></div>`;
  if (t.status === 'auto_exempt') {
    return `<div class="track auto">${showTitle ? title : ''}
      ◎ 系統已自動判定「免檢附／不適用」：${esc(t.reason)}。自動計 ${fmt(t.points)} 分，這一欄不用填。</div>`;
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
    ${!a.mode ? `<p class="hint">請先選一種：有佐證資料就選「上傳」，沒有這項業務或無個案就選「免檢附／不適用」。</p>` : ''}
    ${a.mode === 'authority' ? `<p class="hint">這一題的佐證由教育處（主管機關）提供，學校不用上傳檔案，只要在下面選自評結果。</p>` : ''}
    ${a.mode === 'upload' ? uploadHtml(code, t.track, a) : ''}
    ${a.mode === 'exempt' ? `<div style="margin-top:10px"><label class="hint">請寫免檢附的理由（必填）${hint ? `，例如：${esc(hint)}` : ''}</label>
        <textarea data-field="reason" data-track="${t.track}" placeholder="例如：本學年度無此類個案" ${L}>${esc(a.reason)}</textarea></div>` : ''}
    <div class="q"><span class="num">2</span>學校自評結果</div>
    ${a.mode === 'exempt' ? `<div class="choices"><label class="choice"><input type="radio" checked disabled><span>不適用</span></label></div>
      <p class="hint">已選「免檢附／不適用」，自評結果自動為「不適用」，這一題照配分計分。</p>`
    : `<div class="choices">${radio('self', 'pass', '符合', 'pass')}${radio('self', 'fail', '不符合', 'fail')}${radio('self', 'na', '不適用')}</div>`}
    <div class="q"><span class="num">3</span>自評補充說明 <span class="hint">（選填）</span></div>
    <textarea data-field="note" data-track="${t.track}" placeholder="可簡短說明辦理情形，讓委員更容易看懂佐證" ${L}>${esc(a.note)}</textarea>
  </div>`;
}

function uploadHtml(code, track, a) {
  const L = lockAttr();
  return `<div style="margin-top:12px">
    <label class="drop" data-drop="${track}">
      <span class="big">📄 點這裡選擇 PDF 檔案</span>
      <span class="hint">也可以把檔案拖曳到這個框裡｜只收 PDF，每個檔案 ${DEMO.maxFileMB} MB 以內，可一次選多個</span>
      ${RANGE ? `<span class="hint">📅 資料時間範圍：<strong>${RANGE}</strong></span>` : ''}
      <input type="file" accept="application/pdf,.pdf" multiple hidden data-file="${track}" ${L}>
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
    for (const f of [...fileList]) {
      if (!/\.pdf$/i.test(f.name)) { bad.push(`「${f.name}」不是 PDF`); continue; }
      if (f.size > DEMO.maxFileMB * 1048576) { bad.push(`「${f.name}」超過 ${DEMO.maxFileMB} MB`); continue; }
      a.files.push({ id: await putFile(f), name: f.name, size: f.size, desc: '' });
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
  const { cl, items, todoItems, done, score } = summary();
  const undone = todoItems.filter(i => itemStatus(i) !== 'done');
  const canSubmit = !undone.length && state.formFile && state.profileSaved && state.committeeOk && !state.submitted;
  const grid = critGrid(items, it => {
    const st = itemStatus(it);
    const selfs = it.tracks.map(t => {
      const pre = it.tracks.length > 1 ? (t.track === 'gifted' ? '資優：' : '身障：') : '';
      if (t.status === 'auto_exempt') return pre + '免檢附';
      const x = peek(it.code, t.track);
      return pre + (x?.self ? (x.self === 'fail' ? `<span class="err">${SELF[x.self]}</span>` : SELF[x.self]) : '未自評');
    }).join('｜') || '免檢附';
    const sc = it.tracks.length ? it.tracks.reduce((s, t) => s + trackScore(it.code, t), 0) : it.points;
    const fail = it.tracks.some(t => peek(it.code, t.track)?.self === 'fail');
    return { st: fail && st === 'done' ? 'fail' : st, href: `#fill/${it.code}`, sub: `${selfs}　<strong>${fmt(sc)} / ${fmt(it.points)} 分</strong>` };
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
      <div class="stat"><div class="label">自評總分試算</div><div class="value">${fmt(score)} / ${fmt(cl.maxScore)}</div>
        <div class="small muted">${rules.pass_score} 分以上通過</div></div>
    </div>
    <div class="card" style="margin-top:18px">
      <h2>送出前檢查</h2>
      <ul style="font-size:1.05rem">
        <li>${state.profileSaved ? '✅' : '⬜'} 基本資料與班型已儲存 ${state.profileSaved ? '' : '<a href="#profile">（去填）</a>'}</li>
        <li>${undone.length ? '⬜' : '✅'} 應填效標全部完成
          ${undone.length ? `<div class="small">還沒完成：${undone.map(i => `<a href="#fill/${i.code}">${i.code}</a>`).join('、')}</div>` : ''}</li>
        <li>${state.formFile ? '✅' : '⬜'} 已上傳簽核後的自評表（${cl.formPoints} 分）</li>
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
      <span><i style="background:#e59a2f"></i>還沒填完</span><span><i style="background:#c3ccd6"></i>還沒開始</span><span><i style="background:var(--auto)"></i>自動免檢附</span></div>
    ${grid}`;
  document.getElementById('formFile')?.addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!/\.pdf$/i.test(f.name)) return alert('只收 PDF 檔，請先另存成 PDF。');
    state.formFile = { id: await putFile(f), name: f.name, size: f.size }; save(); route(); toast('已加入自評表');
  });
}

// ---------- 一鍵列印自評表（套附件2 版面） ----------
const BOX = on => on ? '☑' : '☐';
const RAD = on => on ? '●' : '○';
function renderPrint(auto) {
  const { cl, items, todoItems, done, score } = summary();
  const p = state.profile, d = p.disability, g = p.gifted, fi = state.formInfo, rows = activeRows();
  const draft = todoItems.length !== done || !state.profileSaved;
  const special = cl.profileKey !== 'no_special_class';
  const v = x => (x === '' || x == null) ? '　　' : x;
  const r = k => fi.rows[k] || {};
  const stu = k => `前一學年度：${v(r(k).prev)} 人<br>受評學年度：${v(curStudents(k))} 人`;
  const tch = (k, word) => `正式${word}教師：${v(r(k).ft)} 人<br>代理${word}教師：${v(r(k).sub)} 人`;
  const IT = ['不分類', '聽語障', '視障', '情障', '自閉症', '在家教育'], GC = ['一般智能', '學術性向', '其他'];

  // 參、明細：印出全部效標（高中專屬 3-5 除外）
  const all = cl.items.filter(i => RULE[i.code].type !== 'senior_vocational');
  // 總表統計：已上傳佐證 vs 免檢附／不適用（含非本校班型、無個案、主管機關提供）
  // 設特教班型（含單設資優班）依附件2 以 47 項統計，非本校班型的題目算「免檢附／不適用」
  const counted = special ? all : items;
  let nUp = 0, nEx = 0;
  for (const it of counted) {
    const ts = it.tracks.filter(t => t.status !== 'auto_exempt');
    if (it.status === 'auto_exempt' || !ts.length) { nEx++; continue; }
    if (itemStatus(it) !== 'done') continue;
    if (ts.some(t => peek(it.code, t.track)?.mode === 'upload')) nUp++; else nEx++;
  }
  const total = score + (state.formFile ? 0 : cl.formPoints); // 本表核章上傳後即得自評表分數
  const pass = total >= rules.pass_score;

  let detail = '', lastA, lastI;
  for (const it of all) {
    const a = AREA_OF[it.code], ix = IND_OF[it.code], c = CRIT[it.code], ru = RULE[it.code];
    if (a !== lastA) { if (lastA) detail += '</tbody></table>'; detail += `<h3>${'一二三四'[a.code - 1] || a.code}、${esc(a.name)}</h3>
      <table class="pt"><thead><tr><th style="width:34%">評鑑指標／參考效標</th><th style="width:30%">檢核資料（佐證文件）</th><th>學校自評與說明</th></tr></thead><tbody>`; lastA = a; lastI = null; }
    if (ix !== lastI) { detail += `<tr><td colspan="3" class="ind">【評鑑指標】${ix.code} ${esc(ix.text)}</td></tr>`; lastI = ix; }
    detail += `<tr><td><strong>${it.code}</strong> ${esc(c.text)}<div class="sm">【${esc(ru.type_label)}】</div></td>
      <td>${c.evidence.map(e => `<div>□ ${esc(e)}</div>`).join('')}${(c.evidence_notes || []).map(e => `<div>${esc(e)}</div>`).join('')}
        <div class="sm">${esc(c.scoring_note || '')}</div>
        <div class="sm">本校配分：${it.status === 'excluded' ? '不列入（非本校班型）' : fmt(it.points || 0) + ' 分'}</div></td>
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
      <p class="sm">系統依班型判定：${esc(cl.profileLabel)}｜應填效標 ${cl.counts.required} 項、系統自動免檢附 ${cl.counts.auto_exempt} 項。</p>

      <h3>貳、自評結果總表</h3>
      <table class="pt"><tr><td>
        ${special ? `${BOX(true)} 本校為「設有特殊教育班型」學校，${counted.length} 項參考效標自評統計：<br>
          1. 本校適用且已完成上傳佐證資料：計 <u>&nbsp;${nUp}&nbsp;</u> 項參考效標<br>
          2. 免檢附／不適用（含非本校班型、無個案及主管機關提供佐證資料）：計 <u>&nbsp;${nEx}&nbsp;</u> 項參考效標<br>
          3. 上傳本自評表（${cl.formPoints} 分）：${BOX(true)} 已完成（本表核章後上傳）`
        : `${BOX(true)} 本校為「未設特殊教育班」學校，自評統計：<br>
          1. 本校適用且已完成上傳佐證資料：計 <u>&nbsp;${nUp}&nbsp;</u> 項參考效標<br>
          2. 免檢附／不適用（含主管機關提供佐證資料）：計 <u>&nbsp;${nEx}&nbsp;</u> 項參考效標<br>
          3. 上傳本自評表（${cl.formPoints} 分）：${BOX(true)} 已完成（本表核章後上傳）`}<br>
        ★ ${special ? '全校合併自評總分' : '全校自評總分'}：<u>&nbsp;${fmt(total)}&nbsp;</u> 分（滿分 ${fmt(cl.maxScore)} 分，${rules.pass_score} 分通過）<br>
        ★ 自評整體結果：${RAD(pass)} 通過　　${RAD(!pass)} 未通過
        ${draft ? `<br><span class="sm">（草稿：尚有 ${todoItems.length - done} 項未填完，未完成項目先以 0 分計）</span>` : ''}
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
  if (it.status === 'optional') return `${BOX(false)} 已上傳　${BOX(true)} 免檢附／不適用<div class="sm">（未設特教班之非核心效標，本校未自主上傳）</div>`;
  if (!it.tracks.length) return `${BOX(false)} 已上傳　${BOX(true)} 免檢附／不適用<div class="sm">系統依班型判定：${esc(it.reason || (it.status === 'excluded' ? '非本校設置班型，免檢附' : '本校無此班型'))}</div>`;
  return it.tracks.map(t => {
    const head = headOf(t);
    if (t.status === 'auto_exempt') return `${head}${BOX(false)} 已上傳　${BOX(true)} 免檢附／不適用<div class="sm">系統依班型判定：${esc(t.reason)}</div>`;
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
    if (!state.profile.levels.elementary && !state.profile.levels.junior) return alert('請至少勾選一個學制。');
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
if (location.search.includes('reset')) { localStorage.removeItem(STORE_KEY); await clearFiles(); location.replace(location.pathname); }
