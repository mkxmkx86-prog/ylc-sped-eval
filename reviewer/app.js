// 委員端審閱樣板。判定只有「符合／不符合／不適用」，分數由系統依 rules.json 配分自動計算。
// 多位委員：主審做最後判定；協審可看、可寫意見給主審參考（2026-12-01 承辦決定）。
import { loadData, loadDB, saveDB, checklistOf, scoredItems, schoolProgress, selfScore, reviewProgress,
         judgment, esc, fmt, fsize, rocDate, RESULT, TRACK_LABEL, classSummary, toast } from '../demo/demo-db.js?v=202612020805';

import { critGridHtml, dataRangeText } from '../src/ui-cards.js?v=202612020805';
import { previewInto } from '../src/file-preview.js?v=202612020805';
import { DEMO as IS_DEMO, notYet } from '../src/mode.js?v=202612020805';
if (!IS_DEMO) notYet(document.getElementById('app'), '委員審閱');

const { rules, ind, CRIT, IND_OF, AREA_OF, RULE } = await loadData();
const critGrid = (items, info) => critGridHtml(items, info, { AREA_OF, CRIT });
const db = loadDB(rules);
const RANGE = dataRangeText(rules, db.year ?? 116);
const WHO_KEY = 'ylc-sped-eval-demo-reviewer';
let me = localStorage.getItem(WHO_KEY) || 'R1';
const $app = document.getElementById('app');
const SELF = { pass: '符合', fail: '不符合', na: '不適用' };
const MODE = { upload: '已上傳佐證', exempt: '免檢附／不適用', authority: '由主管機關提供佐證' };

// ---------- 身分 ----------
const whoSel = document.getElementById('who');
whoSel.innerHTML = Object.values(db.reviewers).map(r => `<option value="${r.id}" ${r.id === me ? 'selected' : ''}>${r.name}（${r.title}）</option>`).join('');
whoSel.onchange = () => { me = whoSel.value; localStorage.setItem(WHO_KEY, me); location.hash = '#list'; route(); };

