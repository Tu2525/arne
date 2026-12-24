import { SYSTEM, systemOneBody } from './backends'
import { expect, test } from 'claude-code/testing'

import { parseVerdict, systemOneVerdict } from './backends'

import { failedAttempt, route, MODEL } from './route'
import type { Backend, Decision } from './route'

const prev: Decision = { tier: 'M', effort: 'medium', reason: 'x', source: 'haiku' }
const says = (tier: 'S' | 'M' | 'L', name = 'b'): Backend => ({
  name,
  ask: async () => ({ tier, effort: 'medium', reason: 'backend' }),
})
const dead: Backend = { name: 'dead', ask: async () => { throw new Error('timeout') } }
const silent: Backend = { name: 'silent', ask: async () => undefined }

test('no word or length picks a tier: the judge reads every new task', async () => {
  for (const text of ['fix the typo in README', 'add a security note to the README', 'why does this deadlock', 'x'.repeat(2500)]) {
    expect((await route(text, { prev, backends: [says('S')] }))?.tier).toBe('S')
    expect((await route(text, { backends: [says('L')] }))?.tier).toBe('L')
    expect((await route(text))?.source).toBe('default') // no judge: Sonnet, not a guess
  }
})

test('continuations keep prev, else default', async () => {
  for (const t of ['', 'yes', 'ok do it', 'Continue.']) {
    expect((await route(t, { prev }))?.source).toBe('prev')
  }
  expect((await route('yes'))?.source).toBe('default')
})

test('a short follow-up keeps the last tier and asks no judge; a new task is judged (17p)', async () => {
  const opus: Decision = { tier: 'L', effort: 'high', reason: 'x', source: 'haiku' }
  let asked = 0
  const counting: Backend = { name: 'haiku', ask: async () => (asked++, { tier: 'S', effort: 'low', reason: 'b' }) }
  for (const t of ['continue', 'looks good, next one', 'that one, B']) {
    const d = await route(t, { prev: opus, backends: [counting] })
    expect(d?.tier).toBe('L')
    expect(d?.effort).toBe('high')
  }
  expect(asked).toBe(0)
  // After Haiku turns, a new hard task goes up; a new plain task is judged.
  const haiku: Decision = { tier: 'S', effort: 'low', reason: 'x', source: 'haiku' }
  expect((await route('design the plugin architecture for routing', { prev: haiku, backends: [says('L', 'haiku')] }))?.tier).toBe('L')
  expect((await route('fix the parser bug in lexer.ts', { prev: haiku, backends: [says('M', 'haiku')] }))?.tier).toBe('M')
})

test('fallback chain', async () => {
  expect((await route('refactor the cache', { backends: [dead, silent, says('L', 'haiku')] }))?.source).toBe('haiku')
  expect((await route('refactor the cache', { backends: [dead, silent], prev }))?.source).toBe('prev')
  expect((await route('refactor the cache', { backends: [dead] }))?.source).toBe('default')
})

test('pin beats paused', async () => {
  const pin = { tier: 'L' as const, effort: 'high' as const }
  expect((await route('fix typo', { pin, paused: true }))?.source).toBe('pin')
  expect(await route('fix typo', { paused: true })).toBe(undefined)
})

test('subagent priors', async () => {
  expect((await route('find usages', { agentType: 'Explore', backends: [says('S')] }))?.tier).toBe('S')
  // The judge's word that a search is more than one step is not overridden by the type's Haiku default.
  expect((await route('map how auth flows through the app', { agentType: 'Explore', backends: [says('M')] }))?.tier).toBe('M')
  // Without a judge a security search still does not default to Haiku.
  expect((await route('look for security holes', { agentType: 'Explore' }))?.tier).toBe('M')
  expect((await route('look for security holes', { agentType: 'Explore', backends: [says('S')] }))?.tier).toBe('M')
  expect((await route('find usages', { agentType: 'Explore', backends: [says('L')] }))?.tier).toBe('L')
  expect((await route('anything', { agentType: 'Plan' }))?.tier).toBe('L')
  expect(await route('x', { agentType: 'Explore', paused: true })).not.toBe(undefined)
  expect(MODEL.S).toBe('claude-haiku-5-5')
})

test('verdict parsing rejects junk', async () => {
  expect(parseVerdict('{"tier":"M","effort":"low","reason":"ok"}')?.tier).toBe('M')
  expect(parseVerdict('sure: {"tier":"X","effort":"low"}')).toBe(undefined)
  expect(parseVerdict('no json')).toBe(undefined)
})

