import { describe, expect, it } from 'vitest'

import { addLine, AUDIT_KEEP, auditFor, auditText, auditWhen, rowsDetail, type AuditLine } from './audit'
import { parseIst } from './time'

describe('what left WorkPulse', () => {
	const list: AuditLine[] = [
		{ at: 1, what: 'copy', date: '2026-10-12' },
		{ at: 2, what: 'share', detail: '3 days' },
		{ at: 3, what: 'push', date: '2026-10-12', detail: rowsDetail(2, 150) },
		{ at: 4, what: 'done', date: '2026-10-13' },
	]

	it('should show a day its own lines, newest first, and the team the sharing ones', () => {
		expect(auditFor(list, { date: '2026-10-12' }).map((l) => l.at)).toEqual([3, 1])
		expect(auditFor(list, { team: true }).map((l) => l.at)).toEqual([2])
	})

	it('should only add, and drop the oldest past the limit', () => {
		const full = Array.from({ length: AUDIT_KEEP }, (_, i): AuditLine => ({ at: i, what: 'copy' }))
		const next = addLine(full, { at: 9999, what: 'done' })
		expect(next).toHaveLength(AUDIT_KEEP)
		expect(next[0].at).toBe(1)
		expect(next.at(-1)!.at).toBe(9999)
	})

	it('should read as a sentence', () => {
		expect(auditText(list[2])).toBe('Pushed to Zoho · 2 rows, 2h 30m')
		const at = parseIst('2026-10-12T14:05:00')
		expect(auditWhen({ at, what: 'copy' }, at)).toBe('Today 14:05')
	})
})
