// 正式版後端連接層：Firebase 登入＋Firestore 讀寫＋收檔程式。
// 設計：把雲端資料組成和示範版一樣的 db 物件，畫面程式幾乎不用改；存檔時只寫有變動的文件。
//
// Firestore 結構（權限見 firestore.rules）：
//   config/settings {year, group, phases, currentPhase, panel}   config/admins {emails}   config/conflicts {map}
//   accounts/{email} {role:'school', school} | {role:'reviewer', rid}
//   schools/{sid} 學校名單與班型   submissions/{sid} 學校填報   reviewers/{rid} {id,name,title}
//   assignments/{sid} {areas:{'1':rid,…,'4':rid}, rids:[…]}   （每位委員負責一個評鑑大項，2026-12-03）
//   judgments/{sid}/areas/{大項} {j:{效標:{類別:{result,comment}}}, text 大項意見, done 標記完成}
//   final/{sid} {done, at, by, text 綜合意見}（承辦於確認會議後定案）
//   authority/{sid} 主管機關佐證   logs/{自動} 操作紀錄
import { firebaseConfig, GAS_URL } from './firebase-config.js?v=202612100331';

const V = '10.12.2';
const [{ initializeApp }, A, F] = await Promise.all([
  import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
  import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
  import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
]);
const app = initializeApp(firebaseConfig);
const auth = A.getAuth(app), fs = F.getFirestore(app);
const { doc, getDoc, getDocs, setDoc, deleteDoc, addDoc, collection, query, where, writeBatch } = F;

// ---------- 登入 ----------
export const currentUser = () => new Promise(ok => { const off = A.onAuthStateChanged(auth, u => { off(); ok(u); }); });
export const signIn = () => A.signInWithPopup(auth, new A.GoogleAuthProvider());
export const signOut = () => A.signOut(auth);
const lower = s => (s || '').toLowerCase();

/** 依白名單判斷身分。回傳 { email, role: 'admin'|'school'|'reviewer'|null, school, rid } */
export async function whoAmI(user) {
  const email = lower(user.email), me = { email, role: null };
  try { const a = await getDoc(doc(fs, 'config/admins')); if (a.exists() && (a.data().emails || []).includes(email)) return { ...me, role: 'admin' }; } catch { /* 不是承辦 */ }
  try { const s = await getDoc(doc(fs, 'accounts', email)); if (s.exists()) return { ...me, ...s.data() }; } catch { /* 不在名單 */ }
  return me;
}
/** 第一位按的人成為承辦（config/admins 還不存在時才會成功）。 */
export async function claimAdmin(email) { await setDoc(doc(fs, 'config/admins'), { emails: [lower(email)] }); }

// ---------- 讀取：組成 db 物件 ----------
const COLS = { schools: 'schools', submissions: 'submissions', reviewers: 'reviewers', assignments: 'assignments',
               final: 'final', authorityEvidence: 'authority' };
const AREAS = ['1', '2', '3', '4'];
const areaOfCode = code => String(code).split('-')[0];
const clean = o => JSON.parse(JSON.stringify(o ?? null));   // Firestore 不收 undefined
const DEFAULT_PHASES = [
  { key: 'prepare', name: '準備（建名單、開帳號）', start: '2027-08-01', end: '2027-10-31' },
  { key: 'upload', name: '學校填報與上傳', start: '2028-02-01', end: '2028-03-31' },
  { key: 'review', name: '委員線上審閱', start: '2028-04-01', end: '2028-05-31' },
  { key: 'result', name: '結果（初稿、申復、公布）', start: '2028-06-01', end: '2028-07-31' },
];
const emptyDB = () => ({ year: 116, group: '第一組（斗六市、林內鄉、古坑鄉）', phases: structuredClone(DEFAULT_PHASES), currentPhase: 'prepare', panel: {},
  schools: {}, submissions: {}, reviewers: {}, assignments: {}, judgments: {}, areaReview: {}, final: {}, authorityEvidence: {}, conflicts: {}, log: [],
  accounts: { schools: {}, reviewers: {}, admins: [] } });

async function readCol(name, q) {
  const out = {}; (await getDocs(q || collection(fs, name))).forEach(d => out[d.id] = d.data()); return out;
}
async function readOne(path) { try { const d = await getDoc(doc(fs, path)); return d.exists() ? d.data() : null; } catch { return null; } }
/** 讀一校四大項的判定（judgments/{sid}/areas/*），拆回 db.judgments 與 db.areaReview */
async function readJudgments(db, sid) {
  const areas = await readCol(`judgments/${sid}/areas`).catch(() => ({}));
  for (const [a, v] of Object.entries(areas)) {
    if (v.j && Object.keys(v.j).length) Object.assign(db.judgments[sid] ??= {}, v.j);
    if (v.text || v.done) (db.areaReview[sid] ??= {})[a] = { text: v.text || '', done: !!v.done };
  }
}

