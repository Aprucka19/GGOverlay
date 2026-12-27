const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ggDesktop', {
  platform: process.platform,
  setOverlay: (visible) => ipcRenderer.send('overlay:set', !!visible),
  overlayVisible: () => ipcRenderer.invoke('overlay:visible'),
  setInteractive: (on) => ipcRenderer.send('overlay:interactive', !!on),
  setHitAreas: (areas) => ipcRenderer.send('overlay:hit', areas),
  quit: () => ipcRenderer.send('app:quit'),
  currentUpdate: () => ipcRenderer.invoke('update:current'),
  applyUpdate: () => ipcRenderer.send('update:apply'),
  onUpdate(callback) {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on('update:changed', listener)
    return () => ipcRenderer.removeListener('update:changed', listener)
  },
  onOverlayChange(callback) {
    const listener = (_event, visible) => callback(visible)
    ipcRenderer.on('overlay:changed', listener)
    return () => ipcRenderer.removeListener('overlay:changed', listener)
  },
  onCommand(callback) {
    const listener = (_event, command) => callback(command)
    ipcRenderer.on('overlay:command', listener)
    return () => ipcRenderer.removeListener('overlay:command', listener)
  },
})

const listen = (channel) => (callback) => {
  const listener = (_event, value) => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}
contextBridge.exposeInMainWorld('ggDetect', {
  set: (config) => ipcRenderer.send('detect:set', config),
  onEvent: listen('detect:event'),
  onStatus: listen('detect:status'),
  onRunning: listen('detect:running'),
})
