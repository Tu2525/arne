import { expect, test } from 'claude-code/testing'

import { briefOf, parseFailure, rescueArgv, rescueModel } from './rescue'

test('the rescue runs one model above the one that failed; Opus again with more effort', () => {
  expect(rescueModel('S')).toEqual({ tier: 'M', effort: 'high' })
  expect(rescueModel('M')).toEqual({ tier: 'L', effort: 'high' })
  expect(rescueModel('L')).toEqual({ tier: 'L', effort: 'xhigh' })
})

test('only a clear "failed": true counts as a failure', () => {
  expect(parseFailure('{"failed":true,"why":"gave up"}')).toBe('gave up')
  for (const t of ['{"failed":false,"why":"done"}', '{"failed":"yes"}', 'no idea', '']) expect(parseFailure(t)).toBe(undefined)
})

test('the brief carries the request, the reason and the tool errors, and keeps both ends of a long chat', () => {
  const messages = [
    { role: 'user', content: 'FIRST build the parser' },
    ...Array.from({ length: 80 }, (_, i) => ({ role: 'assistant', content: [{ type: 'text', text: `step ${i} ${'x'.repeat(2000)}` }] })),
    { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }] },
    { role: 'user', content: [{ type: 'tool_result', content: 'LAST ERROR: boom', is_error: true }] },
  ]
  const b = briefOf({ request: 'make the tests pass', why: 'gave up', failed: 'Sonnet', mode: 'look', messages })
  for (const part of ['make the tests pass', 'gave up', 'Sonnet', 'FIRST build the parser', 'npm test', 'LAST ERROR: boom', 'only read']) expect(b).toContain(part)
  expect(b.length < 45_000).toBe(true)
})

test('a look session can only read; a fix session can edit; both are capped and leave MCP servers out', () => {
  const look = rescueArgv('look', 'claude-opus-5-5', 'high')
  const at = (a: string[], flag: string) => a[a.indexOf(flag) + 1]
  expect(look.slice(0, 2)).toEqual(['claude', '-p'])
  expect(at(look, '--model')).toBe('claude-opus-5-5')
  expect(at(look, '--tools')).toBe('Read,Grep,Glob')
  expect(at(look, '--permission-mode')).toBe('default')
  expect(look).toContain('--strict-mcp-config')
  expect(at(look, '--max-budget-usd')).toBe('2')
  const fix = rescueArgv('fix', 'claude-opus-5-5', 'high')
  expect(at(fix, '--tools')).toBe('Read,Grep,Glob,Edit,Write,Bash')
  expect(at(fix, '--permission-mode')).toBe('acceptEdits')
})
