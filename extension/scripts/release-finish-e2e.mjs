// Drives the features added for the 1.7.1 release in a real Chrome, by clicking
// them: undo after a delete, a CSV import, time on a ticket, why a task is
// blocked, the problem report, the phone bar, and the menus without Zoho.
//
//   npm run build && node scripts/release-finish-e2e.mjs [outDir]

import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright'

const EXT = resolve('.output/chrome-mv3')
const OUT = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), 'wp-finish-shots-'))
mkdirSync(OUT, { recursive: true })
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'wp-finish-')), {
	headless: true,
	...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
	viewport: { width: 1280, height: 900 },
	args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
})
ctx.setDefaultTimeout(6000)
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
const id = new URL(sw.url()).host
const results = []
const check = async (name, fn) => {
	let ok = false
	let why = ''
	try {
		why = (await fn()) ?? ''
		ok = why === '' || why === true
	} catch (e) {
		why = String(e.message ?? e).split('\n').slice(0, 4).join(' ')
		await page.screenshot({ path: join(OUT, `fail-${results.length}.png`), fullPage: true }).catch(() => undefined)
	}
	results.push(ok)
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${why}`}`)
}
// First install opens Get started, in a dashboard tab if one is there. Let it
// have its own before this script's page can be mistaken for it.
for (let i = 0; i < 40 && !ctx.pages().some((p) => p.url().includes('dashboard.html')); i++) await new Promise((r) => setTimeout(r, 200))
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const open = async (hash) => {
	await page.goto('about:blank')
	await page.goto(`chrome-extension://${id}/dashboard.html#/${hash}`)
	await page.locator('main').waitFor()
}

// A past weekday: the same day whatever hour this runs at.
const d = new Date(Date.now() - 86_400_000)
while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() - 1)
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)
const csv = `Description,Project,Start date,Start time,End date,End time,Duration\nPAY-77 imported work,Checkout,${day},09:30:00,${day},11:00:00,01:30:00\nCode review,Checkout,${day},11:00:00,${day},12:00:00,01:00:00\n`

await check('a CSV import shows what it holds, then adds it', async () => {
	await open(`review/${day}`)
	await page.locator('[data-wp=import-hours] summary').click()
	await page.locator('[data-wp=import-hours] input[type=file]').setInputFiles({ name: 'toggl.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
	await page.getByRole('button', { name: 'Import 2 rows' }).click()
	await page.getByText(/Added 2 entries \(2h 30m\)/).waitFor()
})
await check('one Undo takes the import out again', async () => {
	await page.locator('[data-wp=undo-toast]').getByText('Undo importing 2 entries').click()
	await page.getByText('PAY-77 imported work').first().waitFor({ state: 'detached' })
})
await check('a task asks what it waits for, and says so', async () => {
	await open('tasks')
	await page.getByRole('button', { name: '+ Add a task' }).click()
	const title = page.getByPlaceholder('What needs doing?')
	await title.fill('Ship the ACL')
	await title.press('Enter')
	await page.getByText('Ship the ACL').first().waitFor()
	await page.getByRole('button', { name: 'Block', exact: true }).first().click()
	await page.getByLabel('Waiting on what, or who?').fill('review from the platform team')
	await page.getByLabel('Waiting on what, or who?').press('Enter')
	await page.getByText(/Waiting on review from the platform team/).waitFor()
	await page.screenshot({ path: join(OUT, 'tasks-blocked.png') })
})

await check('quiet hours save and come back', async () => {
	await open('settings/quiet')
	await page.getByLabel('Quiet hours start').fill('21:00')
	await page.getByLabel('Quiet hours end').fill('08:00')
	await page.getByRole('button', { name: /^save/i }).first().click()
	await page.waitForTimeout(600)
	await open('settings/quiet')
	const v = await page.getByLabel('Quiet hours start').inputValue()
	return v === '21:00' ? '' : `read back "${v}"`
})

await check('the problem report is shown before it is copied', async () => {
	await open('settings/support')
	await page.locator('[data-wp=diagnostics]').click()
	const v = await page.getByLabel('Problem report').inputValue()
	await page.screenshot({ path: join(OUT, 'diagnostics.png') })
	return /^WorkPulse 1\./.test(v) && !v.includes('Ship the ACL') ? '' : v.slice(0, 80)
})

await check('the phone has a bar, and Log opens the palette on Log', async () => {
	await page.setViewportSize({ width: 390, height: 844 })
	await open('today')
	await page.locator('.wp-bottom').waitFor()
	await page.locator('.wp-bottom-item', { hasText: 'More' }).click()
	await page.locator('.wp-more .wp-nav').first().waitFor()
	await page.screenshot({ path: join(OUT, 'phone-more.png') })
	await page.locator('.wp-more .wp-nav', { hasText: 'Tasks' }).click()
	await page.locator('.wp-more').waitFor({ state: 'detached' })
	await page.locator('.wp-bottom-log').click()
	await page.locator('.wp-pal, [class*=wp-pal]').first().waitFor()
	await page.screenshot({ path: join(OUT, 'phone-log.png') })
	await page.keyboard.press('Escape')
	await page.setViewportSize({ width: 1280, height: 900 })
})

await check('without Zoho, its pages leave the menu', async () => {
	await open('connect')
	const links = () => page.locator('nav.wp-side a[href="#/connect"], nav.wp-side a[href="#/issues"]').count()
	const before = await links()
	await page.getByRole('button', { name: /use Zoho People/ }).click()
	await page.waitForTimeout(600)
	const after = await links()
	return before > 0 && after === 0 ? '' : `${before} before, ${after} after`
})
await check('no page threw', () => errors.join(' | '))
await ctx.close()
console.log(`${results.filter(Boolean).length}/${results.length} checks passed. Screens: ${OUT}`)
process.exit(results.every(Boolean) ? 0 : 1)
