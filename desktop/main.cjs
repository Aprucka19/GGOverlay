const { app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, Tray, nativeImage, screen, session, shell, systemPreferences } = require('electron')
const path = require('node:path')
const { createSummoner } = require('./summon.cjs')
const updates = require('./updates.cjs')
const resume = require('./resume.cjs')
const { createLog, createLimit } = require('./faults.cjs')
const detect = require('./detect/index.cjs')
const spotify = require('./spotify.cjs')
const clips = require('./clips.cjs')

const page = path.join(__dirname, '..', 'dist', 'index.html')
const icon = path.join(__dirname, '..', 'dist', 'icon.png')
const preload = path.join(__dirname, 'preload.cjs')

let main = null
let overlay = null
let tray = null
let interactive = false
let keepOnTop = null
let quitting = false
let hovering = false // woken by the mouse
let accepting = false
let directAt = 0 // when the mouse was last on a button that needs no waking
let hit = { rects: [], wiggle: true, hold: false }
let watchCursor = null
let inRoom = false
let resuming = null // set when an update has just restarted the app
const summoner = createSummoner()

// Automated tests run the real app on someone's computer: quiet keeps it from being seen, heard,
// clicked, focused or given the global shortcuts. The windows still exist and behave.
const quiet = !!process.env.GG_QUIET
if (quiet) {
  app.commandLine.appendSwitch('mute-audio')
  app.on('browser-window-created', (_e, w) => {
    w.setOpacity(0)
    w.setIgnoreMouseEvents(true)
    w.setFocusable(false)
    w.setIgnoreMouseEvents = w.setFocusable = w.focus = () => {}
    w.show = () => w.showInactive()
  })
}

const webPreferences = { preload, contextIsolation: true, sandbox: true, backgroundThrottling: false }

let note = console.warn
// Without this, one stray error puts a box over the game.
process.on('uncaughtException', (error) => note('app fault', error))
process.on('unhandledRejection', (error) => note('app fault', error))

/** Notes errors from a window's page, and loads it again if it crashes. */
function lookAfter(window, before = () => {}) {
  const again = createLimit()
  window.webContents.on('console-message', (e) => e.level === 'error' && note('page', e.message))
  window.webContents.on('render-process-gone', (_e, { reason }) => {
    if (quitting || reason === 'clean-exit') return
    note('page crashed', reason)
    if (!again()) return
    before()
    setTimeout(() => !window.isDestroyed() && window.webContents.reload(), 300)
  })
}

/** Only our own page may load in our windows; web links open in the real browser. */
function lockDown(window) {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
}

// Fixed addresses only: the page asks for a pane by name, never for a URL.
const SETTINGS_PANES = {
  darwin: {
    camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
    screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  },
  win32: { camera: 'ms-settings:privacy-webcam' },
}

function createMain() {
  // Back from an update with the overlay up, someone is mid-game: the window stays in the tray.
  const tucked = !!resuming?.overlay
  main = new BrowserWindow({ width: 980, height: 760, ...resuming?.bounds, minWidth: 380, title: 'GGOverlay', icon, backgroundColor: '#0e1016', autoHideMenuBar: true, show: !quiet && !tucked, webPreferences })
  if (quiet && !tucked) main.showInactive()
  // Unless the room could not be reopened.
  if (tucked) setTimeout(() => !overlay && main?.show(), 15_000)
  lockDown(main)
  // The room went with it: go back in, as after an update.
  lookAfter(main, () => (resuming = { room: inRoom, overlay: !!overlay }))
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
    acceptFirstMouse: true,
    show: false,
    ...(process.platform === 'darwin' && { type: 'panel' }),
    webPreferences,
  })
  lockDown(overlay)
  // It comes back locked, whatever it was doing.
  lookAfter(overlay, () => setInteractive(false))
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  overlay.setIgnoreMouseEvents(true)
  overlay.loadFile(page, { query: { view: 'overlay' } })
  overlay.once('ready-to-show', () => overlay.showInactive())
  overlay.on('closed', () => {
    overlay = null
    if (!quitting) setAccessory(false)
    interactive = false
    clearInterval(keepOnTop)
    clearInterval(watchCursor)
    hovering = false
    hit = { rects: [], wiggle: true, hold: false }
    updateTray()
  })
  // Some games push themselves above everything when they gain focus.
  keepOnTop = setInterval(() => overlay?.isVisible() && overlay.moveTop(), 3000)
  accepting = false
  summoner.sleep()
  watchCursor = setInterval(followCursor, 30)
}

function accept(on) {
  if (accepting === on) return
  accepting = on
  overlay.setIgnoreMouseEvents(!on)
}

/** Wiggling over the overlay wakes it without taking keyboard focus from the game. */
function followCursor() {
  if (!overlay || interactive || !overlay.isVisible()) return
  // Mid-drag the cursor can run ahead of the panel; keep hold of it.
  if (hit.hold) return accept(true)
  const cursor = screen.getCursorScreenPoint()
  const origin = overlay.getContentBounds()
  const point = { x: cursor.x - origin.x, y: cursor.y - origin.y }
  // A few small buttons work without waking the overlay.
  const direct = hit.direct?.some((r) => point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height)
  if (direct) directAt = Date.now()
  else if (directAt && Date.now() - directAt > 2500) {
    directAt = 0
    overlay.webContents.send('overlay:command', 'away')
  }
  // With a box open the next click is ours, wherever it lands: it closes the box. The box also closes
  // soon after the mouse leaves it, so the game never waits long for its clicks.
  if (!hit.wiggle && !hovering) return accept(!!direct || !!hit.menu)
  // A wiggle that crosses those buttons still counts as one.
  const state = summoner.step(point, Date.now(), hit.rects)
  accept(!!direct || state.accept || !!hit.menu)
  if (state.awake !== hovering) {
    hovering = state.awake
    overlay.webContents.send('overlay:command', hovering ? 'hover' : 'passive')
  }
}

