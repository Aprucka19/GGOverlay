const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ggDesktop', {
  platform: process.platform,
  setOverlay: (visible) => ipcRenderer.send('overlay:set', !!visible),
  overlayVisible: () => ipcRenderer.invoke('overlay:visible'),
  openSettings: (pane) => ipcRenderer.send('settings:open', String(pane)),
  cameraAccess: () => ipcRenderer.invoke('camera:access'),
  overlayDisplay: () => ipcRenderer.invoke('overlay:display'),
  setInteractive: (on) => ipcRenderer.send('overlay:interactive', !!on),
  setHitAreas: (areas) => ipcRenderer.send('overlay:hit', areas),
  quit: () => ipcRenderer.send('app:quit'),
  openJam: (url) => ipcRenderer.invoke('jam:open', url),
  jamFromClipboard: () => ipcRenderer.invoke('jam:clipboard'),
  arrangeOverlay: () => ipcRenderer.send('overlay:arrange'),
  currentUpdate: () => ipcRenderer.invoke('update:current'),
  applyUpdate: () => ipcRenderer.send('update:apply'),
  resuming: () => ipcRenderer.invoke('update:resuming'),
  setInRoom: (open) => ipcRenderer.send('room:open', open),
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
  onName: listen('detect:name'),
})
contextBridge.exposeInMainWorld('ggClips', {
  platform: process.platform,
  source: (withMic) => ipcRenderer.invoke('clips:source', !!withMic),
  write: (file, data) => ipcRenderer.invoke('clips:write', String(file), data),
  folder: () => ipcRenderer.invoke('clips:folder'),
  chooseFolder: () => ipcRenderer.invoke('clips:choose'),
  usualFolder: () => ipcRenderer.invoke('clips:usual'),
  openFolder: () => ipcRenderer.send('clips:open'),
  setArmed: (on) => ipcRenderer.send('clips:armed', !!on),
  onKey: listen('clips:key'),
})
if (process.platform === 'darwin')
  contextBridge.exposeInMainWorld('ggSpotify', {
    read: () => ipcRenderer.invoke('spotify:read'),
    command: (name, value) => ipcRenderer.invoke('spotify:command', name, value),
  })
