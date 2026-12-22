// The Undo that appears where you are looking, for a few seconds after a save or
// a delete. The button itself is `Undo`; this only decides when to show it.
// Checked first: Undo.tsx (reused here) sits in the page beside a list, which is
// out of sight when the row you deleted was further down.

import { useEffect, useState } from 'react'

import { call } from '@/lib/rpc'
import { useLive } from '@/ui/hooks'
import { Undo } from '@/ui/Undo'

const SHOW_MS = 12_000

export function UndoToast() {
	const { data } = useLive(() => call('undoable'))
	const at = data?.at ?? 0
	const [until, setUntil] = useState(0)
	useEffect(() => {
		if (!at) {
			// Undone, or too old: long enough to read "Put back.", then away.
			const t = setTimeout(() => setUntil(0), 2500)
			return () => clearTimeout(t)
		}
		// Something from before this page opened is not news.
		const left = at + SHOW_MS - Date.now()
		if (left <= 0) return
		setUntil(at)
		const t = setTimeout(() => setUntil(0), left)
		return () => clearTimeout(t)
	}, [at])
	if (!until) return null
	return (
		<div className="wp-undo-toast" role="status" data-wp="undo-toast">
			<Undo first={data ?? undefined} />
			<button className="wp-icon-btn" title="Hide" aria-label="Hide" onClick={() => setUntil(0)}>
				✕
			</button>
		</div>
	)
}
