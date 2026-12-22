import { describe, expect, it } from 'vitest'

import { browserLine, diagnosticsText, redact } from './diagnostics'

describe('taking the private parts out', () => {
	it('should remove tokens, addresses, people, tickets and ids', () => {
		const dirty = `Bearer abc.def ${'ghp_' + 'a'.repeat(36)} asha@acme.com https://acme.atlassian.net/browse/PAY-2433 PAY-2433 employee 4401234567 ${'x'.repeat(40)}`
		const clean = redact(dirty)
		for (const s of ['abc.def', 'ghp_', 'asha', 'acme', 'PAY-2433', '4401234567', 'xxxx']) expect(clean).not.toContain(s)
	})

	it('should keep which Zoho site it was, and not the portal', () => {
		expect(redact('failed at https://people.zoho.in/logiciel/zp#home')).toBe('failed at https://people.zoho.in/…')
	})

	it('should leave an ordinary sentence alone', () => {
		expect(redact('Zoho accepted 2 of 3 rows. Check the timesheet.')).toBe('Zoho accepted 2 of 3 rows. Check the timesheet.')
	})
})

describe('the report itself', () => {
	it('should name the browser without its fingerprint', () => {
		expect(browserLine('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.7499.40 Safari/537.36')).toBe('Chrome 143 on macOS')
	})

	it('should redact errors and say when there are none', () => {
		const base = { version: '1.7.1', browser: 'Chrome 143 on macOS', storeInstall: true, at: '2026-12-22 10:00', facts: [['Zoho', false], ['Jobs', 3]] as [string, boolean | number][] }
		expect(diagnosticsText({ ...base, errors: [['Zoho', undefined]] })).toContain('No errors recorded.')
		const text = diagnosticsText({ ...base, errors: [['Zoho', 'asha@acme.com was refused']] })
		expect(text).toContain('- Zoho: [email] was refused')
		expect(text).toContain('Zoho: no\nJobs: 3')
	})
})
