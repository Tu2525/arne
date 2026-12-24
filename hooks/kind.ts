// What kind of job a prompt is, by its words, and how a pick is cheapened near the weekly limit. Pure.
// The judge still picks the tier: a type only names a logged failure and guards the kinds that start at Sonnet.
import type { Effort, Tier } from './route'

export type PromptType = 'security' | 'files' | 'conversion' | 'summary' | 'fix' | 'question' | 'other'

const TYPES: [PromptType, RegExp][] = [
  ['security', /\b(secur\w*|vulnerab\w*|exploit\w*|audit|leaked?|secrets?|injection|auth\w* holes?)\b/i],
  ['files', /\b(send|attach|zip|export|download|email)\b/i],
  ['conversion', /\b(convert\w*|conversion|to (pdf|csv|json|markdown|docx|xlsx))\b/i],
  ['summary', /\b(summar\w+|overview|what'?s in)\b/i],
  ['fix', /\b(fix\w*|bug|error|fail\w*|broken|crash\w*|debug)\b/i],
  ['question', /^\s*(what|why|how|where|which|who|when|is|are|does|do|can)\b/i],
]
export const promptType = (text: string): PromptType => TYPES.find(([, re]) => re.test(text))?.[0] ?? 'other'

/** The percent of the seven-day limit used, when it has reached `at`; else undefined. */
export function nearLimit(limits: readonly { kind: string; percentUsed: number }[] | undefined, at: number): number | undefined {
  const used = Math.max(-1, ...(limits ?? []).filter(l => l.kind.startsWith('seven_day')).map(l => l.percentUsed))
  return used >= 0 && used >= at ? used : undefined
}

// These stop early on Haiku, so they stay on Sonnet however low the limit runs.
const SONNET_FIRST: PromptType[] = ['security', 'files', 'conversion', 'summary']

/** One step cheaper: Opus to Sonnet, light Sonnet work to Haiku, and no effort above medium. */
export function cheaper<V extends { tier: Tier; effort: Effort }>(v: V, type: PromptType): V {
  const tier: Tier = v.tier === 'L' ? 'M' : v.tier === 'M' && v.effort === 'low' && !SONNET_FIRST.includes(type) ? 'S' : v.tier
  return { ...v, tier, effort: v.effort === 'low' ? 'low' : 'medium' }
}
