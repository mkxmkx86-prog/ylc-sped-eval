// 委員端審閱樣板。判定只有「符合／不符合／不適用」；不計分，本校適用效標全部符合才通過（2026-12-10 採幼兒園基礎評鑑模式）。
// 委員分工（2026-12-03 縣府承辦說明）：同組 4 位委員，每人負責一個評鑑大項；同校其他大項可看不可改；
// 最後開確認會議，由承辦定案，定案後委員不能再改。
import { loadData, loadDB, saveDB, checklistOf, activeItems, schoolProgress, selfFails, reviewProgress, resultText,
         judgment, esc, fmt, fsize, rocDate, RESULT, TRACK_LABEL, classSummary, toast,
         AREAS, areaOfCode, areasOf, isFinal, areaDone } from '../demo/demo-db.js?v=202612110251';

import { critGridHtml, dataRangeText } from '../src/ui-cards.js?v=202612110251';
import { previewInto, openPreview } from '../src/file-preview.js?v=202612110251';
import { DEMO as IS_DEMO, notYet } from '../src/mode.js?v=202612110251';
if (!IS_DEMO) notYet(document.getElementById('app'), '委員審閱');

const { rules, ind, CRIT, IND_OF, AREA_OF, RULE } = await loadData();
const critGrid = (items, info) => critGridHtml(items, info, { AREA_OF, CRIT });
const AREA_NAME = Object.fromEntries(ind.areas.map(a => [a.code, a.name]));
const db = loadDB(rules);
const RANGE = dataRangeText(rules, db.year ?? 116);
const WHO_KEY = 'ylc-sped-eval-demo-reviewer';
// 測試指引可用 ?demo&r=R2 直接指定示範委員身分
const askR = new URLSearchParams(location.search).get('r');
if (askR && db.reviewers[askR]) localStorage.setItem(WHO_KEY, askR);
let me = localStorage.getItem(WHO_KEY) || 'R1';
const $app = document.getElementById('app');
const SELF = { pass: '符合', fail: '不符合', na: '不適用' };
const MODE = { upload: '已上傳佐證', exempt: '免檢附／不適用', authority: '由主管機關提供佐證' };

// ---------- 身分 ----------
const whoSel = document.getElementById('who');
whoSel.innerHTML = Object.values(db.reviewers).map(r => `<option value="${r.id}" ${r.id === me ? 'selected' : ''}>${r.name}（${r.title}）</option>`).join('');
whoSel.onchange = () => { me = whoSel.value; localStorage.setItem(WHO_KEY, me); location.hash = '#list'; route(); };

const myAreas = sid => areasOf(db, sid, me);
const mySchools = () => Object.keys(db.assignments).filter(sid => db.schools[sid] && myAreas(sid).length);
const areaTag = sid => `<span class="role-tag lead">負責第 ${myAreas(sid).join('、')} 大項</span>`;
const whoOf = (sid, a) => db.reviewers[db.assignments[sid]?.areas?.[a]]?.name || '（未分派）';
const canEdit = (sid, code) => myAreas(sid).includes(areaOfCode(code)) && !isFinal(db, sid);
/** 我負責的大項的進度（判定數、是否都標記完成） */
function myProg(sid) {
  const r = { judged: 0, total: 0 };
  for (const a of myAreas(sid)) { const p = reviewProgress(rules, db, sid, a); r.judged += p.judged; r.total += p.total; }
  r.complete = r.judged === r.total; r.done = myAreas(sid).every(a => areaDone(db, sid, a));
  return r;
}

function crumbs(parts) {
  document.getElementById('crumbs').innerHTML = parts.map(([href, label], k) =>
    `<a href="${href}" class="${k === parts.length - 1 ? 'active' : ''}"><span class="n">${k === 0 ? '⌂' : k}</span>${label}</a>`).join('');
}