/** 承辦：讀全部 */
export async function loadAdminDB() {
  const db = emptyDB();
  Object.assign(db, (await readOne('config/settings')) || {});
  for (const [k, c] of Object.entries(COLS)) db[k] = await readCol(c);
  await Promise.all(Object.keys(db.schools).map(sid => readJudgments(db, sid)));
  db.conflicts = (await readOne('config/conflicts'))?.map || {};
  db.accounts.admins = (await readOne('config/admins'))?.emails || [];
  for (const [email, a] of Object.entries(await readCol('accounts'))) {
    if (a.role === 'school') (db.accounts.schools[a.school] ??= []).push(email);
    if (a.role === 'reviewer' && a.rid) db.accounts.reviewers[a.rid] = email;
  }
  const logs = await readCol('logs');
  db.log = Object.values(logs).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
  const legacy = normalize(db);
  track(db);
  for (const sid of legacy) snap.set(`assignments/${sid}`, 'legacy');   // 下次存檔時順便刪掉舊格式分派
  return db;
}
/** 委員：只讀分派給自己的學校 */
export async function loadReviewerDB(rid) {
  const db = emptyDB();
  Object.assign(db, (await readOne('config/settings')) || {});
  const mine = await readCol('assignments', query(collection(fs, 'assignments'), where('rids', 'array-contains', rid)));
  db.assignments = mine;
  db.reviewers = await readCol('reviewers');
  await Promise.all(Object.keys(mine).map(async sid => {
    for (const [k, c] of Object.entries(COLS)) if (!['reviewers', 'assignments'].includes(k)) {
      const v = await readOne(`${c}/${sid}`); if (v) db[k][sid] = v;
    }
    await readJudgments(db, sid);
  }));
  normalize(db);
  return track(db);
}
/** 學校：只讀自己 */
export async function loadSchool(sid) {
  return { school: await readOne(`schools/${sid}`), submission: await readOne(`submissions/${sid}`),
           authority: await readOne(`authority/${sid}`), settings: await readOne('config/settings') };
}
export async function saveSubmission(sid, data) { await setDoc(doc(fs, 'submissions', sid), clean(data)); }

function normalize(db) {
  const legacy = [];
  db.panel ??= {};
  // 舊格式（主審＋協審）的分派一律清掉，請承辦重新用「每人負責一大項」分派
  for (const [sid, a] of Object.entries(db.assignments)) {
    if (!a.areas) { delete db.assignments[sid]; legacy.push(sid); }
    else delete a.rids;
  }
  for (const sid of Object.keys(db.schools)) {
    const s = db.submissions[sid] ??= { answers: {}, formFile: null, submitted: false, submittedAt: null };
    s.answers ??= {};
    if (s.profile) db.schools[sid].profile = s.profile;   // 學校自己填的班型為準
    db.schools[sid].district ??= '（未填行政區）';
    db.schools[sid].profile ??= { levels: { elementary: true }, disability: {}, gifted: {}, disabled_students: 0, twice_exceptional: 0 };
  }
  return legacy;
}

// ---------- 存檔：比對後只寫有變的文件 ----------
let snap = new Map();
function docsOf(db) {
  const m = new Map();
  m.set('config/settings', { year: db.year, group: db.group, phases: db.phases, currentPhase: db.currentPhase, panel: db.panel || {} });
  m.set('config/conflicts', { map: db.conflicts });
  for (const [k, c] of Object.entries(COLS)) for (const [id, v] of Object.entries(db[k] || {})) {
    // 分派另外存 rids（委員清單），讓委員查詢「分派給我的學校」
    m.set(`${c}/${id}`, k === 'assignments' ? { areas: v.areas || {}, rids: [...new Set(Object.values(v.areas || {}).filter(Boolean))] } : v);
  }
  // 判定依大項拆成四份文件，安全規則才能限定「委員只能寫自己負責的大項」
  const sids = new Set([...Object.keys(db.judgments || {}), ...Object.keys(db.areaReview || {})]);
  for (const sid of sids) for (const a of AREAS) {
    const j = Object.fromEntries(Object.entries(db.judgments?.[sid] || {}).filter(([code]) => areaOfCode(code) === a));
    const r = db.areaReview?.[sid]?.[a] || {};
    if (Object.keys(j).length || r.text || r.done) m.set(`judgments/${sid}/areas/${a}`, { j, text: r.text || '', done: !!r.done });
  }
  for (const [sid, list] of Object.entries(db.accounts.schools)) for (const e of list) if (e) m.set(`accounts/${lower(e)}`, { role: 'school', school: sid });
  for (const [rid, e] of Object.entries(db.accounts.reviewers)) if (e) m.set(`accounts/${lower(e)}`, { role: 'reviewer', rid });
  return m;
}
function track(db) {
  snap = new Map([...docsOf(db)].map(([p, v]) => [p, JSON.stringify(clean(v))]));
  return db;
}
/** 存檔：who 為操作者，what 為操作紀錄文字。回傳寫入文件數。 */
export async function saveLive(db, who, what) {
  const now = docsOf(db), batch = writeBatch(fs);
  let n = 0;
  for (const [p, v] of now) { const j = JSON.stringify(clean(v)); if (snap.get(p) !== j) { batch.set(doc(fs, p), clean(v)); n++; } }
  for (const p of snap.keys()) if (!now.has(p) && (p.startsWith('accounts/') || !p.startsWith('config/'))) { batch.delete(doc(fs, p)); n++; }
  if (n) await batch.commit();
  if (what) { const e = { who, what, at: new Date().toISOString() }; db.log.unshift(e); await addDoc(collection(fs, 'logs'), { ...e, by: lower(auth.currentUser?.email) }); }
  snap = new Map([...now].map(([p, v]) => [p, JSON.stringify(clean(v))]));
  return n;
}

// ---------- 收檔程式 ----------
export async function callGas(body) {
  try {
    const idToken = await auth.currentUser.getIdToken();
    const r = await fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, idToken }) });
    return await r.json();
  } catch (e) { return { ok: false, error: '連不到收檔程式：' + e.message }; }
}
export const fileToBase64 = f => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(f); });
