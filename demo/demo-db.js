// 委員端、承辦端共用的「示範資料庫」：全部是假資料，存在瀏覽器 localStorage。
// 正式版會改成由後端（Google Apps Script＋試算表）提供，介面不變。
import { buildChecklist } from '../src/rules-engine.js?v=202612110256';

export const DB_KEY = 'ylc-sped-eval-demo-db-v2';   // v2：改成「每位委員負責一大項」（2026-12-03）

// 載入資料失敗時顯示明確訊息與重新載入按鈕，不要停在空白頁（第三方檢視 C6）
export function showLoadError(e) {
  const box = document.getElementById('app') || document.querySelector('main') || document.body;
  box.innerHTML = `<div class="card"><h1>資料讀取失敗</h1><p>網路可能不穩，或網站正在更新。請稍等一下再按重新載入；一直不行請聯絡承辦學校。</p>
    <p class="small muted">${String(e?.message || e).replace(/[<>&]/g, '')}</p>
    <button class="btn primary" onclick="location.reload()">重新載入</button></div>`;
}
export const okJSON = r => { if (!r.ok) throw new Error(`讀不到 ${r.url.split('/').pop().split('?')[0]}（${r.status}）`); return r.json(); };

export async function loadData() {
  let rules, ind;
  try {
    [rules, ind] = await Promise.all([
      fetch('../data/rules.json?v=202612110256').then(okJSON),
      fetch('../data/indicators.json?v=202612110256').then(okJSON),
    ]);
  } catch (e) { showLoadError(e); throw e; }
  const CRIT = {}, IND_OF = {}, AREA_OF = {};
  for (const a of ind.areas) for (const i of a.indicators) for (const c of i.criteria) {
    CRIT[c.code] = c; IND_OF[c.code] = i; AREA_OF[c.code] = a;
  }
  const RULE = Object.fromEntries(rules.criteria.map(c => [c.code, c]));
  return { rules, ind, CRIT, IND_OF, AREA_OF, RULE };
}

// ---------- 產生假資料 ----------
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

const SCHOOLS = [
  ['S01', '示範甲國小', '斗六市', { elementary: true }, { resource: 2 }, {}, 14, 0, 1.0, true],
  ['S02', '示範乙國小', '斗六市', { elementary: true }, { resource: 1 }, { resource: 1 }, 9, 1, 1.0, true],
  ['S03', '示範丙國中', '斗六市', { junior: true }, { self_contained: 1, resource: 2 }, {}, 31, 0, 1.0, true],
  ['S04', '示範丁國小', '林內鄉', { elementary: true }, { itinerant: 1 }, {}, 4, 0, 0.7, false],
  ['S05', '示範戊國小', '林內鄉', { elementary: true }, {}, {}, 2, 0, 1.0, true],
  ['S06', '示範己國中', '林內鄉', { junior: true }, { resource: 1 }, {}, 12, 0, 0.4, false],
  ['S07', '示範庚國小', '古坑鄉', { elementary: true }, { resource: 1 }, {}, 7, 0, 1.0, true],
  ['S08', '示範辛國中小', '古坑鄉', { elementary: true, junior: true }, { resource: 1 }, {}, 10, 0, 0.9, false],
  ['S09', '示範壬國小', '古坑鄉', { elementary: true }, {}, { resource: 1 }, 0, 0, 1.0, true],
  ['S10', '示範癸國小', '斗六市', { elementary: true }, { self_contained: 1, resource: 1 }, { resource: 1 }, 18, 2, 0.2, false],
];
const REVIEWERS = [
  ['R1', '王委員', '特教學者'], ['R2', '林委員', '特教行政'], ['R3', '陳委員', '特教教師'], ['R4', '張委員', '家長代表'],
  ['R5', '黃委員', '特教學者（備援，迴避時代理）'],
];
const FILE_WORDS = ['會議紀錄', '簽到表', '實施計畫', '成果紀錄', '名冊', '檢核表', '輔導紀錄'];

