// What to paste into a bug report, with the private parts taken out.
//
// Shown before it is copied and editable, because "trust us, it is anonymous" is
// not something to ask of someone. Built from settings that are choices, not
// from anything written: no entry, ticket, note or page address is read here,
// and the error lines are cleaned as well, since Zoho puts names in those.

/** Takes out what could name a person, a company or a key. Order matters: tokens before words. */
export function redact(text: string): string {
	return text
		.replace(/\b(gh[pousr]_|github_pat_|sk-|sbp_|xox[abpr]-|1000\.)[A-Za-z0-9_.-]{8,}/g, '[token]')
		.replace(/\bBearer\s+\S+/gi, 'Bearer [token]')
		.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
		.replace(/\bhttps?:\/\/[^\s"'<>)]+/gi, (u) => (/^https?:\/\/(people|accounts)\.zoho\.[a-z.]+/i.test(u) ? `${u.match(/^https?:\/\/[^/]+/i)![0]}/…` : '[address]'))
		.replace(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g, '[ticket]')
		.replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[id]')
		.replace(/\b[\w.-]+\/[\w.-]+(?=\b.*(repo|branch|not found))/gi, '[repo]')
		.replace(/\d{7,}/g, '[number]')
}

export interface DiagnosticsInput {
	version: string
	browser: string
	storeInstall: boolean
	at: string
	facts: [string, string | number | boolean | undefined][]
	errors: [string, string | undefined][]
}

/** "Chrome 143 on macOS": enough to reproduce, not enough to recognise. */
export function browserLine(ua: string): string {
	const chrome = /Chrom(?:e|ium)\/(\d+)/.exec(ua)?.[1]
	const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'an unknown system'
	return `${chrome ? `Chrome ${chrome}` : 'A browser'} on ${os}`
}

export function diagnosticsText(i: DiagnosticsInput): string {
	const yes = (v: string | number | boolean | undefined) => (v === true ? 'yes' : v === false ? 'no' : v === undefined || v === '' ? '—' : String(v))
	const errors = i.errors.filter(([, e]) => e)
	return [
		`WorkPulse ${i.version} (${i.storeInstall ? 'Web Store' : 'loaded by hand'})`,
		i.browser,
		`Taken ${i.at}`,
		'',
		...i.facts.map(([k, v]) => `${k}: ${redact(yes(v))}`),
		'',
		errors.length ? 'Last errors:' : 'No errors recorded.',
		...errors.map(([k, e]) => `- ${k}: ${redact(e!).slice(0, 300)}`),
	].join('\n')
}
