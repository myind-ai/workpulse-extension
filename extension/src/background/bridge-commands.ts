// The bridge, from the extension's side: read what the CLI (or any other
// device) wrote under bridge/ in the backup repository, and write this
// browser's own entries and requests there.
//
// It uses the backup's repository and token as they are — no new permission,
// no new setting. Reading is a conditional request for the whole tree, so a
// repository nobody touched costs a 304 that GitHub does not count; only entry
// files whose sha moved are fetched. Writing is one commit to a file only this
// browser writes, so nothing anybody else wrote can be overwritten.

import { ackFiles, uncoveredPieces, appendLine, brainOf, cleanSaveUrl, changedFiles, devicesOf, duplicateOf, EDITABLE, entriesPath, inboxPath, LIBRARY_FILES, newEntry, parsePushRequest, secretsIn, shortId, sourceKey, sourceOf, summarise, type BridgeEntry, type Device, type EditableField, type InboxMessage, type PushRequest, type SavedUrl, type SentAsk, type Summary } from '@/core/bridge'
import { applyMeta, libraryFromTree, type LibraryItem } from '@/core/library'
import { brainRecord, openWork, type OpenWork } from '@/core/brain-index'
import { relatedTo } from '@/core/brain-query'
import { dueForCheck, readRelease, RELEASES_API, UPDATE_CMD, type Release, type UpdateState } from '@/core/update'
import { enabled } from '@/core/features'
import { jobForTicket, ticketOf } from '@/core/job-match'
import { parseRepo } from '@/core/sync'
import { istDate } from '@/core/time'
import { GitHub } from '@/lib/github'

import { PageCommands } from './page-commands'

export interface BridgeView {
	on: boolean
	/** Set up enough to read: a repository and a token. */
	ready: boolean
	repo: string
	/** The branch backups and the bridge use; empty means the repository's default. */
	branch: string
	hasToken: boolean
	device: string
	/** Everyone who has written to the bridge: Claude Code machines and browsers. */
	devices: Device[]
	polledAt?: number
	error?: string
	entries: BridgeEntry[]
	summary: Summary
	/** Saved here, waiting for a repository or the network. */
	queued: number
	/** Pages sent with Save to Brain, newest first, and where the CLI is with each. */
	saved: SavedUrl[]
	/** Requests sent to Claude Code from here, newest first, and whether one was picked up. */
	asks: SentAsk[]
	/** Where to pick up: the newest next action per ticket, last 30 days. */
	open: OpenWork[]
	/** Archived entries: out of every list, search and brief, kept for Restore. */
	archived: BridgeEntry[]
}



const isSave = (m: InboxMessage) => m.type === 'save-url'
/** An ack file's fields, or null for one that is not an object: re-reading it would give the same answer. */
const parseAck = (text: string): { state?: string; why?: unknown; by?: unknown } | null => {
	try {
		const a = JSON.parse(text) as unknown
		return a && typeof a === 'object' ? a : null
	} catch {
		return null
	}
}
const KEY = /\b([A-Z][A-Z0-9]{1,9})-(\d{1,6})\b/

/** What the Save context sheet sends. */
export interface ContextInput {
	title: string
	subtitle?: string
	kind?: BridgeEntry['kind']
	next?: string
	ticket?: string
	page?: { title: string; url: string }
}

