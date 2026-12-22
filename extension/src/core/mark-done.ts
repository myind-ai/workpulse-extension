// When "Mark as done" means something.
//
// Marking a day done tells WorkPulse — and the week view, and the reminders —
// that the timesheet is in Zoho. Pressed before anything was copied, pushed or
// opened, it records a day as logged that nobody sent. So the button waits for
// one of the things that actually moves the rows out of here, remembered per
// day so a reload does not forget it. "Mark done anyway" stays possible: the
// rows may have been typed into Zoho by hand from somewhere else.

import { istTime } from './time'

/** What moved the rows out of WorkPulse for that day. */
export type Handoff = 'copy-all' | 'copy-row' | 'export' | 'push' | 'open-zoho' | 'anyway'

export interface HandedOff {
	at: number
	how: Handoff
}

const SAID: Record<Handoff, string> = {
	'copy-all': 'Copied all rows',
	'copy-row': 'Copied a row',
	export: 'Exported the rows',
	push: 'Pushed to Zoho',
	'open-zoho': 'Opened Zoho',
	anyway: 'Marked done without copying',
}

export interface DoneGate {
	ok: boolean
	/** One line under the button: what unlocked it, or what would. */
	why: string
}

export function markDoneGate(handedOff: HandedOff | undefined): DoneGate {
	if (!handedOff) return { ok: false, why: 'Copy the rows or open Zoho first — marking done says this day is in Zoho.' }
	return { ok: true, why: `${SAID[handedOff.how]} at ${istTime(handedOff.at)}.` }
}
