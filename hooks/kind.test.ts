import { expect, test } from 'claude-code/testing'

import { nearLimit, promptType, cheaper } from './kind'

test('a prompt gets one type, the riskiest first', () => {
  const t = (s: string) => promptType(s)
  expect(t('do a security check of this project')).toBe('security')
  expect(t('find last week’s invoices and send them to me')).toBe('files')
  expect(t('convert these markdown files to PDF')).toBe('conversion')
  expect(t('summarize the reports folder')).toBe('summary')
  expect(t('fix the failing test')).toBe('fix')
  expect(t('where is the version set?')).toBe('question')
  expect(t('add a dark mode')).toBe('other')
})

test('the weekly limit is near from the threshold on, and only the seven-day window counts', () => {
  expect(nearLimit([{ kind: 'seven_day', percentUsed: 80 }], 80)).toBe(80)
  expect(nearLimit([{ kind: 'seven_day', percentUsed: 79.9 }], 80)).toBe(undefined)
  expect(nearLimit([{ kind: 'five_hour', percentUsed: 99 }], 80)).toBe(undefined)
  expect(nearLimit(undefined, 80)).toBe(undefined)
})

test('near the limit: Opus drops to Sonnet, light work to Haiku, effort to medium; the Sonnet-first kinds stay', () => {
  expect(cheaper({ tier: 'L', effort: 'high' }, 'other')).toEqual({ tier: 'M', effort: 'medium' })
  expect(cheaper({ tier: 'M', effort: 'low' }, 'other')).toEqual({ tier: 'S', effort: 'low' })
  expect(cheaper({ tier: 'M', effort: 'high' }, 'other')).toEqual({ tier: 'M', effort: 'medium' })
  for (const k of ['security', 'files', 'conversion', 'summary'] as const) expect(cheaper({ tier: 'M', effort: 'low' }, k)).toEqual({ tier: 'M', effort: 'low' })
})
