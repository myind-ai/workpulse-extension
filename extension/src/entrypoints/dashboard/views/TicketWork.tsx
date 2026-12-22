// The hours on a ticket and everything that happened to it, in one order: what
// you logged, what Claude Code did, the links, the notes, the Brain's entries.
// Checked first: TicketBrain and TicketNotes each show one of these on its own
// and stay as they are; nothing put them on one line of time or added the hours.

import { useState } from 'react'

import type { BridgeEntry } from '@/core/bridge'
import { MOMENT_LABEL, timelineByDay, type Moment } from '@/core/ticket-work'
import { fmtMinutes, istDate, istTime, prettyDate } from '@/core/time'
import { call } from '@/lib/rpc'
import { Fold } from '@/ui/Fold'
import { useAction, useLive } from '@/ui/hooks'

export function TicketWork({ id, brain }: { id: string; brain: BridgeEntry[] }) {
	const { data, reload } = useLive(() => call('ticketWork', id), [id])
	const [minutes, setMinutes] = useState('30')
	const [text, setText] = useState('')
	const { busy, error, run } = useAction()
	if (!data) return null
	const { hours: h, key } = data
	const moments: Moment[] = [...data.moments, ...brain.map((e): Moment => ({ at: e.at, kind: 'brain', text: e.title }))]
	const log = () =>
		run(async () => {
			await call('logOnTicket', id, Number(minutes), text)
			setText('')
			await reload()
		})

	return (
		<section className="wp-card wp-stack-sm" data-wp="ticket-work">
			<div className="wp-between">
				<span className="wp-eyebrow">Time</span>
				{h.total > 0 && (
					<span className="wp-small">
						<strong className="wp-num">{fmtMinutes(h.total)}</strong>
						<span className="wp-muted">
							{' '}
							over {h.days} day{h.days === 1 ? '' : 's'}
							{h.claude > 0 && ` · you ${fmtMinutes(h.yours)} · Claude Code ${fmtMinutes(h.claude)}`}
							{h.unsent > 0 && ` · ${fmtMinutes(h.unsent)} not in the timesheet`}
						</span>
					</span>
				)}
			</div>
			{key ? (
				<form
					className="wp-row-wrap wp-small"
					onSubmit={(e) => {
						e.preventDefault()
						void log()
					}}
				>
					<input className="wp-input wp-sm wp-num" style={{ width: 70 }} type="number" min={1} max={720} value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutes" />
					<span className="wp-muted">min</span>
					<input className="wp-input wp-sm wp-grow" style={{ minWidth: 180 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={`What you did on ${key}`} aria-label="What you did" />
					<button className="wp-btn wp-btn-sm wp-btn-primary" disabled={busy || !text.trim() || !(Number(minutes) > 0)}>
						Log it today
					</button>
				</form>
			) : (
				<span className="wp-muted wp-small">Put a key like PAY-123 in the ticket's name to log time here and see its hours.</span>
			)}
			{error && <span className="wp-error wp-small">{error}</span>}

			{h.sessions.length > 0 && (
				<Fold title="Claude Code sessions" count={h.sessions.length}>
					<div className="wp-stack-sm wp-small wp-scroll-sm" data-wp="claude-sessions">
						{h.sessions.map((s) => (
							<div key={`${s.from}-${s.to}`} className="wp-between">
								<span>
									{prettyDate(istDate(s.from))} · {istTime(s.from)}–{istTime(s.to)} <span className="wp-muted">{s.text}</span>
								</span>
								<span className="wp-num">{fmtMinutes(s.minutes)}</span>
							</div>
						))}
					</div>
				</Fold>
			)}
			{moments.length > 0 && (
				<Fold title="Everything on this ticket, in order" count={moments.length}>
					<div className="wp-stack-sm wp-small wp-scroll" data-wp="ticket-timeline">
						{timelineByDay(moments).map((d) => (
							<div key={d.date} className="wp-stack-sm">
								<span className="wp-eyebrow">{prettyDate(d.date)}</span>
								{d.moments.map((m, i) => (
									<div key={`${m.at}-${i}`} className="wp-between">
										<span style={{ minWidth: 0 }}>
											<span className="wp-muted wp-num">{istTime(m.at)}</span> <span className="wp-chip">{MOMENT_LABEL[m.kind]}</span>{' '}
											{m.href ? (
												<a className="wp-link" href={m.href} target="_blank" rel="noreferrer">
													{m.text}
												</a>
											) : m.text.length > 180 ? (
												`${m.text.slice(0, 180)}…`
											) : (
												m.text
											)}
										</span>
										{m.minutes != null && <span className="wp-num">{fmtMinutes(m.minutes)}</span>}
									</div>
								))}
							</div>
						))}
					</div>
				</Fold>
			)}
		</section>
	)
}
