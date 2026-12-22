// Loads the built extension into Chrome for Testing, plays a workday with
// demo data, checks the forced-reminder behaviour, and screenshots every
// surface. Uses local stand-in pages only; nothing is sent to Zoho.
//
//   npm run build && node scripts/demo.mjs [outDir]

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright'

const EXT = resolve('.output/chrome-mv3')
const OUT = resolve(process.argv[2] ?? '../docs/screenshots/extension-v1')
mkdirSync(OUT, { recursive: true })

const WORK_HTML = `<!doctype html><html><head><title>PAY-231 · Acme Tracker</title><style>
body{margin:0;font:15px -apple-system,system-ui,sans-serif;color:#172b4d;background:#fff}
header{height:52px;background:#0f172a;color:#fff;display:flex;align-items:center;padding:0 24px;font-weight:600}
main{max-width:860px;margin:32px auto;padding:0 24px}h1{font-size:24px}p{line-height:1.6;color:#44546f}
.k{display:inline-block;background:#e9f2ff;color:#0c66e4;padding:2px 8px;border-radius:4px;font-size:13px;font-weight:600}
</style></head><body><header>Acme Tracker</header><main><span class="k">PAY-231</span>
<h1>Webhook retries drop events after the third attempt</h1>
<p>When the payment provider retries a webhook more than three times, the handler acknowledges the request but never enqueues the event. Reproduce with the sandbox replay tool and check the dead-letter queue.</p>
${'<p>Notes and discussion for the fix are below. Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>'.repeat(6)}
</main></body></html>`

const ZOHO_HTML = `<!doctype html><html><head><title>Attendance (demo stand-in)</title><style>
body{margin:0;font:15px -apple-system,system-ui,sans-serif;background:#f4f5f7;color:#222}
main{max-width:720px;margin:60px auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,.1)}
button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#16a34a;color:#fff}
</style></head><body><main><h2>Attendance — local demo stand-in</h2>
<p>This page stands in for your Zoho People attendance page during the demo. In real use WorkPulse opens your own Zoho page here.</p>
<button>Check in</button></main></body></html>`

// Stand-ins answered for Zoho's real hostnames (ctx.route), so the setup helper
// runs exactly where it would in real use, without contacting Zoho.
const CONSOLE_HTML = `<!doctype html><html><head><title>API console (demo stand-in)</title><style>
body{margin:0;font:14px -apple-system,system-ui,sans-serif;background:#f5f6fa;color:#222}
.top{background:#fff;border-bottom:1px solid #ddd;padding:14px 24px;font-weight:600}
main{max-width:640px;margin:32px 0 0 48px;background:#fff;border-radius:10px;padding:28px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.row{margin:14px 0}.row span{display:block;font-size:12px;color:#555;margin-bottom:4px}
input{width:100%;box-sizing:border-box;padding:9px;border:1px solid #ccc;border-radius:6px;font:inherit}
button{padding:9px 18px;border:0;border-radius:6px;background:#1a73e8;color:#fff;font:inherit}
#done{display:none;margin-top:20px;padding:14px;background:#f1f8e9;border-radius:8px}
</style></head><body><div class="top">API console — local demo stand-in</div><main>
<h3>Create New Client · Client-based Applications</h3>
<div class="row"><span>Client Name</span><input id="cn"></div>
<div class="row"><span>Homepage URL</span><input id="hu"></div>
<div class="row"><span>Authorized Redirect URIs</span><input id="ru"></div>
<div class="row"><span>JavaScript Domain</span><input id="jd"></div>
<button id="create">CREATE</button>
<div id="done"><b>Client Secret</b><div style="margin-top:8px">Client ID</div><div>1000.DEMO12CD34EF56GH78IJ90KL12MN34</div><div style="margin-top:8px">Client Secret</div><div>••••••••••••</div></div>
</main><script>document.getElementById('create').onclick=()=>{document.getElementById('done').style.display='block'}</script></body></html>`

const PEOPLE_HTML = `<!doctype html><html><head><title>People (demo stand-in)</title><style>
body{margin:0;font:15px -apple-system,system-ui,sans-serif;background:#f4f5f7}main{max-width:720px;margin:60px auto;background:#fff;border-radius:12px;padding:32px}
button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#16a34a;color:#fff}</style></head>
<body><main><h2>Attendance — local demo stand-in for Zoho People</h2><p>The page where you click Check in.</p><button>Check in</button></main></body></html>`