const PANEL = { 1: 'R1', 2: 'R2', 3: 'R3', 4: 'R4' };
export function generateDB(rules) {
  const rand = rng(20261201);
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const schools = {}, submissions = {};
  for (const [id, name, district, levels, disability, gifted, dis, twice, progress, submitted] of SCHOOLS) {
    const profile = { levels, disability, gifted, disabled_students: dis, twice_exceptional: twice };
    schools[id] = { id, name, district, profile, account: `${id.toLowerCase()}@example.edu.tw（測試）` };
    const cl = buildChecklist(rules, profile);
    const answers = {};
    for (const it of cl.items) {
      if (it.status !== 'required') continue;
      if (rand() > progress) continue;
      answers[it.code] = {};
      for (const t of it.tracks) {
        if (t.status === 'auto_exempt') continue;
        const auth = rules.criteria.find(c => c.code === it.code).evidence_source === 'authority';
        const exempt = !auth && rand() < 0.08;
        const n = 1 + Math.floor(rand() * 3);
        answers[it.code][t.track] = {
          mode: auth ? 'authority' : exempt ? 'exempt' : 'upload',
          reason: exempt ? '本學年度無此類個案' : '',
          self: (r => exempt ? 'na' : r < 0.93 ? 'pass' : 'fail')(rand()),   // 免檢附一律「不適用」；照樣抽一次亂數，其他示範資料不變
          note: rand() < 0.3 ? '本校依規定辦理，詳見佐證檔案。' : '',
          files: auth || exempt ? [] : Array.from({ length: n }, (_, k) => ({
            name: `${it.code}${t.track === 'gifted' ? '_資優' : t.track === 'disability' && it.tracks.length > 1 ? '_身障' : ''}_${pick(FILE_WORDS)}${k + 1}.pdf`,
            size: Math.round((0.3 + rand() * 6) * 1048576), desc: k === 0 ? '115 學年度資料（測試）' : '',
          })),
        };
      }
    }
    submissions[id] = { answers, formFile: submitted ? { name: '自評表_簽核.pdf', size: 1800000 } : null,
                        submitted, submittedAt: submitted ? '2028-03-2' + Math.floor(rand() * 9) + 'T10:00:00' : null };
  }
  const reviewers = Object.fromEntries(REVIEWERS.map(([id, name, title]) => [id, { id, name, title }]));
  return {
    year: 116, group: '第一組（斗六市、林內鄉、古坑鄉）',
    phases: [
      { key: 'prepare', name: '準備（建名單、開帳號）', start: '2027-08-01', end: '2027-10-31' },
      { key: 'upload', name: '學校填報與上傳', start: '2028-02-01', end: '2028-03-31' },
      { key: 'review', name: '委員線上審閱', start: '2028-04-01', end: '2028-05-31' },
      { key: 'result', name: '結果（初稿、申復、公布）', start: '2028-06-01', end: '2028-07-31' },
    ],
    currentPhase: 'review',
    schools, submissions, reviewers,
    // 同組固定 4 位委員，每人負責一個評鑑大項（2026-12-03 縣府承辦說明）
    panel: { ...PANEL },
    conflicts: { R2: ['S03'] },                     // 林委員需迴避丙國中 → 丙國中第 2 大項改由黃委員代理
    assignments: Object.fromEntries(['S01', 'S02', 'S03', 'S05', 'S07', 'S09'].map(sid =>
      [sid, { areas: sid === 'S03' ? { ...PANEL, 2: 'R5' } : { ...PANEL } }])),
    judgments: {}, areaReview: {}, final: {},
    authorityEvidence: {
      S01: { '1-2-1': [{ name: '1-2-1_主管機關查核結果.pdf', size: 420000 }], '3-2-1': [{ name: '3-2-1_課程計畫檢核結果.pdf', size: 650000 }] },
    },
    log: [],
  };
}

