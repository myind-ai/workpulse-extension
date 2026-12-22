// Which rows of a day can go to Zoho now, and which wait.
//
// One row without a job used to stop the whole push: nothing went, and the
// eight good rows waited on the one bad one. The rows that are ready go; the
// rows that are not stay pending with the reason, and the entries behind them
// stay unsynced so the next push offers them again.

export interface PushRow {
	jobId?: string
	minutes: number
	/** The entries this row was built from, when the caller knows them. */
	uids?: string[]
}

export interface HeldRow {
	/** Index in the rows passed in. */
	index: number
	reason: string
}

export interface ReadySplit<R> {
	ready: { row: R; index: number }[]
	held: HeldRow[]
	/** The entries that may be marked as sent once the ready rows are taken. */
	syncUids: string[]
}

/** Why a row cannot be sent yet, or null when it can. */
export function heldReason(r: PushRow): string | null {
	if (!r.jobId) return 'needs a job'
	if (!(r.minutes > 0)) return 'has no time on it'
	return null
}

/**
 * Splits the rows. `uids` are every entry the push covers; `jobless` are the
 * ones with no job of their own, used to tell which entries a held row stands
 * for when the rows do not carry their own uids.
 */
export function splitReady<R extends PushRow>(rows: R[], uids: string[], jobless: Set<string> = new Set()): ReadySplit<R> {
	const ready: ReadySplit<R>['ready'] = []
	const held: HeldRow[] = []
	rows.forEach((row, index) => {
		const reason = heldReason(row)
		if (reason) held.push({ index, reason })
		else ready.push({ row, index })
	})
	if (!held.length) return { ready, held, syncUids: uids }
	const keep = new Set<string>()
	for (const h of held) {
		const own = rows[h.index].uids
		// A row that names its entries holds back exactly those. One that does not
		// (an older caller) holds back the entries that have no job — the only ones
		// that could have made a job-less row.
		for (const u of own ?? [...jobless]) keep.add(u)
	}
	return { ready, held, syncUids: uids.filter((u) => !keep.has(u)) }
}

/** "row 2 needs a job; row 4 has no time on it" — numbered the way Review shows them. */
export function heldList(held: HeldRow[]): string {
	return held.map((h) => `row ${h.index + 1} ${h.reason}`).join('; ')
}

/** The one line a push reports: "Pushed 3, held back 1: row 2 needs a job." */
export function pushLine(pushed: number, held: HeldRow[]): string {
	if (!held.length) return `Pushed ${pushed}.`
	if (!pushed) return `Nothing pushed — held back ${held.length}: ${heldList(held)}. Pick a job in Review, or set a default task in Settings.`
	return `Pushed ${pushed}, held back ${held.length}: ${heldList(held)}.`
}
