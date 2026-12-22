import { describe, expect, it } from 'vitest'

import { entriesFor, latestFree, ticketHours, timelineByDay } from './ticket-work'
import { parseIst } from './time'
import type { Entry } from './types'

const M = 60_000
const t = (s: string) => parseIst(`2026-10-12T${s}:00`)
const row = (from: string, to: string, text: string, more: Partial<Entry> = {}): Entry => ({
	uid: `${from}${text}`, date: '2026-10-12', slotStart: t(from), slotEnd: t(to), text, minutes: (t(to) - t(from)) / M, kind: 'work', synced: false, ...more,
})

describe('the hours on one ticket', () => {
	const all = [
		row('09:00', '10:00', 'PAY-1 retries'),
		row('10:00', '10:30', 'Claude Code work', { ticket: 'PAY-1', bridgeWorklogId: 'w1' }),
		row('11:00', '11:15', 'Claude Code work', { ticket: 'PAY-1', bridgeWorklogId: 'w1', synced: true }),
		row('12:00', '13:00', 'PAY-10 something else'),
		row('13:00', '13:30', 'PAY-1 lunch', { kind: 'break' }),
	]
	it('should count the ones that name it or carry it, and split out Claude Code', () => {
		const h = ticketHours(entriesFor(all, 'PAY-1'))
		expect(h).toMatchObject({ total: 105, claude: 45, yours: 60, unsent: 90, days: 1 })
		// One work log cut in two around an hour already logged is one session.
		expect(h.sessions).toEqual([{ from: t('10:00'), to: t('11:15'), minutes: 45, text: 'Claude Code work' }])
	})
})

describe('one line of time', () => {
	it('should group by day, newest first', () => {
		const days = timelineByDay([
			{ at: t('09:00'), kind: 'time', text: 'a' },
			{ at: t('09:00') - 24 * 60 * M, kind: 'note', text: 'b' },
			{ at: t('11:00'), kind: 'link', text: 'c' },
		])
		expect(days.map((d) => [d.date, d.moments.map((m) => m.text)])).toEqual([['2026-10-12', ['c', 'a']], ['2026-10-11', ['b']]])
	})
})

describe('where logged time goes', () => {
	const free = [{ from: t('09:00'), to: t('10:00') }, { from: t('11:00'), to: t('11:30') }]
	it('should take the latest free time, across pieces if it must', () => {
		expect(latestFree(free, 20)).toEqual([{ from: t('11:10'), to: t('11:30') }])
		expect(latestFree(free, 45)).toEqual([{ from: t('09:45'), to: t('10:00') }, { from: t('11:00'), to: t('11:30') }])
	})
	it('should say when there is no room rather than double-count', () => {
		expect(latestFree(free, 91)).toBeNull()
	})
})
