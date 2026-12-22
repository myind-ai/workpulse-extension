// "Report a problem": what will be in the report, shown and editable before it is
// copied. Nothing is sent from here — you paste it where you want it.

import { useState } from 'react'

import { call } from '@/lib/rpc'
import { copyText, useAction } from '@/ui/hooks'

/** A Web Store install has the Store's update address; a folder loaded by hand has none. */
const fromStore = () => /clients2\.google\.com/.test(chrome.runtime.getManifest?.().update_url ?? '')

export function Diagnostics({ reportUrl }: { reportUrl: string }) {
	const [text, setText] = useState<string | null>(null)
	const [copied, setCopied] = useState(false)
	const { busy, error, run } = useAction()

	if (text == null)
		return (
			<div className="wp-row-wrap wp-small">
				<button className="wp-btn wp-btn-sm" disabled={busy} data-wp="diagnostics" onClick={() => run(async () => setText(await call('diagnostics', navigator.userAgent, chrome.runtime.getManifest?.().version ?? '', fromStore())))}>
					Prepare a problem report
				</button>
				<span className="wp-muted">Shows you what it holds first. Nothing is sent.</span>
				{error && <span className="wp-error">{error}</span>}
			</div>
		)

	return (
		<div className="wp-stack-sm wp-small">
			<span className="wp-muted">Settings and counts only. Email and web addresses, ticket keys and tokens in error lines are taken out. Read it, change anything, then copy it.</span>
			<textarea className="wp-textarea" rows={14} aria-label="Problem report" value={text} onChange={(e) => setText(e.target.value)} style={{ fontFamily: 'var(--wp-mono, ui-monospace, monospace)', fontSize: 12 }} />
			<div className="wp-row-wrap">
				<button
					className="wp-btn wp-btn-sm wp-btn-primary"
					onClick={() =>
						run(async () => {
							await copyText(text)
							setCopied(true)
							setTimeout(() => setCopied(false), 2000)
						})
					}
				>
					{copied ? 'Copied' : 'Copy it'}
				</button>
				<a className="wp-btn wp-btn-sm" href={reportUrl} target="_blank" rel="noreferrer">
					Open a new issue ↗
				</a>
				<button className="wp-btn wp-btn-sm wp-btn-ghost" onClick={() => setText(null)}>
					Close
				</button>
			</div>
			{error && <span className="wp-error">{error}</span>}
		</div>
	)
}
