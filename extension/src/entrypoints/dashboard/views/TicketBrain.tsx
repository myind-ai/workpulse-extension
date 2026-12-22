// What Claude Code (or any other device) recorded about this ticket, on the
// ticket: what was asked, what was done, the root cause, the mistakes. The
// entries live in the bridge; this only shows the ones whose key matches the
// ticket (its name, else the tracker link saved in it), and links to the Brain
// for the rest. From here a request about the ticket goes to Claude Code's
// inbox, and its state (waiting / picked up) shows under it.
//
// Checked before writing: TicketLearnings (local learnings, saved here — a
// different store, kept separate so a backup never mixes in the CLI's files)
// and BrainView's EntryCard, Ask and SentAsks, which this reuses.

import { useMemo, useState } from 'react'

import { filter } from '@/core/bridge'
import { enabled } from '@/core/features'
import { spaceTicketKey } from '@/core/links'
import { call } from '@/lib/rpc'
import { useLive } from '@/ui/hooks'

import { Ask, EntryCard, SentAsks } from './BrainView'

export function TicketBrain({ space }: { space: { name: string; tabs?: { url: string; title?: string }[] } }) {
	// The key in the name, else the tracker link saved in the ticket: Claude Code writes by key.
	const key = spaceTicketKey(space)
	const [asking, setAsking] = useState(false)
	const on = enabled('BRAIN') && enabled('BRIDGE_SYNC') && !!key
	const { data } = useLive(() => (on ? call('bridge') : Promise.resolve(null)), [on])
	const entries = useMemo(() => (data && key ? filter(data.entries, { ticket: key }) : []), [data, key])
	if (!on || !data?.ready) return null

	const open = (k: string) => (location.hash = `#/brain/${k}`)
	return (
		<section className="wp-card wp-stack-sm">
			<div className="wp-between">
				<span className="wp-eyebrow">From Claude Code and the Brain</span>
				<span className="wp-row wp-small">
					<button className="wp-action" onClick={() => setAsking(true)}>
						Ask Claude Code about {key}
					</button>
					<a className="wp-link" href={`#/brain/${key}`}>
						Open {key} in the Brain →
					</a>
				</span>
			</div>
			{asking && key && <Ask ticket={key} onDone={() => setAsking(false)} />}
			<SentAsks asks={data.asks ?? []} ticket={key ?? undefined} />
			{!entries.length ? (
				<span className="wp-muted wp-small">
					Nothing recorded for {key} yet. The <code>workpulse-brain</code> skill writes what was asked, done and learned at the end of a session.
				</span>
			) : (
				entries.slice(0, 8).map((e) => <EntryCard key={e.id} e={e} onTicket={open} onProject={() => (location.hash = '#/brain')} />)
			)}
		</section>
	)
}
