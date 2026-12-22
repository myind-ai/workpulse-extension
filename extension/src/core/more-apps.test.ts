import { describe, expect, it } from 'vitest'

import { MORE_APPS, moreAppUrl, UTM } from './more-apps'

describe('more from the maker', () => {
	it('every link is https and carries the campaign tags', () => {
		for (const app of MORE_APPS) {
			const u = new URL(moreAppUrl(app, app.id))
			expect(u.protocol).toBe('https:')
			for (const [k, v] of Object.entries(UTM)) expect(u.searchParams.get(k)).toBe(v)
			expect(u.searchParams.get('utm_content')).toBe(app.id)
		}
	})

	it('has no duplicate ids, names or pages', () => {
		for (const key of ['id', 'name', 'page'] as const) {
			const all = MORE_APPS.map((a) => a[key].toLowerCase())
			expect(new Set(all).size).toBe(all.length)
		}
	})

	it('never lists WorkPulse itself', () => {
		expect(MORE_APPS.some((a) => /workpulse/i.test(`${a.name} ${a.page}`))).toBe(false)
	})

	it('stores the page without tracking, so the tags are added in one place', () => {
		for (const app of MORE_APPS) expect(app.page).not.toMatch(/utm_/)
	})

	it('keeps each line short enough for one row', () => {
		for (const app of MORE_APPS) expect(app.line.length).toBeLessThanOrEqual(90)
	})

	it('keeps an existing query when adding the tags', () => {
		const u = new URL(moreAppUrl({ page: 'https://example.com/a?x=1' }))
		expect(u.searchParams.get('x')).toBe('1')
		expect(u.searchParams.get('utm_source')).toBe('workpulse')
	})
})
