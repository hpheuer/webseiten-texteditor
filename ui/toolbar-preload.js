'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openFolder: () => ipcRenderer.send('ui:open-folder'),
  openFile: (rel) => ipcRenderer.send('ui:open-file', rel),
  save: () => ipcRenderer.send('ui:save'),
  discard: () => ipcRenderer.send('ui:discard'),
  preview: () => ipcRenderer.send('ui:preview'),
  upload: () => ipcRenderer.send('ui:upload'),
  uploadSettings: () => ipcRenderer.send('ui:upload-settings'),
  meta: (m) => ipcRenderer.send('ui:meta', m),
  format: (cmd, arg) => ipcRenderer.send('ui:format', cmd, arg),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onLinkAt: (fn) => ipcRenderer.on('link-at', (_e, href) => fn(href)),
});
