// The three moments outside the working loop, on the Today page only:
// welcome back after days away, the first time it paid off, and — after a week
// of real use — one ask for a Web Store review.
//
// One at a time, never a notification, never a forced card, and each has its
// own switch under Settings → Reminders. The rules are in core/engage.ts.

import { reviewUrl } from '@/core/engage'
import { call } from '@/lib/rpc'
import { useAction, useLive } from '@/ui/hooks'

/** Installed from the Web Store? Chrome adds `update_url` to a Store copy's manifest; an unpacked one has none. */
const fromStore = () => {
	try {
		return !!(chrome.runtime.getManifest() as { update_url?: string }).update_url
	} catch {
		return false
	}
}

const EYEBROW = { back: 'Welcome back', first: 'Your first entry is in', rate: 'A review, if it helped' } as const

export function Moments() {
	const { data, reload } = useLive(() => call('engagement', fromStore()))
	const { busy, run } = useAction()
	if (!data) return null

	const answer = (a: 'close' | 'rated' | 'later' | 'never') => run(async () => void (await call('answerEngagement', data.kind, a), await reload()))

	return (
		<section className="wp-card wp-stack-sm" data-moment={data.kind}>
			<div className="wp-between">
				<span className="wp-eyebrow">{EYEBROW[data.kind]}</span>
				{data.kind === 'rate' ? (
					<button className="wp-action wp-muted wp-small" disabled={busy} onClick={() => answer('never')}>
						Don't ask again
					</button>
				) : (
					<button className="wp-action wp-muted wp-small" disabled={busy} onClick={() => answer('close')}>
						Close
					</button>
				)}
			</div>
			<p className="wp-small" style={{ marginBottom: 0 }}>
				{data.text}
			</p>
			<div className="wp-row-wrap">
				{data.kind === 'back' && (
					<a className="wp-btn wp-btn-sm wp-btn-primary" href="#/review" onClick={() => void call('answerEngagement', 'back', 'close')}>
						Open Review
					</a>
				)}
				{data.kind === 'first' && (
					<a className="wp-btn wp-btn-sm wp-btn-primary" href="#/review" onClick={() => void call('answerEngagement', 'first', 'close')}>
						See it in Review
					</a>
				)}
				{data.kind === 'rate' && (
					<>
						<a
							className="wp-btn wp-btn-sm wp-btn-primary"
							href={reviewUrl(chrome.runtime.id)}
							target="_blank"
							rel="noreferrer"
							onClick={() => void call('answerEngagement', 'rate', 'rated').then(reload)}
						>
							Write a review
						</a>
						<button className="wp-btn wp-btn-sm wp-btn-ghost" disabled={busy} onClick={() => answer('later')}>
							Not now
						</button>
					</>
				)}
			</div>
		</section>
	)
}
