// The record around the hours: one ticket's whole story, hours brought in from
// another tracker, what left WorkPulse, and what to paste into a bug report.

import { auditFor, type AuditLine } from '@/core/audit'
import { uncoveredPieces } from '@/core/bridge'
import { browserLine, diagnosticsText } from '@/core/diagnostics'
import type { ImportRow } from '@/core/import-csv'
import { needsAction } from '@/core/issues'
import { jobForTicket } from '@/core/job-match'
import { spaceTicketKey } from '@/core/links'
import { entriesFor, latestFree, ticketHours, type Moment, type TicketHours } from '@/core/ticket-work'
import { atIst, fmtMinutes, istDate, istDateTime, MIN, prettyDate } from '@/core/time'
import type { Entry } from '@/core/types'

import { MIN_TEXT } from './commands'
import { SettingsCommands } from './settings-commands'

/** More than a year of quarter-hours: past this it is the wrong file. */
const MAX_IMPORT = 20_000

export interface ImportResult {
	added: number
	minutes: number
	days: number
	/** Rows, or parts of rows, over time already on record. */
	overlapped: number
	/** Rows on days whose timesheet is already in Zoho. */
	sent: number
	future: number
}

export class LedgerCommands extends SettingsCommands {
	// ── one ticket ─────────────────────────────────────────────────────────

	/** The hours on a ticket, who logged them, and everything that happened to it in order. */
	async ticketWork(id: string): Promise<{ key: string | null; hours: TicketHours; moments: Moment[] } | null> {
		const space = (await this.store.workspaces()).find((w) => w.id === id)
		if (!space) return null
		const key = spaceTicketKey(space)
		const [all, learnings] = await Promise.all([key ? this.store.allEntries() : [], this.store.learnings()])
		const mine = key ? entriesFor(all, key) : []
		const moments: Moment[] = [
			...mine.map((e): Moment => ({ at: e.slotStart, kind: e.bridgeWorklogId ? 'claude' : 'time', text: e.text, minutes: e.minutes })),
			...space.tabs.flatMap((t): Moment[] => (t.addedAt ? [{ at: t.addedAt, kind: 'link', text: t.note || t.title, href: t.url }] : [])),
			...(space.notes ?? []).map((n): Moment => ({ at: n.at, kind: 'note', text: n.text })),
			...learnings.filter((l) => l.ticketId === id).map((l): Moment => ({ at: l.at, kind: 'learning', text: l.text })),
		]
		return { key, hours: ticketHours(mine), moments: moments.sort((a, b) => b.at - a.at) }
	}

	/**
	 * "45 minutes on this", from the ticket's own page. It takes the latest time
	 * today that nothing else is logged against, so the day still adds up.
	 */
	async logOnTicket(id: string, minutes: number, text: string): Promise<{ minutes: number }> {
		const space = (await this.store.workspaces()).find((w) => w.id === id)
		if (!space) throw new Error('That ticket is gone.')
		const key = spaceTicketKey(space)
		if (!key) throw new Error('This ticket has no key like PAY-123 in its name or links, so time cannot be matched to it. Rename it first.')
		const said = text.trim()
		if (said.length < MIN_TEXT) throw new Error(`Write at least ${MIN_TEXT} characters about what you did.`)
		const want = Math.round(minutes)
		if (!Number.isFinite(want) || want < 1 || want > 12 * 60) throw new Error('Minutes must be between 1 and 720.')

		const now = this.now()
		const today = istDate(now)
		const [day, entries, jobs, s] = await Promise.all([this.store.day(today), this.store.entries(today), this.store.jobs(), this.store.settings()])
		// Not checked in yet: the work still happened, some time today.
		const from = day.checkedInAt ?? Math.max(atIst(today, '00:00'), now - want * MIN)
		const free = uncoveredPieces(from, Math.min(now, day.checkedOutAt ?? now), entries.map((e) => ({ from: e.slotStart, to: e.slotEnd })))
		const pieces = latestFree(free, want)
		if (!pieces) {
			const room = free.reduce((n, p) => n + Math.floor((p.to - p.from) / MIN), 0)
			throw new Error(`Only ${fmtMinutes(room)} of today is not logged yet. Log less, or change the day on the Timesheet page.`)
		}
		const status = await this.statusOf([today])
		const saved: Entry[] = []
		for (const p of pieces) {
			saved.push(
				await this.store.addEntry({ date: today, slotStart: p.from, slotEnd: p.to, text: said.toUpperCase().includes(key) ? said : `${key} ${said}`, ticket: key, jobId: jobForTicket(jobs, key, s.defaultJobId), minutes: Math.round((p.to - p.from) / MIN), kind: 'work' }),
			)
		}
		await this.rememberAdded(saved, status, `logging ${fmtMinutes(want)} on ${key}`)
		await this.engine.reconcile()
		this.env.ui.changed()
		return { minutes: want }
	}

	// ── hours from another tracker ─────────────────────────────────────────

