// Everything one ticket has had: the hours, who logged them, and what happened
// when. The hours were already here, spread over days; the links, notes and
// Brain entries each had their own list. This puts them on one line of time.

import { ticketOf } from './job-match'
import { istDate } from './time'
import type { Entry } from './types'

export interface ClaudeSession {
	from: number
	to: number
	/** Time it added to your day, after overlaps were taken out. */
	minutes: number
	text: string
}

export interface TicketHours {
	total: number
	/** Minutes that came from Claude Code work logs. */
	claude: number
	yours: number
	unsent: number
	days: number
	/** Newest first. */
	sessions: ClaudeSession[]
}

export const entriesFor = (entries: Entry[], key: string): Entry[] => entries.filter((e) => e.kind === 'work' && ticketOf(e) === key)

/** Two pieces of one work log are one session, cut where something was already logged. */
export function claudeSessions(entries: Entry[]): ClaudeSession[] {
	const by = new Map<string, ClaudeSession>()
	for (const e of entries) {
		if (!e.bridgeWorklogId) continue
		const s = by.get(e.bridgeWorklogId)
		by.set(e.bridgeWorklogId, s ? { ...s, from: Math.min(s.from, e.slotStart), to: Math.max(s.to, e.slotEnd), minutes: s.minutes + e.minutes } : { from: e.slotStart, to: e.slotEnd, minutes: e.minutes, text: e.text })
	}
	return [...by.values()].sort((a, b) => b.from - a.from)
}

export function ticketHours(entries: Entry[]): TicketHours {
	const sum = (list: Entry[]) => list.reduce((n, e) => n + e.minutes, 0)
	const total = sum(entries)
	const claude = sum(entries.filter((e) => e.bridgeWorklogId))
	return { total, claude, yours: total - claude, unsent: sum(entries.filter((e) => !e.synced)), days: new Set(entries.map((e) => e.date)).size, sessions: claudeSessions(entries) }
}

export type MomentKind = 'time' | 'claude' | 'link' | 'note' | 'learning' | 'brain'

export interface Moment {
	at: number
	kind: MomentKind
	text: string
	minutes?: number
	href?: string
}

export const MOMENT_LABEL: Record<MomentKind, string> = { time: 'Logged', claude: 'Claude Code', link: 'Link', note: 'Note', learning: 'Learned', brain: 'Brain' }

/** Newest first, under the day each thing happened on. */
export function timelineByDay(moments: Moment[]): { date: string; moments: Moment[] }[] {
	const days = new Map<string, Moment[]>()
	for (const m of [...moments].sort((a, b) => b.at - a.at)) days.set(istDate(m.at), [...(days.get(istDate(m.at)) ?? []), m])
	return [...days].map(([date, list]) => ({ date, moments: list }))
}

/**
 * Where "45 minutes on this" goes: the latest free time before `until`, so an
 * hour already written down is never counted twice. May come back in pieces.
 * Null when the day has no room for it.
 */
export function latestFree(free: { from: number; to: number }[], minutes: number): { from: number; to: number }[] | null {
	let need = minutes * 60_000
	const out: { from: number; to: number }[] = []
	for (const p of [...free].sort((a, b) => b.to - a.to)) {
		if (need <= 0) break
		// A sliver shorter than a minute would be saved as a zero-minute row.
		const take = Math.min(need, Math.floor((p.to - p.from) / 60_000) * 60_000)
		if (take <= 0) continue
		out.unshift({ from: p.to - take, to: p.to })
		need -= take
	}
	return need > 0 ? null : out
}
