'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('uploadApi', {
  get: () => ipcRenderer.invoke('upload:get'),
  save: (s) => ipcRenderer.invoke('upload:save', s),
  test: (s) => ipcRenderer.invoke('upload:test', s),
  fromFileZilla: () => ipcRenderer.invoke('upload:filezilla'),
});
