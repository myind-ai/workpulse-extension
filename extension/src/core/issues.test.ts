import { describe, expect, it } from 'vitest'

import { afterScan, deadline, issueState, monthEnd, needsAction } from './issues'
import type { Issue } from './types'

const bad = { date: '2026-10-12', kind: 'missing_checkout' as const, detail: 'no check-out' }
const range = { from: '2026-10-01', to: '2026-10-20', now: 100, source: 'zoho' as const }

describe('where a day to regularise has got to', () => {
	it('should go open → waiting → confirmed when the scan agrees', () => {
		const [open] = afterScan([], [bad], range)
		expect(issueState(open)).toBe('open')
		const marked = { ...open, markedAt: 150 }
		expect(issueState(marked)).toBe('waiting')
		expect(needsAction(marked)).toBe(false)
		const [done] = afterScan([marked], [], { ...range, now: 200 })
		expect(issueState(done)).toBe('confirmed')
		expect(done.resolvedAt).toBe(200)
	})

	it('should reopen a day marked fixed that Zoho still shows, and keep saying so', () => {
		const marked: Issue = { ...bad, firstSeen: 1, markedAt: 50 }
		const [back] = afterScan([marked], [bad], range)
		expect(issueState(back)).toBe('reopened')
		expect(back).toMatchObject({ firstSeen: 1, reopenedAt: 100 })
		expect(back.markedAt).toBeUndefined()
		const [again] = afterScan([back], [bad], { ...range, now: 300 })
		expect(again.reopenedAt).toBe(100)
	})

	it('should reopen a confirmed day that goes wrong again', () => {
		expect(issueState(afterScan([{ ...bad, firstSeen: 1, resolvedAt: 50 }], [bad], range)[0])).toBe('reopened')
	})

	it('should not argue with you from its own record, which cannot see the fix', () => {
		const marked: Issue = { ...bad, firstSeen: 1, markedAt: 50 }
		expect(issueState(afterScan([marked], [bad], { ...range, source: 'local' })[0])).toBe('waiting')
	})

	it('should leave days outside the scan alone', () => {
		const old: Issue = { ...bad, date: '2026-08-03', firstSeen: 1 }
		expect(issueState(afterScan([old], [], range)[0])).toBe('open')
	})
})

describe('how long is left', () => {
	it('should count to the end of the month the day is in', () => {
		expect(monthEnd('2026-02-10')).toBe('2026-02-28')
		expect(monthEnd('2026-12-22')).toBe('2026-12-31')
		expect(deadline('2026-10-12', '2026-10-20')).toMatchObject({ left: 11, urgent: false, line: '11 days to month end' })
		expect(deadline('2026-10-12', '2026-10-31').line).toBe('Month end is today')
		expect(deadline('2026-09-30', '2026-10-02').line).toContain('closed')
	})
})
