/**
 * Automatic detection in the desktop app. Off until the player turns it on. A "source" per game
 * watches that player's own machine and emits events; the page decides which rule they fire.
 *
 * Adding a game: write a module with `create(options) -> { close() }` that calls `options.emit`,
 * list it here, and add its bindings in src/detect/games.ts.
 */
const path = require('node:path')
const { watchRunning } = require('./running.cjs')

/** `GG_DETECT_DEBUG=1` prints what was detected and read, for checking against the game. */
const debug = process.env.GG_DETECT_DEBUG ? (...parts) => console.log(new Date().toISOString().slice(11, 23), 'detect', ...parts) : () => {}

const PROCESSES = {
  // The server is Java too, so off Windows the command line has to name the game.
  minecraft: { names: ['javaw.exe', 'java.exe', 'Minecraft.exe'], args: /--gameDir|net\.minecraft\.client/ },
  sts2: ['Slay the Spire 2', 'SlayTheSpire2', 'SlayTheSpire2.exe'],
  'were-all-in': ['WereAllIn.exe', 'WereAllIn'],
}

const SOURCES = {
  'were-all-in': (options) => require('./were-all-in.cjs').createWereAllInSource(options),
  minecraft: (options) => require('./minecraft.cjs').createMinecraftSource(options),
  sts2: (options) => {
    const { createSts2Source, HP_REGION, WINDOW } = require('./sts2.cjs')
    let screenReader = null
    if (options.screen && process.platform === 'darwin') {
      const { createScreenReader } = require('./screen.cjs')
      screenReader = createScreenReader({ cacheDir: options.cacheDir, window: WINDOW, region: HP_REGION, debug: options.debug })
    }
    return createSts2Source({ ...options, screenReader })
  },
}

function register({ app, ipcMain, target, note = console.warn }) {
  let source = null
  let unwatch = null
  const send = (channel, value) => {
    const window = target()
    if (window && !window.isDestroyed()) window.webContents.send(channel, value)
  }
  const stop = () => {
    source?.close()
    unwatch?.()
    unwatch = null
    source = null
  }

  ipcMain.on('detect:set', (event, config) => {
    if (event.sender !== target()?.webContents) return
    stop()
    debug('set', JSON.stringify(config))
    const create = config && SOURCES[config.game]
    if (!create) return
    unwatch = watchRunning(PROCESSES[config.game] ?? [], (running) => {
      debug('running', running)
      send('detect:running', running)
    })
    const options = {
      mates: !!config.mates,
      screen: !!config.screen,
      cacheDir: path.join(app.getPath('userData'), 'detect'),
      debug,
      identity: (name) => send('detect:name', name),
      emit(found) {
        debug('event', JSON.stringify(found))
        send('detect:event', { game: config.game, ...found })
      },
      status(text) {
        if (text) debug('status', text)
        send('detect:status', text)
      },
      onError: (error) => note('detector', error),
    }
    try {
      source = create(options)
    } catch (error) {
      note('detector', error)
      send('detect:status', 'Could not start watching the game. Disconnect it and connect it again.')
    }
  })
  app.on('will-quit', stop)
}

module.exports = { register }
