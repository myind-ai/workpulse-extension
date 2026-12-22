// "More from the maker": the other things the person who made WorkPulse has put
// out, as plain links.
//
// Rules this file is held to (Chrome Web Store: no ads injected into pages, no
// interrupting the user):
//   - Shown only on Settings → "More from the maker" and as one quiet footer link
//     on WorkPulse's own dashboard. Never on a third-party page, never in a
//     forced reminder, never as a notification.
//   - Links only. No remote images (CSP and privacy), no tracking pixel, no
//     click counting. The UTM tags travel in the URL and are read, if at all, by
//     the destination site's own analytics — nothing is sent from here.
//   - Only products that are public right now, each link checked to resolve
//     (see docs/store/cross-promo.md for the date and how).

export type Platform = 'iPhone & iPad' | 'iPhone, iPad & Mac' | 'macOS' | 'macOS & Windows'

export interface MoreApp {
	id: string
	name: string
	/** One line: what it does for you, not what it is. */
	line: string
	platform: Platform
	/** The public page, without tracking parameters; `moreAppUrl` adds them. */
	page: string
}

export const UTM = { utm_source: 'workpulse', utm_medium: 'extension', utm_campaign: 'more-apps' } as const

// Ordered by how likely someone at a desk job is to want it.
export const MORE_APPS: readonly MoreApp[] = [
	{
		id: 'gapmap',
		name: 'Gap Map',
		line: 'Reads Reddit, HN, reviews and papers and ranks what people are asking for.',
		platform: 'macOS & Windows',
		page: 'https://gapmap.myind.ai/',
	},
	{
		id: 'openreply',
		name: 'OpenReply',
		line: 'A Reddit co-pilot that runs on your Mac.',
		platform: 'macOS',
		page: 'https://openreply.myind.ai/',
	},
	{
		id: 'myind',
		name: 'Myind',
		line: 'A private AI file manager: find any document or screenshot by what is in it.',
		platform: 'iPhone, iPad & Mac',
		page: 'https://apps.apple.com/app/id6829611989',
	},
	{
		id: 'unmute',
		name: 'Unmute',
		line: 'A few minutes of speaking practice a day, out loud.',
		platform: 'iPhone & iPad',
		page: 'https://apps.apple.com/app/id6763444426',
	},
	{
		id: 'relog',
		name: 'Relog',
		line: 'Reminders that want a photo as proof before they go away.',
		platform: 'iPhone & iPad',
		page: 'https://apps.apple.com/app/id6805074482',
	},
	{
		id: 'kaabil',
		name: 'Kaabil AI',
		line: 'Tailors a resume to a job and checks it against ATS filters.',
		platform: 'iPhone & iPad',
		page: 'https://apps.apple.com/app/id6762041911',
	},
	{
		id: 'drishan',
		name: 'Drishan',
		line: 'Reads manga, manhwa and comics out loud.',
		platform: 'iPhone & iPad',
		page: 'https://apps.apple.com/app/id6831733702',
	},
	{
		id: 'whatif',
		name: 'WhatIf',
		line: 'Ask one "what if" about history or the future and explore the timelines.',
		platform: 'iPhone & iPad',
		page: 'https://apps.apple.com/app/id6791663714',
	},
]

/** The page with the campaign tags added, keeping any query it already has. */
export function moreAppUrl(app: Pick<MoreApp, 'page'>, content?: string): string {
	const u = new URL(app.page)
	for (const [k, v] of Object.entries(UTM)) u.searchParams.set(k, v)
	if (content) u.searchParams.set('utm_content', content)
	return u.toString()
}

/** Where the footer remembers "hide this link" — this browser only, nothing synced. */
export const MORE_APPS_FOOT_KEY = 'wp-more-apps-foot'
