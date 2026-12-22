// The phone's way around: four places and the one thing you do most, under the
// thumb. Shown below 560 px only, where the sidebar's links are hidden.

import { useEffect, useState } from 'react'

const TABS = [
	{ id: 'today', label: 'Today' },
	{ id: 'links', label: 'Work' },
	{ id: 'log', label: 'Log' },
	{ id: 'review', label: 'Review' },
	{ id: 'more', label: 'More' },
] as const

export function BottomNav({ view, pages, alerts, onLog }: { view: string; pages: readonly { id: string; label: string; blurb: string }[]; alerts: number; onLog: () => void }) {
	const [more, setMore] = useState(false)
	// Any navigation puts the sheet away.
	useEffect(() => setMore(false), [view])
	const direct = TABS.some((t) => t.id === view)
	return (
		<>
			{more && (
				<div className="wp-more" role="dialog" aria-label="All pages">
					{pages
						.filter((p) => !TABS.some((t) => t.id === p.id))
						.map((p) => (
							<a key={p.id} className="wp-nav" href={`#/${p.id}`} aria-current={view === p.id ? 'page' : undefined} onClick={() => setMore(false)}>
								{p.label}
							</a>
						))}
				</div>
			)}
			<nav className="wp-bottom" aria-label="Main">
				{TABS.map((t) =>
					t.id === 'log' ? (
						<button key={t.id} className="wp-bottom-log" onClick={onLog}>
							{t.label}
						</button>
					) : t.id === 'more' ? (
						<button key={t.id} className="wp-bottom-item" aria-expanded={more} data-on={more || !direct} onClick={() => setMore((m) => !m)}>
							{t.label}
						</button>
					) : (
						<a key={t.id} className="wp-bottom-item" href={`#/${t.id}`} aria-current={view === t.id ? 'page' : undefined} data-on={view === t.id && !more}>
							{t.label}
							{t.id === 'review' && alerts > 0 && <span className="wp-count">{alerts}</span>}
						</a>
					),
				)}
			</nav>
		</>
	)
}