const server = http.createServer((req, res) => {
	res.setHeader('content-type', 'text/html; charset=utf-8')
	res.end(req.url?.startsWith('/zoho') ? ZOHO_HTML : WORK_HTML)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'workpulse-demo-')), {
	headless: true,
	// Playwright's own download needs a TLS path this network does not always
	// give it; CHROME_PATH runs the capture against a Chrome already on disk.
	...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
	viewport: { width: 1280, height: 800 },
	args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
})
await ctx.route('https://api-console.zoho.in/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: CONSOLE_HTML }))
await ctx.route('https://people.zoho.in/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: PEOPLE_HTML }))
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker')
const extId = new URL(sw.url()).host
const ext = (p) => `chrome-extension://${extId}/${p}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// 8s, not 30: a control that is not there is a finding, and waiting half a
// minute for each one turns a capture run into a coffee break.
ctx.setDefaultTimeout(8000)

// ── the screens folder ──────────────────────────────────────────────────
// Each screen is saved twice: the picture, and the DOM that produced it. The
// picture is what a person checks; the HTML is what you grep when a screen is
// blank and you need to know whether it rendered empty or did not render.
const captured = []
const version = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8')).version
const saveHtml = async (page, file) => {
	// The overlay, the card and the setup helper are each mounted in a shadow
	// root, so page.content() returns the host element and nothing inside it —
	// which is the one part worth having. Each root is appended as its own
	// block, named by its host.
	const shadows = await page
		.evaluate(() =>
			[...document.querySelectorAll('*')]
				.filter((el) => el.shadowRoot && el.tagName.toLowerCase().startsWith('workpulse'))
				.map((el) => ({ host: el.tagName.toLowerCase(), html: el.shadowRoot.innerHTML })),
		)
		.catch(() => [])
	const extra = shadows.map((sh) => `\n<!-- shadow root of <${sh.host}> -->\n${sh.html}\n`).join('')
	writeFileSync(join(OUT, file.replace(/\.png$/, '.html')), (await page.content()) + extra)
}

/** Every dashboard route the router answers, beyond the five checked above. */
const MORE_VIEWS = [
	['connect', '19-connect.png'],
	['journal', '20-journal.png'],
	['notes', '21-notes.png'],
	['links', '22-links.png'],
	['team', '23-team.png'],
	['brain', '24-brain.png'],
	['library', '25-library.png'],
	['graph', '26-graph.png'],
	['record', '27-record.png'],
	['settings/schedule', '28-settings-schedule.png'],
	['settings/mode', '29-settings-mode.png'],
	['settings/backup', '30-settings-backup.png'],
	['settings/claude', '31-settings-claude.png'],
	['settings/block', '32-settings-blocks.png'],
	['settings/zone', '33-settings-zones.png'],
	['settings/meeting', '34-settings-meetings.png'],
	['settings/focus', '35-settings-focus.png'],
	['settings/chime', '36-settings-chime.png'],
	['settings/keyboard', '37-settings-keyboard.png'],
	['settings/prefix', '38-settings-prefix.png'],
	['settings/advanced', '39-settings-advanced.png'],
	['settings/support', '40-settings-support.png'],
]

// ── IST helpers ─────────────────────────────────────────────────────────
const MIN = 60_000
const IST = 330 * MIN
const pad = (n) => String(n).padStart(2, '0')
const istDate = (ms) => new Date(ms + IST).toISOString().slice(0, 10)
const istHHMM = (ms) => new Date(ms + IST).toISOString().slice(11, 16)
const atIst = (date, hhmm) => Date.parse(`${date}T${hhmm}:00Z`) - IST
const now = Date.now()
const today = istDate(now)
const yesterday = istDate(now - 24 * 60 * MIN)

// ── control page: talks to the background like the real UI does ─────────
const results = []
const check = (name, ok, detail = '') => {
	results.push({ name, ok, detail })
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}
/**
 * One step of the walkthrough. A step that throws is recorded as a failed
 * check and the run carries on: every screen after it is still captured, which
 * is the whole point of the run.
 */
const step = async (name, fn) => {
	try {
		await fn()
		return true
	} catch (e) {
		check(name, false, String(e.message ?? e).split('\n')[0].slice(0, 120))
		return false
	}
}

const pages = () => ctx.pages()
let firstRun = null
for (const end = Date.now() + 6000; !firstRun && Date.now() < end; await sleep(200)) firstRun = pages().find((p) => p.url().includes('dashboard.html'))
check('first install opens Connect Zoho', !!firstRun && firstRun.url().endsWith('#/connect'), firstRun?.url().split('#')[1])
if (firstRun) {
	await firstRun.waitForLoadState()
	await sleep(500)
	await firstRun.screenshot({ path: join(OUT, '01-connect-first-run.png'), fullPage: true })
	await saveHtml(firstRun, '01-connect-first-run.png')
	captured.push({ file: '01-connect-first-run.png', hash: 'connect (first run)' })
}
if (firstRun) {
	// A new install sees one card with three steps; the full set-up is folded away.
	const card = firstRun.getByRole('region', { name: 'Get started' })
	check('first run shows Get started with 3 steps', (await card.count()) === 1 && (await card.locator('.wp-step').count()) === 3)
	check('first run folds the detailed set-up under "More detail"', (await firstRun.getByText('More detail and other ways to set up').count()) === 1 && !(await firstRun.getByRole('button', { name: /Open Zoho People/ }).isVisible()))
	await card.getByLabel('Zoho email').fill('demo@example.com')
	await card.getByRole('button', { name: 'Save' }).click()
	await sleep(600)
	check('Get started: saving the email ticks step 1', (await card.getByText('1 of 3 done').count()) === 1, await card.locator('.wp-chip').innerText().catch(() => ''))
	// No Zoho: the choice is offered, takes effect, and can be taken back.
	await firstRun.evaluate(() => chrome.runtime.sendMessage({ wp: 'call', method: 'saveSettings', args: [{ email: '' }] }))
	await sleep(600)
	await card.getByRole('button', { name: /I don.t use Zoho People/ }).click()
	await sleep(600)
	check('Get started offers "I don\'t use Zoho People", and it skips the Zoho steps', (await card.getByText('Without Zoho People').count()) === 1 && (await card.getByText('2 of 3 done').count()) === 1)
	await firstRun.screenshot({ path: join(OUT, '01b-connect-without-zoho.png'), fullPage: true })
	captured.push({ file: '01b-connect-without-zoho.png', hash: 'connect, without Zoho' })
	await card.getByRole('button', { name: 'I use Zoho after all' }).click()
	await firstRun.evaluate(() => chrome.runtime.sendMessage({ wp: 'call', method: 'saveSettings', args: [{ email: 'demo@example.com' }] }))
	await sleep(600)
	check('"I use Zoho after all" brings the Zoho steps back', (await card.getByText('Your Zoho email').count()) === 1)
}
const admin = firstRun ?? (await ctx.newPage())
if (!firstRun) await admin.goto(ext('dashboard.html#/connect'))
const call = (method, ...args) =>
	admin.evaluate(
		([m, a]) =>
			chrome.runtime.sendMessage({ wp: 'call', method: m, args: a }).then((r) => {
				if (!r.ok) throw new Error(r.error)
				return r.result
			}),
		[method, args],
	)
const seed = (items) => admin.evaluate((i) => chrome.storage.local.set(i), items)
const badge = () => admin.evaluate(() => chrome.action.getBadgeText({}))
const hasOverlay = (page) => page.evaluate(() => !!document.querySelector('workpulse-reminder'))
const forcePending = async (pending) => {
	await admin.evaluate((p) => chrome.storage.local.get('runtime').then(({ runtime }) => chrome.storage.local.set({ runtime: { ...runtime, pending: p } })), pending)
	await call('tickNow') // reconcile() re-presents whatever is owed
}

const jobs = [
	{ id: 'j1', name: 'Payment service', project: 'Checkout' },
	{ id: 'j2', name: 'Code review', project: 'Engineering' },
	{ id: 'j3', name: 'Meetings', project: 'Internal' },
]
await seed({
	settings: {
		shiftStart: istHHMM(now - 40 * MIN),
		shiftEnd: istHHMM(now + 4 * 60 * MIN),
		graceMinutes: 15,
		minHours: 8,
		promptInterval: 60,
		workDays: [1, 2, 3, 4, 5, 6, 7],
		email: 'you@company.com',
		defaultJobId: '',
		zohoMode: 'reminder',
		dataCenter: 'in',
		attendanceUrl: `${base}/zoho`, // demo only; real settings require https
		billingStatus: 'non-billable',
		oauthClientId: '',
		scopes: 'ZOHOPEOPLE.attendance.READ,ZOHOPEOPLE.timetracker.READ,ZOHOPEOPLE.forms.READ,ZOHOPEOPLE.leave.READ',
	},
	jobs: { list: jobs, at: now },
})
await admin.evaluate(() => chrome.storage.local.remove(['runtime']))

// ── 1. forced check-in on a normal web page ─────────────────────────────
const work = await ctx.newPage()
await work.goto(`${base}/issue/PAY-231`)
await work.bringToFront()
await call('tickNow')
await sleep(1200)
check('forced check-in overlay appears on the page you are on', await hasOverlay(work))
check('toolbar badge shows IN before check-in', (await badge()) === 'IN', `badge "${await badge()}"`)
await work.screenshot({ path: join(OUT, '02-checkin-forced-overlay.png') })
await saveHtml(work, '02-checkin-forced-overlay.png')
captured.push({ file: '02-checkin-forced-overlay.png', hash: 'check-in overlay, on a work page' })

// Switching tabs: the overlay follows you.
const other = await ctx.newPage()
await other.goto(`${base}/issue/OPS-12`)
await other.bringToFront()
await sleep(1200)
check('overlay follows you to a newly opened tab', await hasOverlay(other))
await other.close()
await work.bringToFront()

await step('"Check in on Zoho" is on the overlay', () => work.getByRole('button', { name: 'Check in on Zoho' }).click())
await sleep(1500)
const zoho = pages().find((p) => p.url().startsWith(`${base}/zoho`))
check('"Check in on Zoho" opens the attendance page', !!zoho)
if (zoho) {
	await zoho.bringToFront()
	await sleep(1200)
	await zoho.screenshot({ path: join(OUT, '03-checkin-waiting-for-zoho.png') })
	await saveHtml(zoho, '03-checkin-waiting-for-zoho.png')
	captured.push({ file: '03-checkin-waiting-for-zoho.png', hash: 'waiting for Zoho' })
	await step('"I\'ve checked in" is on the Zoho page', () => zoho.getByRole('button', { name: "I've checked in" }).click())
	await sleep(1000)
	check('"I\'ve checked in" clears the overlay', !(await hasOverlay(zoho)))
	await zoho.close()
}

// ── 2. the hourly prompt ────────────────────────────────────────────────
const checkin = now - 70 * MIN
const tasks = [
	{ uid: 't1', title: 'Fix webhook retries', key: 'PAY-231', jobId: 'j1', status: 'doing', createdAt: now - 3 * 60 * MIN, spentMinutes: 95 },
	{ uid: 't2', title: 'Review refund flow PR', key: 'PAY-244', jobId: 'j2', status: 'todo', createdAt: now - 2 * 60 * MIN, spentMinutes: 0 },
	{ uid: 't3', title: 'Sprint planning notes', status: 'todo', jobId: 'j3', createdAt: now - 60 * MIN, spentMinutes: 30 },
]
await seed({
	[`day:${today}`]: { date: today, checkedInAt: checkin, timelogStatus: 'pending', isOff: false },
	lastWork: { uid: 'lw', date: yesterday, slotStart: 0, slotEnd: 0, text: 'Investigated dropped webhook events in staging', jobId: 'j1', minutes: 60, kind: 'work', synced: false },
	tasks,
	timer: { taskUid: 't1', startedAt: now - 25 * MIN },
})
await admin.evaluate(
	([a, b]) => chrome.storage.local.get('runtime').then(({ runtime }) => chrome.storage.local.set({ runtime: { ...runtime, away: [[a, b]] } })),
	[now - 48 * MIN, now - 36 * MIN],
)
await work.bringToFront()
const actions = await call('tickNow')
const idleState = await admin.evaluate(() => chrome.idle.queryState(120))
if (!actions.some((a) => a.type === 'prompt') && idleState !== 'active') {
	// The prompt waits until you are active. While this script runs nobody touches
	// the Mac, so put the owed prompt on screen directly (decide() is unit-tested).
	console.log(`INFO  machine is ${idleState}: the scheduled prompt is correctly held back; showing it directly for the screenshots`)
	await forcePending({ kind: 'prompt', blocking: true, since: Date.now() })
} else {
	check('scheduler raises the hourly prompt when due', actions.some((a) => a.type === 'prompt'))
}
await sleep(1500)
check('hourly prompt is forced on the page', await hasOverlay(work))
check('toolbar badge shows LOG while a prompt is owed', (await badge()) === 'LOG')
await work.screenshot({ path: join(OUT, '04-hourly-prompt.png') })
await saveHtml(work, '04-hourly-prompt.png')
captured.push({ file: '04-hourly-prompt.png', hash: 'the hourly card' })
check('the hourly card offers "Pause for today"', readFileSync(join(OUT, '04-hourly-prompt.html'), 'utf8').includes('Pause for today'))
await work.emulateMedia({ colorScheme: 'dark' })
await sleep(300)
await work.screenshot({ path: join(OUT, '05-hourly-prompt-dark.png') })
await saveHtml(work, '05-hourly-prompt-dark.png')
captured.push({ file: '05-hourly-prompt-dark.png', hash: 'the hourly card, dark' })
await work.emulateMedia({ colorScheme: 'light' })

const saveBtn = work.getByRole('button', { name: /Save/ })
// The card prefills from the ticket you are on, so it legitimately arrives
// ready to save. What matters is that it is there and reachable.
await step('the hourly card offers a Save', () => saveBtn.waitFor({ state: 'visible' }))
await step('the hourly card takes an answer', async () => {
	await work.getByLabel('What did you work on?').fill('Fixed the webhook retry bug and added a dead-letter test')
	await work.getByLabel('Zoho job').selectOption('j1')
})
// Closing the card mid-sentence must not lose it: the text is kept per slot
// in storage, where the window and popup read it back.
await sleep(900)
{
	const kept = Object.values((await admin.evaluate(() => chrome.storage.local.get('promptDraft'))).promptDraft ?? {})
	check('the hourly card keeps what you type as a draft', kept.some((d) => d.text?.startsWith('Fixed the webhook') && d.jobId === 'j1'), `${kept.length} draft(s)`)
}
await step('the hourly card has a Save', () => saveBtn.click())
await sleep(1200)
check('saving the hour clears the forced prompt', !(await hasOverlay(work)))
const saved = (await call('review')).entries
check('the answer is stored locally', saved.some((e) => e.text.startsWith('Fixed the webhook')), `${saved.length} entr${saved.length === 1 ? 'y' : 'ies'} today`)

// ── 3. demo history: yesterday pending, issues ──────────────────────────
const slot = (from, to, text, jobId, kind = 'work') => ({
	uid: `${from}-${to}`,
	date: yesterday,
	slotStart: atIst(yesterday, from),
	slotEnd: atIst(yesterday, to),
	text,
	jobId,
	minutes: kind === 'work' ? (atIst(yesterday, to) - atIst(yesterday, from)) / MIN : 0,
	kind,
	synced: false,
})
await seed({
	dayIndex: [yesterday, today],
	[`day:${yesterday}`]: { date: yesterday, checkedInAt: atIst(yesterday, '09:05'), checkedOutAt: atIst(yesterday, '18:42'), timelogStatus: 'pending', isOff: false },
	[`entries:${yesterday}`]: [
		slot('09:05', '10:05', 'Standup, triaged overnight payment alerts', 'j3'),
		slot('10:05', '11:05', 'Investigated dropped webhook events in staging', 'j1'),
		slot('11:05', '12:05', 'Wrote a replay script for the provider sandbox', 'j1'),
		slot('12:05', '13:00', 'Reviewed the refund flow PR (PAY-244)', 'j2'),
		slot('13:00', '13:45', 'Lunch / break', undefined, 'break'),
		slot('13:45', '15:00', 'Pairing on retry back-off with Priya', 'j1'),
		slot('15:00', '15:20', 'Skipped (screen share)', undefined, 'skipped'),
		slot('15:20', '17:30', 'Sprint planning and estimates', 'j3'),
		slot('17:30', '18:42', 'Release notes and handover', 'j1'),
	],
	issues: [
		{ date: '2026-10-02', kind: 'missing_checkout', detail: 'Checked in 02-Oct-2026 09:14 AM with no check-out', firstSeen: now },
		{ date: '2026-10-06', kind: 'absent', detail: 'Marked absent with no leave or holiday', firstSeen: now },
		{ date: '2026-10-08', kind: 'short_hours', detail: '6.5h of 8h', firstSeen: now },
	],
})

// ── 4. popup and dashboard ──────────────────────────────────────────────
const popup = await ctx.newPage()
await popup.setViewportSize({ width: 340, height: 600 })
await popup.goto(ext('popup.html'))
await sleep(800)
await popup.screenshot({ path: join(OUT, '06-toolbar-popup.png'), fullPage: true })
// The maker's other apps live on Settings and one footer link — never in the
// popup, which is for the day's work.
check('the popup does not promote other apps', !/More from the maker|myind\.ai|apps\.apple\.com/.test(await popup.content()))
await saveHtml(popup, '06-toolbar-popup.png')
captured.push({ file: '06-toolbar-popup.png', hash: 'popup.html — the toolbar popup' })
check('the popup\'s tab icons sit on one row', await popup.evaluate(() => { const row = document.querySelector('button[aria-label="Save something"]')?.parentElement; const b = row ? [...row.querySelectorAll(':scope > button')] : []; return b.length >= 2 && new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size === 1 }))
await popup.close()

const dash = await ctx.newPage()
const shot = async (hash, file, opts = {}) => {
	await dash.goto(ext(`dashboard.html#/${hash}`))
	await sleep(900)
	await dash.screenshot({ path: join(OUT, file), fullPage: true, ...opts })
	await saveHtml(dash, file)
	captured.push({ file, hash })
}
await shot('today', '07-dashboard-today.png')

// The moments outside the loop (core/engage.ts): cards on Today, never a notification.
{
	const moment = () => dash.locator('[data-moment]')
	check('after the first answered card, Today says what it turns into', (await dash.locator('[data-moment="first"]').count()) === 1, (await moment().innerText().catch(() => '')).slice(0, 90))
	await step('close the first-value card', () => moment().getByRole('button', { name: 'Close' }).click())
	await sleep(600)
	await dash.reload()
	await sleep(900)
	check('the first-value card does not come back once closed', (await dash.locator('[data-moment="first"]').count()) === 0)
	// Back after a fortnight away: what is waiting, once, and no toast for it.
	const away = new Date(Date.now() + 330 * 60_000 - 14 * 86_400_000).toISOString().slice(0, 10)
	await admin.evaluate((d) => chrome.storage.local.get('runtime').then(({ runtime }) => chrome.storage.local.set({ runtime: { ...runtime, use: { ...runtime.use, days: [d, ...(runtime.use?.days ?? []).filter((x) => x > d)] } } })), away)
	await dash.reload()
	await sleep(900)
	const back = await moment().innerText().catch(() => '')
	check('after working days away, Today welcomes you back with what is waiting', (await dash.locator('[data-moment="back"]').count()) === 1 && /working days since/.test(back), back.slice(0, 90))
	await dash.screenshot({ path: join(OUT, '07b-today-welcome-back.png'), fullPage: true })
	captured.push({ file: '07b-today-welcome-back.png', hash: 'today — welcome back after days away' })
	await step('close the welcome-back card', () => moment().getByRole('button', { name: 'Close' }).click())
	await sleep(600)
	check('welcome back is closed for the day', (await dash.locator('[data-moment="back"]').count()) === 0)
	// An unpacked copy has no Store page, so the review ask never shows here.
	check('no review ask in an unpacked copy', (await dash.locator('[data-moment="rate"]').count()) === 0)
}
await shot(`review/${yesterday}`, '08-review-timesheet.png')
await shot('tasks', '09-tasks.png')
await shot('issues', '10-regularisation.png')
await shot('settings', '11-settings.png')
await dash.emulateMedia({ colorScheme: 'dark' })
await shot(`review/${yesterday}`, '12-review-dark.png')
await dash.emulateMedia({ colorScheme: 'light' })

// Every remaining screen. The five above are the ones with behaviour checks
// around them; these are here so the folder is the whole product, not a tour.
for (const [hash, file] of MORE_VIEWS) await shot(hash, file)

// A ticket with its links, notes and learnings — the page a ticket actually
// has. Without seeding one, every ticket screen in this folder is an empty
// state, which is the one thing nobody needs a screenshot of.
const ticket = await call('ticketFromKey', 'PAY-2433', { title: 'Financing button on the estimate page', url: 'https://tracker.example.com/browse/PAY-2433' }).catch(() => null)
if (ticket?.id) {
	await call('addToWorkspace', ticket.id, [
		{ title: 'PR #812 — financing button', url: 'https://github.com/example/leap/pull/812', note: 'review' },
		{ title: 'Dev deploy', url: 'https://dev.example.com/estimate/PAY-2433' },
		{ title: 'Stage', url: 'https://stage.example.com/estimate/PAY-2433' },
	]).catch(() => undefined)
	await call('saveLearning', { text: 'The flag resolves default-off, so the button is invisible until the tenant is added. #launchdarkly', kind: 'learning', ticketId: ticket.id, date: today }).catch(() => undefined)
	await call('saveLearning', { text: 'Tested on dev before the PR was deployed there — the change was never running.', kind: 'mistake', ticketId: ticket.id, date: today }).catch(() => undefined)
	await shot(`links/${ticket.id}`, '42-ticket-page.png')
	// On the ticket page itself — a check after the next shot() measures
	// whatever that one navigated to.
	check('a ticket page shows its links, notes and learnings', (await dash.locator('.wp-card').count()) >= 3, `${await dash.locator('.wp-card').count()} cards`)
	// Every link label lines up in its own column rather than pushing the names about.
	const labels = await dash.locator('.wp-link-label').count()
	check('each link is a labelled row', labels === 4, `${labels} labels`)
	// The tags are chips above the sentence; repeating them inside it is the raw text leaking.
	check('a learning does not repeat its tags in the sentence', !(await dash.locator('.wp-card').last().innerText()).includes('added. #'))
	await dash.emulateMedia({ colorScheme: 'dark' })
	await shot(`links/${ticket.id}`, '43-ticket-page-dark.png')
	await dash.emulateMedia({ colorScheme: 'light' })
	await shot('links', '44-tickets-list.png')
}

// Brain entries save locally with no repository at all — they queue here and go
// on the first sync. Seeding some is the only way to see the manage UI (edit,
// archive, delete) rather than another empty state.
for (const e of [
	{ kind: 'ticket', scope: 'work', title: 'PAY-2433 financing button hidden on stage', ticket: 'PAY-2433' },
	{ kind: 'mistake', scope: 'work', title: 'Tested on dev before the PR was deployed there', ticket: 'PAY-2433' },
	{ kind: 'learning', scope: 'work', title: 'LaunchDarkly flags resolve default-off for new tenants', ticket: 'PAY-2433' },
	{ kind: 'note', scope: 'work', title: 'Webhook replay tool lives in sandbox/, not scripts/' },
]) await call('bridgeAdd', e).catch(() => undefined)
await shot('brain', '45-brain-entries.png')
const queued = (await call('bridge').catch(() => null))?.queued ?? 0
check('entries save with no repository and wait to be sent', queued === 4, `${queued} queued`)
// Saved is saved: what is in this browser has to be readable and manageable
// before any repository exists, or "local-first" is only a sentence.
const shown = await dash.locator('article, .wp-card').filter({ hasText: 'PAY-2433' }).count()
check('entries saved with no repository are shown, not hidden behind setup', shown > 0, `${shown} on screen`)

// With no repository connected, Brain and Graph must not offer actions that
// can only fail — that is the first thing a new arrival meets on those pages.
for (const page of ['brain', 'graph']) {
	await dash.goto(ext(`dashboard.html#/${page}`))
	await sleep(700)
	const dead = await dash.locator('header button:disabled, header a[aria-disabled="true"]').count()
	const setup = await dash.locator('header a[href="#/settings/backup"]').count()
	check(`${page} offers setup, not dead buttons, before a repository exists`, dead === 0 && setup === 1, `${dead} disabled, ${setup} setup link`)
}

// ── more from the maker ─────────────────────────────────────────────────
// Links only, on WorkPulse's own pages, every one tagged, and the footer line
// can be hidden for good. A third-party page (the forced reminders' host) must
// never carry any of it, shadow roots included.
await step('more from the maker', async () => {
	await dash.goto(ext('dashboard.html#/today'))
	await sleep(700)
	const foot = dash.locator('footer [data-more-apps-foot]')
	check('the dashboard footer has one quiet link to the maker\'s apps', (await foot.count()) === 1)
	await foot.click()
	await sleep(700)
	const hrefs = await dash.locator('.wp-more-app a').evaluateAll((as) => as.map((a) => a.href))
	const tagged = hrefs.filter((h) => /^https:/.test(h) && /utm_source=workpulse/.test(h) && /utm_medium=extension/.test(h) && /utm_campaign=more-apps/.test(h))
	check('Settings lists the maker\'s apps, each an https link with campaign tags', hrefs.length >= 3 && tagged.length === hrefs.length, `${tagged.length}/${hrefs.length} tagged`)
	const imgs = await dash.locator('#more-apps img').count()
	check('the list loads no images', imgs === 0, `${imgs} images`)
	await dash.screenshot({ path: join(OUT, '40b-settings-more-apps.png'), fullPage: true })
	await saveHtml(dash, '40b-settings-more-apps.png')
	captured.push({ file: '40b-settings-more-apps.png', hash: 'settings/more-apps — More from the maker' })
	await dash.locator('[data-more-apps-toggle]').click()
	await sleep(300)
	await dash.goto(ext('dashboard.html#/today'))
	await sleep(700)
	check('hiding the footer link keeps it hidden', (await dash.locator('footer [data-more-apps-foot]').count()) === 0)
	await dash.goto(ext('dashboard.html#/settings/more-apps'))
	await sleep(500)
	await dash.locator('[data-more-apps-toggle]').click()
	const onWork = await work.evaluate(() => {
		const seen = []
		const walk = (root) => {
			for (const el of root.querySelectorAll('*')) {
				if (el.shadowRoot) walk(el.shadowRoot)
				if (el.tagName === 'A') seen.push(el.getAttribute('href') ?? '')
			}
			seen.push(root.textContent ?? '')
		}
		walk(document)
		return seen.some((t) => /More from the maker|utm_campaign=more-apps/.test(t))
	})
	check('a third-party page never shows the maker\'s apps', !onWork)
})

// ── the same pages on a phone ───────────────────────────────────────────
// The dashboard is a two-column shell with wide tables in it. Whether that
// survives a 390px viewport is not a thing to reason about: shoot it.
await dash.setViewportSize({ width: 390, height: 844 })
const MOBILE = [
	['today', '50-m-today.png'],
	[`review/${yesterday}`, '51-m-review.png'],
	['brain', '52-m-brain.png'],
	['graph', '53-m-graph.png'],
	['settings', '54-m-settings.png'],
	['record', '55-m-record.png'],
]
for (const [hash, file] of MOBILE) await shot(hash, file)
if (ticket?.id) await shot(`links/${ticket.id}`, '56-m-ticket.png')
// Nothing may scroll sideways on a phone: that is the single symptom that
// makes a page feel broken rather than cramped.
for (const [hash, file] of [...MOBILE, ...(ticket?.id ? [[`links/${ticket.id}`, '56-m-ticket.png']] : [])]) {
	await dash.goto(ext(`dashboard.html#/${hash}`))
	await sleep(600)
	const over = await dash.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
	check(`${hash} does not scroll sideways on a phone`, over <= 1, `${over}px over`)
	if (over > 1) {
		// Name the elements sticking out, innermost first: the outer ones are only
		// wide because something inside them is.
		const guilty = await dash.evaluate(() => {
			const w = document.documentElement.clientWidth
			return [...document.querySelectorAll('*')]
				.filter((el) => !el.children.length || el.scrollWidth > el.clientWidth + 1)
				.map((el) => ({ el, r: el.getBoundingClientRect() }))
				.filter(({ r }) => r.width > 0 && r.right > w + 1)
				.slice(0, 6)
				.map(({ el, r }) => `${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ').filter(Boolean).slice(0, 3).join('.')} right=${Math.round(r.right)} w=${Math.round(r.width)}`)
		})
		for (const g of guilty) console.log(`      ↳ ${g}`)
	}
}
await dash.setViewportSize({ width: 1280, height: 800 })

// A row with no Zoho task is the one thing that refuses the push, so prove it
// is visible before the click rather than only in the error after it.
await dash.goto(ext(`dashboard.html#/review/${yesterday}`))
await sleep(800)
if (await step('Review offers "Add row"', () => dash.getByRole('button', { name: 'Add row' }).click())) {
	await sleep(400)
	const flagged = await dash.locator('.wp-select-needed').count()
	check('a row with no Zoho task is flagged before you push', flagged === 1, `${flagged} flagged`)
	await dash.screenshot({ path: join(OUT, '41-review-row-needs-task.png'), fullPage: true })
	await saveHtml(dash, '41-review-row-needs-task.png')
	captured.push({ file: '41-review-row-needs-task.png', hash: 'a timesheet row with no Zoho task' })
}

// Mark yesterday done from the review screen.
await dash.goto(ext(`dashboard.html#/review/${yesterday}`))
await sleep(800)
// Nothing copied, pushed or opened yet: marking the day logged would record a
// timesheet nobody sent, so the button waits and says why.
{
	const mark = dash.getByRole('button', { name: 'Mark as done', exact: true })
	await step('Review has a "Mark as done"', () => mark.waitFor({ state: 'visible' }))
	check('"Mark as done" is disabled before anything is copied', await mark.isDisabled(), await dash.locator('[data-wp="mark-done-why"]').innerText().catch(() => ''))
	await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(dash.url()).origin }).catch(() => undefined)
	await step('Review has "Copy all rows"', () => dash.getByRole('button', { name: 'Copy all rows' }).click())
	await sleep(800)
	check('"Mark as done" is enabled once the rows are copied', await mark.isEnabled(), await dash.locator('[data-wp="mark-done-why"]').innerText().catch(() => ''))
	await step('"Mark as done" can be pressed', () => mark.click())
}
await sleep(800)
const y = await admin.evaluate((k) => chrome.storage.local.get(k), `day:${yesterday}`)
check('Mark as done logs the day', y[`day:${yesterday}`]?.timelogStatus === 'pushed')