/**
 * A regular Mac app that gets clicked is brought forward, and macOS slides to the desktop its main
 * window is on, away from a fullscreen game. An accessory app (no Dock icon) is left where it is, so
 * we are one for as long as the overlay is up. The tray icon still opens the main window.
 */
function setAccessory(on) {
  if (process.platform !== 'darwin') return
  app.setActivationPolicy(on || quiet ? 'accessory' : 'regular')
  if (!on && !quiet) app.dock?.show()
}

function setOverlay(visible) {
  if (visible && !overlay) {
    setAccessory(true)
    createOverlay()
  } else if (!visible && overlay) overlay.destroy()
  updateTray()
}

function setInteractive(on) {
  if (!overlay) return
  interactive = on
  hovering = false
  summoner.sleep()
  accepting = on
  overlay.setIgnoreMouseEvents(!on)
  overlay.setFocusable(on)
  if (on) {
    overlay.show()
    // It may have been hidden: the cameras need to know it can be seen again.
    overlay.webContents.send('overlay:shown', true)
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
    overlay.webContents.send('overlay:shown', false)
  } else {
    overlay.showInactive()
    overlay.webContents.send('overlay:shown', true)
  }
}

function updateTray() {
  if (main && !main.isDestroyed()) main.webContents.send('overlay:changed', !!overlay)
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open GGOverlay', click: () => main?.show() },
      { label: 'Overlay', type: 'checkbox', checked: !!overlay, click: (item) => setOverlay(item.checked) },
      { label: 'Unlock overlay', enabled: !!overlay, click: () => command('toggle') },
      { type: 'separator' },
      { label: 'Check for updates', click: () => (main?.show(), updates.check()) },
      { label: 'Quit GGOverlay', click: () => app.quit() },
    ]),
  )
}

if (!app.requestSingleInstanceLock() && !process.env.GG_ALLOW_MULTIPLE) app.quit()
else {
  app.on('second-instance', () => main?.show())
  app.whenReady().then(() => {
    note = createLog(app.getPath('userData'))
    resuming = resume.take(app.getPath('userData'))
    if (quiet || resuming?.overlay) setAccessory(true)
    createMain()
    if (!quiet) {
      tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 18, height: 18 }))
      tray.setToolTip('GGOverlay')
      tray.on('click', () => main?.show())
    }
    updateTray()
    updates.start(
      (state) => main && !main.isDestroyed() && main.webContents.send('update:changed', state),
      () => {
        const state = { room: inRoom, overlay: !!overlay?.isVisible(), bounds: main?.getNormalBounds() }
        resume.save(app.getPath('userData'), state)
        return state
      },
    )
    ipcMain.on('room:open', (e, open) => e.sender === main?.webContents && (inRoom = !!open))
    ipcMain.handle('update:resuming', () => {
      const state = resuming
      resuming = null
      return state
    })
    detect.register({ app, ipcMain, target: () => main, note })
    ipcMain.handle('update:current', () => updates.current())
    ipcMain.on('update:apply', (e) => e.sender === main?.webContents && updates.apply())

    const shortcuts = {
      'CommandOrControl+Shift+K': () => command('palette'),
      'CommandOrControl+Shift+G': () => command('toggle'),
      'CommandOrControl+Shift+H': toggleHidden,
      'CommandOrControl+Shift+D': () => main?.webContents.send('drink:done'),
    }
    for (const [keys, run] of quiet ? [] : Object.entries(shortcuts))
      if (!globalShortcut.register(keys, run)) console.warn(`Shortcut ${keys} is taken by another app`)

    spotify.register(ipcMain, { shell, clipboard })
    clips.register({ app, dialog, ipcMain, desktopCapturer, globalShortcut, screen, session, shell, systemPreferences, main: () => main, overlay: () => overlay, quiet, note })
    ipcMain.on('overlay:arrange', () => command('arrange'))
    ipcMain.on('app:quit', () => app.quit())
    ipcMain.on('overlay:set', (_e, visible) => setOverlay(visible))
    ipcMain.handle('overlay:visible', () => !!overlay)
    // The whole screen in the overlay window's coordinates: games fill it, the window does not.
    // macOS hands an app that never asked a black picture instead of an error, so ask first.
    ipcMain.handle('camera:access', () => {
      // Chromium's stand-in camera, used by the tests, needs nobody's permission.
      if (process.platform !== 'darwin' || app.commandLine.hasSwitch('use-fake-device-for-media-stream')) return true
      return systemPreferences.askForMediaAccess('camera')
    })
    ipcMain.on('settings:open', (_e, pane) => {
      const panes = SETTINGS_PANES[process.platform]
      if (panes && Object.hasOwn(panes, pane)) shell.openExternal(panes[pane])
    })
    ipcMain.handle('overlay:display', () => {
      if (!overlay) return null
      const inside = overlay.getContentBounds()
      const { bounds, workArea } = screen.getDisplayMatching(inside)
      // A full-screen game on a notched Mac stops below the notch, which has a taller menu bar.
      const menu = workArea.y - bounds.y
      const notch = process.platform === 'darwin' && menu > 30 ? menu : 0
      return { x: bounds.x - inside.x, y: bounds.y + notch - inside.y, width: bounds.width, height: bounds.height - notch }
    })
    ipcMain.on('overlay:hit', (e, next) => e.sender === overlay?.webContents && (hit = next))
    ipcMain.on('overlay:interactive', (e, on) => e.sender === overlay?.webContents && setInteractive(on))
  })
  app.on('before-quit', () => (quitting = true))
  app.on('activate', () => main?.show())
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => app.quit())
}
