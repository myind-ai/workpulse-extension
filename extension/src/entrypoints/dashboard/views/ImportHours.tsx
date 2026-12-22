// Hours from Toggl Track or Clockify, brought into Review. The file is read in
// this page; what it will do is said before the button that does it.

import { useState } from 'react'

import type { ImportResult } from '@/background/ledger-commands'
import { readTimesheetCsv, type DateOrder, type ImportRead } from '@/core/import-csv'
import { fmtMinutes, prettyDate } from '@/core/time'
import { call } from '@/lib/rpc'
import { Busy } from '@/ui/Busy'
import { Fold } from '@/ui/Fold'
import { useAction } from '@/ui/hooks'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function said(r: ImportResult): string {
	const out = [r.added ? `Added ${plural(r.added, 'entry', 'entries')} (${fmtMinutes(r.minutes)}) over ${plural(r.days, 'day')}.` : 'Nothing new to add.']
	if (r.overlapped) out.push(`${plural(r.overlapped, 'row')} overlapped time already logged; only the free part went in.`)
	if (r.sent) out.push(`${plural(r.sent, 'row')} left out: that day's timesheet is already done.`)
	if (r.future) out.push(`${plural(r.future, 'row')} left out: not finished yet.`)
	return out.join(' ')
}

export function ImportHours({ onDone }: { onDone: () => Promise<unknown> }) {
	const [raw, setRaw] = useState('')
	const [read, setRead] = useState<ImportRead | null>(null)
	const [sent, setSent] = useState(true)
	const [result, setResult] = useState('')
	const { busy, error, run } = useAction()

	const load = (text: string, order?: DateOrder) => {
		setResult('')
		setRaw(text)
		setRead(readTimesheetCsv(text, order))
	}
	const days = read ? [...new Set(read.rows.map((r) => r.date))].sort() : []
	const minutes = read?.rows.reduce((n, r) => n + Math.round((r.to - r.from) / 60_000), 0) ?? 0

	return (
		<div data-wp="import-hours">
			<Fold title="Import from Toggl Track or Clockify">
				<div className="wp-stack-sm wp-small">
					<span className="wp-muted">Export the detailed report as CSV there, then choose the file. It is read here and goes nowhere else.</span>
					<input
						type="file"
						accept=".csv,text/csv"
						aria-label="CSV file"
						disabled={busy}
						onChange={(e) => {
							const f = e.target.files?.[0]
							setRead(null)
							if (f) void run(async () => load(await f.text()))
						}}
					/>
					{read?.ambiguous && (
						<div className="wp-row-wrap">
							<span className="wp-warn-text">Dates like 03/04 can be read two ways. Which is it?</span>
							<button className="wp-btn wp-btn-sm" onClick={() => void run(async () => load(raw, 'dmy'))}>
								Day first
							</button>
							<button className="wp-btn wp-btn-sm" onClick={() => void run(async () => load(raw, 'mdy'))}>
								Month first
							</button>
						</div>
					)}
					{read && !read.ambiguous && (
						<>
							<span>
								<strong>{read.source}</strong>: {plural(read.rows.length, 'row')}, {fmtMinutes(minutes)}
								{days.length > 0 && `, ${prettyDate(days[0])}${days.length > 1 ? ` to ${prettyDate(days.at(-1)!)}` : ''}`}
								{read.skipped.length > 0 && <span className="wp-muted"> · {plural(read.skipped.length, 'line')} skipped (line {read.skipped[0].line}: {read.skipped[0].why})</span>}
							</span>
							<label className="wp-row" style={{ gap: 8 }}>
								<input type="checkbox" checked={sent} onChange={(e) => setSent(e.target.checked)} />
								<span>These hours are already in my timesheet. Keep them for the record, do not send them.</span>
							</label>
							<div>
								<button
									className="wp-btn wp-btn-sm wp-btn-primary"
									disabled={busy || !read.rows.length}
									onClick={() =>
										run(async () => {
											setResult(said(await call('importTimesheet', read.rows, sent)))
											setRead(null)
											await onDone()
										})
									}
								>
									<Busy busy={busy} doing="Importing…">Import {plural(read.rows.length, 'row')}</Busy>
								</button>
							</div>
						</>
					)}
					{result && <span className="wp-ok-text">{result}</span>}
					{error && <span className="wp-error">{error}</span>}
				</div>
			</Fold>
		</div>
	)
}
