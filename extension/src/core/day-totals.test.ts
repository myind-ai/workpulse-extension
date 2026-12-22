import { describe, expect, it } from 'vitest'

import { dayTotals, isDayOff, targetMinutes, workMinutes } from './day-totals'
import { parseIst } from './time'
import type { Day } from './types'

// 2026-10-12 is a Monday.
const settings = { minHours: 8, workDays: [1, 2, 3, 4, 5] }
const day = (d: Partial<Day> = {}): Day => ({ date: '2026-10-12', timelogStatus: 'pending', isOff: false, ...d })
const work = (minutes: number, synced = false) => ({ kind: 'work' as const, minutes, synced })

describe('the day, added up once', () => {
	it('should count work and nothing else', () => {
		expect(workMinutes([work(60), { kind: 'break', minutes: 30 }, { kind: 'skipped', minutes: 60 }, work(45)])).toBe(105)
	})

	it('should say when the day is full on the clock, and what is left', () => {
		const t = dayTotals({ day: day({ checkedInAt: parseIst('2026-10-12T09:30:00') }), entries: [work(60)], settings, now: parseIst('2026-10-12T12:30:00') })
		expect(t).toMatchObject({ logged: 60, target: 480, elapsed: 180, gap: 120, left: 300, unsent: 60, off: false })
		expect(t.fullAt).toBe(parseIst('2026-10-12T17:30:00'))
	})

	it('should ask half of a half day', () => {
		const t = dayTotals({ day: day({ offKind: 'half', checkedInAt: parseIst('2026-10-12T09:00:00') }), entries: [], settings, now: parseIst('2026-10-12T10:00:00') })
		expect(t.target).toBe(240)
		expect(t.fullAt).toBe(parseIst('2026-10-12T13:00:00'))
	})

	it('should ask nothing of a holiday, a weekend or a day marked off', () => {
		expect(targetMinutes(day({ offKind: 'holiday' }), settings)).toBe(0)
		expect(targetMinutes(day({ isOff: true }), settings)).toBe(0)
		expect(targetMinutes(day({ date: '2026-10-17' }), settings)).toBe(0)
		expect(dayTotals({ day: day({ isOff: true, checkedInAt: 1 }), entries: [], settings, now: 2 }).fullAt).toBeNull()
	})

	it('should believe "I am working today" over the label Zoho gave', () => {
		expect(isDayOff(day({ offKind: 'holiday', offTold: true }), settings.workDays)).toBe(true)
		expect(targetMinutes(day({ offKind: 'holiday', offTold: true }), settings)).toBe(0)
	})

	it('should stop the clock at check-out, and never go below nothing', () => {
		const t = dayTotals({ day: day({ checkedInAt: parseIst('2026-10-12T09:00:00'), checkedOutAt: parseIst('2026-10-12T18:00:00') }), entries: [work(540, true)], settings, now: parseIst('2026-10-12T23:00:00') })
		expect(t).toMatchObject({ elapsed: 540, gap: 0, left: 0, unsent: 0 })
	})
})
