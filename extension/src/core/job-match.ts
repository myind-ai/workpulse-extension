// Which Zoho task a ticket belongs to.
//
// Claude Code knows it worked on PAY-2952; it does not know Zoho's internal id
// for the task called "PAY-2952". Nothing connected the two, so every imported
// work log arrived with no task: the API push refuses those outright, and the
// page push used to send them under whichever task the captured template
// happened to carry — logging an hour against the wrong project without
// saying so.
//
// The join is the ticket key in the task's own name, because that is what
// these portals actually look like (`jobName: 'PAY-2952'`). A name that merely
// mentions the key counts too ("PAY-2952 webhook retries"), matched on a word
// boundary so PAY-2952 never answers for PAY-29520.

import { ticketKey } from './links'
import type { Job } from './types'

/** `PAY-2952` as a whole word, anywhere in a task name. */
const asWord = (key: string) => new RegExp(`(^|[^A-Z0-9])${key}([^0-9]|$)`, 'i')

/**
 * The task for `ticket`, or `fallback` when no name carries it. `fallback` is
 * only used when it is still a task you have — a default left behind by a
 * project that ended is worse than no answer, because it is wrong quietly.
 */
export function jobForTicket(jobs: Job[], ticket: string | null | undefined, fallback?: string): string | undefined {
	const key = ticketKey(ticket ?? '')
	const has = (id: string | undefined) => (id && jobs.some((j) => j.id === id) ? id : undefined)
	if (!key) return has(fallback)
	const re = asWord(key)
	// An exact name beats a mention: a task literally called PAY-2952 is the one
	// meant, even when another task's name quotes it.
	const exact = jobs.find((j) => j.name.trim().toUpperCase() === key)
	return exact?.id ?? jobs.find((j) => re.test(j.name))?.id ?? has(fallback)
}

/**
 * The ticket a work log is about: the field the CLI wrote, or the key in the
 * text it wrote. Claude names the ticket in the sentence far more often than
 * it passes `--ticket`, so the text is a real source, not a guess.
 */
export function ticketOf(w: { ticket?: string; text?: string }): string | null {
	return ticketKey(w.ticket ?? '') ?? ticketKey(w.text ?? '')
}
