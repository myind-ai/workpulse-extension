// node --test cli/brain-roundtrip.test.mjs
//
// The Brain "saves and learns", across both writers, against a temp bare remote (never GitHub):
// 1. a mistake and a learning written by wp-brain are read by the extension's own parser (what the Brain page, the
//    Learnings list and a ticket's "From Claude Code" section show) with their ticket;
// 2. the same lessons come back in `wp-brain brief` for a different, related ticket of the same repository;
// 3. an entry and a request written in the extension's format come back to Claude Code (list, inbox, ack).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { brainSandbox } from './sandbox.mjs'

const core = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'src', 'core')
const { appendLine, brainOf, entriesPath, filter, inboxPath, newEntry, summarise } = await import(join(core, 'bridge.ts'))
const { ticketKey } = await import(join(core, 'links.ts'))

/** What a browser holds after a sync: every bridge/ file of the remote, by path (as pollBridge stores it). */
function browserFiles(box) {
	const look = join(box.root, 'look')
	execFileSync('git', ['clone', '-q', box.remote, look])
	const out = {}
	const walk = (d) => {
		for (const f of readdirSync(d)) {
			const p = join(d, f)
			if (statSync(p).isDirectory()) walk(p)
			else out[relative(look, p)] = readFileSync(p, 'utf8')
		}
	}
	walk(join(look, 'bridge'))
	return out
}

test('a mistake and a learning from Claude Code show in the extension, on their ticket, and come back in a related brief', () => {
	const box = brainSandbox()
	assert.equal(box.run('add', 'mistake', 'Refund webhook retried twice: no idempotency key #webhooks', '--ticket', 'PAY-100', '--project', 'acme/payments', '--root-cause', 'the retry had no idempotency key').status, 0)
	assert.equal(box.run('add', 'learning', 'Stripe retries a webhook for 3 days: make every handler idempotent #webhooks', '--ticket', 'PAY-100', '--project', 'acme/payments').status, 0)

	// The extension's view of the remote.
	const entries = brainOf({ bridge: { files: browserFiles(box) } })
	assert.equal(entries.length, 2)
	assert.ok(entries.every((e) => e.device === 'cli-test'), 'written by the Claude Code machine')
	// The ticket page finds them by the key in its name ("PAY-100 Refund webhooks").
	const onTicket = filter(entries, { ticket: ticketKey('PAY-100 Refund webhooks') })
	assert.deepEqual(onTicket.map((e) => e.kind).sort(), ['learning', 'mistake'])
	assert.equal(onTicket.find((e) => e.kind === 'mistake').rootCause, 'the retry had no idempotency key')
	// The Brain page's counts and its repeated-mistake tags.
	const s = summarise(entries)
	assert.equal(s.byKind.mistake, 1)
	assert.equal(s.byKind.learning, 1)
	assert.equal(s.tickets[0].key, 'PAY-100')

	// Learned once, offered again: a new ticket in the same repository is briefed with both.
	const brief = box.run('brief', 'PAY-200', '--project', 'acme/payments').out
	assert.match(brief, /no idempotency key/)
	assert.match(brief, /make every handler idempotent/)
	// And a prompt about the same thing recalls them.
	assert.match(box.run('recall', 'the refund webhook runs twice').out, /idempotency/)
})

test('an entry and a request written by the extension reach Claude Code, and the ack goes back', () => {
	const box = brainSandbox()
	const at = Date.now()
	const entry = newEntry({ kind: 'decision', title: 'Refunds go through the queue, never inline', ticket: 'PAY-100', project: 'acme/payments', scope: 'work' }, 'ext-abc123', at)
	const msg = { schema: 'workpulse.bridge.msg/1', id: 'ask1', at, from: 'ext-abc123', text: 'Plan PAY-100 before standup', ticket: 'PAY-100' }
	const work = join(box.root, 'ext-writes')
	execFileSync('git', ['clone', '-q', box.remote, work])
	for (const [path, content] of [
		[entriesPath(at, 'ext-abc123'), appendLine(null, entry)],
		[inboxPath(msg), JSON.stringify(msg, null, 2) + '\n'],
	]) {
		mkdirSync(dirname(join(work, path)), { recursive: true })
		writeFileSync(join(work, path), content)
	}
	const g = (...a) => execFileSync('git', ['-C', work, ...a], { stdio: ['ignore', 'pipe', 'pipe'] })
	g('-c', 'user.email=e@example.com', '-c', 'user.name=E', 'add', 'bridge')
	g('-c', 'user.email=e@example.com', '-c', 'user.name=E', 'commit', '-q', '-m', 'bridge: from the browser')
	g('push', '-q', 'origin', 'HEAD:main')

	assert.match(box.run('list', '--ticket', 'PAY-100').out, /Refunds go through the queue/)
	const inbox = box.run('inbox').out
	assert.match(inbox, /\[ask1\].*PAY-100: Plan PAY-100 before standup/)
	assert.match(box.run('brief', 'PAY-100').out, /Plan PAY-100 before standup/, 'the request is in the brief too')

	assert.match(box.run('inbox', '--ack', 'ask1').out, /Acknowledged ask1/)
	assert.match(box.run('inbox').out, /Inbox empty/)
	// The ack is on the remote, where the extension reads it (bridge/inbox/acks/<device>/<id>.json).
	const files = browserFiles(box)
	const ack = JSON.parse(files['bridge/inbox/acks/cli-test/ask1.json'])
	assert.equal(ack.by, 'cli-test')
})