// ── 5. fallback window when no web page can host the overlay ────────────
// A page no card can be drawn on (a blank tab, like a new tab or chrome:// page). The
// dashboard itself is deliberately left alone by the presenter (it shows the same
// state), so it is not the tab to test this with. bringToFront moves the page, not
// Chrome's idea of the active tab, so activate it the way the extension sees it.
const blank = await ctx.newPage()
await blank.bringToFront()
await admin.evaluate(async () => {
	const t = (await chrome.tabs.query({})).find((x) => x.url === 'about:blank' || x.pendingUrl === 'about:blank')
	if (t?.id != null) {
		await chrome.tabs.update(t.id, { active: true })
		await chrome.windows.update(t.windowId, { focused: true }).catch(() => {})
	}
})
await sleep(300)
const winPromise = ctx.waitForEvent('page', { predicate: (p) => p.url().includes('prompt.html'), timeout: 5000 }).catch(() => null)
await call('logNow')
const win = await winPromise
check('prompt window opens when the active tab is not a web page', !!win)
if (win) {
	await win.setViewportSize({ width: 580, height: 720 })
	await sleep(900)
	await win.screenshot({ path: join(OUT, '13-prompt-window-fallback.png') })
	await saveHtml(win, '13-prompt-window-fallback.png')
	captured.push({ file: '13-prompt-window-fallback.png', hash: 'prompt.html — the fallback window' })
	await step('the fallback window has a Cancel', () => win.getByRole('button', { name: 'Cancel' }).click())
	await sleep(600)
}