export class BridgeCommands extends PageCommands {
	/** Import Claude's explicit work intervals exactly once.  This bridge is
	 * local-only: imported rows still go through Review before a manual Zoho
	 * push. */
	private async importWorklogs(files: Record<string, string>, now: number): Promise<number> {
		const rt = await this.store.runtime()
		const seen = new Set(rt.bridge?.importedWorklogs ?? [])
		const dismissed = new Set(rt.bridge?.dismissedWorklogs ?? [])
		const [jobs, settings] = await Promise.all([this.store.jobs(), this.store.settings()])
		let added = 0
		for (const [path, body] of Object.entries(files)) {
			if (!/^bridge\/worklogs\/\d{4}-\d{2}\/.+\.jsonl$/.test(path)) continue
			for (const line of body.split('\n')) {
				try {
					const w = JSON.parse(line) as { schema?: string; id?: string; from?: number; to?: number; text?: string; jobId?: string; ticket?: string }
					if (w.schema !== 'workpulse.worklog/1' || !w.id || !Number.isFinite(w.from) || !Number.isFinite(w.to) || w.to! <= w.from! || w.to! > now || typeof w.text !== 'string' || !w.text.trim()) continue
					const minutes = Math.round((w.to! - w.from!) / 60_000)
					if (minutes < 1 || minutes > 12 * 60) continue
					// Deleted here on purpose: it stays deleted.
					if (dismissed.has(w.id)) continue
					// `seen` protects normal polling. The local row is the authority:
					// after a restore it may be absent while its bridge record is
					// still valid, and Sync must bring it back.
					const local = await this.store.entries(istDate(w.from!))
					if (local.some((e) => e.bridgeWorklogId === w.id)) {
						seen.add(w.id)
						continue
					}
					// Claude knows the ticket, never Zoho's id for the task. Resolve it
					// here or the row arrives with no task, which the API push refuses
					// and the page push used to send under the template's task.
					const ticket = ticketOf(w)
					const jobId = w.jobId || jobForTicket(jobs, ticket, settings.defaultJobId)
					// Only the time not already on the day: parallel sessions, sub-agents
					// and an hour you logged yourself must not be counted twice.
					const covered = local.filter((e) => Number.isFinite(e.slotStart) && Number.isFinite(e.slotEnd)).map((e) => ({ from: e.slotStart!, to: e.slotEnd! }))
					const pieces = uncoveredPieces(w.from!, w.to!, covered).filter((p) => p.to - p.from >= 60_000)
					for (const p of pieces) {
						await this.store.addEntry({ date: istDate(p.from), slotStart: p.from, slotEnd: p.to, text: w.text.trim().slice(0, 500), jobId: jobId || undefined, minutes: Math.round((p.to - p.from) / 60_000), kind: 'work', auto: true, bridgeWorklogId: w.id, ...(ticket ? { ticket } : {}) })
					}
					seen.add(w.id)
					if (pieces.length) added++
				} catch {
					// One incomplete line must not block the rest of the worklog file.
				}
			}
		}
		if (added || seen.size !== (rt.bridge?.importedWorklogs ?? []).length) await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, importedWorklogs: [...seen].slice(-2000) }))
		return added
	}

	/**
	 * A push the CLI asked for. The browser is the only side that can write to
	 * Zoho — it holds the signed-in tab — so `wp-brain push-week` leaves a line
	 * and this acts on it, once, while it is still fresh.
	 *
	 * The rows are built here from the local entries, never taken from the
	 * request, and the outcome is kept for Review to show: the CLI is a one-way
	 * street and otherwise a refusal would be invisible.
	 */
	private async runPushRequests(files: Record<string, string>, now: number): Promise<boolean> {
		const rt = await this.store.runtime()
		const done = new Set(rt.bridge?.pushedRequests ?? [])
		const todo: PushRequest[] = []
		for (const [path, body] of Object.entries(files)) {
			if (!/^bridge\/worklogs\/\d{4}-\d{2}\/.+\.jsonl$/.test(path)) continue
			for (const line of body.split('\n')) {
				const r = parsePushRequest(line, now)
				if (r && !done.has(r.id)) todo.push(r)
			}
		}
		if (!todo.length) return false
		// Asking three times in a row is one intention, not three pushes.
		const newest = todo.reduce((a, b) => (b.at > a.at ? b : a))
		let outcome: { status: string; message?: string }
		try {
			const p = newest.all ? await this.pushPending() : await this.pushWeek(newest.to)
			outcome = { status: p.status, message: p.message }
		} catch (e) {
			// No Zoho tab, or no captured save: a reason to report, not to crash a sync.
			outcome = { status: 'failed', message: (e as Error).message }
		}
		for (const r of todo) done.add(r.id)
		await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, pushedRequests: [...done].slice(-200), cliPush: { at: now, to: newest.to, ...outcome } }))
		return true
	}
	private async bridgeGithub(): Promise<GitHub | null> {
		const [s, token] = await Promise.all([this.store.settings(), this.store.syncToken()])
		const where = parseRepo(s.syncRepo)
		if (!where || !token) return null
		return new GitHub(token, { ...where, branch: s.syncBranch.trim() || undefined })
	}

	/** This browser's name as a writer: made once, kept. */
	private async device(): Promise<string> {
		const rt = await this.store.runtime()
		if (rt.bridge?.device) return rt.bridge.device
		const device = `ext-${Math.random().toString(36).slice(2, 8)}`
		await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, device }))
		return device
	}

	/** Everything the Brain page shows, from what is already here — no network. */
	async bridge(): Promise<BridgeView> {
		const [s, token, rt, device] = await Promise.all([this.store.settings(), this.store.syncToken(), this.store.runtime(), this.device()])
		const queue = rt.bridge?.queue ?? []
		const entries = brainOf(rt)
		return {
			on: enabled('BRIDGE_SYNC'),
			ready: !!parseRepo(s.syncRepo) && !!token,
			repo: s.syncRepo,
			branch: s.syncBranch.trim(),
			hasToken: !!token,
			device,
			devices: devicesOf(entries),
			polledAt: rt.bridge?.polledAt,
			error: rt.bridge?.error,
			entries,
			summary: summarise(entries),
			queued: queue.length,
			saved: rt.bridge?.saved ?? [],
			asks: rt.bridge?.asks ?? [],
			open: openWork(entries, this.now() - 30 * 86_400_000),
			archived: brainOf(rt, true).filter((e) => e.archived),
		}
	}

	/**
	 * Read what moved under bridge/. `force` skips the ETag, for Sync now: the
	 * person pressing it wants to see the network asked, not a cached answer.
	 */
	async pollBridge(force = false): Promise<{ changed: number; at: number }> {
		const now = this.now()
		if (!enabled('BRIDGE_SYNC')) return { changed: 0, at: now }
		const gh = await this.bridgeGithub()
		if (!gh) return { changed: 0, at: now }
		// A read that works and a write that does not is the ordinary shape of a
		// token scoped Contents: Read. Swallowing this and then clearing `error`
		// below told people their entries had gone to the repository when they
		// were still sitting in this browser — the one lie the bridge must not
		// tell. The reason is carried past the read and shown.
		const flushError = await this.flushQueue(gh).then(
			() => undefined,
			(e: unknown) => `Saved here, but not sent: ${(e as Error).message}`,
		)
		const rt = await this.store.runtime()
		try {
			// A library that was never read (an upgrade from before it existed) needs the
			// whole tree once, whatever ETag is stored, or a 304 would leave it empty.
			const tree = await gh.treeIfChanged(force || rt.bridge?.library === undefined ? undefined : rt.bridge?.etag)
			if (!tree) {
				await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, polledAt: now, error: flushError }))
				return { changed: 0, at: now }
			}
			const changes = changedFiles(rt.bridge?.shas ?? {}, tree.files)
			const { fetch } = changes
			// A tree GitHub cut short lacks files that are still there: keep what is known.
			const shas = tree.truncated ? { ...(rt.bridge?.shas ?? {}), ...changes.shas } : changes.shas
			const files = { ...(rt.bridge?.files ?? {}) }
			const unread: string[] = []
			for (const path of fetch) {
				const got = await gh.read(path)
				if (got) files[path] = got.text
				else unread.push(path)
			}
			if (!tree.truncated) for (const path of Object.keys(files)) if (!(path in shas)) delete files[path]
			// Listed but not read: what is known stays, and its sha is not recorded, so a later poll reads it.
			for (const path of unread) delete shas[path]
			const acked = await this.readAcks(gh, rt.bridge?.saved ?? [], rt.bridge?.ackShas ?? {}, tree.files, rt.bridge?.asks ?? [])
			let library = libraryFromTree(tree.files, rt.bridge?.library)
			if (tree.truncated) {
				const seen = new Set(library.map((i) => i.path))
				library = [...library, ...(rt.bridge?.library ?? []).filter((i) => !seen.has(i.path))].sort((a, b) => a.path.localeCompare(b.path))
			}
			const libraryChanged = JSON.stringify(library) !== JSON.stringify(rt.bridge?.library)
			await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, etag: acked.failed || unread.length ? undefined : tree.etag, shas, files, library, truncated: tree.truncated, polledAt: now, error: flushError, saved: (r.bridge?.saved ?? []).map((x) => acked.saved.find((y) => y.id === x.id) ?? x), asks: (r.bridge?.asks ?? []).map((x) => acked.asks.find((y) => y.id === x.id) ?? x), ackShas: acked.ackShas }))
			const imported = await this.importWorklogs(files, now)
			// After the import, so a request pushes the rows it was asking about.
			const requested = await this.runPushRequests(files, now)
			if (fetch.length || imported || libraryChanged || acked.moved || requested) this.env.ui.changed()
			return { changed: fetch.length + imported, at: now }
		} catch (e) {
			const error = (e as Error).message
			await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, polledAt: now, error }))
			throw e
		}
	}

	/**
	 * Where the CLI is with each page sent from here. Acks change state under the
	 * same path (claimed, then done or failed), so a file is read once per blob
	 * sha, from the tree's own paths and shas. Only acks for rows this browser
	 * holds are read. A network failure or a missing blob is tried again next
	 * poll; a file that is not valid is recorded and left, so it costs one read.
	 */
	private async readAcks(gh: GitHub, saved: SavedUrl[], seen: Record<string, string>, tree: { path: string; sha: string }[], sentAsks: SentAsk[] = []): Promise<{ saved: SavedUrl[]; asks: SentAsk[]; ackShas: Record<string, string>; moved: boolean; failed: boolean }> {
		const rows = saved.map((s) => ({ ...s }))
		const asks = sentAsks.map((a) => ({ ...a }))
		const ackShas = { ...seen }
		let moved = false
		let failed = false
		for (const f of ackFiles(tree)) {
			const ask = asks.find((a) => a.id === f.id)
			if (ask) {
				// A request is picked up by any ack at all: the file's path names the machine, so nothing need be read.
				if (ask.state !== 'done') {
					ask.state = 'done'
					ask.by = /^bridge\/inbox\/acks\/([^/]+)\//.exec(f.path)?.[1]?.slice(0, 60)
					moved = true
				}
				continue
			}
			const row = rows.find((s) => s.id === f.id)
			if (!row || ackShas[f.path] === f.sha) continue
			try {
				const text = await gh.readBlob(f.sha)
				if (text === null) {
					failed = true
					continue
				}
				// Read, whatever it holds: this sha is not read again. A new one from its writer is.
				ackShas[f.path] = f.sha
				const a = parseAck(text)
				if (!a) continue
				row.state = a.state === 'claimed' || a.state === 'failed' || a.state === 'done' ? a.state : 'done'
				row.why = row.state === 'failed' && typeof a.why === 'string' ? a.why.slice(0, 300) : undefined
				row.by = typeof a.by === 'string' ? a.by.slice(0, 60) : row.by
				moved = true
			} catch {
				// Not readable now. The tree's ETag is dropped by the caller, so the next poll looks again instead of answering 304.
				failed = true
			}
		}
		return { saved: rows, asks, ackShas, moved, failed }
	}

	/**
	 * The saved library, from the last poll. Meta for folders not read yet is
	 * fetched here, at most 30 a call, so a first open of a large library
	 * fills in over a few calls rather than all at once.
	 */
	async bridgeLibrary(): Promise<{ ready: boolean; items: LibraryItem[]; truncated: boolean }> {
		const gh = await this.bridgeGithub()
		if (!gh) return { ready: false, items: [], truncated: false }
		const rt = await this.store.runtime()
		const missing = (rt.bridge?.library ?? []).filter((i) => i.files.some((f) => f.name === 'meta.json' && f.sha !== i.metaSha)).slice(0, 30)
		const read = new Map<string, LibraryItem>()
		for (const item of missing) {
			const sha = item.files.find((f) => f.name === 'meta.json')!.sha
			try {
				const raw = await gh.readBlob(sha)
				if (raw !== null) read.set(item.path, applyMeta(item, raw, sha))
			} catch {
				// Try again on the next call; one unreadable meta must not hide the rest.
			}
		}
		if (read.size) {
			await this.store.updateRuntime((r) => {
				if (!r.bridge?.library) return
				r.bridge = { ...r.bridge, library: r.bridge.library.map((i) => (read.has(i.path) && read.get(i.path)!.metaSha === i.files.find((f) => f.name === 'meta.json')?.sha ? read.get(i.path)! : i)) }
			})
		}
		const now = (await this.store.runtime()).bridge
		return { ready: true, items: now?.library ?? [], truncated: !!now?.truncated }
	}

	/** One file of one library folder, by its blob (so a file over 1 MB opens too). Only what the poll listed. */
	async bridgeLibraryFile(path: string, name: string): Promise<{ text: string; sha: string }> {
		const item = (await this.store.runtime()).bridge?.library?.find((i) => i.path === path)
		if (!item) throw new Error('That library folder is not here. Sync, then try again.')
		if (!(LIBRARY_FILES as readonly string[]).includes(name)) throw new Error('That file is not part of the library.')
		const file = item.files.find((f) => f.name === name)
		if (!file) throw new Error('That file is not in this folder.')
		const gh = await this.bridgeGithub()
		if (!gh) throw new Error('Set up the backup first: a repository and a token, in Settings → Backup.')
		const text = await gh.readBlob(file.sha)
		if (text === null) throw new Error('GitHub no longer has that file. Sync, then try again.')
		return { text, sha: file.sha }
	}

	/**
	 * Entries from this browser, in one commit: each appended to this browser's
	 * own file for its month, plus its own readable record. Nothing another
	 * device wrote is touched, and nothing derived from everyone is committed.
	 */
	private async send(gh: GitHub, entries: BridgeEntry[]): Promise<void> {
		if (!entries.length) return
		const texts: Record<string, string> = {}
		for (const entry of entries) {
			const path = entriesPath(entry.at, entry.device)
			texts[path] = appendLine(texts[path] ?? (await gh.read(path))?.text ?? null, entry)
		}
		const first = entries[0]
		const message = entries.length === 1 ? `bridge: ${first.amends ? `${first.state ?? 'edit'} ${shortId(first.amends)}` : first.kind} — ${first.title.slice(0, 60)}` : `bridge: ${entries.length} entries`
		await gh.commit([...Object.entries(texts).map(([path, content]) => ({ path, content })), ...entries.filter((e) => !e.amends).map(brainRecord)], message)
		const sent = new Set(entries.map((e) => e.id))
		// What was written is what is known: show it now, rather than after the
		// next poll. The ETag goes, so that poll does look.
		await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, files: { ...r.bridge?.files, ...texts }, queue: (r.bridge?.queue ?? []).filter((e) => !sent.has(e.id)), etag: undefined }))
		this.env.ui.changed()
	}

	/** Kept here until it can be sent: no repository yet, or no network. */
	private async enqueue(entry: BridgeEntry, why?: string): Promise<void> {
		await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, queue: [...(r.bridge?.queue ?? []).filter((e) => e.id !== entry.id), entry], ...(why ? { error: why } : {}) }))
		this.env.ui.changed()
	}

	/** Whatever was saved offline, sent now. */
	private async flushQueue(gh: GitHub): Promise<number> {
		const queue = (await this.store.runtime()).bridge?.queue ?? []
		if (!queue.length) return 0
		await this.send(gh, queue)
		await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, error: undefined }))
		return queue.length
	}

	/**
	 * One entry from this browser. Saving never waits on being connected: with
	 * no repository yet, or no network, it is kept here and sent on the next sync.
	 */
	async bridgeAdd(input: Omit<BridgeEntry, 'schema' | 'id' | 'at' | 'device' | 'tags'> & { tags?: string[] }): Promise<BridgeEntry & { queued?: boolean; duplicate?: boolean }> {
		if (!enabled('BRIDGE_SYNC')) throw new Error('The bridge is switched off in this build (WXT_FEATURE_BRIDGE_SYNC).')
		if (input.scope === 'personal' && !enabled('PERSONAL')) throw new Error('Personal entries are switched off in this build (WXT_FEATURE_PERSONAL).')
		// The same thing said twice is noise in every brief: say where it already is.
		const same = !input.amends && duplicateOf(brainOf(await this.store.runtime()), input.kind, input.title, input.ticket)
		if (same) return { ...same, duplicate: true }
		return this.commitOrQueue(newEntry(input, await this.device(), this.now()))
	}

	/** Sent now when it can be, kept here (and sent on the next sync) when it cannot. */
	private async commitOrQueue(entry: BridgeEntry): Promise<BridgeEntry & { queued?: boolean }> {
		const gh = await this.bridgeGithub()
		if (!gh) {
			await this.enqueue(entry)
			return { ...entry, queued: true }
		}
		try {
			await this.send(gh, [...((await this.store.runtime()).bridge?.queue ?? []), entry])
			return entry
		} catch (e) {
			await this.enqueue(entry, `Saved in this browser; not sent yet (${(e as Error).message}). It goes on the next sync.`)
			return { ...entry, queued: true }
		}
	}

	/**
	 * Edit, archive, restore or delete an entry — any entry, from any device. It
	 * is one more line in this browser's own file (a change record), which every
	 * reader applies; nobody's file is rewritten, so nothing can conflict.
	 * Delete hides it everywhere; the line it hides stays in the repository's
	 * history (`wp-brain rm --purge` removes a terminal's own lines for good).
	 */
	async bridgeAmend(id: string, change: { set?: Partial<Pick<BridgeEntry, EditableField>>; state?: 'archived' | 'active' | 'deleted' }): Promise<BridgeEntry & { queued?: boolean }> {
		if (!enabled('BRIDGE_SYNC')) throw new Error('The bridge is switched off in this build (WXT_FEATURE_BRIDGE_SYNC).')
		const target = brainOf(await this.store.runtime(), true).find((e) => e.id === id)
		if (!target) throw new Error('That entry is not here any more. Sync, then try again.')
		const set = change.set ? Object.fromEntries(Object.entries(change.set).filter(([k]) => (EDITABLE as readonly string[]).includes(k))) : undefined
		if (set && 'title' in set && !String(set.title ?? '').trim()) throw new Error('A title cannot be empty.')
		if (!change.state && !(set && Object.keys(set).length)) throw new Error('Nothing to change.')
		return this.commitOrQueue(newEntry({ kind: target.kind, scope: target.scope, title: target.title, amends: target.id, ...(change.state ? { state: change.state } : {}), ...(set && Object.keys(set).length ? { set } : {}) }, await this.device(), this.now()))
	}

	/**
	 * Save context: what you are doing, why, and what comes next, from any page.
	 * The ticket comes from the words or the page when it is not given, and the
	 * page itself goes in as a link.
	 */
	async saveContext(input: ContextInput): Promise<BridgeEntry & { queued?: boolean; duplicate?: boolean }> {
		const title = input.title.trim()
		if (title.length < 2) throw new Error('Give it a title first.')
		const ticket = (input.ticket || title.match(KEY)?.[0] || input.page?.title.match(KEY)?.[0] || input.page?.url.match(KEY)?.[0])?.toUpperCase()
		const url = input.page?.url && /^https?:\/\//.test(input.page.url) ? input.page.url : undefined
		return this.bridgeAdd({
			kind: input.kind ?? 'note',
			scope: 'work',
			title: title.slice(0, 200),
			subtitle: input.subtitle?.trim() || undefined,
			ticket,
			status: input.next?.trim() ? 'in progress' : undefined,
			next: input.next?.trim() ? [input.next.trim()] : undefined,
			links: url ? { urls: [url] } : undefined,
		})
	}

	/**
	 * A ticket on the Tickets page for a key the Brain knows and the page does
	 * not: named after the key and the entry, with the entry's pull request and
	 * links as its first tabs — or the Brain filtered to that key when it has
	 * none, since a ticket needs one link to open as a group.
	 */
	async ticketFromBrain(entryId: string): Promise<{ id: string }> {
		const all = (await this.bridge()).entries
		const e = all.find((x) => x.id === entryId)
		if (!e?.ticket) throw new Error('That entry has no ticket key.')
		const key = e.ticket
		const [have] = await this.ticketsForKeys([key])
		if (have?.ticketId) return { id: have.ticketId }
		// The ticket is named by its ticket record when there is one, whichever
		// entry was clicked — a mistake makes a poor ticket title — and it gathers
		// every pull request and link recorded under the key.
		const same = all.filter((x) => x.ticket === key)
		const record = same.find((x) => x.kind === 'ticket') ?? e
		const prs = new Set(same.map((x) => x.links?.pr).filter((u): u is string => !!u))
		const links = [...new Set([...prs, ...same.flatMap((x) => x.links?.urls ?? [])])].filter((u) => /^https?:\/\//.test(u))
		const tabs = links.length
			? links.map((url) => ({ title: prs.has(url) ? `${key} · pull request` : url, url }))
			: [{ title: `${key} in the Brain`, url: chrome.runtime.getURL(`/dashboard.html#/brain/${key}`) }]
		const space = await this.saveWorkspace({ name: `${key} ${record.title}`.slice(0, 120), tabs, note: record.asked })
		return { id: space.id }
	}

	/**
	 * What the Brain has for the page you are on: entries that link to it, ones
	 * for a ticket it names, and on code or environment hosts, ones for its
	 * repository or host. No network: it reads what the last sync left.
	 */
	async relatedContext(url: string, title?: string): Promise<{ keys: string[]; repo?: string; total: number; entries: (Pick<BridgeEntry, 'id' | 'title' | 'kind' | 'ticket' | 'at' | 'rootCause' | 'next' | 'subtitle'> & { why: string })[] }> {
		if (!enabled('BRIDGE_SYNC')) return { keys: [], total: 0, entries: [] }
		const all = (await this.bridge()).entries
		const r = relatedTo(all, { url, title }, 50)
		return {
			keys: r.keys,
			repo: r.repo,
			total: r.entries.length,
			entries: r.entries.slice(0, 8).map(({ e, why }) => ({ id: e.id, title: e.title, subtitle: e.subtitle, kind: e.kind, ticket: e.ticket, at: e.at, rootCause: e.rootCause, next: e.next, why })),
		}
	}

	/** Which of these ticket keys already has a ticket on the Tickets page. */
	async brainTickets(keys: string[]): Promise<Record<string, string | null>> {
		const found = await this.ticketsForKeys([...new Set(keys)])
		return Object.fromEntries(found.map((t) => [t.key, t.ticketId ?? null]))
	}

	/**
	 * A new learning or mistake goes to the Brain as well as to this browser, so
	 * Claude reads it in the next brief rather than after tonight's backup. In
	 * the background: saving never waits on GitHub, and a failed copy is caught
	 * up by the daily backup, which the CLI reads too. It keeps the learning's id
	 * (`journal:<id>`), so the two copies are one line everywhere they are read.
	 * Edits stay local: the Brain is append-only.
	 */
	override async saveLearning(input: Parameters<PageCommands['saveLearning']>[0]) {
		const saved = await super.saveLearning(input)
		if (!input.id) void this.mirrorLearning(saved).catch((e) => this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, error: `Learning not copied to the Brain: ${(e as Error).message}` })))
		return saved
	}

	private async mirrorLearning(l: Awaited<ReturnType<PageCommands['saveLearning']>>): Promise<void> {
		if (!enabled('BRIDGE_SYNC')) return
		const gh = await this.bridgeGithub()
		if (!gh) return
		const space = l.ticketId ? (await this.store.workspaces()).find((w) => w.id === l.ticketId) : undefined
		const ticket = space?.name.match(/\b([A-Z][A-Z0-9]{1,9})-(\d{1,6})\b/)?.[0]
		const [device, now] = [await this.device(), this.now()]
		let entry: BridgeEntry
		try {
			entry = { ...newEntry({ kind: l.kind === 'mistake' ? 'mistake' : 'learning', scope: 'work', title: l.text.split('\n')[0].slice(0, 200), body: l.text.includes('\n') ? l.text : undefined, ticket, tags: l.tags }, device, now), id: `journal:${l.id}` }
		} catch {
			return // shaped like a secret: it stays on this machine
		}
		await this.send(gh, [entry])
	}

	/** One message to the inbox, in one commit. Nothing with a secret shape goes; the error names the kind, never the value. */
	private async sendInbox(fields: Omit<InboxMessage, 'schema' | 'id' | 'at' | 'from'>): Promise<InboxMessage> {
		if (!enabled('BRIDGE_SYNC')) throw new Error('The bridge is switched off in this build (WXT_FEATURE_BRIDGE_SYNC).')
		const found = secretsIn([fields.text, fields.url, fields.title].filter(Boolean).join('\n'))
		if (found.length) throw new Error(`Not sent: it contains what looks like a ${found.join(', ')}.`)
		const gh = await this.bridgeGithub()
		if (!gh) throw new Error('Set up the backup first: a repository and a token, in Settings → Backup.')
		const msg: InboxMessage = { schema: 'workpulse.bridge.msg/1', id: Math.random().toString(36).slice(2, 10), at: this.now(), from: await this.device(), ...fields, text: fields.text.trim() }
		await gh.commit([{ path: inboxPath(msg), content: `${JSON.stringify(msg, null, 2)}\n` }], `bridge: ${isSave(msg) ? 'save' : 'ask'} — ${msg.text.slice(0, 60)}`)
		return msg
	}

	/** Ask whatever reads the inbox — the CLI skill — to do something. */
	async bridgeAsk(text: string, ticket?: string, project?: string): Promise<SentAsk> {
		const msg = await this.sendInbox({ text, ticket, project })
		const ask: SentAsk = { id: msg.id, text: msg.text, ...(ticket ? { ticket } : {}), ...(project ? { project } : {}), at: msg.at, state: 'waiting' }
		// The ETag goes so the next poll reads the tree and sees the ack as soon as it lands.
		await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, asks: [ask, ...(r.bridge?.asks ?? [])].slice(0, 50), etag: undefined }))
		this.env.ui.changed()
		return ask
	}

	/**
	 * Send a page's address and title to the inbox, for `wp-brain queue`. Only on the
	 * person's click; nothing else from the page. Not kept here when it cannot be sent:
	 * the person is told and can press again.
	 */
	async bridgeSaveUrl(rawUrl: string, rawTitle?: string): Promise<{ saved: SavedUrl; duplicate?: 'queue' | 'brain' }> {
		const cleaned = cleanSaveUrl(rawUrl)
		if ('error' in cleaned) throw new Error(cleaned.error)
		const { url } = cleaned
		const title = rawTitle?.trim() || undefined
		const found = secretsIn([url, title ?? ''].join('\n'))
		if (found.length) throw new Error(`Not sent: it contains what looks like a ${found.join(', ')}.`)
		const key = sourceKey({ type: 'site', url })
		const rt = await this.store.runtime()
		const waiting = (rt.bridge?.saved ?? []).find((s) => (s.state === 'waiting' || s.state === 'claimed') && sourceKey({ type: 'site', url: s.url }) === key)
		if (waiting) return { saved: waiting, duplicate: 'queue' }
		if (brainOf(rt).some((e) => sourceOf(e)?.url && sourceKey(sourceOf(e)) === key)) return { saved: { id: '', url, title: title?.slice(0, 200), at: this.now(), state: 'done' }, duplicate: 'brain' }
		const msg = await this.sendInbox({ text: `Save to Brain: ${url}`, type: 'save-url', url, title: title?.slice(0, 200) })
		const saved: SavedUrl = { id: msg.id, url, ...(msg.title ? { title: msg.title } : {}), at: msg.at, state: 'waiting' }
		await this.store.updateRuntime((r) => void (r.bridge = { ...r.bridge, saved: [saved, ...(r.bridge?.saved ?? [])].slice(0, 50), etag: undefined }))
		this.env.ui.changed()
		return { saved }
	}
}

