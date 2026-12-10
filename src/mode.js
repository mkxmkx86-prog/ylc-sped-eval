// 示範版或正式版：網址有 ?demo 就是示範版（假資料、存在瀏覽器）；否則是正式版（要登入、連資料庫）。
export const DEMO = new URLSearchParams(location.search).has('demo');
if (!DEMO) {
  const b = document.querySelector('.demo-banner');
  if (b) b.innerHTML = '正式版<strong>測試中</strong>：目前連到測試資料庫，請只用測試資料或不含個資的檔案。<a href="../index.html">回首頁</a>';
}

/** 正式版頁面開頭用：確認已登入且身分正確，否則顯示說明並停止。回傳 { B, user, who } */
export async function requireRole(role, $app) {
  const B = await import('./backend.js?v=202612100418');
  const user = await B.currentUser();
  const stop = html => { $app.innerHTML = `<div class="card" style="max-width:640px;margin:20px auto">${html}
      <div class="btn-row" style="margin-top:14px"><a class="btn primary" href="../index.html">回首頁登入</a></div></div>`; throw new Error('stop'); };
  if (!user) stop('<h1>請先登入</h1><p class="muted">請回首頁用 Google 帳號登入。</p>');
  const who = await B.whoAmI(user);
  if (who.role !== role) stop(`<h1>這個帳號不能進入這個畫面</h1><p class="muted">${user.email} 的身分是「${({ admin: '承辦', school: '學校', reviewer: '評鑑委員' })[who.role] || '未授權'}」。</p>`);
  return { B, user, who };
}

/** 尚未接上正式版的畫面：顯示說明，並提供示範版連結。 */
export function notYet($app, what) {
  $app.innerHTML = `<div class="card" style="max-width:680px;margin:20px auto"><h1>${what}正式版準備中</h1>
    <p class="muted">這個畫面下一階段才會接上正式資料庫。現在可以先用示範版（測試資料）試用。</p>
    <div class="btn-row" style="margin-top:14px"><a class="btn primary" href="?demo">改用示範版</a><a class="btn" href="../index.html">回首頁</a></div></div>`;
  throw new Error('not yet');
}
