// A year of days, the way GitHub draws them: one column per week, Monday at
// the top. Shade follows the hours logged, so a thin week is visible at a
// glance — and clicking a day opens its review, which doubles as the filter
// for looking back at yesterday or any other day.
//
// The axes are the point. A grid of squares with no months on it tells you
// that some weeks were thin and not which ones, so the month each column
// starts in is labelled across the top and the weekdays down the side. Today
// is ringed, because "where am I in this" is the first question anyone asks.

import { fmtMinutes, istWeekday, prettyDate } from '@/core/time'

export interface Day {
	date: string
	minutes: number
	status: string
	isOff: boolean
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Mon, Wed and Fri only: seven labels at this size is a smudge. */
const WEEKDAYS = ['Mon', '', 'Wed', '', 'Fri', '', '']

/** Five steps against the day's target, so the scale means the same for everyone. */
function shade(minutes: number, targetMinutes: number): string {
	if (minutes <= 0) return 'var(--wp-border)'
	const part = minutes / Math.max(1, targetMinutes)
	if (part < 0.25) return 'color-mix(in srgb, var(--wp-accent) 25%, var(--wp-border))'
	if (part < 0.5) return 'color-mix(in srgb, var(--wp-accent) 45%, var(--wp-border))'
	if (part < 0.9) return 'color-mix(in srgb, var(--wp-accent) 70%, var(--wp-border))'
	return 'var(--wp-accent)'
}

export function Heatmap({ days, targetMinutes, onPick, today }: { days: Day[]; targetMinutes: number; onPick?: (date: string) => void; today?: string }) {
	if (!days.length) return null
	// Pad the first week so every column starts on a Monday.
	const lead = (istWeekday(new Date(`${days[0]!.date}T12:00:00Z`).getTime()) + 6) % 7
	const cells: (Day | null)[] = [...Array<null>(lead).fill(null), ...days]
	const weeks: (Day | null)[][] = []
	for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))

	const total = days.reduce((a, d) => a + d.minutes, 0)
	const worked = days.filter((d) => d.minutes > 0).length

	// A month is labelled above the first column that lands in it, so the label
	// sits where the month starts rather than wherever it happens to be widest.
	let last = ''
	const months = weeks.map((week) => {
		const first = week.find((d): d is Day => !!d)
		if (!first) return ''
		const m = first.date.slice(0, 7)
		if (m === last) return ''
		last = m
		return MONTHS[+first.date.slice(5, 7) - 1] ?? ''
	})

	return (
		<div className="wp-stack-sm">
			<div className="wp-between wp-small">
				<span className="wp-muted">
					{fmtMinutes(total)} over {worked} day{worked === 1 ? '' : 's'}
				</span>
				<span className="wp-row wp-muted wp-heat-legend">
					less
					{[0, 0.2, 0.4, 0.7, 1].map((p) => (
						<span key={p} className="wp-heat-key" style={{ background: shade(p * targetMinutes, targetMinutes) }} />
					))}
					more
				</span>
			</div>
			<div className="wp-heat-scroll">
				<div className="wp-heat-side" aria-hidden="true">
					{WEEKDAYS.map((d, i) => (
						<span key={i} className="wp-heat-wd">
							{d}
						</span>
					))}
				</div>
				<div>
					<div className="wp-heat-months" aria-hidden="true">
						{months.map((m, i) => (
							<span key={i} className="wp-heat-month">
								{m}
							</span>
						))}
					</div>
					<div className="wp-heat-grid">
						{weeks.map((week, w) => (
							<div key={w} className="wp-heat-col">
								{Array.from({ length: 7 }, (_, d) => {
									const day = week[d]
									if (!day) return <span key={d} className="wp-heat-cell wp-heat-pad" />
									const title = `${prettyDate(day.date)} · ${day.isOff ? 'day off' : fmtMinutes(day.minutes)}${day.status === 'pushed' ? ' · in Zoho' : ''}`
									const cls = ['wp-heat-cell', day.isOff && 'wp-heat-off', day.status === 'pushed' && 'wp-heat-pushed', day.date === today && 'wp-heat-today'].filter(Boolean).join(' ')
									return (
										<button
											key={d}
											type="button"
											title={title}
											aria-label={title}
											disabled={!onPick}
											onClick={() => onPick?.(day.date)}
											className={cls}
											style={day.isOff ? undefined : { background: shade(day.minutes, targetMinutes) }}
										/>
									)
								})}
							</div>
						))}
					</div>
				</div>
			</div>
		</div>
	)
}
