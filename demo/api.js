// window.api for the browser demo: the screens call window.api.call(method, payload) exactly as in the desktop app,
// and the app's own router.js and repo.js (copied in by scripts/build-demo.mjs) answer it on an in-memory SQLite
// database (sql.js) filled with a sample lab. Desktop-only things (PDF files, folders, WhatsApp, licence, updates)
// answer with a short explanation instead. Everything resets when the page is reloaded.
import { makeDatabase } from './shim.js';
import { APP_VERSION } from './build-info.js';

const here = (f) => new URL(f, import.meta.url).href;   // the page's <base> points at src/renderer/, not here
let ready;
window.api = { call: (method, payload) => ready.then((router) => router.call(method, payload)) };

const DOCS = 'C:\\Users\\Lab\\Documents\\Delta Labs';
const control = {
  current: () => ({ features: {}, locked: false, settingsLocked: false }),
  info: () => ({
    version: APP_VERSION, installId: 'demo', configured: false, activated: false, keyHint: '', licence: { status: 'off' },
    notice: null, lastSync: { at: null, ok: null, error: null }, locked: false, message: null, lockWarning: null,
    updateRequired: false, subscription: {}, features: {}, settingsLocked: false, popup: null, heartbeatMinutes: 60,
  }),
  activate: () => { throw new Error('Demo: the licence key is entered here in the desktop app.'); },
  syncNow: () => control.info(),
  popupSeen: () => control.info(),
  noteError: () => {},
};

function platform(AppError, QRCode) {
  const demo = (what) => () => { throw new AppError(`Demo: ${what}`); };
  const backupAt = new Date().toISOString();
  const folders = () => ({
    pdfRoot: DOCS, defaultPdfRoot: DOCS, subfolders: ['Challans', 'Invoices', 'Statements', 'Reports'],
    backupDir: 'G:\\My Drive\\Delta Labs Backup', lastBackupAt: backupAt, lastBackupFile: '', lastBackupError: '',
    driveGuess: 'G:\\My Drive', dbFile: 'C:\\Users\\Lab\\AppData\\Roaming\\Delta Labs\\delta-labs.db',
  });
  return {
    qrSvgs: async (texts) => Promise.all((Array.isArray(texts) ? texts : [texts]).slice(0, 500)
      .map((t) => QRCode.toString(String(t), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }))),
    exportPdf: (p) => { throw new AppError(`Demo: in the app this saves "${p?.name ?? 'document'}.pdf" in ${DOCS}\\${p?.folder ?? ''}`
      + ' (password-protected if Lab Settings say so) and opens it. Use the Print button to see the document.'); },
    openFile: demo('in the app this opens the saved PDF.'),
    showInFolder: demo('in the app this shows the PDF in Windows Explorer.'),
    shareWhatsApp: demo("in the app this opens the doctor's WhatsApp chat with the message typed in and the PDF ready to paste."),
    folders,
    chooseFolder: demo('in the app this opens the Windows folder picker (for example a Google Drive folder for backups).'),
    setPdfRoot: demo('in the app the PDFs can be moved to another folder here.'),
    setBackupDir: demo('in the app backups go to the folder you choose, for example in Google Drive.'),
    backupNow: () => `G:\\My Drive\\Delta Labs Backup\\delta-labs-${new Date().toISOString().slice(0, 10)}.db (demo)`,
    openFolder: demo('in the app this opens the folder in Windows Explorer.'),
    backup: demo('in the app this saves a copy of the database where you choose.'),
    dbPath: () => folders().dbFile,
    updateStatus: () => ({ status: 'dev' }),
    checkUpdate: () => ({ status: 'dev' }),
    downloadUpdate: () => ({ status: 'dev' }),
    installUpdate: () => ({ ok: false, reason: 'Demo' }),
  };
}

ready = (async () => {
  const SQL = await window.initSqlJs({ locateFile: (f) => here(f) });
  globalThis.__DemoDatabase = makeDatabase(SQL);   // src/main/db.js opens it (see build-demo.mjs)
  const [{ openDatabase }, { createRepo, AppError }, { createRouter }, { seed }, QRCode] = await Promise.all([
    import('../src/main/db.js'), import('../src/main/repo.js'), import('../src/main/router.js'), import('./seed.js'), import('./qrcode.js')]);
  const db = openDatabase(':memory:');
  const repo = createRepo(db);
  seed(repo, db);
  const router = createRouter({ repo, control, platform: platform(AppError, QRCode) });
  await router.call('login', { username: 'admin', password: 'admin@123' });   // the demo opens signed in as the admin
  return router;
})();
ready.catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('afterbegin', `<div class="demo-bar err">The demo could not start: ${String(e.message).replace(/</g, '&lt;')}</div>`);
});
