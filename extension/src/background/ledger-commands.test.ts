import { beforeEach, describe, expect, it } from 'vitest'

import { issueState } from '@/core/issues'
import { parseIst } from '@/core/time'
import { memoryKV, Store } from '@/lib/store'
import type { ZohoClient } from '@/lib/zoho'

import { Commands } from './bridge-commands'
import { Engine, type Ui } from './engine'

// 2026-10-12 is a Monday.
const D = '2026-10-12'
let store: Store
let engine: Engine
let cmd: Commands
let clock = 0
let toasts: { id: string; body: string }[] = []
let report: { date: string; status: string; firstIn: string; lastOut: string; totalHours: string }[] = []
let auth = false
const at = (s: string) => (clock = parseIst(s))
const texts = async (date = D) => (await store.entries(date)).map((e) => e.text)

beforeEach(async () => {
	at(`${D}T09:00:00`)
	toasts = []
	report = []
	auth = false
	store = new Store(memoryKV())
	const ui = {
		changed() {}, currentPage: async () => null, show: async () => undefined, hide: async () => undefined, badge() {}, alarm() {}, openDashboard: async () => undefined,
		notify: (id: string, _t: string, body: string) => void toasts.push({ id, body }),
	} as unknown as Ui
	const zoho = { hasAuth: async () => auth, userReport: async () => report, signOut: async () => undefined } as unknown as ZohoClient
	engine = new Engine({ store, zoho, now: () => clock, idleSecs: async () => 0, ui })
	cmd = new Commands(engine, zoho)
	await store.updateDay(D, { checkedInAt: clock })
})

describe('undo brings back what was deleted', () => {
	it('should put several entries back with one press', async () => {
		at(`${D}T13:00:00`)
		await cmd.addManualEntry({ date: D, from: '09:00', to: '10:00', text: 'Retry fix one' })
		await cmd.addManualEntry({ date: D, from: '10:00', to: '11:00', text: 'Retry fix two' })
		const before = await store.entries(D)
		await cmd.deleteEntries(D, before.map((e) => e.uid))
		expect(await texts()).toEqual([])
		expect((await cmd.undoable())?.label).toBe('Undo deleting 2 entries')
		await cmd.undo()
		expect(await store.entries(D)).toEqual(before)
	})

	it('should take back a save, and the "logged" state the save had reopened', async () => {
		await store.updateDay(D, { timelogStatus: 'pushed' })
		await cmd.addManualEntry({ date: D, from: '09:00', to: '10:00', text: 'Wrong day entirely' })
		expect((await store.day(D)).timelogStatus).toBe('pending')
		await cmd.undo()
		expect(await texts()).toEqual([])
		expect((await store.day(D)).timelogStatus).toBe('pushed')
	})

	it('should not take out a row that has reached Zoho since', async () => {
		await cmd.addManualEntry({ date: D, from: '09:00', to: '10:00', text: 'Sent before undo' })
		await cmd.markEntriesSynced(D, [(await store.entries(D))[0].uid])
		await cmd.undo()
		expect(await texts()).toEqual(['Sent before undo'])
	})

	it('should refuse to delete a row already in Zoho', async () => {
		await cmd.addManualEntry({ date: D, from: '09:00', to: '10:00', text: 'In Zoho now' })
		await cmd.markDone(D)
		await expect(cmd.deleteEntry(D, (await store.entries(D))[0].uid)).rejects.toThrow('already in Zoho')
	})

	it('should let a Claude Code row back in: it is no longer dismissed, and its meeting is logged again', async () => {
		await store.saveMeetings([{ id: 'm1', name: 'Standup', time: '10:00', days: [1], enabled: true, minutes: 15, loggedOn: D } as never])
		await store.addEntry({ date: D, slotStart: clock, slotEnd: clock + 900_000, text: 'Standup', minutes: 15, kind: 'work', bridgeWorklogId: 'w1', meetingId: 'm1' })
		await cmd.deleteEntry(D, (await store.entries(D))[0].uid)
		expect((await store.runtime()).bridge?.dismissedWorklogs).toEqual(['w1'])
		expect((await store.meetings())[0].loggedOn).toBeUndefined()
		await cmd.undo()
		expect((await store.runtime()).bridge?.dismissedWorklogs).toEqual([])
		expect((await store.meetings())[0].loggedOn).toBe(D)
	})

	it('should restore a task with its running timer, a block and a meeting', async () => {
		const t = await cmd.createTask({ title: 'Write the runbook' })
		await cmd.startTimer(t.uid)
		await cmd.deleteTask(t.uid)
		expect(await store.timer()).toBeNull()
		await cmd.undo()
		expect((await store.tasks()).map((x) => x.uid)).toEqual([t.uid])
		expect((await store.timer())?.taskUid).toBe(t.uid)

		await cmd.saveBlock({ time: '10:00', minutes: 50, days: [1], intent: 'deep work' })
		const [b] = (await store.settings()).blocks
		await cmd.deleteBlock(b.id)
		await cmd.undo()
		expect((await store.settings()).blocks).toEqual([b])

		await store.saveMeetings([{ id: 'm1', name: 'Standup', time: '10:00', days: [1], enabled: true, minutes: 15 } as never])
		await cmd.deleteMeeting('m1')
		expect(await store.meetings()).toEqual([])
		await cmd.undo()
		expect((await store.meetings()).map((m) => m.id)).toEqual(['m1'])
	})
})

