// 承辦管理端樣板：進度看板、委員分派與迴避、期限、主管機關佐證、匯出、操作紀錄。
import { loadData, loadDB, saveDB, checklistOf, scoredItems, schoolProgress, selfScore, reviewProgress,
         judgment, esc, fmt, fsize, rocDate, RESULT, TRACK_LABEL, classSummary, toast, isEmail, MAX_SCHOOL_ACCOUNTS } from '../demo/demo-db.js?v=202612020805';
import { putFile, delFile, openPreview } from '../src/file-preview.js?v=202612020805';
import { DEMO, requireRole } from '../src/mode.js?v=202612020805';

const { rules, CRIT, AREA_OF } = await loadData();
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
const TABS = [['board', '進度看板'], ['accounts', '帳號名單'], ['assign', '委員分派與迴避'], ['phases', '期限設定'], ['authority', '主管機關佐證'], ['export', '匯出'], ['log', '操作紀錄']];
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
  pass:   { label: '已判定・通過', tag: '<span class="tag done">通過（試算）</span>' },
  fail:   { label: '已判定・未通過', tag: '<span class="tag fail">未通過（試算）</span>' },
};
function stageOf(x) {
  if (!x.sub.submitted) return 'fill';
  if (!x.a) return 'sub';
  if (!x.rp.complete) return 'review';
  return x.rp.pass ? 'pass' : 'fail';
}
// 正式版第一次使用：資料庫是空的，提供「匯入示範學校」做測試
function renderEmpty() {
  $app.innerHTML = `<div class="card" style="max-width:720px"><h1>資料庫還是空的</h1>
    <p class="muted">正式名單（附件1 的 44 校）之後會從這裡匯入。測試階段可以先匯入 10 所<strong>假的示範學校</strong>與 4 位假委員，看看各畫面運作。</p>
    <div class="btn-row"><button class="btn primary big" id="seed">匯入示範學校（假資料，測試用）</button></div></div>`;
  document.getElementById('seed').onclick = async () => {
    const { generateDB } = await import('../demo/demo-db.js?v=202612020805');
    const g = generateDB(rules);
    await seedDemo();
    toast('已匯入'); route();
  };
}
async function seedDemo() {
  const { generateDB } = await import('../demo/demo-db.js?v=202612020805');
  const g = generateDB(rules);
  for (const k of ['schools', 'submissions', 'reviewers', 'assignments']) Object.assign(db[k], g[k]);   // 合併，不刪現有資料
  Object.assign(db.conflicts, g.conflicts);
  await save(db, ME, '匯入示範學校（假資料）');
}
const seedCard = () => DEMO || Object.keys(db.schools).some(s => /^S\d\d$/.test(s)) ? '' : `<div class="card" style="margin-top:24px">
  <h3>🧪 測試工具</h3><p class="muted">正式名單（附件1）之後會從這裡匯入。測試階段可以先加入 10 所<strong>假的示範學校</strong>與 4 位假委員（不會刪掉現有資料）。</p>
  <button class="btn" id="seed2">匯入示範學校（假資料，測試用）</button></div>`;
