// The week, not just today: push everything still waiting in one go, then say
// plainly which days came out under a full one.
//
// Pushing a day tells you Zoho took it. It does not tell you the day was six
// hours long — and a short day only ever surfaces weeks later, as a query from
// somebody who was not there. The arithmetic is three lines and nobody does it
// by hand, so it is done here, straight after the push, while the two missing
// hours are still rememberable.

import { useState } from 'react'

import type { WeekPush } from '@/background/review-commands'
import { fmtMinutes, prettyDate } from '@/core/time'
import { call } from '@/lib/rpc'
import { Busy } from '@/ui/Busy'
import { useAction, useLive } from '@/ui/hooks'

export function WeekSheet({ canPush, date }: { canPush: boolean; date?: string }) {
	// The week of the day being reviewed, not of today: on Monday the week you
	// still owe is last week, and that is exactly when you come looking.
	const { data: w } = useLive(() => call('weekSheet', date), [date])
	const [result, setResult] = useState<WeekPush | null>(null)
	const { busy, error, run } = useAction()
	if (!w) return null

	const left = w.remaining.length
	return (
		<section className="wp-card wp-stack-sm">
			<div className="wp-between">
				<span className="wp-eyebrow">This week · {prettyDate(w.from)} to {prettyDate(w.to)}</span>
				{canPush && (
					<span className="wp-row">
						{!!left && (
							<button
								className="wp-btn wp-btn-sm wp-btn-primary"
								disabled={busy}
								onClick={() => run(async () => setResult((await call('pushWeek', date)) ?? null))}
							>
								<Busy busy={busy} doing="Pushing the week…">
									Push {left} day{left === 1 ? '' : 's'} to Zoho
								</Busy>
							</button>
						)}
						{/* A month logged and none of it sent is the normal case after a
						    catch-up, and clicking week by week is how a week gets missed. */}
						<button className="wp-btn wp-btn-sm" disabled={busy} onClick={() => run(async () => setResult((await call('pushPending')) ?? null))}>
							<Busy busy={busy} doing="Pushing everything…">
								Push everything waiting
							</Busy>
						</button>
					</span>
				)}
			</div>

			<p className="wp-small" style={{ margin: 0 }}>
				{w.line}
			</p>

			<div className="wp-timeline">
				{w.days.map((d) => (
					<div key={d.date} className="wp-tl-item">
						<span className="wp-muted">{prettyDate(d.date)}</span>
						<span className="wp-row-wrap">
							<span className="wp-num">{fmtMinutes(d.loggedMinutes)}</span>
							{d.off ? (
								<span className="wp-chip">Day off</span>
							) : d.pendingMinutes > 0 ? (
								<span className="wp-chip wp-chip-warn">{fmtMinutes(d.pendingMinutes)} not in Zoho</span>
							) : d.loggedMinutes > 0 ? (
								<span className="wp-chip wp-chip-ok">
									<span className="wp-dot" /> Logged
								</span>
							) : null}
						</span>
						<span className="wp-row">
							{d.shortMinutes > 0 ? (
								<>
									<span className="wp-warn-text wp-num">{fmtMinutes(d.shortMinutes)} short</span>
									{/* Short is only useful if filling it is one click away. */}
									<a className="wp-link wp-small" href={`#/review/${d.date}`}>
										Fill it
									</a>
								</>
							) : (
								!d.off && <span className="wp-muted wp-small">Full</span>
							)}
						</span>
					</div>
				))}
			</div>

			{/* The CLI is a one-way street: without this, a push it asked for that
			    Zoho refused would fail where nobody can see it. */}
			{w.cliPush && (
				<div className={w.cliPush.status === 'pushed' || w.cliPush.status === 'nothing' ? 'wp-muted wp-small' : 'wp-error'}>
					Asked from the CLI: {w.cliPush.message ?? w.cliPush.status}
				</div>
			)}
			{!left && <div className="wp-ok-text wp-small">Every day this week is in Zoho.</div>}
			{result?.status === 'nothing' && <div className="wp-muted wp-small">{result.message}</div>}
			{result?.status === 'failed' && <div className="wp-error">{result.message}</div>}
			{/* A push can now cover weeks, so name the days it actually sent. */}
			{result && result.days.length > 0 && (
				<div className="wp-small wp-muted">
					{result.days.map((d) => `${prettyDate(d.date)} ${d.status}`).join(' · ')}
				</div>
			)}
			{error && <div className="wp-error">{error}</div>}
		</section>
	)
}