describe('a day to regularise', () => {
	const flagged = { date: D, status: '', firstIn: '12-Oct-2026 09:00 AM', lastOut: '', totalHours: '00:00' }
	beforeEach(() => {
		at('2026-10-13T09:30:00')
		auth = true
		report = [flagged]
	})

	it('should wait for Zoho after you mark it, then reopen when Zoho still shows it', async () => {
		await cmd.scanNow()
		expect((await cmd.issueList())[0]).toMatchObject({ date: D, state: 'open', due: { left: 18 } })
		await cmd.resolveIssue(D)
		expect((await cmd.issueList())[0].state).toBe('waiting')
		expect((await cmd.state()).issues).toEqual([])
		await cmd.scanNow()
		expect((await cmd.issueList())[0].state).toBe('reopened')
		expect((await cmd.state()).issues).toHaveLength(1)
	})

	it('should be confirmed when the next report is clean', async () => {
		await cmd.scanNow()
		await cmd.resolveIssue(D)
		report = [{ ...flagged, lastOut: '12-Oct-2026 06:30 PM', totalHours: '09:30' }]
		await cmd.scanNow()
		expect((await cmd.issueList())[0].state).toBe('confirmed')
	})

	it('should go back on the list when marked by mistake', async () => {
		await cmd.scanNow()
		await cmd.resolveIssue(D)
		await cmd.unmarkIssue(D)
		expect(issueState((await store.issues())[0])).toBe('open')
	})
})

describe('why a task is blocked', () => {
	it('should keep when and why, say it in the standup, and drop both when it moves', async () => {
		const t = await cmd.createTask({ title: 'Ship the ACL', key: 'PAY-9' })
		await cmd.updateTask(t.uid, { blocked: true, blockedReason: '  review   from Asha ' })
		const since = clock
		at(`${D}T15:00:00`)
		await cmd.updateTask(t.uid, { blocked: true, blockedReason: 'review from the platform team' })
		expect((await store.tasks())[0]).toMatchObject({ blockedAt: since, blockedReason: 'review from the platform team' })
		expect((await cmd.standup(D)).data.blocked).toEqual(['PAY-9 — Ship the ACL (review from the platform team)'])
		await cmd.updateTask(t.uid, { blocked: false })
		expect((await store.tasks())[0].blockedReason).toBeUndefined()
		expect((await store.tasks())[0].blockedAt).toBeUndefined()
	})
})

