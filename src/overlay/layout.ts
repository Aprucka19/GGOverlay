/**
 * Where the overlay's pieces sit, per game. A manual ruleset uses the player's own settings; a game
 * with a design starts from spots chosen around its HUD. Either can be rearranged, and each is
 * remembered separately on this computer. Pure, so it is unit tested.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
/** A point in the game's picture as fractions of it: the piece is centred on x, its top at y. */
export interface Spot {
  x: number
  y: number
}
export type Corner = 'tl' | 'tr' | 'bl' | 'br'

export interface Placement {
  corner: Corner
  /** Pixels from the chosen corner of the overlay window. */
  offsetX: number
  offsetY: number
  width: number
  height: number
  compact: boolean
  /** Games with a design rest as a wide strip centred here, instead of a panel in a corner. */
  bar: Spot | null
  barWidth: number
  /** null: the standard place (videos along the bottom, announcements near the top). */
  videos: Spot | null
  news: Spot | null
}
export type Layouts = Record<string, Partial<Placement>>

interface Design {
  /** Width over height of the game's picture, centred on the screen with bars around it; 0: it fills any screen. */
  aspect: number
  /** Where the strip goes when the screen has no band above the game: an empty stretch of its HUD. */
  inHud: Spot & { width: number }
  /** Videos stack down the screen's edge, between these fractions of the picture's size. */
  column: { width: number; height: number }
  /** How wide the strip opens out into when woken. */
  panelWidth: number
  videos: Spot
  news: Spot
  /** Parts of the game worth keeping clear, drawn while arranging. Fractions of the picture. */
  keepClear: (Rect & { label: string })[]
}

export const DESIGNS: Record<string, Design> = {
  // The HUD grows with the GUI scale; these leave room for a large one.
  minecraft: {
    aspect: 0,
    // Left of the boss bars, above everything else on that side.
    inHud: { x: 0.165, y: 0.01, width: 0.32 },
    panelWidth: 460,
    // Down the left edge, stopping above the chat.
    column: { width: 0.118, height: 0.42 },
    videos: { x: 0.065, y: 0.1 },
    // Above the crosshair.
    news: { x: 0.5, y: 0.12 },
    keepClear: [
      { label: 'Boss bars', x: 0.33, y: 0, width: 0.34, height: 0.1 },
      { label: 'Effects', x: 0.8, y: 0, width: 0.2, height: 0.14 },
      { label: 'Crosshair', x: 0.46, y: 0.44, width: 0.08, height: 0.12 },
      { label: 'Chat', x: 0, y: 0.55, width: 0.34, height: 0.36 },
      { label: 'Hearts, food and hotbar', x: 0.3, y: 0.82, width: 0.4, height: 0.18 },
    ],
  },
  // Measured on a 16:9 combat screen of v0.111.1.
  sts2: {
    aspect: 16 / 9,
    // The top bar is empty between the floor counter and the map button.
    inHud: { x: 0.66, y: 0.004, width: 0.34 },
    panelWidth: 460,
    // Left of the characters, from under the relics to above the energy orb.
    column: { width: 0.118, height: 0.6 },
    // The open band between the relics and the characters' heads.
    videos: { x: 0.062, y: 0.155 },
    news: { x: 0.5, y: 0.4 },
    keepClear: [
      { label: 'HP, potions, map', x: 0, y: 0, width: 1, height: 0.075 },
      { label: 'Relics', x: 0, y: 0.075, width: 0.35, height: 0.07 },
      { label: 'You and teammates', x: 0.12, y: 0.45, width: 0.26, height: 0.3 },
      { label: 'Enemies and intents', x: 0.56, y: 0.45, width: 0.4, height: 0.3 },
      { label: 'Energy', x: 0.02, y: 0.77, width: 0.13, height: 0.2 },
      { label: 'Your hand', x: 0.22, y: 0.77, width: 0.55, height: 0.23 },
      { label: 'End turn', x: 0.82, y: 0.77, width: 0.17, height: 0.12 },
    ],
  },
}

/** Height of the resting strip, and the least band above the picture that holds it. */
export const BAR_HEIGHT = 52

export const designFor = (game: string | undefined) => (game ? DESIGNS[game] : undefined)
export const layoutKey = (game: string | undefined) => (designFor(game) ? game! : 'manual')

/** The game's picture inside the overlay window, assuming the game fills `display`. */
export function gameArea(display: Rect, aspect: number): Rect {
  const width = Math.min(display.width, display.height * aspect)
  const height = width / aspect
  return { x: display.x + (display.width - width) / 2, y: display.y + (display.height - height) / 2, width, height }
}

