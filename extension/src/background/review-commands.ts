// Review, manual entries, timesheet push and the regularisation scan.

import { API_ENABLED } from '@/core/features'
import { startOfWeek } from '@/core/goals'
import { isDayOff, targetMinutes, workMinutes } from '@/core/day-totals'
import { groupEntries, splitRows, type ReviewRow } from '@/core/rules'
import { addDays, atIst, fmtMinutes, isHHMM, istDate, istTime, MIN } from '@/core/time'
import { rowsDetail } from '@/core/audit'
import { deadline, IMPACT, issueState, type IssueState } from '@/core/issues'
import type { Day, Entry, Issue, IssueKind, Job, Settings, TimelogStatus } from '@/core/types'
import { fillLine, weekFill } from '@/core/week'
import { markDoneGate, type Handoff } from '@/core/mark-done'
import { pushLine, splitReady, type HeldRow } from '@/core/push-ready'
import { timesheetBody } from '@/core/zoho-page'
import { allowed, ZohoError } from '@/core/zoho-parse'

import { DayCommands, MIN_TEXT } from './commands'
import { errText } from './engine'

export interface Review {
	date: string
	day: Day
	rows: ReviewRow[]
	entries: Entry[]
	jobs: Job[]
	mode: Settings['zohoMode']
	canPush: boolean
	/** When it cannot push, the reason — so the fallback is not a mystery. */
	pushBlocked?: 'mode' | 'nosave' | 'noauth' | 'nozoho'
	attendanceMinutes: number | null
	loggedMinutes: number
	issue: Issue | null
	pendingDays: string[]
}

export type PushResult = {
	status: 'pushed' | 'skipped' | 'failed' | 'beyond' | 'pushing'
	message?: string
	done: number[]
	/** Rows left out because they are not ready (no job, no time), with why. They stay pending. */
	held?: HeldRow[]
}

/** A set of days to send, and what to say when there are none. */
export interface Plan {
	from: string
	to: string
	days: DayPlan[]
	nothing: string
}

/** One day's rows, ready to send. */
export interface DayPlan {
	date: string
	rows: { jobId?: string; minutes: number; description: string; workItem?: string; uids?: string[] }[]
	uids: string[]
}

export interface SheetDay {
	date: string
	loggedMinutes: number
	targetMinutes: number
	shortMinutes: number
	/** Minutes logged that are still not in Zoho. */
	pendingMinutes: number
	off: boolean
	status: TimelogStatus
}

export interface WeekSheet {
	from: string
	to: string
	days: SheetDay[]
	/** Working days still under the target — the ones to fill again. */
	short: SheetDay[]
	logged: number
	target: number
	line: string
	/** Days with work that has not reached Zoho yet. */
	remaining: string[]
	/** What came of a push the CLI asked for. It has no other way to be told. */
	cliPush?: { at: number; to?: string; status: string; message?: string }
}

export interface WeekPush {
	from: string
	to: string
	status: 'pushed' | 'pushing' | 'failed' | 'nothing'
	message?: string
	days: { date: string; status: PushResult['status']; message?: string }[]
}

export class ReviewCommands extends DayCommands {
	// ── review and timesheet ───────────────────────────────────────────────
	async review(date?: string): Promise<Review> {
		const now = this.now()
		const d = date ?? istDate(now)
		const [s, entries, jobs, issues, auth] = await Promise.all([this.store.settings(), this.store.entries(d), this.store.jobs(), this.store.openIssues(), this.store.auth()])
		let day = await this.store.day(d)
		let attendanceMinutes: number | null = null
		// Opening the dashboard must not become a Zoho call: the tick already syncs
		// on its own cadence, and a refused role would retry on every render.
		const rt = await this.store.runtime()
		if (API_ENABLED && auth && !rt.roleBlocked && d === istDate(now)) {
			try {
				const a = await this.engine.syncAttendance(d)
				attendanceMinutes = Math.round(a.totalHours * 60)
				day = await this.store.day(d)
			} catch {
				// fall back to local times below
			}
		}
		if (attendanceMinutes == null && day.checkedInAt != null) attendanceMinutes = Math.round(((day.checkedOutAt ?? now) - day.checkedInAt) / MIN)
		const work = entries.filter((e) => e.kind === 'work')
		const unsynced = work.filter((e) => !e.synced)
		// Worked out once, so the button and the reason can never disagree.
		const hasSave = await this.canPushViaPage()
		const canPush = !s.noZoho && allowed(s.zohoMode, 'timelog') && ((API_ENABLED && auth != null) || hasSave)
		return {
			date: d,
			day,
			rows: groupEntries(unsynced.length ? unsynced : work, jobs),
			entries,
			jobs,
			mode: s.zohoMode,
			// A pasted timesheet save is a way to push too, so the button must not
			// depend on an OAuth connection the blocked role never gets to use.
			canPush,
			pushBlocked: canPush ? undefined : s.noZoho ? 'nozoho' : !allowed(s.zohoMode, 'timelog') ? 'mode' : hasSave ? 'noauth' : 'nosave',
			attendanceMinutes,
			loggedMinutes: workMinutes(work),
			issue: issues.find((i) => i.date === d) ?? null,
			pendingDays: await this.store.pendingDays(addDays(istDate(now), -7), istDate(now)),
		}
	}