describe('what left WorkPulse', () => {
	it('should write a line for a copy, a done and a disconnect, and never the words', async () => {
		at(`${D}T12:00:00`)
		await cmd.addManualEntry({ date: D, from: '09:00', to: '11:00', text: 'Secret project falcon' })
		await cmd.noteHandoff(D, 'copy-all')
		await cmd.markDayDone(D)
		await cmd.signOut()
		expect((await cmd.auditTrail({ date: D })).map((l) => [l.what, l.detail])).toEqual([['done', undefined], ['copy', '2h']])
		expect((await cmd.auditTrail({ team: true })).map((l) => l.what)).toEqual(['disconnect'])
		expect(JSON.stringify(await store.auditLog())).not.toContain('falcon')
	})

	it('should say when a day was marked done with nothing sent', async () => {
		await cmd.markDayDone(D, true)
		expect((await cmd.auditTrail({ date: D }))[0].what).toBe('done-anyway')
	})

	it('should record a change in what the team sees, only when there is a team', async () => {
		await cmd.saveSettings({ shareHours: true })
		expect(await store.auditLog()).toEqual([])
		await cmd.saveSettings({ teamRepo: 'acme/pulse' })
		await cmd.saveSettings({ shareHours: false, shareWhat: true })
		await cmd.saveSettings({ minHours: 7 })
		expect((await store.auditLog()).map((l) => l.detail)).toEqual(['now what I worked on'])
	})
})

describe('quiet hours and one limit', () => {
	const nudge = (id: string) => (engine as unknown as { note(id: string, t: string, m: string, s: boolean): Promise<void> }).note(id, 'x', 'y', false)
	it('should hold nudges in quiet hours, and let through what was asked for', async () => {
		await cmd.saveSettings({ quietFrom: '21:00', quietTo: '08:00' })
		at(`${D}T22:00:00`)
		await nudge('learn')
		await nudge('prompt')
		await nudge('taskdue')
		expect(toasts.map((t) => t.id)).toEqual(['taskdue'])
		await expect(cmd.saveSettings({ quietTo: '' })).rejects.toThrow('both a start and an end')
	})

	it('should stop the extras at the limit and start again the next day', async () => {
		await cmd.saveSettings({ nudgeCap: 2 })
		for (let i = 0; i < 4; i++) await nudge('learn')
		expect(toasts).toHaveLength(2)
		at('2026-10-13T10:00:00')
		await nudge('learn')
		expect(toasts).toHaveLength(3)
	})

	it('should put the numbers in the weekly note', async () => {
		at('2026-10-16T09:00:00')
		await store.updateDay('2026-10-16', { checkedInAt: clock })
		at('2026-10-16T18:20:00')
		await cmd.addManualEntry({ date: '2026-10-16', from: '09:00', to: '16:30', text: 'A long Friday' })
		toasts = []
		await engine.askWeekReview(clock)
		expect(toasts[0]?.body).toContain('7h 30m of 40h logged, 7h 30m not in Zoho, 4 days short.')
	})
})

describe('time on a ticket', () => {
	it('should log into the latest free time and show it with Claude Code and the links', async () => {
		at(`${D}T09:05:00`)
		const w = await cmd.saveWorkspace({ name: 'PAY-7 refunds', tabs: [{ title: 'PR', url: 'https://github.com/a/b/pull/1' }] })
		at(`${D}T11:00:00`)
		await cmd.addManualEntry({ date: D, from: '10:30', to: '11:00', text: 'Something else' })
		await store.addEntry({ date: D, slotStart: parseIst(`${D}T09:00:00`), slotEnd: parseIst(`${D}T09:20:00`), text: 'Claude Code work', minutes: 20, kind: 'work', ticket: 'PAY-7', bridgeWorklogId: 'w1' })
		await cmd.logOnTicket(w.id, 45, 'refund edge cases')
		const mine = (await store.entries(D)).find((e) => e.text === 'PAY-7 refund edge cases')!
		expect([mine.slotStart, mine.slotEnd]).toEqual([parseIst(`${D}T09:45:00`), parseIst(`${D}T10:30:00`)])

		const work = (await cmd.ticketWork(w.id))!
		expect(work.hours).toMatchObject({ total: 65, claude: 20, yours: 45 })
		expect(work.moments.map((m) => m.kind)).toEqual(['time', 'link', 'claude'])
		await expect(cmd.logOnTicket(w.id, 60, 'too much for today')).rejects.toThrow('Only 25m')
	})
})