export function loadDB(rules) {
  if (location.search.includes('reset')) localStorage.removeItem(DB_KEY);
  let db = JSON.parse(localStorage.getItem(DB_KEY) || 'null');
  if (!db) { db = generateDB(rules); localStorage.setItem(DB_KEY, JSON.stringify(db)); }
  if (!db.accounts) { db.accounts = generateAccounts(db); localStorage.setItem(DB_KEY, JSON.stringify(db)); }
  return db;
}
// 帳號白名單（2026-12-02 承辦決定：Google 帳號登入＋白名單，接受個人 Gmail，每校最多 2 個）。全部是假 email。
export const MAX_SCHOOL_ACCOUNTS = 2;
function generateAccounts(db) {
  const schools = Object.fromEntries(Object.keys(db.schools).map((sid, k) =>
    [sid, k % 3 === 2 ? [`${sid.toLowerCase()}.sped@example.com`] : [`${sid.toLowerCase()}.sped@example.com`, `${sid.toLowerCase()}.teacher@example.com`]]));
  const reviewers = Object.fromEntries(Object.keys(db.reviewers).map(rid => [rid, `${rid.toLowerCase()}.reviewer@example.com`]));
  return { schools, reviewers, admins: ['admin.demo@example.com'] };
}
export const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export function saveDB(db, who, what) {
  if (what) db.log.unshift({ who, what, at: new Date().toISOString() });
  db.log = db.log.slice(0, 200);
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

// ---------- 計算 ----------
export function checklistOf(rules, db, sid) { return buildChecklist(rules, db.schools[sid].profile); }
/** 本校適用、要判定的效標（免檢附／不適用的不列入） */
export const activeItems = cl => cl.items.filter(i => i.status === 'required');

// 學校端填寫完成度
export function schoolTrackDone(a, t) {
  if (t.status === 'auto_exempt') return true;
  if (!a || !a.self || !a.mode) return false;
  if (a.mode === 'upload') return a.files.length > 0;
  if (a.mode === 'exempt') return !!a.reason.trim();
  return true;
}
export function schoolProgress(rules, db, sid) {
  const cl = checklistOf(rules, db, sid), ans = db.submissions[sid].answers;
  const req = cl.items.filter(i => i.status === 'required');
  const done = req.filter(i => i.tracks.every(t => schoolTrackDone(ans[i.code]?.[t.track], t))).length;
  return { done, total: req.length, cl };
}
/** 學校自評：自評「不符合」的效標數（已送出的資料） */
export function selfFails(rules, db, sid) {
  const sub = db.submissions[sid]; let n = 0;
  for (const i of activeItems(checklistOf(rules, db, sid)))
    if (i.tracks.some(t => t.status !== 'auto_exempt' && sub.answers[i.code]?.[t.track]?.self === 'fail')) n++;
  return n;
}

// ---------- 委員分工：每校四大項各由一位委員負責 ----------
export const AREAS = ['1', '2', '3', '4'];
export const areaOfCode = code => String(code).split('-')[0];
/** 這位委員在這所學校負責哪幾個大項（通常 1 個） */
export const areasOf = (db, sid, rid) => AREAS.filter(a => db.assignments[sid]?.areas?.[a] === rid);
/** 這所學校四大項是否都已分派 */
export const fullyAssigned = (db, sid) => AREAS.every(a => db.assignments[sid]?.areas?.[a]);
export const isFinal = (db, sid) => !!db.final?.[sid]?.done;
export const areaDone = (db, sid, a) => !!db.areaReview?.[sid]?.[a]?.done;

// 委員判定：result = pass 符合 / fail 不符合 / na 不適用
// 通過規則（rules.json result_rule，幼兒園基礎評鑑模式）：本校適用的效標全部判定完，而且沒有任何「不符合」
export function judgment(db, sid, code, track) { return db.judgments[sid]?.[code]?.[track]; }
// area 有給時，judged／total／fails 只算該大項；pass 一律以全校計
export function reviewProgress(rules, db, sid, area) {
  const cl = checklistOf(rules, db, sid);
  let judged = 0, total = 0, fails = 0, allFails = 0, allDone = true;
  // 進度以「效標」計（雙軌題兩欄都判定才算完成）；不符合也以效標計（任一欄不符合就算）
  for (const i of activeItems(cl)) {
    let need = 0, got = 0, bad = false;
    for (const t of i.tracks) {
      if (t.status === 'auto_exempt') continue;
      need++;
      const j = judgment(db, sid, i.code, t.track);
      if (j?.result) { got++; if (j.result === 'fail') bad = true; }
    }
    if (!need) continue;
    if (got < need) allDone = false;
    if (bad) allFails++;
    if (!area || areaOfCode(i.code) === area) { total++; if (got === need) judged++; if (bad) fails++; }
  }
  return { judged, total, fails, allFails, complete: judged === total, pass: allDone && allFails === 0 };
}
/** 結果文字：通過／未通過（試算或定案） */
export function resultText(rp, fin) {
  if (!rp.complete && !fin) return '審閱中';
  return (rp.pass ? '通過' : '未通過') + (fin ? '' : '（試算）');
}

// ---------- 顯示小工具 ----------
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmt = x => Number.isInteger(x) ? String(x) : x.toFixed(1);
export const fsize = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
export const rocDate = iso => { const d = new Date(iso); return `${d.getFullYear() - 1911}/${d.getMonth() + 1}/${d.getDate()}`; };
export const RESULT = { pass: '符合', fail: '不符合', na: '不適用' };
export const TRACK_LABEL = { shared: '全校', disability: '身心障礙類（IEP）', gifted: '資賦優異類（IGP）' };
export function classSummary(p) {
  const d = p.disability || {}, g = p.gifted || {}, out = [];
  if (d.self_contained) out.push(`集中式 ${d.self_contained}`);
  if (d.resource) out.push(`身障資源 ${d.resource}`);
  if (d.itinerant) out.push(`身障巡迴 ${d.itinerant}`);
  if (g.resource) out.push(`資優資源 ${g.resource}`);
  if (g.itinerant) out.push(`資優巡迴 ${g.itinerant}`);
  return out.join('、') || '未設特教班';
}
export function toast(msg) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
  document.body.append(d); setTimeout(() => d.remove(), 2200);
}