test('laya answers map to a verdict, abstention falls through', async () => {
  expect(systemOneVerdict({ tier: { choice: 'L' }, effort: { score: 2 } })?.effort).toBe('high')
  expect(systemOneVerdict({ tier: { choice: 'S', abstention: true }, effort: { score: 0 } })).toBe(undefined)
  expect(systemOneVerdict(undefined)).toBe(undefined)
})

// The docs' sample (17s): a score is an expectation, 0.67 between two levels, so the level is the argmax.
const SAMPLE = {
  tier: { type: 'choice', choice: 'M', confidence: 0.8, probabilities: { S: 0.1, M: 0.7, L: 0.2 } },
  effort: { type: 'score', score: 0.67, confidence: 0.67, probabilities: { '0': 0.33, '1': 0.67, '2': 0 } },
}

test('the sample System One response gives tier and effort through argmax (17s)', async () => {
  expect(systemOneVerdict(SAMPLE, 'jev')).toEqual({ tier: 'M', effort: 'medium', reason: 'jev' })
})

test('a System One answer under 0.5 confidence falls through (17s)', async () => {
  expect(systemOneVerdict({ ...SAMPLE, tier: { ...SAMPLE.tier, confidence: 0.4 } })).toBe(undefined)
  expect(systemOneVerdict({ ...SAMPLE, effort: { ...SAMPLE.effort, confidence: 0.49 } })).toBe(undefined)
})

test('a failed attempt goes one tier and one effort up from prev, without asking the judge', async () => {
  let asked = 0
  const counting: Backend = { name: 'haiku', ask: async () => (asked++, { tier: 'S', effort: 'low', reason: 'b' }) }
  const haiku: Decision = { tier: 'S', effort: 'low', reason: 'x', source: 'haiku' }
  const d = await route('still wrong', { prev: haiku, failed: true, backends: [counting] })
  expect(d?.tier).toBe('M')
  expect(d?.effort).toBe('medium')
  expect(d?.source).toBe('escalate')
  expect((await route('x', { prev: { ...haiku, tier: 'L', effort: 'high' }, failed: true }))?.tier).toBe('L')
  expect(asked).toBe(0)
  expect((await route('fix it', { failed: true, backends: [counting] }))?.source).toBe('haiku') // no prev: nothing to go up from
})

test('failedAttempt: the person says so, or the same tool error twice with an edit between', () => {
  for (const t of ["that didn't work", 'still failing', 'it says 199, try again', 'same error']) expect(failedAttempt([], t)).toBe(true)
  for (const t of ['add a test', "I didn't mean that file", 'make it work offline']) expect(failedAttempt([], t)).toBe(false)
  const err = (n: number) => ({ role: 'user', content: [{ type: 'tool_result', is_error: true, content: `Error at line ${n}: x is undefined` }] })
  const edit = { role: 'assistant', content: [{ type: 'tool_use', name: 'Edit', input: {} }] }
  const run = { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: {} }] }
  const typed = { role: 'user', content: 'fix the crash' }
  expect(failedAttempt([typed, err(3), edit, err(9)], 'next')).toBe(true) // line numbers differ, same error
  expect(failedAttempt([typed, err(3), run, err(9)], 'next')).toBe(false) // no edit between: not a failed fix
  expect(failedAttempt([err(3), edit, err(9), typed], 'next')).toBe(false) // before the last prompt
  expect(failedAttempt([typed, err(3), edit, err(9), { role: 'user', content: 'next' }], 'next')).toBe(true) // new prompt already in
})

test('a short follow-up that asks for files, a conversion, a summary or a security check is judged afresh', async () => {
  const prev: Decision = { tier: 'S', effort: 'low', reason: 'x', source: 'haiku' }
  for (const text of ['send me those files', 'zip them up', 'attach the report', 'export it as pdf', 'download all of them', 'now a summary of that folder', 'is that secure?', 'audit it too'])
    expect((await route(text, { prev, backends: [says('M')] }))?.tier).toBe('M')
})

test('both judges keep S for one quick lookup and start delivery, conversion, folder summary and security work at M', () => {
  const judges = [SYSTEM, JSON.stringify(JSON.parse(systemOneBody('x')).questions.tier.criteria)]
  for (const rules of judges) {
    expect(rules).toContain('one quick lookup')
    for (const kind of ['sending files', 'conversions', 'folder summaries', 'security']) expect(rules).toContain(kind)
    expect(rules).not.toContain('search, read or list')
    expect(rules).not.toContain('a search or read of the code')
  }
})
