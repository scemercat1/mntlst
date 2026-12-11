// Desktop version (.exe): opens the game in its own window, without a browser.
const { app, BrowserWindow, protocol, net, ipcMain } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const AI_URL = 'https://cbi-llama-proxy.junethecat07.workers.dev/';

// the game files are served from app://game/ so ES modules and fetch work like on a website
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 800,
    minHeight: 500,
    title: 'Rădăuți',
    backgroundColor: '#0d1014',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.loadURL('app://game/index.html');
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
}

app.whenReady().then(() => {
  protocol.handle('app', async (req) => {
    const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url).pathname)));
    if (!file.startsWith(ROOT)) return new Response('Not found', { status: 404 });
    try {
      return await net.fetch(pathToFileURL(file).toString());
    } catch (_) {
      return new Response('Not found', { status: 404 });
    }
  });
  // talking with the townsfolk: the request goes from here, so the browser rules for
  // other websites do not get in the way
  ipcMain.handle('ai-chat', async (_e, messages) => {
    if (!Array.isArray(messages)) return { response: '' };
    const clean = messages.slice(-14).map((m) => ({ role: String(m.role || 'user').slice(0, 12), content: String(m.content || '').slice(0, 4000) }));
    const res = await net.fetch(AI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: clean }) });
    return res.json();
  });
  ipcMain.on('quit', () => app.quit());
  createWindow();
});
app.on('window-all-closed', () => app.quit());