	/** True once WorkPulse has a captured timesheet save to copy. */
	protected async canPushViaPage(): Promise<boolean> {
		const { seen } = await this.store.pageSource()
		return seen.some((r) => timesheetBody(r.body, { date: '2026-01-01', minutes: 0, workItem: '', description: '' }) != null)
	}

	async addManualEntry(a: { date: string; from: string; to: string; text: string; jobId?: string }): Promise<void> {
		if (!isHHMM(a.from) || !isHHMM(a.to)) throw new Error('Use HH:MM times.')
		const slotStart = atIst(a.date, a.from)
		const slotEnd = atIst(a.date, a.to)
		if (slotEnd <= slotStart) throw new Error('The end time must be after the start time.')
		const text = a.text.trim()
		if (text.length < MIN_TEXT) throw new Error(`Write at least ${MIN_TEXT} characters about what you did.`)
		const status = await this.statusOf([a.date])
		const saved = await this.store.addEntry({ date: a.date, slotStart, slotEnd, text, jobId: a.jobId || undefined, minutes: Math.round((slotEnd - slotStart) / MIN), kind: 'work' })
		await this.rememberAdded([saved], status, `adding ${fmtMinutes(saved.minutes)}`)
		this.env.ui.changed()
	}

	/** Reminder mode, or after copying rows into Zoho by hand. */
	async markDone(date: string): Promise<void> {
		const list = await this.store.entries(date)
		await this.store.setEntries(date, list.map((e) => (e.kind === 'work' ? { ...e, synced: true } : e)))
		await this.store.updateDay(date, { timelogStatus: 'pushed' })
		// A timesheet that reached Zoho is the clearest thing this did for you,
		// and the only reason it is ever entitled to ask for anything.
		await this.store.updateRuntime((r) => void (r.use = { ...r.use, wins: (r.use?.wins ?? 0) + 1 }))
		await this.engine.reconcile()
		this.env.ui.changed()
	}

	/**
	 * Remembers, per day, that its rows left WorkPulse — copied, exported, pushed,
	 * or Zoho opened to type them in. "Mark as done" waits for one of these.
	 */
	async noteHandoff(date: string, how: Exclude<Handoff, 'anyway'>): Promise<void> {
		await this.store.updateDay(date, { handedOff: { at: this.now(), how } })
		const work = (await this.store.entries(date)).filter((e) => e.kind === 'work')
		const what = how === 'export' ? 'export' : how === 'open-zoho' ? 'open-zoho' : how === 'push' ? 'push' : 'copy'
		await this.audit(what, { date, detail: how === 'copy-row' ? '1 row' : how === 'open-zoho' ? undefined : fmtMinutes(workMinutes(work)) })
		this.env.ui.changed()
	}

	/**
	 * "Mark as done" from Review: only once something was copied, pushed or
	 * opened for the day, or when you say so (`anyway`) — which is recorded too.
	 */
	async markDayDone(date: string, anyway = false): Promise<void> {
		const gate = markDoneGate((await this.store.day(date)).handedOff)
		if (!gate.ok) {
			if (!anyway) throw new Error(gate.why)
			await this.store.updateDay(date, { handedOff: { at: this.now(), how: 'anyway' } })
		}
		await this.markDone(date)
		await this.audit(gate.ok ? 'done' : 'done-anyway', { date })
	}

