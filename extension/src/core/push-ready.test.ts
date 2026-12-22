import { describe, expect, it } from 'vitest'

import { pushLine, splitReady } from './push-ready'

describe('which rows can go now', () => {
	it('sends every row and every entry when nothing is missing', () => {
		const s = splitReady([{ jobId: 'J', minutes: 60 }], ['a', 'b'])
		expect(s.ready.map((r) => r.index)).toEqual([0])
		expect(s.held).toEqual([])
		expect(s.syncUids).toEqual(['a', 'b'])
	})

	it('holds back only the row without a job, and only its entries', () => {
		const rows = [
			{ jobId: 'J', minutes: 60, uids: ['a'] },
			{ minutes: 30, uids: ['b'] },
			{ jobId: 'J', minutes: 0, uids: ['c'] },
			{ jobId: 'K', minutes: 45, uids: ['d'] },
		]
		const s = splitReady(rows, ['a', 'b', 'c', 'd'])
		expect(s.ready.map((r) => r.index)).toEqual([0, 3])
		expect(s.held).toEqual([
			{ index: 1, reason: 'needs a job' },
			{ index: 2, reason: 'has no time on it' },
		])
		expect(s.syncUids).toEqual(['a', 'd'])
		expect(pushLine(2, s.held)).toBe('Pushed 2, held back 2: row 2 needs a job; row 3 has no time on it.')
	})

	it('falls back to the job-less entries when rows do not name theirs', () => {
		const s = splitReady([{ jobId: 'J', minutes: 60 }, { minutes: 30 }], ['a', 'b'], new Set(['b']))
		expect(s.syncUids).toEqual(['a'])
	})

	it('says nothing was pushed when every row is held', () => {
		const s = splitReady([{ minutes: 30 }], ['a'])
		expect(s.ready).toEqual([])
		expect(pushLine(0, s.held)).toMatch(/^Nothing pushed — held back 1: row 1 needs a job/)
	})
})