	/**
	 * Adds rows read from a Toggl Track or Clockify file. Only time nothing else
	 * covers goes in, so the same file twice adds nothing the second time.
	 * `alreadySent` marks them as already in the timesheet: history is for the
	 * record, and must not turn into months of rows waiting to be pushed.
	 */
	async importTimesheet(rows: ImportRow[], alreadySent: boolean): Promise<ImportResult> {
		if (rows.length > MAX_IMPORT) throw new Error(`That file has ${rows.length} rows; ${MAX_IMPORT} is the most in one go.`)
		const now = this.now()
		const jobs = await this.store.jobs()
		const r: ImportResult = { added: 0, minutes: 0, days: 0, overlapped: 0, sent: 0, future: 0 }
		const byDate = new Map<string, ImportRow[]>()
		for (const row of rows) {
			// The day is worked out here, not taken from the caller: entries are filed by it.
			if (!Number.isFinite(row.from) || !Number.isFinite(row.to) || row.to <= row.from) continue
			if (row.to > now) r.future++
			else byDate.set(istDate(row.from), [...(byDate.get(istDate(row.from)) ?? []), row])
		}
		const status = await this.statusOf([...byDate.keys()])
		const added: Entry[] = []
		for (const [date, list] of byDate) {
			if (status[date] === 'pushed' && !alreadySent) {
				r.sent += list.length
				continue
			}
			const have = await this.store.entries(date)
			const covered = have.map((e) => ({ from: e.slotStart, to: e.slotEnd }))
			const fresh: Entry[] = []
			for (const row of list.sort((a, b) => a.from - b.from)) {
				const pieces = uncoveredPieces(row.from, row.to, covered).filter((p) => p.to - p.from >= MIN)
				if (pieces.length !== 1 || pieces[0].from !== row.from || pieces[0].to !== row.to) r.overlapped++
				const project = row.project.trim().toLowerCase()
				const jobId = jobForTicket(jobs, row.text) ?? jobs.find((j) => project && j.name.trim().toLowerCase() === project)?.id
				for (const p of pieces) {
					fresh.push({ uid: crypto.randomUUID(), date, slotStart: p.from, slotEnd: p.to, text: row.text.slice(0, 500), jobId, minutes: Math.round((p.to - p.from) / MIN), kind: 'work', synced: alreadySent })
					covered.push(p)
				}
			}
			if (!fresh.length) continue
			const next = [...have, ...fresh].sort((a, b) => a.slotStart - b.slotStart)
			await this.store.setEntries(date, next)
			if (alreadySent && !next.some((e) => e.kind === 'work' && !e.synced)) await this.store.updateDay(date, { timelogStatus: 'pushed' })
			added.push(...fresh)
			r.days++
		}
		r.added = added.length
		r.minutes = added.reduce((n, e) => n + e.minutes, 0)
		if (added.length) {
			await this.rememberAdded(added, status, `importing ${added.length} entr${added.length === 1 ? 'y' : 'ies'}`)
			const dates = [...new Set(added.map((e) => e.date))].sort()
			await this.audit('import', { detail: `${added.length} entries, ${prettyDate(dates[0])}${dates.length > 1 ? ` to ${prettyDate(dates.at(-1)!)}` : ''}` })
			await this.engine.reconcile()
		}
		this.env.ui.changed()
		return r
	}

	// ── what left, and what went wrong ─────────────────────────────────────

	async auditTrail(which: { date?: string; team?: boolean } = {}): Promise<AuditLine[]> {
		return auditFor(await this.store.auditLog(), which).slice(0, 50)
	}

	/** Shown before it is copied. Choices and counts only; nothing you wrote is read. */
	async diagnostics(ua: string, version: string, storeInstall: boolean): Promise<string> {
		const [s, jobs, rt, page, issues, token, zoho] = await Promise.all([
			this.store.settings(),
			this.store.jobs(),
			this.store.runtime(),
			this.store.pageSource(),
			this.store.issues(),
			this.store.syncToken(),
			this.zoho.hasAuth(),
		])
		return diagnosticsText({
			version,
			browser: browserLine(ua),
			storeInstall,
			at: istDateTime(this.now()).replace('T', ' '),
			facts: [
				['Uses Zoho People', !s.noZoho],
				['May write to Zoho', s.zohoMode],
				['Zoho data centre', s.dataCenter],
				['Zoho API connected', zoho],
				['Zoho page read', page.read ? `${Math.round((this.now() - page.read.at) / MIN)} minutes ago` : 'never'],
				['Zoho save captured', page.seen.length > 0],
				['Jobs', jobs.length],
				['Asks', s.promptCadence === 'interval' ? `every ${s.promptInterval} minutes` : s.promptCadence],
				['Quiet hours', s.quietFrom ? `${s.quietFrom}–${s.quietTo}` : 'none'],
				['Card waiting', rt.pending?.kind],
				['GitHub backup', !!s.syncRepo && !!token],
				['Team repository', !!s.teamRepo],
				['Days to regularise', issues.filter(needsAction).length],
			],
			errors: [
				['WorkPulse', rt.lastError],
				['Team', rt.team?.error],
				['Brain', rt.bridge?.error],
				['Zoho save', page.write?.failures?.[0]],
			],
		})
	}
}
