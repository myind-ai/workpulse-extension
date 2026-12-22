// Settings → "More from the maker". A plain list of links, on a page you chose
// to open, under the Support card it belongs with.
//
// Reuses the Support card's pieces (wp-card, wp-eyebrow, wp-link, wp-btn) — the
// Support card itself (Backup.tsx) is about WorkPulse, so this sits next to it
// rather than inside it. The footer link (Footer.tsx) lands here and can be
// hidden from here; nothing else in the extension shows these apps.

import { useState } from 'react'

import { MORE_APPS, MORE_APPS_FOOT_KEY, moreAppUrl } from '@/core/more-apps'

export const footLinkHidden = (): boolean => {
	try {
		return localStorage.getItem(MORE_APPS_FOOT_KEY) === 'off'
	} catch {
		return false
	}
}

export function MoreApps() {
	const [hidden, setHidden] = useState(footLinkHidden)
	const toggle = () => {
		const next = !hidden
		setHidden(next)
		try {
			if (next) localStorage.setItem(MORE_APPS_FOOT_KEY, 'off')
			else localStorage.removeItem(MORE_APPS_FOOT_KEY)
		} catch {
			// Nothing to remember it with; the link shows again next time.
		}
		window.dispatchEvent(new Event('wp-more-apps'))
	}

	return (
		<section className="wp-card wp-stack-sm" data-wp-section data-wp-keywords="more-apps maker other apps products" id="more-apps">
			<div className="wp-between">
				<span className="wp-eyebrow">More from the maker</span>
				<button className="wp-action wp-muted wp-small" onClick={toggle} data-more-apps-toggle>
					{hidden ? 'Show the footer link' : 'Hide the footer link'}
				</button>
			</div>
			<p className="wp-muted wp-small" style={{ marginBottom: 0 }}>
				Other things the person who made WorkPulse has built. Plain links: nothing is tracked from here.
			</p>
			<ul className="wp-stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
				{MORE_APPS.map((app) => (
					<li key={app.id} className="wp-more-app" data-app={app.id}>
						<a className="wp-link" href={moreAppUrl(app, app.id)} target="_blank" rel="noreferrer">
							<strong>{app.name}</strong>
						</a>
						<span className="wp-muted wp-small"> · {app.platform}</span>
						<div className="wp-muted wp-small">{app.line}</div>
					</li>
				))}
			</ul>
		</section>
	)
}
