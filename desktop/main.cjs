const { app, BrowserWindow, globalShortcut, ipcMain, Menu, Tray, nativeImage, screen, shell } = require('electron')
const path = require('node:path')

const page = path.join(__dirname, '..', 'dist', 'index.html')
const icon = path.join(__dirname, '..', 'dist', 'icon.png')
const preload = path.join(__dirname, 'preload.cjs')

let main = null
let overlay = null
let tray = null
let interactive = false
let keepOnTop = null
let quitting = false

const webPreferences = { preload, contextIsolation: true, sandbox: true, backgroundThrottling: false }

/** Only our own page may load in our windows; web links open in the real browser. */
function lockDown(window) {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
}

function createMain() {
  main = new BrowserWindow({ width: 980, height: 760, minWidth: 380, title: 'GGOverlay', icon, backgroundColor: '#0e1016', autoHideMenuBar: true, webPreferences })
  lockDown(main)
  main.loadFile(page)
  // With the overlay up, closing the window tucks it into the tray so the game carries on.
  main.on('close', (event) => {
    if (quitting || !overlay) return
    event.preventDefault()
    main.hide()
  })
  main.on('closed', () => {
    main = null
    app.quit()
  })
}

function createOverlay() {
  // Cover the display the main window is on; only the panel is drawn.
  const { workArea } = screen.getDisplayMatching(main.getBounds())
  overlay = new BrowserWindow({
    ...workArea,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    fullscreenable: false,
    focusable: false,
    show: false,
    ...(process.platform === 'darwin' && { type: 'panel' }),
    webPreferences,
  })
  lockDown(overlay)
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  overlay.setIgnoreMouseEvents(true)
  overlay.loadFile(page, { query: { view: 'overlay' } })
  overlay.once('ready-to-show', () => overlay.showInactive())
  overlay.on('closed', () => {
    overlay = null
    interactive = false
    clearInterval(keepOnTop)
    updateTray()
  })
  // Some games push themselves above everything when they gain focus.
  keepOnTop = setInterval(() => overlay?.isVisible() && overlay.moveTop(), 3000)
}

function setOverlay(visible) {
  if (visible && !overlay) createOverlay()
  else if (!visible && overlay) overlay.close()
  updateTray()
}

function setInteractive(on) {
  if (!overlay) return
  interactive = on
  overlay.setIgnoreMouseEvents(!on)
  overlay.setFocusable(on)
  if (on) {
    overlay.show()
    overlay.focus()
  } else {
    overlay.blur()
  }
}

function command(name) {
  if (!overlay) return
  const next = name === 'toggle' ? (interactive ? 'passive' : 'interactive') : name
  setInteractive(next !== 'passive')
  overlay.webContents.send('overlay:command', next)
}

function toggleHidden() {
  if (!overlay) return setOverlay(true)
  if (overlay.isVisible()) {
    command('passive')
    overlay.hide()
  } else overlay.showInactive()
}

function updateTray() {
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open GGOverlay', click: () => main?.show() },
      { label: 'Overlay', type: 'checkbox', checked: !!overlay, click: (item) => setOverlay(item.checked) },
      { label: 'Unlock overlay', enabled: !!overlay, click: () => command('toggle') },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  )
}

if (!app.requestSingleInstanceLock() && !process.env.GG_ALLOW_MULTIPLE) app.quit()
else {
  app.on('second-instance', () => main?.show())
  app.whenReady().then(() => {
    createMain()
    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 18, height: 18 }))
    tray.setToolTip('GGOverlay')
    tray.on('click', () => main?.show())
    updateTray()

    const shortcuts = {
      'CommandOrControl+Shift+Space': () => command('palette'),
      'CommandOrControl+Shift+G': () => command('toggle'),
      'CommandOrControl+Shift+H': toggleHidden,
    }
    for (const [keys, run] of Object.entries(shortcuts))
      if (!globalShortcut.register(keys, run)) console.warn(`Shortcut ${keys} is taken by another app`)

    ipcMain.on('overlay:set', (_e, visible) => setOverlay(visible))
    ipcMain.handle('overlay:visible', () => !!overlay)
    ipcMain.on('overlay:interactive', (e, on) => e.sender === overlay?.webContents && setInteractive(on))
  })
  app.on('before-quit', () => (quitting = true))
  app.on('activate', () => main?.show())
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => app.quit())
}