	/**
	 * Marks just the entries that went to Zoho, so a partial push is honest: the
	 * day only counts as done once nothing work-related is left unsynced.
	 */
	async markEntriesSynced(date: string, uids: string[]): Promise<void> {
		if (!uids.length) return
		const pushed = new Set(uids)
		const list = await this.store.entries(date)
		const next = list.map((e) => (pushed.has(e.uid) ? { ...e, synced: true } : e))
		await this.store.setEntries(date, next)
		const left = next.some((e) => e.kind === 'work' && !e.synced)
		await this.store.updateDay(date, { timelogStatus: left ? 'pending' : 'pushed' })
		await this.engine.reconcile()
		this.env.ui.changed()
	}

	/**
	 * The entries a push covers that have no job of their own: what a job-less
	 * row stands for when the caller did not say which entries it was built from.
	 */
	protected async joblessUids(date: string, uids: string[]): Promise<Set<string>> {
		const pick = new Set(uids)
		return new Set((await this.store.entries(date)).filter((e) => pick.has(e.uid) && !e.jobId).map((e) => e.uid))
	}

	async pushDay(date: string, rows: { jobId?: string; minutes: number; description: string; from?: number; to?: number; uids?: string[] }[], uids: string[] = []): Promise<PushResult> {
		const s = await this.store.settings()
		if (!allowed(s.zohoMode, 'timelog') || !(await this.zoho.hasAuth())) {
			throw new Error('Pushing needs Time-logs or Full mode and a Zoho connection. Use Copy + Mark as done instead.')
		}
		if (!s.email) throw new Error('Set your Zoho email in Settings first.')
		// The rows that are ready go; a row without a job waits, with its reason,
		// instead of holding every other row back with it.
		const split = splitReady(rows, uids, await this.joblessUids(date, uids))
		if (!split.ready.length) throw new Error(pushLine(0, split.held))
		const held = split.held.length ? { held: split.held } : {}
		const done: number[] = []
		for (const { row: r, index: i } of split.ready) {
			const log = { email: s.email, date, jobId: r.jobId!, minutes: Math.round(r.minutes), description: r.description, billing: s.billingStatus }
			// The real start and end, when the row is one stretch and its hours were
			// not edited (the times would then say something else than the hours).
			const timed = s.timelogTimes && r.from != null && r.to != null && r.to > r.from && Math.round((r.to - r.from) / 60_000) === Math.round(r.minutes)
			try {
				try {
					await this.zoho.addTimelog(timed ? { ...log, from: istTime(r.from!), to: istTime(r.to!) } : log)
				} catch (first) {
					// Some timesheets take hours only: send the same row as hours.
					// Not for a day off or "more than attendance", which hours would not fix.
					const z = first instanceof ZohoError ? first : new ZohoError(errText(first))
					if (!timed || z.isOffDay || z.isBeyondAttendance) throw first
					await this.zoho.addTimelog(log)
				}
				done.push(i)
			} catch (e) {
				const z = e instanceof ZohoError ? e : new ZohoError(errText(e))
				if (z.isOffDay) {
					await this.store.updateDay(date, { isOff: true, timelogStatus: 'skipped' })
					await this.engine.reconcile()
					return { status: 'skipped', message: 'Zoho says this is a weekend, holiday or leave day, so it was marked off.', done, ...held }
				}
				if (z.isBeyondAttendance) return { status: 'beyond', message: 'Zoho refused: logged time is more than your attendance hours. Trim the hours and push again.', done, ...held }
				await this.store.updateDay(date, { timelogStatus: 'failed' })
				await this.audit('push-failed', { date, detail: `${done.length} of ${split.ready.length} rows went` })
				this.env.ui.changed()
				return { status: 'failed', message: z.toString(), done, ...held }
			}
		}
		if (done.length) {
			await this.store.updateDay(date, { handedOff: { at: this.now(), how: 'push' } })
			await this.audit('push', { date, detail: rowsDetail(done.length, split.ready.reduce((n, r) => n + r.row.minutes, 0)) })
		}
		if (split.held.length) {
			// Only the entries behind the rows that went; the held ones stay pending.
			await this.markEntriesSynced(date, split.syncUids)
			if (!split.syncUids.length) await this.store.updateDay(date, { timelogStatus: 'pending' })
			return { status: 'pushed', done, held: split.held, message: pushLine(done.length, split.held) }
		}
		if (uids.length) await this.markEntriesSynced(date, uids)
		else await this.markDone(date)
		return { status: 'pushed', done }
	}