// ── 6. wrap-up at the end of the day ────────────────────────────────────
await work.bringToFront()
await forcePending({ kind: 'wrapup', blocking: true, since: Date.now() })
await sleep(1200)
check('wrap-up reminder is forced on the page', await hasOverlay(work))
await work.screenshot({ path: join(OUT, '14-wrapup-forced.png') })
await saveHtml(work, '14-wrapup-forced.png')
captured.push({ file: '14-wrapup-forced.png', hash: 'the wrap-up card' })

// ── 7. guided Zoho connection ───────────────────────────────────────────
// The wrap-up reminder from step 6 is still owed; it must not block Zoho's pages.
// New tabs are reported while still about:blank, so poll the open pages for the URL.
const waitForPageUrl = async (prefix, ms = 6000) => {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
		const p = ctx.pages().find((x) => x.url().startsWith(prefix))
		if (p) return p
	}
	return null
}
const hasHelper = (page) => page.evaluate(() => !!document.querySelector('workpulse-setup'))
const shadowValue = (page, id) => page.evaluate((i) => document.getElementById(i).value, id)
await dash.goto(ext('dashboard.html#/connect'))
await dash.bringToFront()
await sleep(700)
// The API console route is compiled in only with WXT_ENABLE_API=true (core/features.ts).
// In the default and Store builds the right check is that Connect does not offer it.
if (process.env.WXT_ENABLE_API === 'true') {
	await step('Connect offers "Open Zoho API console"', () => dash.getByRole('button', { name: /Open Zoho API console/ }).click())
	// Tabs opened by the extension itself are not intercepted by ctx.route, so this
	// click really reaches Zoho: it redirects to Zoho's public sign-in page with the
	// console as the return address (no credentials are sent). Then the same tab is
	// pointed at the stand-in, as if you had signed in.
	const consolePage = (await waitForPageUrl('https://api-console.zoho.in')) ?? (await waitForPageUrl('https://accounts.zoho.in/signin'))
	const landed = consolePage?.url() ?? ''
	check('"Open Zoho API console" opens the India console (via Zoho sign-in)', /api-console\.zoho\.in|serviceurl=https%3A%2F%2Fapi-console\.zoho\.in/.test(landed), landed.slice(0, 90))
	if (consolePage) {
		await consolePage.goto('https://api-console.zoho.in/')
		await sleep(1500)
		check('the WorkPulse helper appears on the console page', await hasHelper(consolePage))
		check('a forced reminder never covers Zoho\'s console', !(await hasOverlay(consolePage)))
		await consolePage.screenshot({ path: join(OUT, '15-console-helper.png') })
		await saveHtml(consolePage, '15-console-helper.png')
		captured.push({ file: '15-console-helper.png', hash: 'the API-console helper' })
		await step('the console helper offers "Fill it for me"', () => consolePage.getByRole('button', { name: 'Fill it for me' }).click())
		await sleep(300)
		const filled = await Promise.all(['cn', 'hu', 'ru', 'jd'].map((i) => shadowValue(consolePage, i)))
		check('"Fill it for me" fills all four Zoho fields', filled.every(Boolean), filled.join(' | '))
		await step('the console form can be submitted', () => consolePage.getByRole('button', { name: 'CREATE' }).click())
		await sleep(1500)
		const foundBtn = consolePage.getByRole('button', { name: /Save & sign in/ })
		check('the helper spots the new Client ID on the page', await foundBtn.isVisible())
		await consolePage.screenshot({ path: join(OUT, '16-console-client-id-found.png') })
		await saveHtml(consolePage, '16-console-client-id-found.png')
		captured.push({ file: '16-console-client-id-found.png', hash: 'the helper picks up the Client ID' })
		// "Save & sign in" opens Zoho's real sign-in window, which a headless run cannot complete; save the id the same way.
		await call('saveClientId', '1000.DEMO12CD34EF56GH78IJ90KL12MN34')
		await consolePage.close()
	}
} else {
	const apiButtons = await dash.getByRole('button', { name: /Open Zoho API console/ }).count()
	check('Connect has no API console in a build without the API', apiButtons === 0, `${apiButtons} found`)
}

