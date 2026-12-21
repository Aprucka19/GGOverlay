const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ggDesktop', {
  platform: process.platform,
  setOverlay: (visible) => ipcRenderer.send('overlay:set', !!visible),
  overlayVisible: () => ipcRenderer.invoke('overlay:visible'),
  setInteractive: (on) => ipcRenderer.send('overlay:interactive', !!on),
  setHitAreas: (areas) => ipcRenderer.send('overlay:hit', areas),
  quit: () => ipcRenderer.send('app:quit'),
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
