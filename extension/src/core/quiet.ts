// When WorkPulse holds its tongue.
//
// Each kind of notification had its own rule, so nothing bounded the day as a
// whole. There is now one pair of quiet hours and one daily limit. Neither
// touches what you asked for by name — a meeting, a reminder you set, the end of
// a focus block, the answer to something you just clicked — nor the last call
// before an open day becomes a missing check-out.

import { isHHMM } from './time'

/** The daily loop. Held in quiet hours, never counted: eight hourly questions are the job. */
const LOOP = new Set(['checkin', 'prompt'])
/** Everything else nobody asked for by name. Held in quiet hours, and limited per day. */
const EXTRA = new Set(['catchup', 'learn', 'loop', 'weekreview', 'issues'])

export const isExtra = (id: string): boolean => EXTRA.has(id)
export const isNudge = (id: string): boolean => LOOP.has(id) || isExtra(id)

/** Inside [from, to), which may cross midnight. Equal or empty means no quiet hours. */
export function inQuietHours(hhmm: string, from: string, to: string): boolean {
	if (!isHHMM(from) || !isHHMM(to) || from === to) return false
	return from < to ? hhmm >= from && hhmm < to : hhmm >= from || hhmm < to
}

export function mayToast(i: { id: string; hhmm: string; quietFrom: string; quietTo: string; sentToday: number; cap: number }): boolean {
	if (!isNudge(i.id)) return true
	if (inQuietHours(i.hhmm, i.quietFrom, i.quietTo)) return false
	return !isExtra(i.id) || i.cap <= 0 || i.sentToday < i.cap
}
