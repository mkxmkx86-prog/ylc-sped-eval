// 發佈前執行：node tools/bump-version.mjs
// 把所有網頁、程式互相引用的檔案網址加上同一個版本號（?v=時間），
// 讓 GitHub Pages 更新後，瀏覽器一定會抓新檔案，不會用到最多 10 分鐘前的舊版。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const v = new Date().toISOString().replace(/\D/g, '').slice(0, 12);   // 例：202612021530
const dirs = ['', 'admin', 'school', 'reviewer', 'src', 'demo'];
const tag = s => s.replace(/\?v=\w+$/, '') + '?v=' + v;
let n = 0;
for (const d of dirs) {
  for (const f of fs.readdirSync(path.join(root, d))) {
    if (!/\.(js|html)$/.test(f)) continue;
    const p = path.join(root, d, f);
    const src = fs.readFileSync(p, 'utf8');
    const out = src
      // import ... from './x.js'、import('./x.js')
      .replace(/((?:from\s+|import\()\s*)(['"])(\.{1,2}\/[^'"]+?\.js(?:\?v=\w+)?)\2/g, (m, a, q, u) => `${a}${q}${tag(u)}${q}`)
      // fetch('../data/x.json')
      .replace(/(fetch\()(['"])(\.{1,2}\/[^'"]+?\.json(?:\?v=\w+)?)\2/g, (m, a, q, u) => `${a}${q}${tag(u)}${q}`)
      // <script src="app.js">、<link href="../assets/style.css">
      .replace(/(<script[^>]+src=")([^":]+?\.js(?:\?v=\w+)?)(")/g, (m, a, u, b) => a + tag(u) + b)
      .replace(/(<link[^>]+href=")([^":]+?\.css(?:\?v=\w+)?)(")/g, (m, a, u, b) => a + tag(u) + b);
    if (out !== src) { fs.writeFileSync(p, out); n++; }
  }
}
console.log(`版本號 ${v}，更新 ${n} 個檔案`);