// ---------- 我負責的學校 ----------
let filt = { district: '', status: '' };
function renderList() {
  crumbs([['#list', '我負責的學校']]);
  const ids = mySchools();
  const districts = [...new Set(ids.map(s => db.schools[s].district))];
  const rows = ids.filter(sid => {
    const mp = myProg(sid);
    if (filt.district && db.schools[sid].district !== filt.district) return false;
    if (filt.status === 'todo' && mp.done) return false;
    if (filt.status === 'done' && !mp.done) return false;
    return true;
  });
  $app.innerHTML = `
    <div class="card">
      <h1>${esc(db.reviewers[me].name)}，您好</h1>
      <p class="muted">${db.year} 學年度 ${esc(db.group)}。審閱期間：${rocDate(db.phases[2].start)}～${rocDate(db.phases[2].end)}。
      您負責各校的<strong>${[...new Set(ids.flatMap(myAreas))].sort().map(a => `第 ${a} 大項「${esc(AREA_NAME[a])}」`).join('、') || '（尚未分派）'}</strong>，只要判定這一大項；
      同校其他大項可以看、不能改。全部委員判定完後，開確認會議，由承辦定案。</p>
    </div>
    <div class="filters">
      <label>行政區 <select id="fd"><option value="">全部</option>${districts.map(d => `<option ${filt.district === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
      <label>審閱狀態 <select id="fs"><option value="">全部</option><option value="todo" ${filt.status === 'todo' ? 'selected' : ''}>還沒審完</option><option value="done" ${filt.status === 'done' ? 'selected' : ''}>已審完</option></select></label>
      <span class="muted">共 ${rows.length} 校</span>
    </div>
    ${RANGE ? `<div class="range-note">📅 <span>${db.year} 學年度受評學校的佐證資料時間範圍：<strong>${RANGE}</strong><br><span class="small">（依實施計畫「柒、評鑑範圍」；超出範圍的資料不列入評鑑）</span></span></div>` : ''}
    <div class="kpis">
      <div class="kpi"><div class="label">我負責的學校</div><div class="value">${ids.length} 校</div></div>
      <div class="kpi ${ids.every(s => myProg(s).done) ? 'ok' : 'warn'}"><div class="label">我的大項已完成</div><div class="value">${ids.filter(s => myProg(s).done).length} / ${ids.length} 校</div></div>
      <div class="kpi gray"><div class="label">審閱截止</div><div class="value" style="font-size:1.5rem">${rocDate(db.phases[2].end)}</div></div>
    </div>
    <div class="cards">
      ${rows.map(sid => {
        const s = db.schools[sid], sub = db.submissions[sid], sp = schoolProgress(rules, db, sid), rp = reviewProgress(rules, db, sid), mp = myProg(sid);
        const fin = isFinal(db, sid);
        const stage = fin || mp.done ? 'pass' : mp.judged ? 'review' : 'fill';
        const verdict = fin ? '<span class="tag done">已定案</span>' : mp.done ? '<span class="tag done">✓ 我的大項已完成</span>'
                      : mp.judged ? '<span class="tag partial">審閱中</span>' : '<span class="tag todo">還沒開始</span>';
        return `<div class="scard s-${stage}">
          <div class="head"><div class="name">${esc(s.name)}${areaTag(sid)}<div class="meta">${s.district}｜${classSummary(s.profile)}</div></div>${verdict}</div>
          <div class="prog"><div class="row"><span>我的大項判定進度</span><span>${mp.judged} / ${mp.total} 項</span></div>
            <div class="bar blue"><div style="width:${mp.total ? mp.judged / mp.total * 100 : 0}%"></div></div>
            <div class="meta">全校四大項：已判定 ${rp.judged} / ${rp.total} 項${rp.fails ? `｜<span class="err">不符合 ${rp.fails} 項</span>` : ''}</div></div>
          <div class="scores">
            <div><div class="label">學校自評不符合</div><div class="v">${selfFails(rules, db, sid)} 項</div></div>
            <div><div class="label">委員判定不符合</div><div class="v">${rp.judged ? rp.fails + ' 項' : '—'}</div></div>
          </div>
          <div class="meta">學校${sub.submitted ? '✅ 已送出' : '⏳ 未送出'}（填報 ${sp.done}/${sp.total} 項）</div>
          <div class="foot"><a class="btn primary" href="#review/${sid}">${fin ? '查看判定' : mp.judged ? '繼續審閱' : '開始審閱'}</a><a class="btn" href="#school/${sid}">總覽與大項意見</a></div>
        </div>`;
      }).join('') || '<div class="card muted">沒有符合條件的學校。</div>'}
    </div>`;
  document.getElementById('fd').onchange = e => { filt.district = e.target.value; renderList(); };
  document.getElementById('fs').onchange = e => { filt.status = e.target.value; renderList(); };
}

// ---------- 逐項審閱 ----------
let currentFile = null, curFiles = [];
function itemReviewStatus(sid, it) {
  if (it.status !== 'required') return 'na';
  const js = it.tracks.filter(t => t.status !== 'auto_exempt').map(t => judgment(db, sid, it.code, t.track)?.result);
  if (js.every(Boolean)) return js.includes('fail') ? 'fail' : 'done';
  return js.some(Boolean) ? 'partial' : 'todo';
}
const DOT = { done: '●', partial: '◐', todo: '○', na: '—', fail: '✕' };

function renderReview(sid, code) {
  if (!myAreas(sid).length) { location.hash = '#list'; return; }
  const cl = checklistOf(rules, db, sid), items = activeItems(cl);
  const mine = items.filter(i => myAreas(sid).includes(areaOfCode(i.code)));
  if (!code || !items.find(i => i.code === code)) code = (mine.find(i => ['todo', 'partial'].includes(itemReviewStatus(sid, i))) || mine[0] || items[0]).code;
  const idx = items.findIndex(i => i.code === code), it = items[idx];
  const s = db.schools[sid];
  crumbs([['#list', '我負責的學校'], [`#school/${sid}`, s.name], [`#review/${sid}/${code}`, `逐項審閱 ${code}`]]);
  $app.innerHTML = `<div id="scorebar"></div><div class="review"><aside class="toc" id="toc"></aside><section id="panel"></section></div>`;
  renderScorebar(sid);
  renderToc(sid, items, code);
  renderPanel(sid, it, items[idx - 1], items[idx + 1]);
}

function renderScorebar(sid) {
  const rp = reviewProgress(rules, db, sid), s = db.schools[sid], mp = myProg(sid);
  document.getElementById('scorebar').innerHTML = `<div class="scorebar">
    <div><strong style="font-size:1.15rem">${esc(s.name)}</strong>${areaTag(sid)}${isFinal(db, sid) ? '<span class="tag done" style="margin-left:6px">已定案</span>' : ''}<div class="small muted">${classSummary(s.profile)}</div></div>
    <div class="kv"><div class="small muted">我的大項已判定</div><div class="big">${mp.judged} / ${mp.total}</div></div>
    <div class="kv"><div class="small muted">全校已判定</div><div class="big">${rp.judged} / ${rp.total}</div></div>
    <div class="kv"><div class="small muted">全校判定不符合</div><div class="big" style="color:${rp.fails ? 'var(--bad)' : 'inherit'}">${rp.fails} 項</div></div>
    <div class="kv"><div class="small muted">結果</div><div class="big" style="color:${rp.complete ? (rp.pass ? 'var(--ok)' : 'var(--bad)') : 'inherit'}">${resultText(rp, isFinal(db, sid))}</div></div>
    <div class="small muted">本校適用的效標全部「符合」（或「不適用」）才通過｜依班型免檢附的效標不列出</div>
  </div>`;
}

function renderToc(sid, items, code) {
  let html = `<div class="toc-head"><strong>效標目錄</strong><div class="small muted">● 已判定　◐ 部分　○ 未判定　✕ 有不符合<br>只列本校適用的效標</div></div>`;
  let lastA, lastI;
  for (const it of items) {
    const a = AREA_OF[it.code], i = IND_OF[it.code], st = itemReviewStatus(sid, it);
    if (a !== lastA) { html += `<div class="area">${a.code}、${esc(a.name)}${myAreas(sid).includes(a.code) ? '<span class="mine">我負責</span>' : `<span class="whose">（${esc(whoOf(sid, a.code))}）</span>`}</div>`; lastA = a; }
    if (i !== lastI) { html += `<div class="ind">指標 ${i.code}</div>`; lastI = i; }
    html += `<button class="item ${it.code === code ? 'current' : ''} ${myAreas(sid).includes(a.code) ? '' : 'other'}" data-go="${sid}/${it.code}">
      <span class="dot ${st}">${DOT[st]}</span><span class="code">${it.code}</span><span class="snip">${esc(CRIT[it.code].text)}</span></button>`;
  }
  const toc = document.getElementById('toc'), keep = toc.scrollTop;
  toc.innerHTML = html;
  if (keep) toc.scrollTop = keep;
  else { const cur = toc.querySelector('.current'); if (cur) toc.scrollTop = cur.offsetTop - toc.clientHeight / 3; }
}

function filesOf(sid, code, track, a) {
  if (a?.mode === 'authority') return (db.authorityEvidence[sid]?.[code] || []).map(f => ({ ...f, desc: '主管機關提供' }));
  return a?.files || [];
}

function renderPanel(sid, it, prev, next) {
  const c = CRIT[it.code], r = RULE[it.code], i = IND_OF[it.code];
  const sub = db.submissions[sid];
  const allFiles = [];
  const schoolSide = it.tracks.map(t => {
        if (t.status === 'auto_exempt') return `<div class="sch-track"><strong>${TRACK_LABEL[t.track]}</strong>：依班型免檢附／不適用（${esc(t.reason)}），不需判定</div>`;
        const a = sub.answers[it.code]?.[t.track];
        const files = filesOf(sid, it.code, t.track, a);
        files.forEach(f => allFiles.push({ ...f, track: t.track }));
        return `<div class="sch-track">
          ${it.tracks.length > 1 || t.track !== 'shared' ? `<strong>${TRACK_LABEL[t.track]}</strong>` : ''}
          ${!a ? '<p class="err">學校尚未填寫</p>' : `
          <div class="kvline"><span class="k">佐證方式</span><span>${MODE[a.mode] || '—'}</span></div>
          ${a.mode === 'exempt' ? `<div class="kvline"><span class="k">免附理由</span><span>${esc(a.reason)}</span></div>` : ''}
          <div class="kvline"><span class="k">學校自評</span><span>${a.self ? (a.self === 'fail' ? `<span class="err">${SELF[a.self]}</span>` : SELF[a.self]) : '—'}</span></div>
          ${a.note ? `<div class="kvline"><span class="k">補充說明</span><span>${esc(a.note)}</span></div>` : ''}
          ${files.map(f => `<button class="filebtn" data-file="${esc(f.name)}">📄 <span style="flex:1"><strong>${esc(f.name)}</strong><br><span class="small muted">${esc(f.desc || '')} ${fsize(f.size)}</span></span><span class="small">預覽 ›</span></button>`).join('')}
          ${a.mode === 'authority' && !files.length ? '<p class="hint">主管機關尚未提供佐證。</p>' : ''}`}
        </div>`;
      }).join('');
  curFiles = allFiles;
  if (!allFiles.find(f => f.name === currentFile)) currentFile = allFiles[0]?.name || null;

  document.getElementById('panel').innerHTML = `
    <div class="card">
      <div class="crit-head">
        <div class="code">${it.code}</div>
        <div style="flex:1"><div class="small muted">指標 ${i.code}　${esc(i.text)}</div><div class="crit-text">${esc(c.text)}</div></div>
        <div class="small muted" style="text-align:right">${esc(r.type_label)}</div>
      </div>
      <details class="evidence" style="margin-top:10px"><summary style="cursor:pointer;min-height:36px"><strong>📋 檢核資料（學校應提供的佐證）</strong></summary>
        <ul>${c.evidence.map(e => `<li>${esc(e.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ul>${(c.evidence_notes || []).map(e => `<p class="small" style="margin:6px 0 0"><strong>${esc(e)}</strong></p>`).join('')}</details>
      <div class="split">
        <div class="box"><h3>🏫 學校填報</h3>${RANGE ? `<p class="range-line">📅 資料範圍 ${RANGE}，超出範圍的資料不列入評鑑</p>` : ''}${schoolSide}</div>
        <div class="pdf" id="pdf"></div>
      </div>
      ${judgeHtml(sid, it)}
      <div class="pager">
        ${prev ? `<button class="btn big" data-go="${sid}/${prev.code}">← 上一項 ${prev.code}</button>` : '<span></span>'}
        <span class="saved" id="saved"></span>
        ${next ? `<button class="btn primary big" data-go="${sid}/${next.code}">下一項 ${next.code} →</button>`
               : `<a class="btn primary big" href="#school/${sid}">完成，前往總覽與大項意見 →</a>`}
      </div>
    </div>`;
  renderPdf();
  bindPanel(sid, it);
}

function renderPdf() {
  const el = document.getElementById('pdf');
  const f = curFiles.find(x => x.name === currentFile);
  if (f) { el.classList.add('live'); return previewInto(el, f); }
  el.classList.remove('live');
  el.innerHTML = `<div class="empty">這一項沒有上傳檔案<br><span class="small">（免檢附、主管機關未提供，或學校尚未上傳）</span></div>`;
}

function judgeHtml(sid, it) {
  const tracks = it.tracks.filter(t => t.status !== 'auto_exempt');
  const area = areaOfCode(it.code), edit = canEdit(sid, it.code);
  const head = t => tracks.length > 1 || t.track !== 'shared' ? `<div class="q">${TRACK_LABEL[t.track]}</div>` : '';
  if (!edit) {
    return `<div class="lock-note"><strong>🔒 ${isFinal(db, sid) ? '本校已定案，不能再修改' : `本項屬第 ${area} 大項，由 ${esc(whoOf(sid, area))} 判定；您可以參考，不能修改`}</strong>
      ${tracks.map(t => { const j = judgment(db, sid, it.code, t.track) || {};
        return `<div class="judge-track">${head(t)}<div class="readonly-judge">判定：<strong>${j.result ? RESULT[j.result] : '尚未判定'}</strong>${j.comment ? `<br>意見：${esc(j.comment)}` : ''}${j.meeting ? '<br><span class="small muted">（確認會議調整）</span>' : ''}</div></div>`; }).join('')}
      </div>`;
  }
  return `<div class="judge"><h3>🧑‍⚖️ 委員判定（第 ${area} 大項，由您負責）</h3>
    ${tracks.map(t => {
      const j = judgment(db, sid, it.code, t.track) || {};
      const name = `j-${it.code}-${t.track}`;
      return `<div class="judge-track">${head(t)}
        <div class="choices">
          ${['pass', 'fail', 'na'].map(v => `<label class="choice ${v === 'pass' ? 'pass' : v === 'fail' ? 'fail' : ''}"><input type="radio" name="${name}" value="${v}" data-track="${t.track}" ${j.result === v ? 'checked' : ''}><span>${RESULT[v]}</span></label>`).join('')}
        </div>
        <div class="q">具體意見 ${j.result === 'fail' ? '<span class="err">（判定不符合時必填，會寫進報告）</span>' : '<span class="hint">（選填）</span>'}</div>
        <textarea data-comment="${t.track}" placeholder="請具體寫出符合或不符合的理由，以及建議">${esc(j.comment || '')}</textarea>
      </div>`;
    }).join('')}
  </div>`;
}

function bindPanel(sid, it) {
  const panel = document.getElementById('panel');
  const touch = (code, track) => {
    db.judgments[sid] ??= {}; db.judgments[sid][code] ??= {};
    return db.judgments[sid][code][track] ??= { result: null, comment: '' };
  };
  const after = (full, what) => {
    // 改了判定，該大項的「審閱完成」標記自動取消，請委員重新確認（第三方檢視 C13）
    const ar = db.areaReview[sid]?.[areaOfCode(it.code)];
    if (full && ar?.done) { ar.done = false; what += '（已自動取消該大項的完成標記）'; setTimeout(() => alert('您改了判定，這一大項的「審閱完成」已自動取消，全部確認後請再按一次「標記完成」。'), 0); }
    saveDB(db, db.reviewers[me].name, what);
    document.getElementById('saved').textContent = '✓ 已自動儲存 ' + new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' });
    renderScorebar(sid);
    renderToc(sid, activeItems(checklistOf(rules, db, sid)), it.code);
    if (full) { const sv = document.getElementById('saved').textContent; renderPanel(sid, it, ...neighbors(sid, it.code)); document.getElementById('saved').textContent = sv; }
  };
  panel.querySelectorAll('.judge input[type=radio]').forEach(el => el.addEventListener('change', () => {
    touch(it.code, el.dataset.track).result = el.value; touch(it.code, el.dataset.track).by = me;
    after(true, `${db.schools[sid].name} ${it.code} 判定為「${RESULT[el.value]}」`);
  }));
  panel.querySelectorAll('[data-comment]').forEach(el => el.addEventListener('input', () => {
    touch(it.code, el.dataset.comment).comment = el.value; after(false);
  }));
  panel.querySelectorAll('.filebtn').forEach(el => {
    el.classList.toggle('on', el.dataset.file === currentFile);
    el.addEventListener('click', () => {
      currentFile = el.dataset.file; renderPdf();
      panel.querySelectorAll('.filebtn').forEach(b => b.classList.toggle('on', b.dataset.file === currentFile));
    });
  });
}
function neighbors(sid, code) {
  const items = activeItems(checklistOf(rules, db, sid)), k = items.findIndex(i => i.code === code);
  return [items[k - 1], items[k + 1]];
}

// ---------- 學校總覽＋大項意見 ----------
function renderSchool(sid) {
  const my = myAreas(sid);
  if (!my.length) { location.hash = '#list'; return; }
  const s = db.schools[sid], sub = db.submissions[sid], cl = checklistOf(rules, db, sid), rp = reviewProgress(rules, db, sid);
  const fin = isFinal(db, sid);
  crumbs([['#list', '我負責的學校'], [`#school/${sid}`, s.name]]);
  const fails = [];
  for (const it of activeItems(cl)) for (const t of it.tracks) {
    if (t.status === 'auto_exempt') continue;
    const j = judgment(db, sid, it.code, t.track);
    if (j?.result === 'fail') fails.push({ code: it.code, track: t.track, comment: j.comment });
  }
  const ar = a => db.areaReview[sid]?.[a] || {};
  $app.innerHTML = `
    <div class="card">
      <h1>${esc(s.name)} ${areaTag(sid)}</h1>
      <p class="muted">${s.district}｜${classSummary(s.profile)}｜學制：${[s.profile.levels.elementary && '國小', s.profile.levels.junior && '國中', s.profile.levels.senior && (s.profile.levels.vocational ? '高中（含服務群科）' : '高中')].filter(Boolean).join('、')}</p>
      <p class="small muted">${AREAS.map(a => `第 ${a} 大項：${esc(whoOf(sid, a))}${areaDone(db, sid, a) ? ' ✓' : ''}`).join('｜')}</p>
      ${fin ? `<div class="lock-note">🔒 本校已於 ${rocDate(db.final[sid].at)} 經確認會議定案，不能再修改。</div>` : ''}
      <div class="btn-row"><a class="btn primary big" href="#review/${sid}">${fin ? '查看逐項判定' : myProg(sid).judged ? '繼續逐項審閱' : '開始逐項審閱'} →</a></div>
    </div>
    <div class="stats">
      <div class="stat"><div class="label">學校自評不符合</div><div class="value">${selfFails(rules, db, sid)} 項</div><div class="small muted">學校${sub.submitted ? '已送出' : '尚未送出'}｜自評表${sub.formFile ? '已上傳' : '未上傳'}</div>
        ${sub.formFile ? '<button class="btn" data-formpv style="margin-top:8px">👁 看學校自評表（核章版）</button>' : ''}</div>
      <div class="stat"><div class="label">全校審閱進度</div><div class="value">${rp.judged} / ${rp.total}</div><div class="small muted">本校適用的效標（免檢附的不列入）</div></div>
      <div class="stat"><div class="label">委員判定不符合</div><div class="value" style="color:${rp.fails ? 'var(--bad)' : 'inherit'}">${rp.fails} 項</div><div class="small muted">有任何一項不符合即未通過</div></div>
      <div class="stat"><div class="label">結果</div><div class="value">${fin ? (rp.pass ? '通過' : '未通過') : rp.complete ? resultText(rp, false) : '待確認會議'}</div><div class="small muted">${fin ? '已定案' : '由承辦於確認會議後定案'}</div></div>
    </div>
    <h2 style="margin-top:8px">逐項判定一覽 <span class="small muted">（點卡片可直接去看那一項；您只能判定自己負責的大項）</span></h2>
    <div class="legend"><span><i style="background:var(--ok)"></i>符合／不適用</span><span><i style="background:var(--bad)"></i>不符合</span>
      <span><i style="background:#e59a2f"></i>判定一半</span><span><i style="background:#c3ccd6"></i>還沒判定</span><span><i style="background:repeating-linear-gradient(135deg,#e4e7eb 0 4px,#b8bec6 4px 8px);border:1px dashed #5b6470"></i>依班型免檢附（灰色斜紋）</span></div>
    ${critGrid(cl.items, it => {
      const st = itemReviewStatus(sid, it);
      const res = it.tracks.filter(t => t.status !== 'auto_exempt').map(t => {
        const r = judgment(db, sid, it.code, t.track)?.result;
        return (it.tracks.length > 1 ? (t.track === 'gifted' ? '資優：' : '身障：') : '') + (r ? RESULT[r] : '未判定');
      }).join('｜');
      return { st, href: st === 'na' ? `#school/${sid}` : `#review/${sid}/${it.code}`, sub: st === 'na' ? '— 免檢附／不適用' : res };
    })}
    <div class="card"><h2>判定為「不符合」的效標（四大項）</h2>
      ${fails.length ? `<table class="sum"><thead><tr><th style="width:90px">效標</th><th style="width:150px">類別</th><th style="width:110px">負責委員</th><th>具體意見</th></tr></thead><tbody>
        ${fails.map(f => `<tr><td><a href="#review/${sid}/${f.code}">${f.code}</a></td><td>${TRACK_LABEL[f.track]}</td><td>${esc(whoOf(sid, areaOfCode(f.code)))}</td><td>${f.comment ? esc(f.comment) : '<span class="err">尚未寫意見</span>'}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">目前沒有。</p>'}</div>
    ${my.map(a => {
      const p = reviewProgress(rules, db, sid, a), d = areaDone(db, sid, a);
      return `<div class="card"><h2>我負責的大項意見：第 ${a} 大項　${esc(AREA_NAME[a])}</h2>
        <p class="hint">寫這一大項的特色優點、需要改進的地方與具體建議。確認會議時承辦會整合四大項意見寫進報告。</p>
        <textarea data-atext="${a}" style="min-height:150px" ${fin ? 'disabled' : ''}>${esc(ar(a).text || '')}</textarea>
        <div class="btn-row" style="margin-top:14px">
          <button class="btn primary big" data-adone="${a}" ${fin || !p.complete ? 'disabled' : ''}>${d ? '✓ 已標記本大項完成（點一下取消）' : '標記本大項審閱完成'}</button>
          ${!p.complete && !fin ? `<span class="hint">本大項還有 ${p.total - p.judged} 項沒判定，全部判定後才能標記完成。</span>` : ''}
        </div><span class="saved" data-saved="${a}"></span></div>`;
    }).join('')}
    ${AREAS.filter(a => !my.includes(a) && ar(a).text).map(a => `<div class="card"><h3>第 ${a} 大項意見（${esc(whoOf(sid, a))}）</h3>
      <div class="readonly-judge">${esc(ar(a).text).replace(/\n/g, '<br>')}</div></div>`).join('')}`;
  $app.querySelector('[data-formpv]')?.addEventListener('click', () => openPreview({ ...sub.formFile, desc: `${s.name}｜學校上傳的自評表（請確認有承辦人、主任、校長核章）` }));
  const touch = a => { db.areaReview[sid] ??= {}; return db.areaReview[sid][a] ??= { text: '', done: false }; };
  $app.querySelectorAll('[data-atext]').forEach(el => el.addEventListener('input', () => {
    touch(el.dataset.atext).text = el.value; saveDB(db);
    $app.querySelector(`[data-saved="${el.dataset.atext}"]`).textContent = '✓ 已自動儲存';
  }));
  $app.querySelectorAll('[data-adone]').forEach(el => el.addEventListener('click', () => {
    const a = el.dataset.adone, x = touch(a);
    x.done = !x.done; saveDB(db, db.reviewers[me].name, `${s.name} 第 ${a} 大項${x.done ? '標記審閱完成' : '取消審閱完成'}`);
    toast(x.done ? '已標記完成' : '已取消'); renderSchool(sid);
  }));
}


// ---------- 路由 ----------
document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) location.hash = '#review/' + go.dataset.go;
});
function route() {
  const [r, sid, code] = (location.hash.slice(1) || 'list').split('/');
  if (r === 'review') renderReview(sid, code);
  else if (r === 'school') renderSchool(sid);
  else renderList();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
