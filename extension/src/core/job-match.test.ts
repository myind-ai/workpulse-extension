import { describe, expect, it } from 'vitest'

import { jobForTicket, ticketOf } from './job-match'
import type { Job } from './types'

const JOBS: Job[] = [
	{ id: 'j1', name: 'PAY-2952', project: 'LeapPay', projectId: 'p1' },
	{ id: 'j2', name: 'PAY-2952 webhook retries', project: 'LeapPay', projectId: 'p1' },
	{ id: 'j3', name: 'Code review', project: 'Engineering', projectId: 'p2' },
	{ id: 'j4', name: 'PAY-29520 archive', project: 'LeapPay', projectId: 'p1' },
]

describe('choosing the Zoho task for a ticket', () => {
	it('should take the task named exactly after the ticket', () => {
		expect(jobForTicket(JOBS, 'PAY-2952')).toBe('j1')
	})

	it('should take a task that mentions the ticket when none is named for it', () => {
		const without = JOBS.filter((j) => j.id !== 'j1')
		expect(jobForTicket(without, 'PAY-2952')).toBe('j2')
	})

	it('should not let a longer number answer for a shorter one', () => {
		// PAY-2952 must never resolve to the PAY-29520 task.
		expect(jobForTicket([JOBS[3]!], 'PAY-2952')).toBeUndefined()
		expect(jobForTicket(JOBS, 'PAY-29520')).toBe('j4')
	})

	it('should be case and spacing insensitive about the name', () => {
		expect(jobForTicket([{ id: 'x', name: '  pay-2952  ', project: '' }], 'PAY-2952')).toBe('x')
	})

	it('should fall back to the default task when no name carries the ticket', () => {
		expect(jobForTicket(JOBS, 'OPS-1', 'j3')).toBe('j3')
	})

	it('should ignore a default task you no longer have', () => {
		// A default left behind by a finished project is wrong quietly.
		expect(jobForTicket(JOBS, 'OPS-1', 'gone')).toBeUndefined()
	})

	it('should use the default when there is no ticket at all', () => {
		expect(jobForTicket(JOBS, null, 'j3')).toBe('j3')
		expect(jobForTicket(JOBS, '', 'gone')).toBeUndefined()
	})

	it('should answer nothing rather than guess a task', () => {
		expect(jobForTicket(JOBS, 'OPS-1')).toBeUndefined()
		expect(jobForTicket([], 'PAY-2952', 'j1')).toBeUndefined()
	})
})

describe('which ticket a work log is about', () => {
	it('should prefer the field the CLI wrote', () => {
		expect(ticketOf({ ticket: 'PAY-2952', text: 'also touched OPS-7' })).toBe('PAY-2952')
	})

	it('should read the ticket out of the text when the field is absent', () => {
		expect(ticketOf({ text: 'Fixed webhook retries for PAY-2952' })).toBe('PAY-2952')
	})

	it('should say nothing when there is no ticket to find', () => {
		expect(ticketOf({ text: 'Refactored the date helpers' })).toBeNull()
		expect(ticketOf({})).toBeNull()
	})
})
