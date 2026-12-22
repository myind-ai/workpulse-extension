// Everything the bridge holds, in one place: what each ticket asked and what
// was done, the mistakes and their root causes, debugging sessions, reports,
// code and skills — for work and for your own side projects. The CLI writes
// most of it at the end of a session; you can add to it here, and ask the CLI
// for something through its inbox.
//
// It lives in your backup repository under bridge/, so it is yours, private,
// and readable on GitHub without this extension.

import { useEffect, useMemo, useState } from 'react'

import { BRAIN_FILTER_HELP, brainArg, describeFilters, matchBrain, parseBrainQuery } from '@/core/brain-query'
import { filter, KIND_LABEL, type SentAsk, KINDS, reportMarkdown, shortId, SOURCE_LABEL, SOURCE_TYPES, sourceLink, sourceOf, urlHost, type BridgeEntry, type EditableField, type EntryKind, type Scope, type SourceType } from '@/core/bridge'
import { enabled } from '@/core/features'
import { fileName } from '@/core/export'
import { istDate, prettyDate } from '@/core/time'
import { call } from '@/lib/rpc'
import { Art } from '@/ui/Art'
import { Busy } from '@/ui/Busy'
import { useAction, useLive } from '@/ui/hooks'
import { Markdown } from '@/ui/Markdown'
import { SourceChip, SourceFilter, type SourceChoice } from '@/ui/SourceChip'

import { Resume } from './Resume'

const PAGE = 40
const DAY = 86_400_000
const KIND_COLOUR: Partial<Record<EntryKind, string>> = { mistake: 'wp-chip-warn', ticket: 'wp-chip-accent', debug: 'wp-chip-accent' }

