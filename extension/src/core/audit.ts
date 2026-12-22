// What left WorkPulse, and when.
//
// "Did I send Tuesday?" and "what does the team see of mine?" are questions
// about the past, and until now nothing wrote the answer down. One short line is
// added each time something is copied, exported, pushed, marked done, shared or
// disconnected. Lines are only ever added; the words you logged are never in one.

import { fmtMinutes, istDate, istTime, prettyDate } from './time'

export type AuditWhat = 'copy' | 'export' | 'open-zoho' | 'push' | 'push-failed' | 'done' | 'done-anyway' | 'import' | 'share' | 'share-settings' | 'disconnect'

export interface AuditLine {
	at: number
	what: AuditWhat
	/** The day it was about, when it was about one. */
	date?: string
	/** Counts and names of things, never what you wrote. */
	detail?: string
}

/** Enough for more than a year of ordinary days; the oldest go first. */
export const AUDIT_KEEP = 1000

export const addLine = (list: AuditLine[], line: AuditLine): AuditLine[] => [...list, line].slice(-AUDIT_KEEP)

const SAID: Record<AuditWhat, string> = {
	copy: 'Copied the rows',
	export: 'Exported the rows',
	'open-zoho': 'Opened Zoho',
	push: 'Pushed to Zoho',
	'push-failed': 'Zoho did not take the push',
	done: 'Marked done',
	'done-anyway': 'Marked done without copying or pushing',
	import: 'Imported entries',
	share: 'Shared with the team',
	'share-settings': 'Changed what is shared',
	disconnect: 'Disconnected',
}

export const auditText = (l: AuditLine): string => `${SAID[l.what]}${l.detail ? ` · ${l.detail}` : ''}`

/** "Today 14:05" or "Mon 12 Oct 14:05". */
export const auditWhen = (l: AuditLine, now: number): string => `${istDate(l.at) === istDate(now) ? 'Today' : prettyDate(istDate(l.at))} ${istTime(l.at)}`

const TEAM: AuditWhat[] = ['share', 'share-settings', 'disconnect']

/** Newest first: a day's own lines, or the sharing ones. */
export function auditFor(list: AuditLine[], which: { date?: string; team?: boolean }): AuditLine[] {
	return list
		.filter((l) => (which.team ? TEAM.includes(l.what) : which.date ? l.date === which.date : true))
		// Reversed first: two lines in the same moment stay newest first.
		.reverse()
		.sort((a, b) => b.at - a.at)
}

export const rowsDetail = (rows: number, minutes: number): string => `${rows} row${rows === 1 ? '' : 's'}, ${fmtMinutes(minutes)}`
