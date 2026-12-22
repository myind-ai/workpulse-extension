// End to end on the built extension: wp-brain writes a mistake for PAY-100 → stand-in GitHub → extension poll →
// ticket page (named without the key, found by its tracker link) → "Ask Claude Code" → inbox file → wp-brain inbox + ack
// → the ack back through the stand-in → the request shows "picked up by cli-test". Nothing touches real GitHub.
// Run from extension/ after `npx wxt build`:
//   CHROME_PATH=… node scripts/ticket-brain-e2e.mjs /tmp/wp-ticket-e2e
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
const W = resolve(dirname(new URL(import.meta.url).pathname), '..', '..')
const { brainSandbox } = await import(join(W, 'cli/sandbox.mjs'))
const { launch, standIn } = await import(join(W, 'extension/scripts/github-stand-in.mjs'))
const OUT = resolve(process.argv[2] ?? 'ticket-brain-e2e'); mkdirSync(OUT, { recursive: true })
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) process.exitCode = 1 }

const box = brainSandbox()
ok(box.run('add', 'mistake', 'Refund webhook retried twice: no idempotency key #webhooks', '--ticket', 'PAY-100', '--project', 'acme/payments', '--root-cause', 'no idempotency key').status === 0, 'wp-brain add mistake for PAY-100')
const { files, github } = standIn(box.clone)
ok(Object.keys(files).some((p) => p.startsWith('bridge/entries/')), 'the stand-in GitHub holds the CLI entry file')
const { ctx, sw, ext, close } = await launch({ github })
try {
	const page = await ctx.newPage()
	await page.goto(ext('dashboard.html#/today'))
	const call = (method, ...args) => page.evaluate(([m, a]) => chrome.runtime.sendMessage({ wp: 'call', method: m, args: a }), [method, args]).then((r) => r.result)
	await call('pollBridge', true)
	const t = await call('ticketFromKey', 'Refunds double-charge', { title: 'Jira', url: 'https://acme.atlassian.net/browse/PAY-100' })
	ok(!!t?.id, `a ticket saved without the key in its name (${t?.name})`)
	await page.goto(ext(`dashboard.html#/links/${t.id}`))
	await page.waitForTimeout(1500)
	const section = page.locator('section', { hasText: 'From Claude Code and the Brain' })
	ok(await section.count() > 0, 'the ticket page shows the "From Claude Code" section')
	ok((await section.innerText()).includes('no idempotency key'), 'with the mistake Claude Code recorded for PAY-100')
	await section.screenshot({ path: join(OUT, 'ticket-claude-section.png') })

	await page.getByRole('button', { name: 'Ask Claude Code about PAY-100' }).click()
	await page.locator('section textarea').last().fill('Add the idempotency test for PAY-100 before standup')
	await page.getByRole('button', { name: 'Send' }).click()
	await page.waitForTimeout(1200)
	ok((await section.innerText()).includes('waiting'), 'the request shows as waiting')
	await section.screenshot({ path: join(OUT, 'ticket-ask-waiting.png') })

	// The request reaches Claude Code: hand the inbox file to the CLI's remote, list it, ack it.
	const inboxPath = Object.keys(files).find((p) => p.startsWith('bridge/inbox/to-cli/'))
	ok(!!inboxPath, `the extension wrote ${inboxPath}`)
	const work = join(box.root, 'carry'); execFileSync('git', ['clone', '-q', box.remote, work])
	mkdirSync(dirname(join(work, inboxPath)), { recursive: true }); writeFileSync(join(work, inboxPath), files[inboxPath])
	execFileSync('git', ['-C', work, 'add', 'bridge']); execFileSync('git', ['-C', work, '-c', 'user.email=e@e', '-c', 'user.name=e', 'commit', '-qm', 'carry']); execFileSync('git', ['-C', work, 'push', '-q', 'origin', 'HEAD:main'])
	const listed = box.run('inbox').out
	ok(/PAY-100: Add the idempotency test/.test(listed), `wp-brain inbox lists it: ${listed.trim()}`)
	const id = JSON.parse(files[inboxPath]).id
	ok(/Acknowledged/.test(box.run('inbox', '--ack', id).out), 'wp-brain inbox --ack')
	const ackRel = `bridge/inbox/acks/cli-test/${id}.json`
	files[ackRel] = readFileSync(join(box.clone, ackRel), 'utf8')
	await call('pollBridge', true)
	await page.waitForTimeout(1200)
	ok((await section.innerText()).includes('picked up by cli-test'), 'the ticket page now says "picked up by cli-test"')
	await section.screenshot({ path: join(OUT, 'ticket-ask-picked-up.png') })
	await page.goto(ext('dashboard.html#/brain'))
	await page.waitForTimeout(1500)
	ok((await page.locator('[aria-label="Requests to Claude Code"]').innerText()).includes('picked up by cli-test'), 'the Brain page lists it too')
} finally {
	await close()
}
