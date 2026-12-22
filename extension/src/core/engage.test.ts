import { describe, expect, it } from 'vitest'

import { firstValueText, rateText, reviewUrl, showFirstValue, showRate, showWelcomeBack, welcomeBackText, workdaysAway, type RateState } from './engage'
import { isWorkDay } from './rules'
import { addDays, DAY } from './time'

const weekdays = (d: string) => isWorkDay(d, [1, 2, 3, 4, 5])

describe('first value', () => {
	const base = { enabled: true, entries: 1, activeDays: 1, seen: false }
	it('shows after the first entry, early on', () => expect(showFirstValue(base)).toBe(true))
	it('never before anything is written', () => expect(showFirstValue({ ...base, entries: 0 })).toBe(false))
	it('never twice', () => expect(showFirstValue({ ...base, seen: true })).toBe(false))
	it('never to someone who has used it for weeks', () => expect(showFirstValue({ ...base, activeDays: 30 })).toBe(false))
	it('never when switched off', () => expect(showFirstValue({ ...base, enabled: false })).toBe(false))
	it('says what happens to the entries, by how the timesheet goes out', () => {
		expect(firstValueText({ minutes: 60, entries: 1, noZoho: false })).toContain('1 entry (1h)')
		expect(firstValueText({ minutes: 60, entries: 1, noZoho: false })).toContain('Zoho')
		expect(firstValueText({ minutes: 90, entries: 2, noZoho: true })).toContain('copy or export')
		expect(firstValueText({ minutes: 90, entries: 2, noZoho: true })).not.toContain('Zoho')
	})
})

describe('welcome back', () => {
	it('counts working days only, strictly between', () => {
		// Fri 2026-12-18 → Wed 2026-12-23: Mon, Tue between = 2
		expect(workdaysAway('2026-12-18', '2026-12-23', weekdays, addDays)).toBe(2)
		// Mon 14 → Fri 18: Tue, Wed, Thu = 3
		expect(workdaysAway('2026-12-14', '2026-12-18', weekdays, addDays)).toBe(3)
		expect(workdaysAway('2026-12-18', '2026-12-18', weekdays, addDays)).toBe(0)
		expect(workdaysAway('', '2026-12-18', weekdays, addDays)).toBe(0)
	})
	it('a weekend is not "away"', () => expect(workdaysAway('2026-12-18', '2026-12-21', weekdays, addDays)).toBe(0))
	const base = { enabled: true, lastBefore: '2026-12-14', away: 3, today: '2026-12-18' }
	it('shows after three working days away', () => expect(showWelcomeBack(base)).toBe(true))
	it('not after two', () => expect(showWelcomeBack({ ...base, away: 2 })).toBe(false))
	it('not on a first install', () => expect(showWelcomeBack({ ...base, lastBefore: undefined })).toBe(false))
	it('once per return: closed today stays closed today', () => expect(showWelcomeBack({ ...base, closedOn: '2026-12-18' })).toBe(false))
	it('not when switched off', () => expect(showWelcomeBack({ ...base, enabled: false })).toBe(false))
	it('summarises without guilt', () => {
		const t = welcomeBackText({ away: 4, openDays: 2, tasks: 1 })
		expect(t).toContain('4 working days')
		expect(t).toContain('2 of them have nothing written down')
		expect(t).toContain('1 open task')
		expect(t).not.toMatch(/miss(ed)? you|streak|lost|disappoint|should have/i)
		expect(welcomeBackText({ away: 3, openDays: 0, tasks: 0 })).toContain('Nothing is owed')
	})
})

describe('the review ask', () => {
	const now = Date.parse('2026-12-22T06:00:00Z')
	const ok: RateState = { enabled: true, now, fromStore: true, activeDays: 8, goodDays: 5, busy: false }
	it('shows after a week of use with five good days', () => expect(showRate(ok)).toBe(true))
	it('not before a week', () => expect(showRate({ ...ok, activeDays: 6 })).toBe(false))
	it('not before five good days', () => expect(showRate({ ...ok, goodDays: 4 })).toBe(false))
	it('not for an unpacked copy, which has no Store page', () => expect(showRate({ ...ok, fromStore: false })).toBe(false))
	it('not while something else is asking', () => expect(showRate({ ...ok, busy: true })).toBe(false))
	it('never again once rated', () => expect(showRate({ ...ok, rated: true })).toBe(false))
	it('never again after "never"', () => expect(showRate({ ...ok, never: true })).toBe(false))
	it('"Not now" rests it for 30 days', () => {
		expect(showRate({ ...ok, declines: 1, declinedAt: now - 10 * DAY })).toBe(false)
		expect(showRate({ ...ok, declines: 1, declinedAt: now - 31 * DAY })).toBe(true)
	})
	it('"Not now" twice is never', () => expect(showRate({ ...ok, declines: 2, declinedAt: now - 400 * DAY })).toBe(false))
	it('not when switched off', () => expect(showRate({ ...ok, enabled: false })).toBe(false))
	it('links the Store review page for the running id', () => expect(reviewUrl('abc')).toBe('https://chromewebstore.google.com/detail/abc/reviews'))
	it('never mentions paying and uses the real count', () => {
		expect(rateText(9)).toContain('9 days')
		expect(rateText(9)).not.toMatch(/pay|paid|price|sponsor|5 stars|★/i)
	})
})
