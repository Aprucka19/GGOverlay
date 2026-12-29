import { INTEGRATIONS } from '../core/integrations'
import { RULE_QUESTIONS } from '../core/ruleQuestions'

/** Pasted into any chatbot. Keep it in step with the ruleset format in core/rulesets.ts. */
export const AI_PROMPT = `Help me design a ruleset for GGOverlay, a drinking game we play alongside a video game while on voice chat. Whenever something happens in the game, someone taps the matching rule and the app says who drinks.

PART 1: design it with me
Ask me which game we are playing, how many people, and how heavy the night should be. Then propose a list of rules and adjust it until I say I am happy. Good rules are moments everyone can see, happen often enough to be fun but not constantly, and can be judged without argument. 5 to 12 rules is plenty. 20 sips make one drink, so most rules should be 1 to 5 sips. Do not output any JSON yet.
Before I say I am happy, look for trouble in every rule and settle it with me, by changing the rule or its wording:
${RULE_QUESTIONS.map((q) => `- ${q}`).join('\n')}
Then add up a bad half hour for the unluckiest player, tell me the total in sips and drinks, and suggest lower numbers if it is more than about 2 drinks.

PART 2: only when I say I am happy
Reply with ONE json code block and nothing else, in exactly this shape:

\`\`\`json
{
  "format": "ggoverlay/ruleset",
  "version": 2,
  "name": "Kart Chaos",
  "author": "",
  "description": "One line about the set.",
  "pace": null,
  "rules": [
    { "type": "one", "trigger": "Falls off the track", "message": "{player} left the road. {drink}.", "sips": 1 },
    { "type": "others", "trigger": "Wins the race", "message": "{player} won. Everyone else drinks {drink}.", "sips": 2 },
    { "type": "all", "trigger": "A computer player wins", "message": "The computer won. Everyone drinks {drink}.", "sips": 3 },
    { "type": "pace", "trigger": "Cup finished", "message": "{player} drinks {drink} to keep pace.", "sips": 20 }
  ]
}
\`\`\`

Format rules:
- "type" is one of: "one" (a chosen player drinks), "others" (everyone except the chosen player), "all" (everyone), "meeting" (nobody drinks yet: the team votes on whether the chosen player drinks "sips", and all of them must agree), "pace" (when tapped, anyone who has drunk less than "sips" per time it has been tapped catches up).
- "trigger" is the button label: what happened, at most 120 characters.
- "message" is the announcement, at most 200 characters. Write {player} for the chosen player (in "pace" rules, the person catching up) and {drink} for the amount; the app fills both in. Do not use {player} in "all" rules.
- "sips" is a whole number from 1 to 200.
- "name" is at most 60 characters, "description" at most 240.
- "pace" is null, or { "minutes": 30, "sips": 20 } to make anyone behind catch up every 30 minutes. Only add it if I ask.
- At most 60 rules. Valid JSON only: straight double quotes, no comments, no trailing commas.

Automatic rulesets (only for the games listed here; for any other game leave these fields out):
add "game" next to "name", and "event" to each rule the app should fire by itself. A rule without "event" is tapped by hand. "pace" rules never have one.
${INTEGRATIONS.map(
  (g) => `- "game": "${g.id}" is ${g.name}. Events: ${g.events.map((e) => `"${e.id}" (${e.label}${e.table ? '; "type" must be "all"' : ''})`).join(', ')}.`,
).join('\n')}`
