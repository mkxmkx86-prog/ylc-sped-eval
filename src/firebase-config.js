// 正式版連線設定。Firebase 網頁設定本來就會公開在網頁裡，不是密碼；權限由 firestore.rules 把關。
// 目前接的是測試專案 ylc-sped-eval-test-1202 與承辦個人雲端硬碟（過渡方案，說明書第 7 節）。
export const firebaseConfig = {
  apiKey: 'AIzaSyAY78EGL2KgWbsPTKKLKM1-Wrwn_qJiV98',
  authDomain: 'ylc-sped-eval-test-1202.firebaseapp.com',
  projectId: 'ylc-sped-eval-test-1202',
  appId: '1:930981096357:web:d977c42c848bc0cd70964c',
};
// 收檔程式（Google Apps Script）
export const GAS_URL = 'https://script.google.com/macros/s/AKfycbzgtH7Wur_Bf3G3wIo41_UVvSlkvqeykQZCsB0MUAaV66-qCb9DD4YnIM-37qxDf169DA/exec';
