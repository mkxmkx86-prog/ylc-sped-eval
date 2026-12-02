// 驗算 rules.json：用幾種假想學校班型，檢查滿分是否為 100、應填題數是否合理。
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

// 2. 各配分組原始加總
for (const k of Object.keys(rules.score_profiles)) {
  const all = rules.criteria.reduce((s, c) => s + (c.points[k] ?? 0), 0);
  const no35 = rules.criteria.filter(c => c.type !== 'senior_vocational').reduce((s, c) => s + (c.points[k] ?? 0), 0);
  console.log(`配分加總［${rules.score_profiles[k]}］含 3-5：${all}　不含 3-5：${no35}　＋自評表 ${rules.self_eval_form_points[k]}`);
}

// 3. 假想學校
const cases = {
  '國小・只有身障資源班':        { levels: { elementary: true }, disability: { resource: 1 }, disabled_students: 8 },
  '國小・身障資源班＋資優班':    { levels: { elementary: true }, disability: { resource: 1 }, gifted: { resource: 1 }, disabled_students: 8, twice_exceptional: 1 },
  '國中・集中式特教班＋資源班':  { levels: { junior: true }, disability: { self_contained: 1, resource: 1 }, disabled_students: 20 },
  '國中・只有集中式特教班':      { levels: { junior: true }, disability: { self_contained: 1 }, disabled_students: 10 },
  '國中・集中式＋資優（無資源班）': { levels: { junior: true }, disability: { self_contained: 1 }, gifted: { resource: 1 }, disabled_students: 10 },
  '國小・單設資優班':            { levels: { elementary: true }, gifted: { resource: 1 } },
  '國小・未設特教班（有身障生）': { levels: { elementary: true }, disabled_students: 2 },
  '高中・資源班':                { levels: { senior: true }, disability: { resource: 1 }, disabled_students: 5 },
};
for (const mode of ['A', 'B']) {
  console.log(`\n=== 3-5 方案 ${mode} ===`);
  for (const [name, p] of Object.entries(cases)) {
    const r = buildChecklist(rules, p, { seniorMode: mode });
    const mark = r.maxScore === r.fullScore ? '✓' : '✗';
    console.log(`${mark} ${name.padEnd(16, '　')} 滿分 ${String(r.maxScore).padStart(5)}（效標 ${r.criteriaPoints}＋自評表 ${r.formPoints}）｜應填 ${r.counts.required}、自動免附 ${r.counts.auto_exempt}、可自主 ${r.counts.optional}、不列入 ${r.counts.excluded}`);
  }
}
