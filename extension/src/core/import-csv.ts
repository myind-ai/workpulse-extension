// Bringing in hours tracked somewhere else: the CSV Toggl Track and Clockify
// give you from their detailed report. Nothing is uploaded; the file is read in
// the page.
//
// The trap is the date. Clockify writes it the way your profile is set, so
// 03/04/2026 is two different days. The file usually settles it (a 22 can only
// be a day); when it does not, this says so and the person picks, rather than
// a month of work landing on the wrong days without a word.

import { atIst } from './time'

/** RFC 4180: quoted fields may hold commas, newlines and doubled quotes. */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = []
	let row: string[] = []
	let cell = ''
	let quoted = false
	const src = text.replace(/^\uFEFF/, '')
	for (let i = 0; i < src.length; i++) {
		const c = src[i]
		if (quoted) {
			if (c !== '"') cell += c
			else if (src[i + 1] === '"') {
				cell += '"'
				i++
			} else quoted = false
		} else if (c === '"') quoted = true
		else if (c === ',') {
			row.push(cell)
			cell = ''
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && src[i + 1] === '\n') i++
			row.push(cell)
			if (row.some((x) => x.trim())) rows.push(row)
			row = []
			cell = ''
		} else cell += c
	}
	row.push(cell)
	if (row.some((x) => x.trim())) rows.push(row)
	return rows
}

export type DateOrder = 'ymd' | 'dmy' | 'mdy'

export interface ImportRow {
	date: string
	from: number
	to: number
	text: string
	project: string
}

export interface ImportRead {
	source: 'Toggl Track' | 'Clockify'
	rows: ImportRow[]
	order: DateOrder
	/** The dates could be read either way: ask before importing. */
	ambiguous: boolean
	/** Lines that could not be used, by line number in the file. */
	skipped: { line: number; why: string }[]
}

const parts = (s: string) => s.trim().split(/[-/.]/).map(Number)

/** Which way round the file writes its dates, from every date in it. */
export function dateOrder(dates: string[]): { order: DateOrder; ambiguous: boolean } {
	const all = dates.map(parts).filter((p) => p.length === 3 && p.every(Number.isFinite))
	if (all.length && all.every((p) => p[0] > 31)) return { order: 'ymd', ambiguous: false }
	if (all.some((p) => p[0] > 12)) return { order: 'dmy', ambiguous: false }
	if (all.some((p) => p[1] > 12)) return { order: 'mdy', ambiguous: false }
	return { order: 'dmy', ambiguous: all.some((p) => p[0] !== p[1]) }
}

function toDate(s: string, order: DateOrder): string | null {
	const p = parts(s)
	if (p.length !== 3 || !p.every(Number.isInteger)) return null
	const [y, m, d] = p[0] > 31 ? p : order === 'mdy' ? [p[2], p[0], p[1]] : [p[2], p[1], p[0]]
	const date = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
	const real = new Date(`${date}T00:00:00Z`)
	// 31 February parses to 3 March; the round trip catches it.
	return y > 2000 && !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === date ? date : null
}

/** "09:30", "09:30:15", "9:30 AM" → "09:30". */
function toTime(s: string): string | null {
	const m = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?m?\.?\s*$/i.exec(s)
	if (!m) return null
	let h = Number(m[1])
	const half = m[3]?.toLowerCase()
	if (half && (h < 1 || h > 12)) return null
	if (half === 'p' && h < 12) h += 12
	if (half === 'a' && h === 12) h = 0
	return h < 24 && Number(m[2]) < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : null
}

export function readTimesheetCsv(text: string, force?: DateOrder): ImportRead {
	const [head, ...lines] = parseCsv(text)
	const cols = (head ?? []).map((h) => h.trim().toLowerCase())
	const col = (...names: string[]) => cols.findIndex((c) => names.includes(c))
	const at = { d1: col('start date'), t1: col('start time'), d2: col('end date', 'stop date'), t2: col('end time', 'stop time'), text: col('description'), project: col('project'), task: col('task') }
	if (at.d1 < 0 || at.t1 < 0 || at.d2 < 0 || at.t2 < 0) throw new Error('That is not a detailed report from Toggl Track or Clockify. It needs start and end dates and times.')
	const source = cols.some((c) => c.startsWith('duration (') || c === 'billable amount' || c.startsWith('billable rate')) ? 'Clockify' : 'Toggl Track'

	const guess = dateOrder(lines.flatMap((l) => [l[at.d1] ?? '', l[at.d2] ?? '']))
	const order = force ?? guess.order
	const rows: ImportRow[] = []
	const skipped: ImportRead['skipped'] = []
	lines.forEach((l, i) => {
		const skip = (why: string) => void skipped.push({ line: i + 2, why })
		const get = (n: number) => (n < 0 ? '' : (l[n] ?? '').trim())
		const [d1, d2, t1, t2] = [toDate(get(at.d1), order), toDate(get(at.d2), order), toTime(get(at.t1)), toTime(get(at.t2))]
		if (!d1 || !d2 || !t1 || !t2) return skip('the date or time could not be read')
		const [from, to] = [atIst(d1, t1), atIst(d2, t2)]
		if (to <= from) return skip('it ends before it starts, or is under a minute')
		if (to - from > 16 * 3_600_000) return skip('it runs longer than 16 hours')
		const project = get(at.project)
		rows.push({ date: d1, from, to, text: (get(at.text) || get(at.task) || project || 'Imported time').replace(/\s+/g, ' ').slice(0, 500), project })
	})
	rows.sort((a, b) => a.from - b.from)
	return { source, rows, order, ambiguous: !force && guess.ambiguous, skipped }
}
