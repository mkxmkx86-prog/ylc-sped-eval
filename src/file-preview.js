// PDF 預覽視窗＋示範版的檔案暫存。
// 示範版：檔案內容只存在這台電腦瀏覽器的 IndexedDB，不會上傳到任何地方。
// 正式版：改成內嵌 Google 雲端硬碟的預覽（https://drive.google.com/file/d/<檔案ID>/preview），
//         只有登入且有權限的人看得到；外人拿到連結也打不開。
const DB_NAME = 'ylc-sped-eval-demo-files', STORE = 'files';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function openDB() {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
}
async function tx(mode, fn) {
  const db = await openDB();
  return new Promise((ok, bad) => {
    const t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(req?.result);
    t.onerror = () => bad(t.error);
  });
}
const newId = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** 存一個檔案，回傳檔案代號；存不進去（例如瀏覽器空間不足）就回傳 null。 */
export async function putFile(blob) {
  const id = newId();
  try { await tx('readwrite', s => s.put(blob, id)); return id; } catch { return null; }
}
export async function delFile(id) { if (id) try { await tx('readwrite', s => s.delete(id)); } catch { /* 忽略 */ } }
export async function clearFiles() { try { await tx('readwrite', s => s.clear()); } catch { /* 忽略 */ } }
async function getFile(id) { if (!id) return null; try { return await tx('readonly', s => s.get(id)); } catch { return null; } }

const FAKE_NOTE = '這是系統內建的<strong>示範用測試檔案</strong>，只有檔名、沒有內容。<br>示範時自己選一份 PDF 上傳，就能看到實際內容。';

let inlineUrl = null;
/** 把 PDF 直接顯示在頁面某個區塊裡（委員審閱頁右側）。file = { id, name, desc } */
export async function previewInto(el, file) {
  if (inlineUrl) { URL.revokeObjectURL(inlineUrl); inlineUrl = null; }
  const blob = await getFile(file.id);
  if (blob) inlineUrl = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'application/pdf' }));
  el.innerHTML = `<div class="pv-inbar"><span class="pv-name">📄 ${esc(file.name)}</span>
      <button class="btn" data-pv-big>⛶ 放大看</button></div>
    ${inlineUrl ? `<iframe class="pv-inframe" src="${inlineUrl}" title="${esc(file.name)}"></iframe>`
      : `<div class="pv-empty"><strong>這個檔案沒有內容可以預覽</strong><span>${FAKE_NOTE}</span></div>`}`;
  el.querySelector('[data-pv-big]').onclick = () => openPreview(file);
}

let url = null;
function close() {
  document.getElementById('pv')?.remove();
  if (url) { URL.revokeObjectURL(url); url = null; }
  document.removeEventListener('keydown', onKey);
}
const onKey = e => { if (e.key === 'Escape') close(); };

/** 開預覽視窗。file = { id, name, desc } */
export async function openPreview(file) {
  close();
  const blob = await getFile(file.id);
  if (blob) url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'application/pdf' }));
  const box = document.createElement('div');
  box.id = 'pv'; box.className = 'pv-mask';
  box.innerHTML = `<div class="pv" role="dialog" aria-label="檔案預覽">
    <div class="pv-head">
      <div class="pv-name">📄 ${esc(file.name)}${file.desc ? `<div class="small muted">${esc(file.desc)}</div>` : ''}</div>
      ${url ? `<a class="btn" href="${url}" target="_blank" rel="noopener">在新分頁開啟</a>` : ''}
      <button class="btn primary" data-pv-close>✕ 關閉</button>
    </div>
    ${url ? `<iframe class="pv-frame" src="${url}" title="${esc(file.name)}"></iframe>`
      : `<div class="pv-empty"><strong>這個檔案沒有內容可以預覽</strong>
         <span>${FAKE_NOTE}</span></div>`}
  </div>`;
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('[data-pv-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(box);
  box.querySelector('[data-pv-close]').focus();
}
