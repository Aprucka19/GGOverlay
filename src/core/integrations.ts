import type { Link, Rule, Ruleset, RuleType } from './types'

/**
 * The games GGOverlay can watch, and the moments it can report for each. A ruleset is either
 * manual (no `game`) or automatic: it names one of these, and its rules name the event that fires
 * them. Adding a game or an event needs a release; writing rulesets for them does not.
 */

export interface IntegrationEvent {
  id: string
  label: string
  /** Happens to the table as a whole, so only "everyone drinks" makes sense. */
  table?: boolean
  /** screen: needs HP reading switched on. run-host: in co-op, only the game's host can see it. */
  needs?: 'screen' | 'run-host'
  /** Counts once per game, for whoever is first. */
  once?: boolean
  /** The event to treat it as when no rule names this one. */
  otherwise?: string
  /** Shown in the editor: how far to trust it. */
  note?: string
  /** Wording that suggests this event when a manual ruleset is made automatic. Never used in play. */
  like: RegExp
}

export interface Integration {
  id: string
  name: string
  events: IntegrationEvent[]
}

export const INTEGRATIONS: Integration[] = [
  {
    id: 'sts2',
    name: 'Slay the Spire 2',
    events: [
      { id: 'death', label: 'A player dies', like: /\bdies\b/i },
      { id: 'big-hit', label: 'A player loses 20+ HP in one enemy turn', needs: 'screen', note: 'Experimental, Mac only', like: /\b20\+? ?HP\b/i },
      { id: 'flawless', label: 'A player wins a fight without losing HP', needs: 'run-host', like: /without losing HP/i },
      { id: 'potion', label: 'A player uses a potion', like: /potion/i },
      { id: 'rest-heal', label: 'A player heals at a campfire', like: /heals? at a campfire|rests? at/i },
      { id: 'rps-loss', label: 'A player loses rock-paper-scissors for a relic', needs: 'run-host', note: 'Co-op only', like: /rock.?paper.?scissors/i },
      { id: 'outvoted', label: 'A player loses a split map vote', note: 'Co-op only', like: /vote/i },
      { id: 'curse', label: 'A player gets a curse', needs: 'run-host', like: /curse/i },
      { id: 'elite-down', label: 'An elite is defeated', table: true, like: /elite/i },
      { id: 'boss-down', label: 'A boss is defeated', table: true, like: /boss/i },
      { id: 'run-end', label: 'The run ends', table: true, like: /run ends|run is over/i },
    ],
  },
  {
    id: 'were-all-in',
    name: "WE'RE ALL IN!",
    events: [
      { id: 'ffa-win', label: 'A player wins a free-for-all minigame', note: 'Read from the screen on Windows', like: /wins? a free.?for.?all/i },
      { id: 'duel-loss', label: 'A player loses a 1v1 or team minigame', note: 'read from the screen on Windows', like: /loses? a (1v1|duel)/i },
    ],
  },
  {
    id: 'minecraft',
    name: 'Minecraft: Java Edition',
    events: [
      { id: 'death', label: 'A player dies', like: /\b(dies|death)\b(?!.*nether)/i },
      { id: 'nether-death', label: 'A player dies in the Nether', otherwise: 'death', note: 'Needs the Winecraft server add-on', like: /\b(dies|death)\b.*nether/i },
      { id: 'murder', label: 'A player kills another player', like: /murder|kills? (a|another) (player|teammate)/i },
      { id: 'first-advancement', label: 'A player is first to an advancement', once: true, like: /achievement|advancement/i },
      { id: 'dragon-down', label: 'The Ender Dragon is defeated', table: true, once: true, like: /dragon/i },
    ],
  },
]

export const integration = (id: string | undefined) => INTEGRATIONS.find((g) => g.id === id)
export const eventOf = (game: string | undefined, event: string | undefined) => integration(game)?.events.find((e) => e.id === event)

/** Which "who drinks" choices make sense for an event. A timed catch-up is never one. */
export const typesFor = (event: IntegrationEvent): RuleType[] => (event.table ? ['all'] : ['one', 'others', 'all', 'meeting'])

/** Whether this version of the app can fire the rule by itself. */
export const isAutomatic = (rule: Rule, ruleset: Ruleset) => !!eventOf(ruleset.game, rule.event)

export const automaticRules = (ruleset: Ruleset) => ruleset.rules.filter((r) => isAutomatic(r, ruleset))

/** The automatic rules one player's computer can actually report, given how they connected. */
export const coveredRules = (ruleset: Ruleset, link: Link) =>
  link.game === ruleset.game
    ? automaticRules(ruleset).filter((r) => eventOf(ruleset.game, r.event)!.needs !== 'screen' || link.screen)
    : []

export const suggestEvent = (game: string, rule: Rule) =>
  integration(game)?.events.find((e) => e.like.test(rule.trigger) && typesFor(e).includes(rule.type))?.id
