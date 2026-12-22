import { beforeEach, describe, expect, it } from 'vitest'

import { parseIst } from '@/core/time'
import { memoryKV, PROMPT_DRAFT_TTL, Store } from '@/lib/store'
import type { ZohoClient } from '@/lib/zoho'

import { Commands } from './bridge-commands'
import { Engine, type Ui } from './engine'

// The hourly card lives on three surfaces — the overlay on the page, the
// fallback window, the popup — and any of them can close mid-sentence. Each is
// a fresh mount that asks the worker for its context, which is what these
// tests do: one call stands for one surface opening.

let store: Store
let cmd: Commands
let clock = parseIst('2026-12-22T11:05:00')

beforeEach(async () => {
	clock = parseIst('2026-12-22T11:05:00')
	store = new Store(memoryKV())
	const ui = { changed() {}, currentPage: async () => null, show: async () => undefined, hide: async () => undefined, badge() {}, notify() {}, alarm() {} } as unknown as Ui
	const zoho = { hasAuth: async () => false } as unknown as ZohoClient
	cmd = new Commands(new Engine({ store, zoho, now: () => clock, idleSecs: async () => 0, ui }), zoho)
	await store.updateDay('2026-12-22', { checkedInAt: parseIst('2026-12-22T10:00:00') })
})

describe('the hourly card keeps what you typed', () => {
	it('should give another surface the same slot back as it was left', async () => {
		const overlay = await cmd.promptContext()
		expect(overlay.draft).toBeUndefined()
		await cmd.savePromptDraft({ slotStart: overlay.slotStart, text: 'Webhook retry fix, half', jobId: 'J1', taskUid: 'T1', minutes: 45 })

		clock += 60_000 // the overlay closed; the popup opens a minute later
		const popup = await cmd.promptContext(true)
		expect(popup.slotStart).toBe(overlay.slotStart)
		expect(popup.draft).toMatchObject({ text: 'Webhook retry fix, half', jobId: 'J1', taskUid: 'T1', minutes: 45 })
		expect(await cmd.promptDraft(overlay.slotStart)).toMatchObject({ text: 'Webhook retry fix, half' })
	})

	it('should keep the draft through a snooze, and forget it once the slot is saved', async () => {
		const ctx = await cmd.promptContext()
		await cmd.savePromptDraft({ slotStart: ctx.slotStart, text: 'Reviewing the Garud PR' })
		await cmd.snooze()
		expect((await cmd.promptContext()).draft?.text).toBe('Reviewing the Garud PR')

		await cmd.saveEntry({ slotStart: ctx.slotStart, slotEnd: ctx.slotEnd, text: 'Reviewing the Garud PR', minutes: 60 })
		expect(await cmd.promptDraft(ctx.slotStart)).toBeNull()
		expect(await store.promptDrafts()).toEqual({})
	})

	it('should forget it when the slot is answered as a break', async () => {
		const ctx = await cmd.promptContext()
		await cmd.savePromptDraft({ slotStart: ctx.slotStart, text: 'was about to write' })
		await cmd.takeBreak(ctx.slotStart, ctx.slotEnd)
		expect(await cmd.promptDraft(ctx.slotStart)).toBeNull()
	})

	it('should not offer one slot’s draft to a different slot', async () => {
		const first = await cmd.promptContext()
		await cmd.savePromptDraft({ slotStart: first.slotStart, text: 'Leap360 refactor notes' })
		// The hour is logged some other way; the next card is a new slot.
		await cmd.addManualEntry({ date: '2026-12-22', from: '10:00', to: '11:05', text: 'Logged from Review instead' })
		clock = parseIst('2026-12-22T12:10:00')
		const next = await cmd.promptContext()
		expect(next.slotStart).not.toBe(first.slotStart)
		expect(next.draft).toBeUndefined()
	})

	it('should clear a draft that was emptied, and drop old slots as new ones are saved', async () => {
		const ctx = await cmd.promptContext()
		await cmd.savePromptDraft({ slotStart: ctx.slotStart, text: 'something' })
		await cmd.savePromptDraft({ slotStart: ctx.slotStart, text: '   ' })
		expect(await cmd.promptDraft(ctx.slotStart)).toBeNull()

		await cmd.savePromptDraft({ slotStart: 1, text: 'an old slot' })
		clock += PROMPT_DRAFT_TTL + 1
		await cmd.savePromptDraft({ slotStart: ctx.slotStart, text: 'today' })
		expect(Object.keys(await store.promptDrafts())).toEqual([String(ctx.slotStart)])
	})
})
