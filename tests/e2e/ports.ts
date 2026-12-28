/** Each checkout gets its own test ports, so sessions working side by side never share a server. */
const offset = [...process.cwd()].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1000, 7)

export const RELAY_PORT = Number(process.env.GG_RELAY_PORT) || 17000 + offset
export const WEB_PORT = Number(process.env.GG_WEB_PORT) || 14000 + offset
export const RELAY_URL = `ws://localhost:${RELAY_PORT}`