const myRole = sid => db.assignments[sid]?.lead === me ? 'lead' : db.assignments[sid]?.assist?.includes(me) ? 'assist' : null;
const mySchools = () => Object.keys(db.assignments).filter(sid => myRole(sid));
const ROLE_TAG = { lead: '<span class="role-tag lead">主審</span>', assist: '<span class="role-tag assist">協審</span>' };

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
    const rp = reviewProgress(rules, db, sid);
    if (filt.district && db.schools[sid].district !== filt.district) return false;
    if (filt.status === 'todo' && rp.complete) return false;
    if (filt.status === 'done' && !rp.complete) return false;
    return true;
  });
  $app.innerHTML = `
    <div class="card">
      <h1>${esc(db.reviewers[me].name)}，您好</h1>
      <p class="muted">${db.year} 學年度 ${esc(db.group)}。審閱期間：${rocDate(db.phases[2].start)}～${rocDate(db.phases[2].end)}。
      您是<strong>主審</strong>的學校由您做最後判定；<strong>協審</strong>的學校可以看資料、寫意見給主審參考。</p>
    </div>
    <div class="filters">
      <label>行政區 <select id="fd"><option value="">全部</option>${districts.map(d => `<option ${filt.district === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
      <label>審閱狀態 <select id="fs"><option value="">全部</option><option value="todo" ${filt.status === 'todo' ? 'selected' : ''}>還沒審完</option><option value="done" ${filt.status === 'done' ? 'selected' : ''}>已審完</option></select></label>
      <span class="muted">共 ${rows.length} 校</span>
    </div>
    ${RANGE ? `<div class="range-note">📅 <span>${db.year} 學年度受評學校的佐證資料時間範圍：<strong>${RANGE}</strong><br><span class="small">（依實施計畫「柒、評鑑範圍」；超出範圍的資料不列入評鑑）</span></span></div>` : ''}
    <div class="kpis">
      <div class="kpi"><div class="label">我負責的學校</div><div class="value">${ids.length} 校</div><div class="small muted">主審 ${ids.filter(s => myRole(s) === 'lead').length}｜協審 ${ids.filter(s => myRole(s) === 'assist').length}</div></div>
      <div class="kpi ${ids.every(s => reviewProgress(rules, db, s).complete) ? 'ok' : 'warn'}"><div class="label">已判定完</div><div class="value">${ids.filter(s => reviewProgress(rules, db, s).complete).length} / ${ids.length} 校</div></div>
      <div class="kpi gray"><div class="label">審閱截止</div><div class="value" style="font-size:1.5rem">${rocDate(db.phases[2].end)}</div></div>
    </div>
    <div class="cards">
      ${rows.map(sid => {
        const s = db.schools[sid], sub = db.submissions[sid], sp = schoolProgress(rules, db, sid), rp = reviewProgress(rules, db, sid);
        const role = myRole(sid);
        const stage = rp.complete ? (rp.pass ? 'pass' : 'fail') : rp.judged ? 'review' : 'fill';
        const verdict = rp.complete ? (rp.pass ? '<span class="tag done">通過（試算）</span>' : '<span class="tag fail">未通過（試算）</span>')
                      : rp.judged ? '<span class="tag partial">審閱中</span>' : '<span class="tag todo">還沒開始</span>';
        return `<div class="scard s-${stage}">
          <div class="head"><div class="name">${esc(s.name)}${ROLE_TAG[role]}<div class="meta">${s.district}｜${classSummary(s.profile)}</div></div>${verdict}</div>
          <div class="prog"><div class="row"><span>${role === 'lead' ? '我的審閱進度' : '主審審閱進度'}</span><span>${rp.judged} / ${rp.total} 項</span></div>
            <div class="bar blue"><div style="width:${rp.total ? rp.judged / rp.total * 100 : 0}%"></div></div>
            <div class="meta">${rp.fails ? `<span class="err">不符合 ${rp.fails} 項</span>｜` : ''}${db.overall[sid]?.done ? '✓ 主審已標記完成' : '尚未標記完成'}</div></div>
          <div class="scores">
            <div><div class="label">學校自評分</div><div class="v">${fmt(selfScore(rules, db, sid))}</div></div>
            <div><div class="label">委員評定分</div><div class="v">${rp.judged ? fmt(rp.score) : '—'}</div></div>
          </div>
          <div class="meta">學校${sub.submitted ? '✅ 已送出' : '⏳ 未送出'}（填報 ${sp.done}/${sp.total} 項）</div>
          <div class="foot"><a class="btn primary" href="#review/${sid}">${rp.judged ? '繼續審閱' : '開始審閱'}</a><a class="btn" href="#school/${sid}">總覽與綜合意見</a></div>
        </div>`;
      }).join('') || '<div class="card muted">沒有符合條件的學校。</div>'}
    </div>`;
  document.getElementById('fd').onchange = e => { filt.district = e.target.value; renderList(); };
  document.getElementById('fs').onchange = e => { filt.status = e.target.value; renderList(); };
}

// ---------- 逐項審閱 ----------
let currentFile = null, curFiles = [];
function itemReviewStatus(sid, it) {
  if (it.status === 'auto_exempt') return 'auto';
  const js = it.tracks.filter(t => t.status !== 'auto_exempt').map(t => judgment(db, sid, it.code, t.track)?.result);
  if (js.every(Boolean)) return js.includes('fail') ? 'fail' : 'done';
  return js.some(Boolean) ? 'partial' : 'todo';
}
const DOT = { done: '●', partial: '◐', todo: '○', auto: '◎', fail: '✕' };

function renderReview(sid, code) {
  if (!myRole(sid)) { location.hash = '#list'; return; }
  const cl = checklistOf(rules, db, sid), items = scoredItems(cl);
  if (!code || !items.find(i => i.code === code)) code = (items.find(i => ['todo', 'partial'].includes(itemReviewStatus(sid, i))) || items[0]).code;
  const idx = items.findIndex(i => i.code === code), it = items[idx];
  const s = db.schools[sid];
  crumbs([['#list', '我負責的學校'], [`#school/${sid}`, s.name], [`#review/${sid}/${code}`, `逐項審閱 ${code}`]]);
  $app.innerHTML = `<div id="scorebar"></div><div class="review"><aside class="toc" id="toc"></aside><section id="panel"></section></div>`;
  renderScorebar(sid);
  renderToc(sid, items, code);
  renderPanel(sid, it, items[idx - 1], items[idx + 1]);
}

function renderScorebar(sid) {
  const rp = reviewProgress(rules, db, sid), s = db.schools[sid];
  document.getElementById('scorebar').innerHTML = `<div class="scorebar">
    <div><strong style="font-size:1.15rem">${esc(s.name)}</strong>${ROLE_TAG[myRole(sid)]}<div class="small muted">${classSummary(s.profile)}</div></div>
    <div class="kv"><div class="small muted">已判定</div><div class="big">${rp.judged} / ${rp.total}</div></div>
    <div class="kv"><div class="small muted">委員評定分（試算）</div><div class="big" style="color:${rp.pass ? 'var(--ok)' : 'var(--warn)'}">${fmt(rp.score)} / ${fmt(rp.max)}</div></div>
    <div class="small muted">${rules.pass_score} 分以上通過｜尚未判定的題目先算 0 分｜不符合 ${rp.fails} 項</div>
  </div>`;
}

