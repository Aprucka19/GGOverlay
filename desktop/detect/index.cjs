/**
 * Automatic detection in the desktop app. Off until the player turns it on. A "source" per game
 * watches that player's own machine and emits events; the page decides which rule they fire.
 *
 * Adding a game: write a module with `create(options) -> { close() }` that calls `options.emit`,
 * list it here, and add its bindings in src/detect/games.ts.
 */
const path = require('node:path')

const SOURCES = {
  sts2: (options) => {
    const { createSts2Source, HP_REGION } = require('./sts2.cjs')
    let screenReader = null
    if (options.screen && process.platform === 'darwin') {
      const { createScreenReader } = require('./screen.cjs')
      screenReader = createScreenReader({ cacheDir: options.cacheDir, region: HP_REGION })
    }
    return createSts2Source({ ...options, screenReader })
  },
}

function register({ app, ipcMain, target }) {
  let source = null
  const send = (channel, value) => {
    const window = target()
    if (window && !window.isDestroyed()) window.webContents.send(channel, value)
  }
  const stop = () => {
    source?.close()
    source = null
  }

  ipcMain.on('detect:set', (event, config) => {
    if (event.sender !== target()?.webContents) return
    stop()
    const create = config && SOURCES[config.game]
    if (!create) return
    source = create({
      mates: !!config.mates,
      screen: !!config.screen,
      cacheDir: path.join(app.getPath('userData'), 'detect'),
      emit: (found) => send('detect:event', { game: config.game, ...found }),
      status: (text) => send('detect:status', text),
    })
  })
  app.on('will-quit', stop)
}

module.exports = { register }
