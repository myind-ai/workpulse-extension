import { describe, expect, it } from 'vitest'

import { inQuietHours, mayToast } from './quiet'

describe('quiet hours', () => {
	it('should cross midnight', () => {
		for (const t of ['21:00', '23:59', '00:00', '07:59']) expect(inQuietHours(t, '21:00', '08:00')).toBe(true)
		for (const t of ['08:00', '12:00', '20:59']) expect(inQuietHours(t, '21:00', '08:00')).toBe(false)
	})

	it('should mean nothing when unset', () => {
		expect(inQuietHours('23:00', '', '')).toBe(false)
		expect(inQuietHours('23:00', '22:00', '22:00')).toBe(false)
	})
})

describe('one limit across every toast', () => {
	const base = { hhmm: '12:00', quietFrom: '', quietTo: '', cap: 3 }
	it('should stop nudges at the limit and in quiet hours', () => {
		expect(mayToast({ ...base, id: 'learn', sentToday: 2 })).toBe(true)
		expect(mayToast({ ...base, id: 'learn', sentToday: 3 })).toBe(false)
		expect(mayToast({ ...base, id: 'loop', sentToday: 0, quietFrom: '11:00', quietTo: '13:00' })).toBe(false)
		expect(mayToast({ ...base, id: 'learn', sentToday: 99, cap: 0 })).toBe(true)
	})

	it('should never spend the limit on the hourly question', () => {
		expect(mayToast({ ...base, id: 'prompt', sentToday: 99 })).toBe(true)
		expect(mayToast({ ...base, id: 'prompt', sentToday: 0, quietFrom: '11:00', quietTo: '13:00' })).toBe(false)
	})

	it('should always let through what you asked for', () => {
		for (const id of ['meeting-1', 'taskdue', 'focus', 'filed', 'wrapup', 'checkout', 'block']) expect(mayToast({ ...base, id, sentToday: 99, quietFrom: '00:00', quietTo: '23:59' })).toBe(true)
	})
})