function renderToc(sid, items, code) {
  let html = `<div class="toc-head"><strong>效標目錄</strong><div class="small muted">● 已判定　◐ 部分　○ 未判定　✕ 有不符合　◎ 自動免檢附</div></div>`;
  let lastA, lastI;
  for (const it of items) {
    const a = AREA_OF[it.code], i = IND_OF[it.code], st = itemReviewStatus(sid, it);
    if (a !== lastA) { html += `<div class="area">${a.code}、${esc(a.name)}</div>`; lastA = a; }
    if (i !== lastI) { html += `<div class="ind">指標 ${i.code}</div>`; lastI = i; }
    html += `<button class="item ${it.code === code ? 'current' : ''}" data-go="${sid}/${it.code}">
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
  const c = CRIT[it.code], r = RULE[it.code], i = IND_OF[it.code], role = myRole(sid);
  const sub = db.submissions[sid];
  const allFiles = [];
  const schoolSide = it.status === 'auto_exempt' || !it.tracks.length
    ? `<p>◎ 系統依班型自動判定「免檢附／不適用」：${esc(it.reason)}。自動計 ${fmt(it.points)} 分，不需判定。</p>`
    : it.tracks.map(t => {
        if (t.status === 'auto_exempt') return `<div class="sch-track"><strong>${TRACK_LABEL[t.track]}</strong>：◎ 自動免檢附（${esc(t.reason)}）</div>`;
        const a = sub.answers[it.code]?.[t.track];
        const files = filesOf(sid, it.code, t.track, a);
        files.forEach(f => allFiles.push({ ...f, track: t.track }));
        return `<div class="sch-track">
          ${it.tracks.length > 1 || t.track !== 'shared' ? `<strong>${TRACK_LABEL[t.track]}</strong>（${fmt(t.points)} 分）` : ''}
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
        <div class="small muted" style="text-align:right">配分 ${fmt(it.points)} 分<br>${esc(r.type_label)}</div>
      </div>
      <details class="evidence" style="margin-top:10px"><summary style="cursor:pointer;min-height:36px"><strong>📋 檢核資料（學校應提供的佐證）</strong></summary>
        <ul>${c.evidence.map(e => `<li>${esc(e.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ul></details>
      <div class="split">
        <div class="box"><h3>🏫 學校填報</h3>${RANGE ? `<p class="range-line">📅 資料範圍 ${RANGE}，超出範圍的資料不列入評鑑</p>` : ''}${schoolSide}</div>
        <div class="pdf" id="pdf"></div>
      </div>
      ${it.status === 'auto_exempt' || !it.tracks.length ? '' : judgeHtml(sid, it, role)}
      <div class="pager">
        ${prev ? `<button class="btn big" data-go="${sid}/${prev.code}">← 上一項 ${prev.code}</button>` : '<span></span>'}
        <span class="saved" id="saved"></span>
        ${next ? `<button class="btn primary big" data-go="${sid}/${next.code}">下一項 ${next.code} →</button>`
               : `<a class="btn primary big" href="#school/${sid}">完成，前往總覽與綜合意見 →</a>`}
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

function judgeHtml(sid, it, role) {
  const tracks = it.tracks.filter(t => t.status !== 'auto_exempt');
  const lead = db.reviewers[db.assignments[sid].lead];
  return `<div class="judge"><h3>🧑‍⚖️ 委員判定${role === 'assist' ? `（主審：${esc(lead.name)}；您是協審，判定由主審決定）` : ''}</h3>
    ${tracks.map(t => {
      const j = judgment(db, sid, it.code, t.track) || {};
      const name = `j-${it.code}-${t.track}`;
      const head = tracks.length > 1 || t.track !== 'shared' ? `<div class="q">${TRACK_LABEL[t.track]}（${fmt(t.points)} 分）</div>` : '';
      const notes = db.assistNotes[sid]?.[it.code]?.[t.track] || {};
      const others = Object.entries(notes).filter(([rid, txt]) => rid !== me && txt.trim());
      if (role === 'assist') {
        return `<div class="judge-track">${head}
          <div class="readonly-judge">主審判定：<strong>${j.result ? RESULT[j.result] : '尚未判定'}</strong>${j.comment ? `<br>主審意見：${esc(j.comment)}` : ''}</div>
          <div class="q">我的協審意見（給主審參考）</div>
          <textarea data-anote="${t.track}" placeholder="例如：佐證第 2 份缺少家長簽名，建議再確認">${esc(notes[me] || '')}</textarea></div>`;
      }
      return `<div class="judge-track">${head}
        <div class="choices">
          ${['pass', 'fail', 'na'].map(v => `<label class="choice ${v === 'pass' ? 'pass' : v === 'fail' ? 'fail' : ''}"><input type="radio" name="${name}" value="${v}" data-track="${t.track}" ${j.result === v ? 'checked' : ''}><span>${RESULT[v]}</span></label>`).join('')}
        </div>
        <div class="q">具體意見 ${j.result === 'fail' ? '<span class="err">（判定不符合時必填，會寫進報告）</span>' : '<span class="hint">（選填）</span>'}</div>
        <textarea data-comment="${t.track}" placeholder="請具體寫出符合或不符合的理由，以及建議">${esc(j.comment || '')}</textarea>
        ${others.map(([rid, txt]) => `<div class="assist-note">💬 協審 ${esc(db.reviewers[rid].name)}：${esc(txt)}</div>`).join('')}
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
    saveDB(db, db.reviewers[me].name, what);
    document.getElementById('saved').textContent = '✓ 已自動儲存 ' + new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' });
    renderScorebar(sid);
    renderToc(sid, scoredItems(checklistOf(rules, db, sid)), it.code);
    if (full) { const sv = document.getElementById('saved').textContent; renderPanel(sid, it, ...neighbors(sid, it.code)); document.getElementById('saved').textContent = sv; }
  };
  panel.querySelectorAll('.judge input[type=radio]').forEach(el => el.addEventListener('change', () => {
    touch(it.code, el.dataset.track).result = el.value; touch(it.code, el.dataset.track).by = me;
    after(true, `${db.schools[sid].name} ${it.code} 判定為「${RESULT[el.value]}」`);
  }));
  panel.querySelectorAll('[data-comment]').forEach(el => el.addEventListener('input', () => {
    touch(it.code, el.dataset.comment).comment = el.value; after(false);
  }));
  panel.querySelectorAll('[data-anote]').forEach(el => el.addEventListener('input', () => {
    db.assistNotes[sid] ??= {}; db.assistNotes[sid][it.code] ??= {}; db.assistNotes[sid][it.code][el.dataset.anote] ??= {};
    db.assistNotes[sid][it.code][el.dataset.anote][me] = el.value; after(false);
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
  const items = scoredItems(checklistOf(rules, db, sid)), k = items.findIndex(i => i.code === code);
  return [items[k - 1], items[k + 1]];
}

// ---------- 學校總覽＋綜合意見 ----------
function renderSchool(sid) {
  const role = myRole(sid);
  if (!role) { location.hash = '#list'; return; }
  const s = db.schools[sid], sub = db.submissions[sid], cl = checklistOf(rules, db, sid), rp = reviewProgress(rules, db, sid);
  const ov = db.overall[sid] ??= { text: '', done: false, assist: {} };
  crumbs([['#list', '我負責的學校'], [`#school/${sid}`, s.name]]);
  const a = db.assignments[sid];
  const fails = [], undone = [];
  for (const it of scoredItems(cl)) for (const t of it.tracks) {
    if (t.status === 'auto_exempt' || it.status === 'auto_exempt') continue;
    const j = judgment(db, sid, it.code, t.track);
    if (!j?.result) undone.push(it.code);
    else if (j.result === 'fail') fails.push({ code: it.code, track: t.track, comment: j.comment });
  }
  const others = Object.entries(ov.assist || {}).filter(([rid, t]) => rid !== me && t.trim());
  $app.innerHTML = `
    <div class="card">
      <h1>${esc(s.name)} ${ROLE_TAG[role]}</h1>
      <p class="muted">${s.district}｜${classSummary(s.profile)}｜學制：${[s.profile.levels.elementary && '國小', s.profile.levels.junior && '國中'].filter(Boolean).join('、')}｜
        主審：${db.reviewers[a.lead].name}${a.assist.length ? '｜協審：' + a.assist.map(r => db.reviewers[r].name).join('、') : ''}</p>
      <div class="btn-row"><a class="btn primary big" href="#review/${sid}">${rp.judged ? '繼續逐項審閱' : '開始逐項審閱'} →</a></div>
    </div>
    <div class="stats">
      <div class="stat"><div class="label">學校自評分</div><div class="value">${fmt(selfScore(rules, db, sid))}</div><div class="small muted">學校${sub.submitted ? '已送出' : '尚未送出'}｜自評表${sub.formFile ? '已上傳' : '未上傳'}</div></div>
      <div class="stat"><div class="label">委員評定分（試算）</div><div class="value" style="color:${rp.pass ? 'var(--ok)' : 'var(--warn)'}">${fmt(rp.score)}</div><div class="small muted">滿分 ${fmt(rp.max)}｜${rules.pass_score} 分以上通過</div></div>
      <div class="stat"><div class="label">審閱進度</div><div class="value">${rp.judged} / ${rp.total}</div><div class="small muted">不符合 ${rp.fails} 項</div></div>
      <div class="stat"><div class="label">結果</div><div class="value">${rp.complete ? (rp.pass ? '通過' : '未通過') : '審閱中'}</div><div class="small muted">${ov.done ? '主審已標記審閱完成' : ''}</div></div>
    </div>
    <h2 style="margin-top:8px">逐項判定一覽 <span class="small muted">（點卡片可直接去審那一項）</span></h2>
    <div class="legend"><span><i style="background:var(--ok)"></i>符合／不適用</span><span><i style="background:var(--bad)"></i>不符合</span>
      <span><i style="background:#e59a2f"></i>判定一半</span><span><i style="background:#c3ccd6"></i>還沒判定</span><span><i style="background:var(--auto)"></i>自動免檢附</span></div>
    ${critGrid(scoredItems(cl), it => {
      const st = itemReviewStatus(sid, it);
      const res = it.tracks.filter(t => t.status !== 'auto_exempt').map(t => {
        const r = judgment(db, sid, it.code, t.track)?.result;
        return (it.tracks.length > 1 ? (t.track === 'gifted' ? '資優：' : '身障：') : '') + (r ? RESULT[r] : '未判定');
      }).join('｜');
      return { st, href: `#review/${sid}/${it.code}`, sub: st === 'auto' ? '自動免檢附' : res, pts: it.points };
    })}
    <div class="card"><h2>判定為「不符合」的效標</h2>
      ${fails.length ? `<table class="sum"><thead><tr><th style="width:90px">效標</th><th style="width:150px">類別</th><th>具體意見</th></tr></thead><tbody>
        ${fails.map(f => `<tr><td><a href="#review/${sid}/${f.code}">${f.code}</a></td><td>${TRACK_LABEL[f.track]}</td><td>${f.comment ? esc(f.comment) : '<span class="err">尚未寫意見</span>'}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">目前沒有。</p>'}</div>
    <div class="card"><h2>綜合意見（全校）</h2>
      ${role === 'lead' ? `
        <p class="hint">會寫進評鑑報告。可寫學校的特色優點、需要改進的地方與具體建議。</p>
        <textarea id="ovText" style="min-height:160px">${esc(ov.text)}</textarea>
        ${others.map(([rid, t]) => `<div class="assist-note">💬 協審 ${esc(db.reviewers[rid].name)}：${esc(t)}</div>`).join('')}
        <div class="btn-row" style="margin-top:14px">
          <button class="btn primary big" id="doneBtn" ${undone.length ? 'disabled' : ''}>${ov.done ? '✓ 已標記審閱完成（點一下取消）' : '標記本校審閱完成'}</button>
          ${undone.length ? '<span class="hint">所有效標都判定後才能標記完成。</span>' : ''}
        </div>`
      : `<div class="readonly-judge">主審綜合意見：${ov.text ? esc(ov.text) : '（尚未撰寫）'}</div>
        <div class="q">我的協審綜合意見（給主審參考）</div>
        <textarea id="asText" style="min-height:120px">${esc(ov.assist?.[me] || '')}</textarea>`}
      <span class="saved" id="saved"></span>
    </div>`;
  const saved = () => document.getElementById('saved').textContent = '✓ 已自動儲存';
  document.getElementById('ovText')?.addEventListener('input', e => { ov.text = e.target.value; saveDB(db); saved(); });
  document.getElementById('asText')?.addEventListener('input', e => { ov.assist ??= {}; ov.assist[me] = e.target.value; saveDB(db); saved(); });
  document.getElementById('doneBtn')?.addEventListener('click', () => {
    ov.done = !ov.done; saveDB(db, db.reviewers[me].name, `${s.name} ${ov.done ? '標記審閱完成' : '取消審閱完成'}`);
    toast(ov.done ? '已標記審閱完成' : '已取消'); renderSchool(sid);
  });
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