type Panel = Omit<Placement, 'videos' | 'news' | 'bar' | 'barWidth'>

/**
 * `own` is the player's panel settings, `display` the whole screen and `view` the overlay window,
 * both in the window's coordinates.
 */
export function placement(own: Panel & { layouts: Layouts }, game: string | undefined, display: Rect, view: { width: number; height: number }): Placement {
  const { corner, offsetX, offsetY, width, height, compact } = own
  const mine: Panel = { corner, offsetX, offsetY, width, height, compact }
  const design = designFor(game)
  if (!design) return { videos: null, news: null, ...own.layouts.manual, ...mine, bar: null, barWidth: 0 }
  const area = gameArea(display, design.aspect || display.width / display.height)
  // `area.y` is the empty band between the top of the window and the game's picture.
  const above = area.y >= BAR_HEIGHT
  const designed: Placement = {
    ...mine,
    width: design.panelWidth,
    height: 0,
    bar: above ? { x: 0.5, y: -(area.y + BAR_HEIGHT) / 2 / area.height } : { x: design.inHud.x, y: design.inHud.y },
    barWidth: Math.round(Math.min(760, area.width * (above ? 0.5 : design.inHud.width))),
    videos: design.videos,
    news: design.news,
  }
  return { ...designed, ...own.layouts[layoutKey(game)] }
}

/** The settings to save for a change made to the layout in use. */
export function moved(layouts: Layouts, game: string | undefined, patch: Partial<Placement>): { layouts?: Layouts } & Partial<Panel> {
  const key = layoutKey(game)
  if (key !== 'manual') return { layouts: { ...layouts, [key]: { ...layouts[key], ...patch } } }
  const { videos, news, bar: _bar, barWidth: _width, ...panel } = patch
  const spots = { ...(videos !== undefined && { videos }), ...(news !== undefined && { news }) }
  return { ...panel, ...(Object.keys(spots).length && { layouts: { ...layouts, manual: { ...layouts.manual, ...spots } } }) }
}

/** Back to where this game (or a manual set) starts out. */
export function reset(layouts: Layouts, game: string | undefined, standard: Panel) {
  const { [layoutKey(game)]: _, ...rest } = layouts
  if (designFor(game)) return { layouts: rest }
  const { corner, offsetX, offsetY, width, height } = standard
  return { layouts: rest, corner, offsetX, offsetY, width, height }
}

/** Keeps a spot's piece of the given size inside the window, in pixels for its centre and top. */
export function place(spot: Spot, area: Rect, piece: { width: number; height: number }, view: { width: number; height: number }) {
  const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max))
  return {
    left: Math.round(clamp(area.x + spot.x * area.width, piece.width / 2, view.width - piece.width / 2)),
    top: Math.round(clamp(area.y + spot.y * area.height, 0, view.height - piece.height)),
  }
}

/** Heights the arrange toolbar tries, as fractions of the window, in order of preference. */
const TOOLBAR_HEIGHTS = [0.62, 0.8, 0.44, 0.26, 0.08]

/**
 * The top, in pixels, for the arrange toolbar: the first height where it covers none of the boxes
 * being arranged, or else the one where it covers least.
 */
export function toolbarTop(bar: Rect, pieces: Rect[], viewHeight: number) {
  const span = (a: number, aLength: number, b: number, bLength: number) => Math.max(0, Math.min(a + aLength, b + bLength) - Math.max(a, b))
  const covered = (y: number) => pieces.reduce((sum, p) => sum + span(bar.x, bar.width, p.x, p.width) * span(y, bar.height, p.y, p.height), 0)
  const tops = TOOLBAR_HEIGHTS.map((f) => Math.round(f * viewHeight))
  return tops.reduce((best, y) => (covered(y) < covered(best) ? y : best))
}

/** The spot under a point, for dragging. It may be above the picture, in the band over it. */
export const spotAt = (left: number, top: number, area: Rect): Spot => ({
  x: Math.min(1, Math.max(0, (left - area.x) / area.width)),
  y: Math.min(1, Math.max(-area.y / area.height, (top - area.y) / area.height)),
})

/** Where the videos and announcements start out when nothing has been chosen. */
export const DEFAULT_VIDEOS: Spot = { x: 0.5, y: 0.72 }
export const DEFAULT_NEWS: Spot = { x: 0.5, y: 0.16 }

/** A drag that moves a box, held by its centre and top, to a new spot. */
export function dragSpot(box: HTMLElement, area: Rect, save: (spot: Spot) => void) {
  const { left, top, width } = box.getBoundingClientRect()
  return (dx: number, dy: number) => save(spotAt(left + width / 2 + dx, top + dy, area))
}