function renderBoard() {
  const ids = Object.keys(db.schools);
  if (!DEMO && !ids.length) return renderEmpty();
  const stat = ids.map(sid => {
    const x = { sid, sp: schoolProgress(rules, db, sid), rp: reviewProgress(rules, db, sid), sub: db.submissions[sid], a: db.assignments[sid] };
    x.stage = stageOf(x); return x;
  });
  const count = k => stat.filter(x => x.stage === k).length;
  const nSub = stat.filter(x => x.sub.submitted).length, nAsg = stat.filter(x => x.a).length;
  const nRev = stat.filter(x => x.a && db.overall[x.sid]?.done).length;
  const shown = stat.filter(x => !boardFilter || x.stage === boardFilter);
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  $app.innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="label">受評學校</div><div class="value">${ids.length} 校</div></div>
      <div class="kpi ${nSub === ids.length ? 'ok' : 'warn'}"><div class="label">學校已送出</div><div class="value">${nSub} / ${ids.length}</div><div class="bar"><div style="width:${pct(nSub, ids.length)}%"></div></div></div>
      <div class="kpi ${nAsg === ids.length ? 'ok' : 'warn'}"><div class="label">已分派委員</div><div class="value">${nAsg} / ${ids.length}</div><div class="bar"><div style="width:${pct(nAsg, ids.length)}%"></div></div></div>
      <div class="kpi ${nAsg && nRev === nAsg ? 'ok' : 'warn'}"><div class="label">主審已審完</div><div class="value">${nRev} / ${nAsg}</div><div class="bar"><div style="width:${pct(nRev, nAsg)}%"></div></div></div>
      <div class="kpi ${count('fail') ? 'bad' : 'ok'}"><div class="label">試算 通過／未通過</div><div class="value">${count('pass')} ／ <span style="color:${count('fail') ? 'var(--bad)' : 'inherit'}">${count('fail')}</span></div><div class="small muted">只算已判定完的學校</div></div>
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
  const s = db.schools[sid];
  return `<div class="scard s-${stage}">
    <div class="head"><div class="name">${esc(s.name)}<div class="meta">${s.district}｜${classSummary(s.profile)}</div></div>${STAGE[stage].tag}</div>
    <div class="prog"><div class="row"><span>① 學校填報</span><span>${sp.done} / ${sp.total} 項</span></div>
      <div class="bar"><div style="width:${sp.total ? sp.done / sp.total * 100 : 0}%"></div></div>
      <div class="meta">${sub.submitted ? `✅ 已送出 ${rocDate(sub.submittedAt)}` : '⏳ 尚未送出'}｜自評表${sub.formFile ? '已上傳' : '未上傳'}</div></div>
    <div class="prog"><div class="row"><span>② 委員審閱</span><span>${a ? `${rp.judged} / ${rp.total} 項` : '—'}</span></div>
      <div class="bar blue"><div style="width:${a && rp.total ? rp.judged / rp.total * 100 : 0}%"></div></div>
      <div class="meta">${a ? `主審 ${reviewerName(a.lead)}${a.assist.length ? `｜協審 ${a.assist.map(reviewerName).join('、')}` : ''}${db.overall[sid]?.done ? '｜✓ 主審已標記完成' : ''}` : '尚未分派委員'}</div></div>
    <div class="scores">
      <div><div class="label">學校自評分</div><div class="v">${fmt(selfScore(rules, db, sid))}</div></div>
      <div><div class="label">委員評定分</div><div class="v" style="color:${a && rp.complete ? (rp.pass ? 'var(--ok)' : 'var(--bad)') : 'inherit'}">${a && rp.judged ? fmt(rp.score) : '—'}</div>${a && rp.judged && !rp.complete ? '<div class="label">（審閱中，試算）</div>' : ''}</div>
    </div>
    <div class="foot">
      ${!a ? '<a class="btn" href="#assign">去分派委員</a>' : ''}
      ${sub.submitted ? `<button class="btn" data-unlock="${sid}">解鎖填報</button>` : ''}
      ${a ? `<a class="btn" href="#export" data-rep="${sid}">看報告初稿</a>` : ''}
    </div>
  </div>`;
}
function reviewerCard(r) {
  const ids = Object.keys(db.schools);
  const lead = ids.filter(s => db.assignments[s]?.lead === r.id);
  const assist = ids.filter(s => db.assignments[s]?.assist?.includes(r.id));
  const done = lead.filter(s => db.overall[s]?.done).length;
  const avoid = db.conflicts[r.id] || [];
  return `<div class="scard ${lead.length && done === lead.length ? 's-pass' : lead.length ? 's-review' : ''}">
    <div class="head"><div class="name">${esc(r.name)}<div class="meta">${esc(r.title)}</div></div></div>
    <div class="prog"><div class="row"><span>主審已審完</span><span>${lead.length ? `${done} / ${lead.length} 校` : '未分派'}</span></div>
      <div class="bar"><div style="width:${lead.length ? done / lead.length * 100 : 0}%"></div></div></div>
    <div><div class="meta">主審學校</div><div class="chips">${lead.map(s => `<span class="chip ${db.overall[s]?.done ? 'ok' : ''}">${db.overall[s]?.done ? '✓ ' : ''}${esc(db.schools[s].name)}</span>`).join('') || '<span class="meta">—</span>'}</div></div>
    <div><div class="meta">協審學校</div><div class="chips">${assist.map(s => `<span class="chip">${esc(db.schools[s].name)}</span>`).join('') || '<span class="meta">—</span>'}</div></div>
    ${avoid.length ? `<div class="meta">迴避：${avoid.map(s => esc(db.schools[s].name)).join('、')}</div>` : ''}
  </div>`;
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
      個人 Gmail 也可以，<strong>每校最多 ${MAX_SCHOOL_ACCOUNTS} 個帳號</strong>。人員異動時直接把 email 改掉即可，改完自動儲存。${DEMO ? '（以下都是假 email）' : ''}</p>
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

// ---------- 委員分派與迴避 ----------
function renderAssign() {
  const ids = Object.keys(db.schools), revs = Object.values(db.reviewers);
  const avoid = (rid, sid) => db.conflicts[rid]?.includes(sid);
  $app.innerHTML = `
    <div class="card"><h1>委員分派與迴避</h1>
      <p class="muted">每校指定 1 位<strong>主審</strong>（做最後判定），可加協審。設定為「迴避」的委員，系統不會讓他被分派到該校（評鑑計畫拾參：利益迴避）。</p></div>
    <div class="card" style="padding:0;overflow:auto">
      <div style="padding:16px 20px 0"><h2>① 迴避設定</h2><p class="hint">勾選＝這位委員要迴避這所學校（例如曾在該校服務、親屬任職）。</p></div>
      <table class="sum"><thead><tr><th style="width:160px">委員</th><th>要迴避的學校</th></tr></thead><tbody>
      ${revs.map(r => `<tr><td><strong>${r.name}</strong><div class="small muted">${r.title}</div></td><td>
        ${ids.map(sid => `<label class="chk"><input type="checkbox" data-avoid="${r.id}|${sid}" ${avoid(r.id, sid) ? 'checked' : ''}>${esc(db.schools[sid].name)}</label>`).join('')}
      </td></tr>`).join('')}</tbody></table>
    </div>
    <div class="card" style="padding:0;overflow:auto">
      <div style="padding:16px 20px 0"><h2>② 分派學校</h2></div>
      <table class="sum"><thead><tr><th style="width:180px">學校</th><th style="width:200px">主審</th><th>協審（可複選）</th></tr></thead><tbody>
      ${ids.map(sid => { const a = db.assignments[sid] || { lead: '', assist: [] }; return `<tr>
        <td><strong>${esc(db.schools[sid].name)}</strong><div class="small muted">${db.schools[sid].district}</div></td>
        <td><select data-lead="${sid}"><option value="">（未分派）</option>
          ${revs.map(r => `<option value="${r.id}" ${a.lead === r.id ? 'selected' : ''} ${avoid(r.id, sid) ? 'disabled' : ''}>${r.name}${avoid(r.id, sid) ? '（迴避）' : ''}</option>`).join('')}</select></td>
        <td>${revs.map(r => { const blocked = avoid(r.id, sid) || a.lead === r.id;
            return `<label class="chk ${avoid(r.id, sid) ? 'blocked' : ''}"><input type="checkbox" data-assist="${sid}|${r.id}" ${a.assist.includes(r.id) ? 'checked' : ''} ${blocked ? 'disabled' : ''}>${r.name}${avoid(r.id, sid) ? '（迴避）' : ''}</label>`; }).join('')}</td>
      </tr>`; }).join('')}</tbody></table>
    </div>`;
  $app.querySelectorAll('[data-avoid]').forEach(el => el.onchange = () => {
    const [rid, sid] = el.dataset.avoid.split('|');
    db.conflicts[rid] ??= [];
    if (el.checked) {
      const a = db.assignments[sid];
      if (a && (a.lead === rid || a.assist.includes(rid))) {
        if (!confirm(`${reviewerName(rid)} 目前已被分派到 ${db.schools[sid].name}。設為迴避會把他從這所學校移除，確定嗎？`)) { el.checked = false; return; }
        if (a.lead === rid) a.lead = ''; a.assist = a.assist.filter(x => x !== rid);
      }
      db.conflicts[rid].push(sid);
    } else db.conflicts[rid] = db.conflicts[rid].filter(x => x !== sid);
    save(db, ME, `${reviewerName(rid)} 對 ${db.schools[sid].name} ${el.checked ? '設為迴避' : '取消迴避'}`); renderAssign();
  });
  $app.querySelectorAll('[data-lead]').forEach(el => el.onchange = () => {
    const sid = el.dataset.lead;
    db.assignments[sid] ??= { lead: '', assist: [] };
    db.assignments[sid].lead = el.value;
    db.assignments[sid].assist = db.assignments[sid].assist.filter(x => x !== el.value);
    if (!el.value && !db.assignments[sid].assist.length) delete db.assignments[sid];
    save(db, ME, `${db.schools[sid].name} 主審設為 ${reviewerName(el.value)}`); toast('已儲存'); renderAssign();
  });
  $app.querySelectorAll('[data-assist]').forEach(el => el.onchange = () => {
    const [sid, rid] = el.dataset.assist.split('|');
    db.assignments[sid] ??= { lead: '', assist: [] };
    const a = db.assignments[sid];
    a.assist = el.checked ? [...a.assist, rid] : a.assist.filter(x => x !== rid);
    save(db, ME, `${db.schools[sid].name} ${el.checked ? '加入' : '移除'}協審 ${reviewerName(rid)}`); toast('已儲存');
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
    db.authorityEvidence[sid] ??= {}; (db.authorityEvidence[sid][c] ??= []).push({ id: await putFile(f), name: f.name, size: f.size });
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
        <span class="hint">每校一列：班型、自評分、委員評定分、通過與否、不符合項目。</span>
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
  for (const it of scoredItems(checklistOf(rules, db, sid))) for (const t of it.tracks) {
    const j = judgment(db, sid, it.code, t.track);
    if (j?.result === 'fail') out.push({ code: it.code, track: t.track, comment: j.comment });
  }
  return out;
}
function renderReport() {
  const sid = reportSid, s = db.schools[sid], rp = reviewProgress(rules, db, sid), a = db.assignments[sid], ov = db.overall[sid] || {};
  const fails = failsOf(sid);
  document.getElementById('report').innerHTML = `
    <h1>雲林縣 ${db.year} 學年度國民中小學特殊教育評鑑<br>評鑑報告（初稿）</h1>
    <table><tr><th style="width:120px">受評學校</th><td>${esc(s.name)}</td><th style="width:100px">行政區</th><td>${s.district}</td></tr>
      <tr><th>班型</th><td colspan="3">${classSummary(s.profile)}</td></tr>
      <tr><th>評鑑委員</th><td colspan="3">主審：${reviewerName(a.lead)}${a.assist.length ? '；協審：' + a.assist.map(reviewerName).join('、') : ''}</td></tr>
      <tr><th>評定分數</th><td>${fmt(rp.score)} 分</td><th>評鑑結果</th><td><strong>${rp.complete ? (rp.pass ? '通過' : '未通過') : '（審閱尚未完成）'}</strong></td></tr></table>
    <h3>一、綜合意見</h3><p>${ov.text ? esc(ov.text).replace(/\n/g, '<br>') : '（主審尚未撰寫）'}</p>
    <h3>二、不符合之參考效標與具體意見</h3>
    ${fails.length ? `<table><tr><th style="width:80px">效標</th><th style="width:110px">評鑑項目</th><th>具體意見</th></tr>
      ${fails.map(f => `<tr><td>${f.code}${f.track !== 'shared' ? `<br><span style="font-size:.85rem">${TRACK_LABEL[f.track]}</span>` : ''}</td><td>${esc(AREA_OF[f.code].name)}</td><td>${esc(f.comment || '')}</td></tr>`).join('')}</table>`
      : '<p>無。</p>'}
    <p style="margin-top:24px;font-size:.9rem">※ 學校如對初稿有異議，得於收到後 14 日內提出申復（以 1 次為限）。</p>`;
}
function downloadCSV() {
  const head = ['學校', '行政區', '班型', '學校送出', '自評分', '委員評定分', '評鑑結果', '不符合效標'];
  const lines = [head];
  for (const sid of Object.keys(db.schools)) {
    const s = db.schools[sid], rp = reviewProgress(rules, db, sid), a = db.assignments[sid];
    lines.push([s.name, s.district, classSummary(s.profile), db.submissions[sid].submitted ? '是' : '否', fmt(selfScore(rules, db, sid)),
      a ? fmt(rp.score) : '', a && rp.complete ? (rp.pass ? '通過' : '未通過') : '審閱中', failsOf(sid).map(f => f.code).join(' ')]);
  }
  const csv = '﻿' + lines.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const el = Object.assign(document.createElement('a'), { href: url, download: `${db.year}學年度特教評鑑結果總表_示範.csv` });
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
  const tab = location.hash.slice(1) || 'board';
  chrome(tab);
  ({ board: renderBoard, accounts: renderAccounts, assign: renderAssign, phases: renderPhases, authority: renderAuthority, export: renderExport, log: renderLog }[tab] || renderBoard)();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