describe('hours from another tracker', () => {
	const row = (date: string, a: string, b: string, text: string) => ({ date, from: parseIst(`${date}T${a}:00`), to: parseIst(`${date}T${b}:00`), text, project: '' })
	beforeEach(() => void at(`${D}T18:00:00`))

	it('should add only time that is not there yet, and nothing the second time', async () => {
		await cmd.addManualEntry({ date: D, from: '10:00', to: '11:00', text: 'Already here' })
		const rows = [row(D, '09:30', '11:30', 'PAY-1 retries'), row('2026-10-09', '10:00', '12:00', 'Friday work'), row(D, '17:30', '19:00', 'Not over yet')]
		expect(await cmd.importTimesheet(rows, false)).toEqual({ added: 3, minutes: 180, days: 2, overlapped: 1, sent: 0, future: 1 })
		expect((await cmd.importTimesheet(rows, false)).added).toBe(0)
		expect((await store.entries(D)).map((e) => e.minutes)).toEqual([30, 60, 30])
	})

	it('should come out again with one Undo', async () => {
		await cmd.importTimesheet([row('2026-10-08', '10:00', '12:00', 'a'), row('2026-10-09', '10:00', '12:00', 'b')], true)
		expect((await store.day('2026-10-09')).timelogStatus).toBe('pushed')
		await cmd.undo()
		expect(await store.allEntries()).toEqual([])
		expect((await store.day('2026-10-09')).timelogStatus).toBe('pending')
	})

	it('should leave a day already in Zoho alone, and keep history out of the push queue', async () => {
		await store.updateDay('2026-10-09', { timelogStatus: 'pushed' })
		expect(await cmd.importTimesheet([row('2026-10-09', '10:00', '12:00', 'b')], false)).toMatchObject({ added: 0, sent: 1 })
		await cmd.importTimesheet([row('2026-10-08', '10:00', '12:00', 'a')], true)
		expect((await store.entries('2026-10-08'))[0].synced).toBe(true)
	})
})

describe('the bug report', () => {
	it('should carry choices and counts, and none of your words', async () => {
		await cmd.addManualEntry({ date: D, from: '08:00', to: '09:00', text: 'Secret project falcon' })
		await store.updateRuntime((r) => void (r.lastError = 'asha@acme.com was refused on PAY-12'))
		const text = await cmd.diagnostics('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/143.0.0.0', '1.7.1', true)
		expect(text).toContain('WorkPulse 1.7.1 (Web Store)')
		expect(text).toContain('[email] was refused on [ticket]')
		for (const s of ['falcon', 'asha', 'PAY-12']) expect(text).not.toContain(s)
	})
})

describe('the backup file you save', () => {
	it('should hold your work and none of your keys, and ignore keys in an older file', async () => {
		await cmd.addManualEntry({ date: D, from: '08:00', to: '09:00', text: 'Kept in the file' })
		await store.saveSyncToken('github-token-value')
		await store.saveLlmKey('ai-key-value')
		await store.setAuth({ kind: 'self', refreshToken: 'zoho-refresh-value' } as never)
		const file = JSON.stringify(await cmd.exportData())
		expect(file).toContain('Kept in the file')
		for (const secret of ['github-token-value', 'ai-key-value', 'zoho-refresh-value']) expect(file).not.toContain(secret)

		await cmd.importData(JSON.stringify({ data: { syncToken: 'someone-elses', tasks: [] } }))
		expect(await store.syncToken()).toBe('github-token-value')
	})
})