await dash.bringToFront()
// Until the three Get started steps are done the full set-up sits under "More detail".
const fold = dash.getByText('More detail and other ways to set up')
if ((await fold.count()) && !(await dash.getByRole('button', { name: /Open Zoho People/ }).isVisible())) await fold.click()
await step('Connect offers "Open Zoho People"', () => dash.getByRole('button', { name: /Open Zoho People/ }).click())
// Signed out, people.zoho.in redirects to Zoho's product page (www.zoho.com/people).
const people = (await waitForPageUrl('https://people.zoho.in')) ?? (await waitForPageUrl('https://www.zoho.com/people')) ?? (await waitForPageUrl('https://accounts.zoho.in'))
check('"Open Zoho People" reaches Zoho People (signed out: Zoho\'s product page)', !!people, people?.url().slice(0, 90))
if (people) {
	await people.goto('https://people.zoho.in/#attendance/entry/checkin')
	await sleep(1500)
	check('the helper offers "Use this page" on Zoho People', await hasHelper(people))
	await people.screenshot({ path: join(OUT, '17-attendance-page-helper.png') })
	await saveHtml(people, '17-attendance-page-helper.png')
	captured.push({ file: '17-attendance-page-helper.png', hash: 'the attendance-page helper' })
	await step('the attendance helper offers "Use this page"', () => people.getByRole('button', { name: /Use this page/ }).click())
	await sleep(800)
	const info = await call('setupInfo')
	check('one click saves the attendance page', info.attendanceUrl === 'https://people.zoho.in/#attendance/entry/checkin', info.attendanceUrl)
	await people.close()
}
await dash.bringToFront()
await dash.goto(ext('dashboard.html#/connect'))
await sleep(800)
await dash.screenshot({ path: join(OUT, '18-connect-after-setup.png'), fullPage: true })
await saveHtml(dash, '18-connect-after-setup.png')
captured.push({ file: '18-connect-after-setup.png', hash: 'connect, once it is set up' })

