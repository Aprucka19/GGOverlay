const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ggDesktop', {
  platform: process.platform,
  setOverlay: (visible) => ipcRenderer.send('overlay:set', !!visible),
  overlayVisible: () => ipcRenderer.invoke('overlay:visible'),
  setInteractive: (on) => ipcRenderer.send('overlay:interactive', !!on),
  setHitAreas: (areas) => ipcRenderer.send('overlay:hit', areas),
  quit: () => ipcRenderer.send('app:quit'),
  arrangeOverlay: () => ipcRenderer.send('overlay:arrange'),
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
  onOverlayShown(callback) {
    const listener = (_event, shown) => callback(shown)
    ipcRenderer.on('overlay:shown', listener)
    return () => ipcRenderer.removeListener('overlay:shown', listener)
  },
  onDoneKey(callback) {
    const listener = () => callback()
    ipcRenderer.on('drink:done', listener)
    return () => ipcRenderer.removeListener('drink:done', listener)
  },
  onCommand(callback) {
    const listener = (_event, command) => callback(command)
    ipcRenderer.on('overlay:command', listener)
    return () => ipcRenderer.removeListener('overlay:command', listener)
  },
})

if (process.platform === 'darwin')
  contextBridge.exposeInMainWorld('ggSpotify', {
    read: () => ipcRenderer.invoke('spotify:read'),
    command: (name, value) => ipcRenderer.invoke('spotify:command', name, value),
  })
