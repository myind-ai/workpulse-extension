import { describe, expect, it } from 'vitest'

import { markDoneGate } from './mark-done'
import { parseIst } from './time'

describe('when Mark as done is allowed', () => {
	it('waits until something left WorkPulse, and says why', () => {
		const g = markDoneGate(undefined)
		expect(g.ok).toBe(false)
		expect(g.why).toMatch(/Copy the rows or open Zoho first/)
	})

	it.each([
		['copy-all', 'Copied all rows'],
		['copy-row', 'Copied a row'],
		['export', 'Exported the rows'],
		['push', 'Pushed to Zoho'],
		['open-zoho', 'Opened Zoho'],
	] as const)('opens after %s and names it', (how, said) => {
		const g = markDoneGate({ at: parseIst('2026-12-22T18:05:00'), how })
		expect(g.ok).toBe(true)
		expect(g.why).toContain(said)
	})
})