function download(name: string, text: string) {
	const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
	const a = document.createElement('a')
	a.href = url
	a.download = name
	a.click()
	setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function BrainView({ arg }: { arg?: string }) {
	const { data, reload } = useLive(() => call('bridge'))
	// Which ticket keys already have a ticket on the Tickets page, so an entry can
	// open it — or start it.
	const keys = useMemo(() => [...new Set((data?.entries ?? []).map((e) => e.ticket).filter((k): k is string => !!k))], [data])
	const { data: saved, reload: reloadSaved } = useLive(() => (keys.length ? call('brainTickets', keys) : Promise.resolve({} as Record<string, string | null>)), [keys.join(',')])
	const sync = useAction()
	const [kind, setKind] = useState<EntryKind | 'all'>('all')
	const [scope, setScope] = useState<Scope | 'all'>('all')
	const [query, setQuery] = useState('')
	const target = useMemo(() => brainArg(arg), [arg])
	const [ticket, setTicket] = useState<string | undefined>(target.ticket)
	const [project, setProject] = useState<string | undefined>(target.project)
	const [entry, setEntry] = useState<string | undefined>(target.entry)
	const [source, setSource] = useState<SourceChoice>('all')
	const [adding, setAdding] = useState(false)
	const [asking, setAsking] = useState(false)
	const [show, setShow] = useState(PAGE)
	// Archived entries are out of every list until asked for, here.
	const [archived, setArchived] = useState(false)
	const personal = enabled('PERSONAL')

	// A link from a ticket page (#/brain/PAY-2433, #/brain/project=…, #/brain/q=…, #/brain/entry=…)
	// lands filtered to that, also when the Brain is already open.
	useEffect(() => {
		setTicket(target.ticket)
		setProject(target.project)
		setEntry(target.entry)
		if (target.query !== undefined) setQuery(target.query)
	}, [target])

	// While this page is open, look every minute; the background looks every fifteen.
	useEffect(() => {
		const poll = () => void call('pollBridge').then(reload, () => undefined)
		poll()
		const t = setInterval(poll, 60_000)
		return () => clearInterval(t)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	// `ticket:PAY-1 type:debug status:open has:next-action #retry after:7d` narrow
	// it; whatever else is typed is searched as words, as before.
	const parsed = useMemo(() => parseBrainQuery(query), [query])
	// The buttons narrow by source too; a `source:` typed in the box wins. `entry=` shows one entry, through the `id:` filter.
	const filters = useMemo(() => ({ ...parsed.filters, source: parsed.filters.source ?? (source === 'all' ? undefined : source), id: entry?.toLowerCase() ?? parsed.filters.id }), [parsed, source, entry])
	const found = useMemo(() => {
		const pool = entry ? [...(data?.entries ?? []), ...(data?.archived ?? [])] : ((archived ? data?.archived : data?.entries) ?? [])
		return filter(pool.filter((e) => matchBrain(e, filters)), { kind, scope, query: parsed.text, ticket, project })
	}, [data, kind, scope, parsed, filters, entry, ticket, project, archived])
	const shown = found.slice(0, show)
	const s = data?.summary

	const report = (days: number) => {
		const to = Date.now() + 1
		download(fileName(`brain-report-${days}d`, 'md', istDate(to)), reportMarkdown(found, to - days * DAY, to, days === 7 ? 'Week report' : `Last ${days} days`))
	}

	if (data && !data.on) {
		return (
			<div className="wp-card wp-muted">
				The bridge is switched off in this build. Remove <code>WXT_FEATURE_BRIDGE_SYNC=false</code> from <code>.env</code> and rebuild to turn it on.
			</div>
		)
	}

	return (
		<div className="wp-stack">
			<header className="wp-page-head">
				<div>
					<span className="wp-eyebrow">Shared with Claude Code, through your own repository</span>
					<h1 className="wp-h1">Brain</h1>
					<p className="wp-muted wp-small" style={{ maxWidth: 600, margin: 0 }}>
						Tickets, what they asked and what was done, mistakes and their root causes, debugging, reports, code and skills — for work
						{personal ? ' and your side projects' : ''}. The CLI skill writes it at the end of a session; it lives under <code>bridge/</code> in{' '}
						{data?.repo ? <code>{data.repo}</code> : 'your backup repository'}.
					</p>
				</div>
				{/* Three controls over "connect a repository first" is the page
				    arguing with itself: a new arrival presses one and is told no.
				    Until there is a repository, the only action is making one. */}
				<div className="wp-row-wrap">
					{data?.ready ? (
						<>
							<button className="wp-btn wp-btn-sm wp-btn-primary" disabled={sync.busy} onClick={() => sync.run(async () => void (await call('pollBridge', true), await reload()))}>
								<Busy busy={sync.busy} doing="Syncing…">
									Sync now
								</Busy>
							</button>
							<button className="wp-btn wp-btn-sm" disabled={!found.length} onClick={() => report(7)}>
								Week report .md
							</button>
							<button className="wp-btn wp-btn-sm" disabled={!found.length} onClick={() => report(30)}>
								Month report .md
							</button>
						</>
					) : (
						<a className="wp-btn wp-btn-sm wp-btn-primary" href="#/settings/backup">
							Set up Backup →
						</a>
					)}
				</div>
			</header>

			{sync.busy && <Art name="reading" size={48} delay={400} />}
			{(sync.error || data?.error) && <div className="wp-banner wp-small">{sync.error || data?.error}</div>}

			{!!data?.queued && (
				<div className="wp-banner wp-small">
					{data.queued} {data.queued === 1 ? 'entry is' : 'entries are'} saved in this browser and not in the repository yet. {data.ready ? 'Sync now sends them.' : 'They go once a repository is set up.'}
				</div>
			)}

			{data?.ready && !ticket && <Resume limit={6} />}

			{/* Entries written here are real before any repository exists — they are
			    kept in this browser and sent on the first sync. Hiding them behind
			    "connect a repository first" told people their four saved entries
			    were nowhere, and left them with nothing to read, edit or delete.
			    The setup card is for when there is genuinely nothing yet. */}
			{data && !data.ready && !data.entries.length ? (
				<div className="wp-card wp-stack-sm">
					<Art name="empty-journal" size={96} />
					<strong>Connect a repository first.</strong>
					<span className="wp-muted wp-small">
						The Brain reads and writes the same private repository your backup uses. Set it up in <a href="#/settings/backup">Settings → Backup</a> (a fine-grained token with
						Contents: Read and write on that one repository). Then, in a terminal: <code>node cli/wp-brain.mjs init owner/repo</code>.
					</span>
				</div>
			) : (
				<>
					{!!s && (
						<div className="wp-row-wrap wp-small">
							<span className="wp-muted">{data?.polledAt ? `Synced ${prettyDate(istDate(data.polledAt))}, ${new Date(data.polledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet'}</span>
							<span className="wp-muted">· this browser writes as <code>{data?.device}</code></span>
						</div>
					)}

					{!!s?.repeats.length && (
						<div className="wp-card wp-row-wrap wp-small">
							<span className="wp-eyebrow" style={{ marginRight: 4 }}>
								Mistakes that keep coming back
							</span>
							{s.repeats.slice(0, 8).map((r) => (
								<button key={r.tag} className="wp-chip wp-chip-warn" onClick={() => setQuery(r.tag)}>
									#{r.tag} ×{r.count}
								</button>
							))}
						</div>
					)}

					<div className="wp-row-wrap">
						<button className="wp-btn wp-btn-sm wp-btn-primary" onClick={() => setAdding(true)} disabled={adding}>
							+ Add
						</button>
						<button className="wp-btn wp-btn-sm" onClick={() => setAsking(true)} disabled={asking}>
							Ask Claude Code…
						</button>
						<span className="wp-row">
							{(['all', ...KINDS] as const).map((k) => (
								<button key={k} className={kind === k ? 'wp-btn wp-btn-sm wp-btn-soft' : 'wp-btn wp-btn-sm'} aria-pressed={kind === k} onClick={() => setKind(k)}>
									{k === 'all' ? 'Everything' : KIND_LABEL[k]}
									{k !== 'all' && !!s?.byKind[k] && <span className="wp-muted"> {s.byKind[k]}</span>}
								</button>
							))}
						</span>
					</div>
					<div className="wp-row-wrap">
						{personal && (
							<span className="wp-row">
								{(['all', 'work', 'personal'] as const).map((x) => (
									<button key={x} className={scope === x ? 'wp-btn wp-btn-sm wp-btn-soft' : 'wp-btn wp-btn-sm'} aria-pressed={scope === x} onClick={() => setScope(x)}>
										{x === 'all' ? 'Work and personal' : x === 'work' ? 'Work' : 'Personal'}
									</button>
								))}
							</span>
						)}
						{!!s && <SourceFilter value={source} counts={s.bySource} onChange={setSource} />}
						<input className="wp-input wp-grow" style={{ minWidth: 180 }} placeholder="Search, or filter: ticket:PAY-1 type:debug status:open has:next-action #tag after:7d"
							title={BRAIN_FILTER_HELP} value={query} onChange={(e) => setQuery(e.target.value)} />
						{(!!data?.archived.length || archived) && (
							<button className={archived ? 'wp-chip wp-chip-accent' : 'wp-chip'} style={{ cursor: 'pointer' }} aria-pressed={archived} onClick={() => setArchived(!archived)} title="Entries you archived: out of lists, search and Claude's brief">
								Archived {data?.archived.length ?? 0}
							</button>
						)}
						{describeFilters(parsed.filters).map((f) => (
							<span key={f} className="wp-chip wp-chip-accent">
								{f}
							</span>
						))}
						{(ticket || project || query || entry || source !== 'all') && (
							<button className="wp-action" onClick={() => (setTicket(undefined), setProject(undefined), setEntry(undefined), setSource('all'), setQuery(''))}>
								clear {ticket ?? project ?? ''}
							</button>
						)}
					</div>

					{adding && <AddEntry ticket={ticket} project={project} onDone={() => setAdding(false)} onSaved={reload} />}
					{asking && <Ask ticket={ticket} project={project} onDone={() => setAsking(false)} />}
					<SentAsks asks={data?.asks ?? []} ticket={ticket} />

					<div className="wp-brain">
						<div className="wp-stack-sm">
							{!data?.entries.length ? (
								<div className="wp-card wp-muted">
									<Art name="empty-notes" size={96} />
									Nothing here yet. At the end of a ticket, the <code>workpulse-brain</code> skill writes what was asked, what was done and what was learned — or press{' '}
									<strong>+ Add</strong>.
								</div>
							) : !shown.length ? (
								<div className="wp-card wp-muted">{archived ? 'Nothing archived.' : 'Nothing matches that.'}</div>
							) : (
								shown.map((e) => (
									<EntryCard key={e.id} e={e} onTicket={setTicket} onProject={setProject} ticketId={e.ticket && saved && e.ticket in saved ? saved[e.ticket] : undefined} onCreated={reloadSaved} onChanged={reload} startOpen={!!entry} />
								))
							)}
							{shown.length < found.length && (
								<button className="wp-btn wp-btn-sm" onClick={() => setShow(show + PAGE)}>
									Show {Math.min(PAGE, found.length - shown.length)} more of {found.length - shown.length}
								</button>
							)}
						</div>
						<aside className="wp-stack-sm">
							{!!s?.tickets.length && (
								<div className="wp-card wp-stack-sm wp-small">
									<span className="wp-eyebrow">Tickets</span>
									{s.tickets.slice(0, 15).map((t) => (
										<button key={t.key} className="wp-between wp-action" style={{ textAlign: 'left' }} aria-pressed={ticket === t.key} onClick={() => setTicket(ticket === t.key ? undefined : t.key)}>
											<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
												<strong>{t.key}</strong> {t.title}
											</span>
											<span className="wp-muted wp-num">{t.count}</span>
										</button>
									))}
								</div>
							)}
							{!!s?.projects.length && (
								<div className="wp-card wp-stack-sm wp-small">
									<span className="wp-eyebrow">Projects</span>
									{s.projects
										.filter((p) => personal || p.scope === 'work')
										.slice(0, 15)
										.map((p) => (
											<button key={p.name} className="wp-between wp-action" aria-pressed={project === p.name} onClick={() => setProject(project === p.name ? undefined : p.name)}>
												<span>
													{p.name} {p.scope === 'personal' && <span className="wp-chip">personal</span>}
												</span>
												<span className="wp-muted wp-num">{p.count}</span>
											</button>
										))}
								</div>
							)}
						</aside>
					</div>
				</>
			)}
		</div>
	)
}

export function EntryCard({
	e,
	onTicket,
	onProject,
	ticketId,
	onCreated,
	onChanged,
	startOpen,
}: {
	e: BridgeEntry
	onTicket: (k: string) => void
	onProject: (p: string) => void
	/** The saved ticket for this entry's key: an id, null when there is none yet, undefined when not asked. */
	ticketId?: string | null
	onCreated?: () => void
	/** Edit, archive and delete appear only where something can reload after them. */
	onChanged?: () => void
	/** Opened already: the page that was asked for this one entry. */
	startOpen?: boolean
}) {
	const [open, setOpen] = useState(!!startOpen)
	const [editing, setEditing] = useState(false)
	const [confirm, setConfirm] = useState(false)
	const make = useAction()
	const change = useAction()
	const amend = (c: Parameters<typeof call<'bridgeAmend'>>[2]) => change.run(async () => void (await call('bridgeAmend', e.id, c), setConfirm(false), setEditing(false), onChanged?.()))
	const detail = !!(e.body || e.asked || e.done || e.rootCause || e.next?.length || e.links)
	const newTicket = () =>
		make.run(async () => {
			const { id } = await call('ticketFromBrain', e.id)
			onCreated?.()
			location.hash = `#/links/${id}`
		})
	return (
		<article className="wp-card wp-stack-sm">
			<div className="wp-between wp-small">
				<span className="wp-row-wrap">
					<span className={`wp-chip ${KIND_COLOUR[e.kind] ?? ''}`}>{KIND_LABEL[e.kind]}</span>
					{e.scope === 'personal' && <span className="wp-chip">personal</span>}
					<SourceChip source={sourceOf(e)} />
					{e.ticket && (
						<button className="wp-action" onClick={() => onTicket(e.ticket!)}>
							{e.ticket}
						</button>
					)}
					{e.ticket && typeof ticketId === 'string' && (
						<a className="wp-link" href={`#/links/${ticketId}`} title="This ticket on the Tickets page">
							open ticket →
						</a>
					)}
					{e.ticket && ticketId === null && (
						<button className="wp-action" disabled={make.busy} onClick={newTicket} title={`Start ${e.ticket} on the Tickets page, with this entry's links`}>
							+ new ticket
						</button>
					)}
					{e.project && (
						<button className="wp-action wp-muted" onClick={() => onProject(e.project!)}>
							{e.project}
						</button>
					)}
					{e.status && <span className="wp-muted">· {e.status}</span>}
				</span>
				<span className="wp-row-wrap">
					<span className="wp-muted" title={`${e.device} · id ${shortId(e.id)}${e.editedAt ? ` · edited ${prettyDate(istDate(e.editedAt))}` : ''}`}>
						{prettyDate(istDate(e.at))}
						{e.editedAt ? ' · edited' : ''}
					</span>
					{onChanged && !editing && (
						<span className="wp-row" style={{ gap: 6 }}>
							{e.archived ? (
								<button className="wp-action" disabled={change.busy} onClick={() => amend({ state: 'active' })}>
									Restore
								</button>
							) : (
								<>
									<button className="wp-action" onClick={() => setEditing(true)}>
										Edit
									</button>
									<button className="wp-action" disabled={change.busy} onClick={() => amend({ state: 'archived' })} title="Out of lists, search and Claude's brief; Restore brings it back">
										Archive
									</button>
								</>
							)}
							{confirm ? (
								<span className="wp-row" style={{ gap: 4 }}>
									<span className="wp-muted">Delete everywhere?{e.source?.library ? ' Its library folder stays.' : ''}</span>
									<button className="wp-action" disabled={change.busy} onClick={() => amend({ state: 'deleted' })}>
										Yes
									</button>
									<button className="wp-action wp-muted" onClick={() => setConfirm(false)}>
										No
									</button>
								</span>
							) : (
								<button className="wp-action wp-muted" onClick={() => setConfirm(true)}>
									Delete
								</button>
							)}
						</span>
					)}
				</span>
			</div>
			{change.error && <div className="wp-banner wp-small">{change.error}</div>}
			{editing ? <EditEntry e={e} busy={change.busy} onSave={(set) => amend({ set })} onCancel={() => setEditing(false)} /> : <strong>{e.title}</strong>}
			{!editing && e.subtitle && <span className="wp-muted wp-small">{e.subtitle}</span>}
			<span className="wp-row wp-small">
				{detail && (
					<button className="wp-action" onClick={() => setOpen(!open)} aria-expanded={open}>
						{open ? 'less' : 'more'}
					</button>
				)}
				<a className="wp-link" href={`#/graph/${encodeURIComponent(e.id)}`}>
					See connections
				</a>
			</span>
			{open && (
				<div className="wp-stack-sm wp-small">
					{e.asked && (
						<div>
							<span className="wp-eyebrow">Asked</span> {e.asked}
						</div>
					)}
					{e.done && (
						<div>
							<span className="wp-eyebrow">Done</span> {e.done}
						</div>
					)}
					{e.rootCause && (
						<div>
							<span className="wp-eyebrow">Root cause</span> {e.rootCause}
						</div>
					)}
					{!!e.next?.length && (
						<div>
							<span className="wp-eyebrow">Next</span> {e.next.join(' · ')}
						</div>
					)}
					{e.body && <Markdown text={e.body} />}
					{e.links && (
						<div className="wp-row-wrap">
							{e.links.pr && (
								<a className="wp-link" href={e.links.pr} target="_blank" rel="noreferrer">
									Pull request
								</a>
							)}
							{e.links.commits?.map((c) => (
								<code key={c}>{c.slice(0, 7)}</code>
							))}
							{e.links.related?.map((k) => (
								<button key={k} className="wp-action" onClick={() => onTicket(k)}>
									{k}
								</button>
							))}
							{e.links.urls?.map((u) =>
								sourceLink({ type: 'site', url: u }) ? (
									<a key={u} className="wp-link" href={u} target="_blank" rel="noreferrer">
										{urlHost(u)}
									</a>
								) : (
									<span key={u} className="wp-muted">
										{urlHost(u)}
									</span>
								),
							)}
						</div>
					)}
					{!!e.tags?.length && <span className="wp-muted">{e.tags.map((t) => `#${t}`).join(' ')}</span>}
				</div>
			)}
		</article>
	)
}

/** The fields worth correcting later. Only what changed is written. */
function EditEntry({ e, busy, onSave, onCancel }: { e: BridgeEntry; busy: boolean; onSave: (set: Partial<Pick<BridgeEntry, EditableField>>) => void; onCancel: () => void }) {
	const was = sourceOf(e)
	const [bad, setBad] = useState('')
	const [f, setF] = useState({ srcType: (was?.type ?? '') as SourceType | '', srcUrl: was?.url ?? '', srcTitle: was?.title ?? '', srcBy: was?.by ?? '', title: e.title, subtitle: e.subtitle ?? '', body: e.body ?? '', rootCause: e.rootCause ?? '', next: (e.next ?? []).join('\n'), tags: (e.tags ?? []).join(', '), kind: e.kind })
	const save = () => {
		const set: Partial<Pick<BridgeEntry, EditableField>> = {}
		if (f.title.trim() !== e.title) set.title = f.title.trim()
		if (f.subtitle.trim() !== (e.subtitle ?? '')) set.subtitle = f.subtitle.trim()
		if (f.body !== (e.body ?? '')) set.body = f.body
		if (f.rootCause.trim() !== (e.rootCause ?? '')) set.rootCause = f.rootCause.trim()
		if (f.kind !== e.kind) set.kind = f.kind
		const next = f.next.split('\n').map((x) => x.trim()).filter(Boolean)
		if (next.join('\n') !== (e.next ?? []).join('\n')) set.next = next
		const tags = f.tags.split(/[,\s]+/).map((x) => x.replace(/^#/, '').trim().toLowerCase()).filter(Boolean)
		if (tags.join(',') !== (e.tags ?? []).join(',')) set.tags = tags
		const url = f.srcUrl.trim()
		if (url && !sourceLink({ type: 'site', url })) return setBad('The source link must start with http:// or https://')
		setBad('')
		// Written only when changed: opening and saving an old lesson must not store a value that was only derived.
		if (f.srcType) {
			const changed = f.srcType !== was?.type || url !== (was?.url ?? '') || f.srcTitle.trim() !== (was?.title ?? '') || f.srcBy.trim() !== (was?.by ?? '')
			if (changed) set.source = { type: f.srcType, ...(url ? { url } : {}), ...(f.srcTitle.trim() ? { title: f.srcTitle.trim() } : {}), ...(f.srcBy.trim() ? { by: f.srcBy.trim() } : {}), ...(e.source?.library ? { library: e.source.library } : {}) }
		}
		if (Object.keys(set).length) onSave(set)
		else onCancel()
	}
	return (
		<div className="wp-stack-sm wp-small">
			<input className="wp-input" value={f.title} onChange={(x) => setF({ ...f, title: x.target.value })} aria-label="Title" />
			<input className="wp-input" value={f.subtitle} placeholder="Subtitle: why it matters, in one line" onChange={(x) => setF({ ...f, subtitle: x.target.value })} aria-label="Subtitle" />
			<div className="wp-row-wrap">
				<select className="wp-select wp-sm" style={{ width: 150 }} value={f.kind} onChange={(x) => setF({ ...f, kind: x.target.value as EntryKind })} aria-label="Type">
					{KINDS.map((k) => (
						<option key={k} value={k}>
							{KIND_LABEL[k]}
						</option>
					))}
				</select>
				<input className="wp-input wp-grow" value={f.tags} placeholder="tags, comma separated" onChange={(x) => setF({ ...f, tags: x.target.value })} aria-label="Tags" />
			</div>
			<div className="wp-row-wrap">
				<select className="wp-select wp-sm" style={{ width: 150 }} value={f.srcType} onChange={(x) => setF({ ...f, srcType: x.target.value as SourceType | '' })} aria-label="Source type">
					{!was && <option value="">No source</option>}
					{SOURCE_TYPES.map((k) => (
						<option key={k} value={k}>
							{SOURCE_LABEL[k]}
						</option>
					))}
				</select>
				<input className="wp-input wp-grow" value={f.srcUrl} placeholder="Source link (https://…)" onChange={(x) => setF({ ...f, srcUrl: x.target.value })} aria-label="Source link" />
			</div>
			<div className="wp-row-wrap">
				<input className="wp-input wp-grow" value={f.srcTitle} placeholder="Source title" onChange={(x) => setF({ ...f, srcTitle: x.target.value })} aria-label="Source title" />
				<input className="wp-input wp-grow" value={f.srcBy} placeholder="By" onChange={(x) => setF({ ...f, srcBy: x.target.value })} aria-label="Source by" />
			</div>
			{bad && <div className="wp-banner wp-small">{bad}</div>}
			<input className="wp-input" value={f.rootCause} placeholder="Root cause" onChange={(x) => setF({ ...f, rootCause: x.target.value })} aria-label="Root cause" />
			<textarea className="wp-textarea" rows={2} value={f.next} placeholder="Next actions, one per line" onChange={(x) => setF({ ...f, next: x.target.value })} aria-label="Next actions" />
			<textarea className="wp-textarea" rows={4} value={f.body} placeholder="Details (Markdown)" onChange={(x) => setF({ ...f, body: x.target.value })} aria-label="Details" />
			<div className="wp-row">
				<button className="wp-btn wp-btn-sm wp-btn-primary" disabled={busy || !f.title.trim()} onClick={save}>
					{busy ? 'Saving…' : 'Save changes'}
				</button>
				<button className="wp-btn wp-btn-sm wp-btn-ghost" onClick={onCancel}>
					Cancel
				</button>
				<span className="wp-muted">Saved as a change any device applies; the original line is kept.</span>
			</div>
		</div>
	)
}

function AddEntry({ ticket, project, onDone, onSaved }: { ticket?: string; project?: string; onDone: () => void; onSaved: () => void }) {
	const personal = enabled('PERSONAL')
	const [kind, setKind] = useState<EntryKind>('learning')
	const [scope, setScope] = useState<Scope>('work')
	const [title, setTitle] = useState('')
	const [body, setBody] = useState('')
	const [t, setT] = useState(ticket ?? '')
	const [p, setP] = useState(project ?? '')
	const [rootCause, setRootCause] = useState('')
	const { busy, error, run } = useAction()

	const save = () =>
		run(async () => {
			const got = await call('bridgeAdd', {
				kind,
				scope,
				title,
				body: body.trim() || undefined,
				ticket: t.trim().toUpperCase() || undefined,
				project: p.trim() || undefined,
				rootCause: rootCause.trim() || undefined,
			})
			// Said before: point at it rather than add it twice.
			if (got.duplicate) throw new Error(`Already in the Brain, from ${prettyDate(istDate(got.at))}: “${got.title}”. Edit that one instead.`)
			onSaved()
			onDone()
		})

	return (
		<div className="wp-card wp-stack-sm">
			<div className="wp-row-wrap">
				<select className="wp-input" value={kind} onChange={(e) => setKind(e.target.value as EntryKind)}>
					{KINDS.map((k) => (
						<option key={k} value={k}>
							{KIND_LABEL[k]}
						</option>
					))}
				</select>
				{personal && (
					<select className="wp-input" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
						<option value="work">Work</option>
						<option value="personal">Personal</option>
					</select>
				)}
				<input className="wp-input" style={{ width: 120 }} placeholder="Ticket" value={t} onChange={(e) => setT(e.target.value)} />
				<input className="wp-input" style={{ width: 180 }} placeholder="Project or repo" value={p} onChange={(e) => setP(e.target.value)} />
			</div>
			<input className="wp-input" autoFocus placeholder="One line — what is worth remembering? #tags work" value={title} onChange={(e) => setTitle(e.target.value)} />
			{(kind === 'mistake' || kind === 'debug' || kind === 'ticket') && (
				<input className="wp-input" placeholder="Root cause" value={rootCause} onChange={(e) => setRootCause(e.target.value)} />
			)}
			<textarea className="wp-input" rows={4} placeholder="More, in Markdown (optional)" value={body} onChange={(e) => setBody(e.target.value)} />
			{error && <div className="wp-banner wp-small">{error}</div>}
			<div className="wp-row">
				<button className="wp-btn wp-btn-sm wp-btn-primary" disabled={busy || !title.trim()} onClick={save}>
					<Busy busy={busy} doing="Saving to the repository…">
						Save
					</Busy>
				</button>
				<button className="wp-btn wp-btn-sm" onClick={onDone}>
					Cancel
				</button>
			</div>
		</div>
	)
}

/**
 * What this browser asked Claude Code, and whether a Claude Code machine picked it up (`wp-brain inbox --ack`). Waiting
 * ones first; the last few answered ones stay, so "did it see my request?" has an answer here.
 */
export function SentAsks({ asks, ticket }: { asks: SentAsk[]; ticket?: string }) {
	const mine = asks.filter((a) => !ticket || a.ticket === ticket)
	const shown = [...mine.filter((a) => a.state === 'waiting'), ...mine.filter((a) => a.state === 'done').slice(0, 3)]
	if (!shown.length) return null
	return (
		<div className="wp-card-flat wp-stack-sm wp-small" aria-label="Requests to Claude Code">
			<span className="wp-eyebrow">Requests to Claude Code</span>
			{shown.map((a) => (
				<div key={a.id} className="wp-row" style={{ alignItems: 'baseline' }}>
					<span className={a.state === 'done' ? 'wp-chip wp-chip-accent' : 'wp-chip'}>{a.state === 'done' ? `picked up${a.by ? ` by ${a.by}` : ''}` : 'waiting'}</span>
					<span className="wp-grow">
						{a.ticket && !ticket ? <strong>{a.ticket}: </strong> : null}
						{a.text}
					</span>
					<span className="wp-muted">{prettyDate(istDate(a.at))}</span>
				</div>
			))}
			{shown.some((a) => a.state === 'waiting') && (
				<span className="wp-muted">
					Claude Code sees a waiting request in its brief at the next session start, or with <code>wp-brain inbox</code>.
				</span>
			)}
		</div>
	)
}

export function Ask({ ticket, project, onDone }: { ticket?: string; project?: string; onDone: () => void }) {
	const [text, setText] = useState(ticket ? `Plan ${ticket} before standup` : '')
	const [sent, setSent] = useState(false)
	const { busy, error, run } = useAction()
	return (
		<div className="wp-card wp-stack-sm">
			<span className="wp-muted wp-small">
				Goes to <code>bridge/inbox/to-cli/</code>. The skill reads it the next time Claude Code starts, or when you run <code>node cli/wp-brain.mjs inbox</code>.
			</span>
			<textarea className="wp-input" rows={3} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
			{error && <div className="wp-banner wp-small">{error}</div>}
			{sent && <div className="wp-ok-text wp-small">Sent.</div>}
			<div className="wp-row">
				<button className="wp-btn wp-btn-sm wp-btn-primary" disabled={busy || !text.trim() || sent} onClick={() => run(async () => void (await call('bridgeAsk', text, ticket, project), setSent(true)))}>
					<Busy busy={busy} doing="Sending…">
						Send
					</Busy>
				</button>
				<button className="wp-btn wp-btn-sm" onClick={onDone}>
					{sent ? 'Close' : 'Cancel'}
				</button>
			</div>
		</div>
	)
}
