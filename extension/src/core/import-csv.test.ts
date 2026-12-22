import { describe, expect, it } from 'vitest'

import { dateOrder, parseCsv, readTimesheetCsv } from './import-csv'
import { parseIst } from './time'

const TOGGL = `User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags
Asha,a@b.co,,Payments,,"PAY-1 retries, with ""quotes""",No,2026-12-14,09:30:00,2026-12-14,11:00:00,01:30:00,
Asha,a@b.co,,Payments,,,No,2026-12-14,11:00:00,2026-12-14,11:00:20,00:00:20,`

const clockify = (d: string, t1 = '09:30:00 AM', t2 = '01:00:00 PM') => `"Project","Client","Description","Task","User","Start Date","Start Time","End Date","End Time","Duration (h)","Duration (decimal)"
"Payments","","Webhook retries","","Asha","${d}","${t1}","${d}","${t2}","03:30:00","3.50"`

describe('reading a CSV', () => {
	it('should keep commas, quotes and newlines inside a field', () => {
		expect(parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n\r\n')).toEqual([['a', 'b'], ['x, "y"\nz', '2']])
	})
})

describe('a Toggl Track report', () => {
	it('should become rows, and say what it left out', () => {
		const r = readTimesheetCsv(TOGGL)
		expect(r.source).toBe('Toggl Track')
		expect(r.rows).toEqual([{ date: '2026-12-14', from: parseIst('2026-12-14T09:30:00'), to: parseIst('2026-12-14T11:00:00'), text: 'PAY-1 retries, with "quotes"', project: 'Payments' }])
		expect(r.skipped).toEqual([{ line: 3, why: expect.stringContaining('under a minute') }])
	})
})

describe('a Clockify report', () => {
	it('should read a 12-hour clock and either date order when the file settles it', () => {
		for (const d of ['22/12/2026', '12/22/2026']) {
			const r = readTimesheetCsv(clockify(d))
			expect(r).toMatchObject({ source: 'Clockify', ambiguous: false })
			expect(r.rows[0]).toMatchObject({ date: '2026-12-22', from: parseIst('2026-12-22T09:30:00'), to: parseIst('2026-12-22T13:00:00') })
		}
	})

	it('should say so when a date could be two days, and obey the answer', () => {
		expect(readTimesheetCsv(clockify('03/04/2026')).ambiguous).toBe(true)
		expect(readTimesheetCsv(clockify('03/04/2026'), 'dmy')).toMatchObject({ ambiguous: false, rows: [{ date: '2026-04-03' }] })
		expect(readTimesheetCsv(clockify('03/04/2026'), 'mdy').rows[0].date).toBe('2026-03-04')
		expect(dateOrder(['04/04/2026']).ambiguous).toBe(false)
	})

	it('should turn away a file that is something else, and a date that is not one', () => {
		expect(() => readTimesheetCsv('a,b\n1,2')).toThrow('detailed report')
		expect(readTimesheetCsv(clockify('31/02/2026')).skipped).toHaveLength(1)
	})
})
