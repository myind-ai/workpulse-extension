// The three moments outside the working loop: the first time it pays off, the
// day you come back after a while away, and — once it has earned it — asking
// for a review on the Chrome Web Store.
//
// All three are cards on the Today page you chose to open. None of them is a
// notification, none is a forced card, and none of them interrupts anything:
// the hourly card, the check-in and the wrap-up are the job; these are not.
// Each one has its own switch in Settings and its rules are here, tested, so
// "when does this show, and when does it never show?" has one answer.
//
// Manners, written down:
//   - Real numbers only. Nothing on these cards is invented or rounded up.
//   - No guilt. "Welcome back" says what is waiting, never that you were gone.
//   - The review ask is shown to everyone who qualifies, not only to people who
//     said they were happy (that is review gating), never mentions paying, and
//     "Not now" twice means never.

import { DAY, fmtMinutes } from './time'

// ── 1. The first time it pays off ──────────────────────────────────────────

export interface FirstValueState {
	enabled: boolean
	/** Work entries written so far (the hourly card answered, or logged by hand). */
	entries: number
	/** Days the extension has been used. A long-time user upgrading is not new. */
	activeDays: number
	/** Already seen and closed. */
	seen: boolean
}

/** Shown once, early, after the first answered card. Never to someone who has used it for weeks. */
export const FIRST_VALUE_MAX_DAYS = 7

export function showFirstValue(s: FirstValueState): boolean {
	return s.enabled && !s.seen && s.entries >= 1 && s.activeDays <= FIRST_VALUE_MAX_DAYS
}

/** What the first entry did for you, in one sentence that is true for this install. */
export function firstValueText(s: { minutes: number; entries: number; noZoho: boolean }): string {
	const what = s.noZoho ? 'copy or export as your timesheet' : 'send to Zoho as your timesheet'
	const amount = `${s.entries} entr${s.entries === 1 ? 'y' : 'ies'} (${fmtMinutes(s.minutes)})`
	return `That is ${amount} written down while you still remember them. At the end of the day Review turns them into rows you can ${what}, so the day is never rebuilt from memory on Friday.`
}

// ── 2. Coming back after days away ─────────────────────────────────────────

export const WELCOME_BACK_WORKDAYS = 3

/**
 * How many working days lie strictly between the last day used and today.
 * Days off are not counted: the point is "things happened while you were not
 * here", not "you were absent".
 */
export function workdaysAway(last: string, today: string, isWork: (date: string) => boolean, addDays: (date: string, n: number) => string): number {
	if (!last || last >= today) return 0
	let n = 0
	// A cap: a year is plenty, and a corrupt date must not spin.
	for (let d = addDays(last, 1), i = 0; d < today && i < 370; d = addDays(d, 1), i++) if (isWork(d)) n++
	return n
}

export interface WelcomeBackState {
	enabled: boolean
	/** The last day used before today, if any. */
	lastBefore?: string
	away: number
	/** The day this welcome was closed on; it is for one return, not every reload. */
	closedOn?: string
	today: string
}

export function showWelcomeBack(s: WelcomeBackState): boolean {
	return s.enabled && !!s.lastBefore && s.away >= WELCOME_BACK_WORKDAYS && s.closedOn !== s.today
}

/** A summary, not a scolding: what is waiting and the one place to start. */
export function welcomeBackText(s: { away: number; openDays: number; tasks: number }): string {
	const parts = [`${s.away} working day${s.away === 1 ? '' : 's'} since you last opened WorkPulse.`]
	if (s.openDays) parts.push(`${s.openDays} of them ${s.openDays === 1 ? 'has' : 'have'} nothing written down — if you worked ${s.openDays === 1 ? 'it' : 'them'}, Review can fill ${s.openDays === 1 ? 'it' : 'them'} in from what you remember.`)
	else parts.push('Nothing is owed from those days.')
	if (s.tasks) parts.push(`${s.tasks} open task${s.tasks === 1 ? '' : 's'} carried over.`)
	return parts.join(' ')
}

// ── 3. Asking for a review, once it has earned it ──────────────────────────

export interface RateState {
	enabled: boolean
	now: number
	/** Installed from the Web Store: an unpacked copy has no review page of its own. */
	fromStore: boolean
	activeDays: number
	/** Days with something written down — good days, not days installed. */
	goodDays: number
	rated?: boolean
	never?: boolean
	/** How many times "Not now" was pressed, and when last. */
	declines?: number
	declinedAt?: number
	/** Something else is already asking (another card, the support line). */
	busy: boolean
}

export const RATE_AFTER_DAYS = 7
export const RATE_AFTER_GOOD_DAYS = 5
export const RATE_GAP_DAYS = 30
export const RATE_MAX_DECLINES = 2

export function showRate(s: RateState): boolean {
	if (!s.enabled || !s.fromStore || s.busy) return false
	if (s.rated || s.never) return false
	if ((s.declines ?? 0) >= RATE_MAX_DECLINES) return false
	if (s.activeDays < RATE_AFTER_DAYS || s.goodDays < RATE_AFTER_GOOD_DAYS) return false
	if (s.declinedAt != null && s.now - s.declinedAt < RATE_GAP_DAYS * DAY) return false
	return true
}

/** The Store's review page for this extension, from the id it is running under. */
export const reviewUrl = (extensionId: string) => `https://chromewebstore.google.com/detail/${extensionId}/reviews`

export function rateText(goodDays: number): string {
	return `You have written your day down on ${goodDays} days with WorkPulse. If it has helped, a short review on the Chrome Web Store tells the next person what it is for.`
}

