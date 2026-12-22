// The day's numbers, worked out once.
//
// The popup, Today, the hourly card, Review, the week and Your record each used
// to add the day up for themselves. They agreed on an ordinary day and drifted
// on every other kind: a half day read "2h of 4h" on Today and "2h of 8h" in the
// popup, and a holiday asked for eight hours in one place and none in another.
// Everything that shows a total or a target now asks here.

import { hoursFor } from './leave'
import { isWorkDay } from './rules'
import { MIN } from './time'
import type { Day, Entry, Settings } from './types'

/** Minutes written down as work. Breaks and skipped hours are not work. */
export const workMinutes = (entries: Pick<Entry, 'kind' | 'minutes'>[]): number => entries.reduce((n, e) => (e.kind === 'work' ? n + e.minutes : n), 0)

type DayKindFields = Pick<Day, 'date' | 'isOff' | 'offKind'>

/**
 * A day nothing is asked of: marked off, a holiday or leave in Zoho, or not one
 * of your working days. "I'm working today" does not change that: coming in on a
 * holiday is all extra, and a target would hide it.
 */
export function isDayOff(day: DayKindFields, workDays: number[]): boolean {
	if (day.isOff) return true
	if (day.offKind != null && day.offKind !== 'half') return true
	return !isWorkDay(day.date, workDays)
}

/** The minutes the day is meant to be: none when off, half on a half day. */
export function targetMinutes(day: DayKindFields, s: Pick<Settings, 'minHours' | 'workDays'>): number {
	return isDayOff(day, s.workDays) ? 0 : hoursFor(day.offKind === 'half' ? 'half' : 'work', s.minHours) * 60
}

export interface DayTotals {
	/** Written down as work. */
	logged: number
	/** What the day is meant to be. 0 on a day off. */
	target: number
	/** On the clock: check-in to check-out, or to now. */
	elapsed: number
	/** Been here, not written down. Never more than the target. */
	gap: number
	/** Clock time still to go before the day is full. */
	left: number
	/** When the day is full on the clock. Null before check-in and on a day off. */
	fullAt: number | null
	/** Work not in Zoho yet. */
	unsent: number
	off: boolean
}

export function dayTotals(i: { day: Day; entries: Pick<Entry, 'kind' | 'minutes' | 'synced'>[]; settings: Pick<Settings, 'minHours' | 'workDays'>; now: number }): DayTotals {
	const { day } = i
	const logged = workMinutes(i.entries)
	const target = targetMinutes(day, i.settings)
	const elapsed = day.checkedInAt != null ? Math.max(0, Math.round(((day.checkedOutAt ?? i.now) - day.checkedInAt) / MIN)) : 0
	return {
		logged,
		target,
		elapsed,
		// Measured against the clock, not the target: at eleven in the morning you
		// are not six hours behind, you are however long you have been here.
		gap: Math.max(0, Math.min(elapsed, target) - logged),
		left: Math.max(0, target - elapsed),
		fullAt: day.checkedInAt != null && target > 0 ? day.checkedInAt + target * MIN : null,
		unsent: workMinutes(i.entries.filter((e) => !e.synced)),
		off: isDayOff(day, i.settings.workDays),
	}
}
