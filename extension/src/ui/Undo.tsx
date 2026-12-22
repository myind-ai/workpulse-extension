// "That was not what I meant."
//
// One line, wherever something was just done, offering to put it back. It
// appears only when there is something to undo and only for a few minutes,
// because an Undo button that is always there is a button nobody reads.

import { useState } from 'react'

import { call } from '@/lib/rpc'
import { useAction, useLive } from '@/ui/hooks'

export function Undo({ onUndone, first }: { onUndone?: () => Promise<unknown> | void; /** What the caller already knows, so the label is there from the first frame. */ first?: { label: string; at: number } }) {
	const { data: live, reload } = useLive(() => call('undoable'))
	const data = live ?? first
	const [said, setSaid] = useState('')
	const { busy, error, run } = useAction()
	if (said) return <span className="wp-ok-text wp-small">{said}</span>
	if (error) return <span className="wp-error wp-small">{error}</span>
	if (!data) return null

	return (
		<button
			className="wp-action wp-small"
			disabled={busy}
			title="Put it back as it was"
			onClick={() =>
				run(async () => {
					const r = await call('undo')
					setSaid(r ? 'Put back.' : 'Too late to undo that one.')
					setTimeout(() => setSaid(''), 2500)
					await reload()
					await onUndone?.()
				})
			}
		>
			↩ {data.label}
		</button>
	)
}
