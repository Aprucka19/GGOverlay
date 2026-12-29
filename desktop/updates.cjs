// Finds newer releases on GitHub and gets them installed.
//  - Windows (Setup) and Linux (AppImage): electron-updater downloads in the background and
//    installs when the app quits.
//  - Mac: the app is not signed with an Apple developer ID, so it cannot use that updater. It
//    downloads the new disk image, checks it, swaps itself out and reopens.
//  - Windows portable and anything unpackaged: a link to the download page.
const { app, net, Notification, shell } = require('electron')
const { execFile, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const { newer, pickAsset } = require('./versions.cjs')

const run = promisify(execFile)
const REPO = 'Aprucka19/GGOverlay'
const PAGE = `https://github.com/${REPO}/releases/latest`
const EVERY_MS = 4 * 60 * 60 * 1000
// Tests can point the check at a server on this machine, never anywhere else.
const testFeed = /^http:\/\/127\.0\.0\.1:\d+\//.test(process.env.GG_UPDATE_FEED ?? '') ? process.env.GG_UPDATE_FEED : null

const mode =
  process.platform === 'darwin' ? 'reinstall'
  : (process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_FILE) || process.env.APPIMAGE ? 'restart'
  : 'page'

let state = null // { version, mode, status: 'available' | 'downloading' | 'ready', error? }
let release = null
let updater = null
let publish = () => {}
let leaving = () => ({}) // called as the app goes down for an update; says whether the overlay was up

function set(next) {
  const fresh = next && next.version !== state?.version
  state = next
  publish(state)
  if (fresh && Notification.isSupported())
    new Notification({ title: 'GGOverlay update', body: `Version ${next.version} is available. Open GGOverlay to install it.` }).show()
}

async function check() {
  if (!app.isPackaged) return
  try {
    if (mode === 'restart') return void (await updater.checkForUpdates())
    const response = await net.fetch(testFeed ?? `https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json' } })
    if (!response.ok) return
    const latest = await response.json()
    const version = String(latest.tag_name).replace(/^v/, '')
    if (!newer(version, app.getVersion()) || state?.status === 'downloading') return
    release = latest
    set({ version, mode, status: 'available' })
  } catch (error) {
    console.warn('update check failed', error.message)
  }
}

/** The running .app, if it is somewhere we can replace it. */
function appBundle() {
  const bundle = path.resolve(process.execPath, '..', '..', '..')
  if (!bundle.endsWith('.app') || bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) return null
  try {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK)
    fs.accessSync(bundle, fs.constants.W_OK)
    return bundle
  } catch {
    return null
  }
}

async function reinstallMac() {
  const asset = pickAsset(release.assets, process.arch)
  if (!asset) throw new Error('That release has no Mac download.')
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ggoverlay-update-'))
  const dmg = path.join(work, 'update.dmg')
  const response = await net.fetch(asset.browser_download_url)
  if (!response.ok) throw new Error('The download failed.')
  const data = Buffer.from(await response.arrayBuffer())
  // GitHub records a checksum for every release file.
  if (asset.digest !== `sha256:${createHash('sha256').update(data).digest('hex')}`) throw new Error('The download was damaged.')
  fs.writeFileSync(dmg, data)

  const bundle = appBundle()
  if (!bundle) {
    // Running from somewhere read-only: hand over the disk image to drag across.
    await shell.openPath(dmg)
    return
  }
  const mount = path.join(work, 'mount')
  const staged = path.join(work, 'GGOverlay.app')
  await run('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mount])
  try {
    await run('ditto', [path.join(mount, 'GGOverlay.app'), staged])
  } finally {
    await run('hdiutil', ['detach', mount]).catch(() => {})
  }
  await run('codesign', ['--verify', '--deep', staged])
  // Swap after we have exited; the old app is kept until the new one is in place.
  const script = `
    while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
    rm -rf "$2.old" && mv "$2" "$2.old" || exit 1
    if ditto "$3" "$2"; then rm -rf "$2.old"; else rm -rf "$2"; mv "$2.old" "$2"; fi
    rm -rf "$4"
    # Behind the game when the overlay was over one.
    [ -n "$GG_NO_RELAUNCH" ] || open $5 "$2"`
  const { overlay } = leaving()
  spawn('/bin/sh', ['-c', script, 'sh', String(process.pid), bundle, staged, work, overlay ? '-g' : ''], { detached: true, stdio: 'ignore' }).unref()
  app.quit()
}

async function apply() {
  if (!state) return
  if (mode === 'page') return void shell.openExternal(PAGE)
  if (mode === 'restart') {
    if (state.status !== 'ready') return
    leaving()
    // Silently, and start again afterwards.
    return updater.quitAndInstall(true, true)
  }
  if (state.status === 'downloading') return
  set({ ...state, status: 'downloading', error: undefined })
  try {
    await reinstallMac()
    set({ ...state, status: 'available' })
  } catch (error) {
    set({ ...state, status: 'available', error: error.message })
  }
}

function start(onChange, onLeaving) {
  publish = onChange
  leaving = onLeaving
  if (!app.isPackaged) return
  if (mode === 'restart') {
    updater = require('electron-updater').autoUpdater
    updater.on('update-available', (info) => set({ version: info.version, mode, status: 'downloading' }))
    updater.on('update-downloaded', (info) => set({ version: info.version, mode, status: 'ready' }))
    updater.on('error', (error) => console.warn('update failed', error.message))
  }
  setTimeout(check, testFeed ? 0 : 3000)
  setInterval(check, EVERY_MS)
}

module.exports = { start, check, apply, current: () => state }