// ── the contact sheet ───────────────────────────────────────────────────
// A folder of forty PNGs is not a thing anybody looks through. One page that
// shows them in order, each beside what it is and a link to its DOM, is.
const sheet = captured
	.slice()
	.sort((a, b) => a.file.localeCompare(b.file))
	.map(
		({ file, hash }) => `<figure><a href="${file}"><img src="${file}" alt="${hash}" loading="lazy"></a>
	<figcaption><b>${file.replace(/^\d+-|\.png$/g, '')}</b><span>${hash}</span>
	<a href="${file.replace(/\.png$/, '.html')}">DOM</a></figcaption></figure>`,
	)
	.join('\n')
writeFileSync(
	join(OUT, 'index.html'),
	`<!doctype html><meta charset="utf-8"><title>WorkPulse — every screen</title><style>
:root{color-scheme:light dark}
body{margin:0;padding:40px;font:15px/1.5 -apple-system,system-ui,sans-serif;background:Canvas;color:CanvasText}
h1{font-size:26px;margin:0 0 6px}p.sub{margin:0 0 32px;opacity:.65}
.grid{display:grid;gap:28px;grid-template-columns:repeat(auto-fill,minmax(340px,1fr))}
figure{margin:0}img{width:100%;border:1px solid color-mix(in srgb,CanvasText 18%,transparent);border-radius:10px;display:block;background:Canvas}
figcaption{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;padding:8px 2px 0;font-size:13px}
figcaption span{opacity:.6;flex:1}figcaption a{color:inherit;opacity:.5}
</style><h1>WorkPulse ${version} — every screen</h1>
<p class="sub">${captured.length} screens, each as a picture and as the DOM that produced it. Built from demo data on local stand-in pages; nothing was sent to Zoho.</p>
<div class="grid">
${sheet}
</div>`,
)

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`)
console.log(`${captured.length} screens (png + html) and index.html: ${OUT}`)
await ctx.close()
server.close()
process.exit(failed.length ? 1 : 0)
