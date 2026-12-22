// Where a day that needs regularising has got to.
//
// "Fixed in Zoho" used to take the day off the list and hope. If Zoho still
// showed the problem the next morning the row came back with no explanation, so
// it looked like the button had not worked. A day now says which of four things
// it is: open, waiting for a scan to confirm it, confirmed, or back because
// Zoho still shows it.

import { addDays } from './time'
import type { Issue, IssueKind } from './types'

export type IssueState = 'open' | 'waiting' | 'confirmed' | 'reopened'

export function issueState(i: Issue): IssueState {
	if (i.resolvedAt != null) return 'confirmed'
	if (i.markedAt != null) return 'waiting'
	return i.reopenedAt != null ? 'reopened' : 'open'
}

/** Still yours to do something about. */
export const needsAction = (i: Issue): boolean => i.resolvedAt == null && i.markedAt == null

export const STATE_LABEL: Record<IssueState, string> = {
	open: 'To fix',
	waiting: 'Waiting for the next scan',
	confirmed: 'Confirmed',
	reopened: 'Still in Zoho',
}

/** What the day can cost. "Can", because the policy is the company's. */
export const IMPACT: Record<IssueKind, string> = {
	absent: 'Zoho has you absent: it can cost a day of leave or pay.',
	missing_checkout: 'Without a check-out Zoho has no hours for the day, so it can count as absent.',
	short_hours: 'Under the hours asked for: it can count as a half day.',
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** The last day of the month the issue is in, which is when payroll reads it. */
export function monthEnd(date: string): string {
	const [y, m] = date.split('-').map(Number)
	return addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, -1)
}

export function deadline(date: string, today: string): { by: string; left: number; line: string; urgent: boolean } {
	const by = monthEnd(date)
	const left = daysBetween(today, by)
	const line = left < 0 ? 'The month has closed — ask whether it can still be changed' : left === 0 ? 'Month end is today' : `${left} day${left === 1 ? '' : 's'} to month end`
	return { by, left, line, urgent: left <= 3 }
}

/**
 * The list after a scan.
 *
 * `source` matters. Zoho's report is the authority: a day marked fixed that it
 * still flags is reopened. WorkPulse's own record cannot change when you fix
 * something in Zoho, so a scan of it never argues with your word — the day
 * stays "waiting" rather than coming back every morning.
 */
export function afterScan(list: Issue[], found: Omit<Issue, 'firstSeen'>[], range: { from: string; to: string; now: number; source: 'zoho' | 'local' }): Issue[] {
	const { from, to, now, source } = range
	const byDate = new Map(list.map((i) => [i.date, i]))
	for (const f of found) {
		const old = byDate.get(f.date)
		if (!old) byDate.set(f.date, { ...f, firstSeen: now })
		else if (old.markedAt != null && old.resolvedAt == null && source === 'local') byDate.set(f.date, { ...old, kind: f.kind, detail: f.detail })
		else {
			const back = old.resolvedAt != null || old.markedAt != null
			byDate.set(f.date, { ...f, firstSeen: old.firstSeen, ...(back ? { reopenedAt: now } : old.reopenedAt != null ? { reopenedAt: old.reopenedAt } : {}) })
		}
	}
	const flagged = new Set(found.map((f) => f.date))
	return [...byDate.values()].map((i) => (i.resolvedAt == null && i.date >= from && i.date <= to && !flagged.has(i.date) ? { ...i, resolvedAt: now } : i))
}