	// ── the week, not just today ───────────────────────────────────────────

	/**
	 * Monday to the day asked for: what each day holds, what is still not in
	 * Zoho, and which days are under a full one.
	 *
	 * A push answers "did Zoho take it". This answers the question that comes
	 * straight after and that nobody else answers — "is the week actually
	 * filled" — while there is still time to do something about it.
	 */
	async weekSheet(to?: string): Promise<WeekSheet> {
		const end = to ?? istDate(this.now())
		const from = startOfWeek(end)
		const s = await this.store.settings()
		const rows: SheetDay[] = []
		for (let d = from; d <= end; d = addDays(d, 1)) {
			const [day, entries] = await Promise.all([this.store.day(d), this.store.entries(d)])
			const work = entries.filter((e) => e.kind === 'work')
			rows.push({
				date: d,
				loggedMinutes: workMinutes(work),
				targetMinutes: targetMinutes(day, s),
				shortMinutes: 0,
				pendingMinutes: workMinutes(work.filter((e) => !e.synced)),
				off: isDayOff(day, s.workDays),
				status: day.timelogStatus,
			})
		}
		const w = weekFill(rows)
		const rt = await this.store.runtime()
		return {
			from,
			to: end,
			cliPush: rt.bridge?.cliPush,
			days: w.days,
			short: w.short,
			logged: w.logged,
			target: w.target,
			line: fillLine(w),
			remaining: w.days.filter((d) => !d.off && d.status !== 'skipped' && d.pendingMinutes > 0).map((d) => d.date),
		}
	}

	/** The week's unsent work, grouped the same way one day's push groups it. */
	protected async weekPlan(to?: string): Promise<Plan> {
		const sheet = await this.weekSheet(to)
		return { from: sheet.from, to: sheet.to, days: await this.planFor(sheet.remaining), nothing: 'Nothing left to push this week.' }
	}

	/**
	 * The rows for each of these days, cut the way Review cuts a day — from the
	 * entries rather than from a grouped total, so every row carries the work
	 * that actually happened in it.
	 */
	protected async planFor(dates: string[]): Promise<DayPlan[]> {
		const [jobs, s] = await Promise.all([this.store.jobs(), this.store.settings()])
		const days: DayPlan[] = []
		for (const date of dates) {
			const unsynced = (await this.store.entries(date)).filter((e) => e.kind === 'work' && !e.synced)
			const rows = splitRows(unsynced, jobs, s.rowMaxHours * 60)
			if (rows.length) days.push({ date, rows, uids: unsynced.map((e) => e.uid) })
		}
		return days
	}

	/**
	 * A plan of days, sent one by one. The single place a multi-day push goes
	 * through, so the page route has one method to override instead of one per
	 * span.
	 *
	 * A day Zoho refuses stops nothing but itself — one bad day must not strand
	 * the ones behind it.
	 */
	protected async pushPlan(plan: Plan): Promise<WeekPush> {
		const head = { from: plan.from, to: plan.to }
		if (!plan.days.length) return { ...head, status: 'nothing', message: plan.nothing, days: [] }
		const days: WeekPush['days'] = []
		for (const d of plan.days) {
			// A day whose every row waits on a job is reported and passed over; it is
			// that day's problem, not the week's.
			const ready = splitReady(d.rows, d.uids)
			if (!ready.ready.length) {
				days.push({ date: d.date, status: 'failed', message: pushLine(0, ready.held) })
				continue
			}
			const r = await this.pushDay(d.date, d.rows, d.uids)
			days.push({ date: d.date, status: r.status, message: r.message })
			// `failed` is Zoho refusing the connection, not the day: pushing the
			// rest would fail the same way and bury the reason.
			if (r.status === 'failed') break
		}
		const ok = days.every((d) => d.status === 'pushed' || d.status === 'skipped')
		return { ...head, status: ok ? 'pushed' : 'failed', message: ok ? days.find((d) => d.status === 'pushed' && d.message)?.message : days.find((d) => d.message)?.message, days }
	}

