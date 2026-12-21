import { desktop } from './desktop'

export const REPO = 'Aprucka19/GGOverlay'
export const WEB_APP = 'https://aprucka19.github.io/GGOverlay/'

/** Where invite and share links point: this page when it is on the web, otherwise the hosted copy. */
export const webBase = () =>
  !desktop && location.protocol.startsWith('http') ? location.origin + location.pathname : WEB_APP
