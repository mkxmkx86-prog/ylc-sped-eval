// 驗算 rules.json：用幾種假想學校班型，列出應評／免檢附題數（不計分版，2026-12-10 起）。
// 執行：node tools/check-rules.mjs
import { readFileSync } from 'node:fs';
import { buildChecklist } from '../src/rules-engine.js';

const root = new URL('../', import.meta.url);
const rules = JSON.parse(readFileSync(new URL('data/rules.json', root), 'utf8'));
const ind = JSON.parse(readFileSync(new URL('data/indicators.json', root), 'utf8'));

// 1. rules 與 indicators 的效標代碼要一一對應
const indCodes = ind.areas.flatMap(a => a.indicators.flatMap(i => i.criteria.map(c => c.code)));
const ruleCodes = rules.criteria.map(c => c.code);
const missing = indCodes.filter(c => !ruleCodes.includes(c));
const extra = ruleCodes.filter(c => !indCodes.includes(c));
console.log(`效標數：indicators ${indCodes.length}／rules ${ruleCodes.length}`, missing.length || extra.length ? `✗ 缺 ${missing} 多 ${extra}` : '✓ 對應一致');

// 2. 各班型適用題數
for (const k of Object.keys(rules.profiles))
  console.log(`適用題數［${rules.profiles[k]}］：${rules.criteria.filter(c => c.applies_to.includes(k)).length}`);

// 3. 假想學校
const cases = {
  '國小・只有身障資源班':        { levels: { elementary: true }, disability: { resource: 1 }, disabled_students: 8 },
  '國小・身障資源班＋資優班':    { levels: { elementary: true }, disability: { resource: 1 }, gifted: { resource: 1 }, disabled_students: 8, twice_exceptional: 1 },
  '國中・集中式特教班＋資源班':  { levels: { junior: true }, disability: { self_contained: 1, resource: 1 }, disabled_students: 20 },
  '國中・只有集中式特教班':      { levels: { junior: true }, disability: { self_contained: 1 }, disabled_students: 10 },
  '國中・集中式＋資優（無資源班）': { levels: { junior: true }, disability: { self_contained: 1 }, gifted: { resource: 1 }, disabled_students: 10 },
  '國小・單設資優班':            { levels: { elementary: true }, gifted: { resource: 1 } },
  '國小・未設特教班（有身障生）': { levels: { elementary: true }, disabled_students: 2 },
};
console.log('');
for (const [name, p] of Object.entries(cases)) {
  const r = buildChecklist(rules, p);
  const dual = r.items.filter(i => i.status === 'required' && i.tracks.filter(t => t.status === 'required').length > 1).length;
  console.log(`${name.padEnd(16, '　')} ${r.profileLabel}｜應評 ${String(r.counts.required).padStart(2)}（雙軌兩欄 ${dual}）、免檢附 ${r.counts.exempt}`
    + `（條件免附 ${r.counts.auto_exempt}、非本校班型 ${r.counts.excluded}、未設班非核心 ${r.counts.optional}）`);
}