	/** Every day of the week being reviewed that is still waiting, in one go. */
	async pushWeek(to?: string): Promise<WeekPush> {
		return this.pushPlan(await this.weekPlan(to))
	}

	/**
	 * Everything still waiting, however many weeks back it goes — the whole
	 * point when a month was logged and none of it was sent.
	 *
	 * Bounded at `weeks` on purpose: "everything, ever" would walk the entire
	 * store and, worse, could quietly send months of forgotten rows on one
	 * click.
	 */
	async pushPending(weeks = 6): Promise<WeekPush> {
		return this.pushPlan(await this.pendingPlan(weeks))
	}

	/**
	 * The days, oldest first, that still hold work Zoho has not taken.
	 *
	 * Walks the dates rather than `dayIndex`: that index is only written by
	 * `updateDay`, so a day whose rows arrived from the CLI importer can be
	 * absent from it — which is exactly the case this has to find. Local reads,
	 * and only on the push, never on a render.
	 */
	async waitingDays(weeks = 6): Promise<string[]> {
		const today = istDate(this.now())
		const out: string[] = []
		for (let i = weeks * 7 - 1; i >= 0; i--) {
			const d = addDays(today, -i)
			const day = await this.store.day(d)
			if (day.timelogStatus === 'skipped') continue
			const entries = await this.store.entries(d)
			if (entries.some((e) => e.kind === 'work' && e.minutes > 0 && !e.synced)) out.push(d)
		}
		return out
	}

	protected async pendingPlan(weeks = 6): Promise<Plan> {
		const dates = await this.waitingDays(weeks)
		const days = await this.planFor(dates)
		return { from: dates[0] ?? istDate(this.now()), to: dates[dates.length - 1] ?? istDate(this.now()), days, nothing: 'Nothing is waiting — everything logged is in Zoho.' }
	}

	/** Zoho's report when it answers, WorkPulse's own record when it does not. */
	async scanNow(): Promise<number> {
		return this.engine.scanBest()
	}

	/**
	 * The sentence a regularisation form asks for, built from what you actually
	 * logged that day — the thing you would otherwise try to remember a week later.
	 */
	async issueReason(date: string): Promise<string> {
		const [day, entries, jobs] = await Promise.all([this.store.day(date), this.store.entries(date), this.store.jobs()])
		const work = entries.filter((e) => e.kind === 'work')
		const span = day.checkedInAt != null ? `Worked ${istTime(day.checkedInAt)}–${day.checkedOutAt != null ? istTime(day.checkedOutAt) : istTime(work.at(-1)?.slotEnd ?? day.checkedInAt)}` : 'Worked'
		const minutes = workMinutes(work)
		const what = groupEntries(work, jobs)
			.map((r) => r.description)
			.join('; ')
		const why = day.checkedOutAt == null && day.checkedInAt != null ? ' Forgot to check out.' : ''
		return `${span} (${Math.floor(minutes / 60)}h ${minutes % 60}m logged).${why}${what ? ` ${what}` : ''}`.trim()
	}

	/** "I have fixed this in Zoho": it waits for Zoho's next report to agree. */
	async resolveIssue(date: string): Promise<void> {
		const list = await this.store.issues()
		await this.store.saveIssues(list.map((i) => (i.date === date && i.resolvedAt == null ? { ...i, markedAt: this.now(), reopenedAt: undefined } : i)))
		this.env.ui.changed()
	}

	/** Pressed by mistake: back on the list. */
	async unmarkIssue(date: string): Promise<void> {
		const list = await this.store.issues()
		await this.store.saveIssues(list.map((i) => (i.date === date ? { ...i, markedAt: undefined } : i)))
		this.env.ui.changed()
	}

	/** Every day still in play, and the ones confirmed lately, with where each has got to. */
	async issueList(): Promise<{ date: string; kind: IssueKind; detail: string; state: IssueState; impact: string; due: ReturnType<typeof deadline> }[]> {
		const now = this.now()
		const today = istDate(now)
		return (await this.store.issues())
			.filter((i) => i.resolvedAt == null || now - i.resolvedAt < 14 * 24 * 60 * MIN)
			.sort((a, b) => a.date.localeCompare(b.date))
			.map((i) => ({ date: i.date, kind: i.kind, detail: i.detail, state: issueState(i), impact: IMPACT[i.kind], due: deadline(i.date, today) }))
	}
}