/**
 * Updates, for a zip install. Chrome updates a Web Store install by itself
 * (its manifest has an update_url) and never updates an unpacked one, so this
 * asks GitHub once a day which release is the latest. Unauthenticated: one
 * request a day is far inside GitHub's 60 an hour, and no token is involved.
 */
export class UpdateCommands extends BridgeCommands {
	private storeInstall = () => !!(chrome.runtime.getManifest() as { update_url?: string }).update_url

	async updateState(): Promise<UpdateState & { on: boolean; storeInstall: boolean; command: string }> {
		const [s, rt] = await Promise.all([this.store.settings(), this.store.runtime()])
		const current = chrome.runtime.getManifest().version
		return { current, ...rt.update, on: s.updateCheck, storeInstall: this.storeInstall(), command: UPDATE_CMD }
	}

	/** Once a day unless `force`; quiet on failure (the notice simply does not appear). */
	async checkForUpdate(force = false): Promise<Release | null> {
		const [s, rt] = await Promise.all([this.store.settings(), this.store.runtime()])
		const now = this.now()
		if (this.storeInstall() || (!force && (!s.updateCheck || !dueForCheck(rt.update?.checkedAt, now)))) return rt.update?.latest ?? null
		try {
			const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' })
			if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
			const latest = readRelease(await res.json())
			await this.store.updateRuntime((r) => void (r.update = { ...r.update, latest: latest ?? r.update?.latest, checkedAt: now, error: undefined }))
			this.env.ui.changed()
			return latest
		} catch (e) {
			await this.store.updateRuntime((r) => void (r.update = { ...r.update, checkedAt: now, error: (e as Error).message }))
			if (force) throw e
			return null
		}
	}

	/** "Not now" for this version; the next one is told about again. */
	async dismissUpdate(version: string): Promise<void> {
		await this.store.updateRuntime((r) => void (r.update = { ...r.update, dismissed: version }))
		this.env.ui.changed()
	}

	/** The "updated to …" note has been read: remember the running version. */
	async seenVersion(): Promise<void> {
		const v = chrome.runtime.getManifest().version
		await this.store.updateRuntime((r) => void (r.update = { ...r.update, seen: v }))
		this.env.ui.changed()
	}

	/** After update.sh has put the new files in the folder: load them. Saved data stays. */
	async reloadExtension(): Promise<void> {
		setTimeout(() => chrome.runtime.reload(), 150)
	}
}

/** The full command surface the UI can call (see lib/rpc.ts). */
export class Commands extends UpdateCommands {}
