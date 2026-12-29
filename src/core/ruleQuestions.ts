import type { Ruleset } from './types'

/** What to ask of every rule. Shown in the editor and put to the chatbot; docs/making-rules.md has the reasons. */
export const RULE_QUESTIONS = [
  'Is it clear exactly when it counts, and when it nearly happens but does not?',
  'What if it happens to two people at once, or to everyone?',
  'What if it happens many times in a few minutes? Is that still a sensible amount to drink?',
  'Can one moment set off two rules? Should both count?',
  'Who drinks if one player causes it and another suffers it?',
  'Can someone do it on purpose to make the others drink, or avoid it by not playing properly?',
  'Does it still make sense with only two players?',
]

/** What can be seen to be wrong with one rule, in words for its author. */
export function ruleProblems(set: Ruleset, i: number): string[] {
  const rule = set.rules[i]
  const others = set.rules.filter((_, j) => j !== i)
  const problems: string[] = []
  const unknown = rule.message.match(/\{[^}]*\}/g)?.find((t) => t !== '{player}' && t !== '{drink}')
  if (unknown) problems.push(`${unknown} will be shown as it is. Only {player} and {drink} are filled in.`)
  if (rule.type === 'all' && rule.message.includes('{player}')) problems.push('Everyone drinks here, so {player} names nobody.')
  if (rule.event && others.some((o) => o.event === rule.event && o.type === rule.type)) problems.push('Another rule for the same event makes the same people drink. They will drink twice.')
  else if (rule.event && others.some((o) => o.event === rule.event)) problems.push('Another rule fires on this too; both will.')
  const words = rule.trigger.trim().toLowerCase()
  if (words && others.some((o) => o.trigger.trim().toLowerCase() === words)) problems.push('Another rule has the same name, so nobody will know which to tap.')
  return problems
}
