// What the game page may use from the desktop app.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('native', {
  isApp: true,
  chat: (messages) => ipcRenderer.invoke('ai-chat', messages),
  quit: () => ipcRenderer.send('quit'),
});
