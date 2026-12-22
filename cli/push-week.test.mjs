// node --test cli/push-week.test.mjs
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { brainSandbox } from './sandbox.mjs'

/** Every request line this run wrote, newest last. */
function requests(clone, month) {
	const p = join(clone, 'bridge', 'worklogs', month, 'cli-test.jsonl')
	if (!existsSync(p)) return []
	return readFileSync(p, 'utf8')
		.split('\n')
		.filter(Boolean)
		.map((l) => JSON.parse(l))
		.filter((r) => r.schema === 'workpulse.worklog.push/1')
}

const month = new Date().toISOString().slice(0, 7)

test('push-week leaves a dated request for the browser to act on', () => {
	const { clone, run } = brainSandbox()
	const r = run('push-week')
	assert.equal(r.status, 0, r.err)
	const [req, ...rest] = requests(clone, month)
	assert.equal(rest.length, 0)
	assert.equal(req.device, 'cli-test')
	assert.ok(Math.abs(Date.now() - req.at) < 60_000, 'stamped now, so it can expire')
	assert.equal(req.to, undefined, 'no day means the week up to today')
	// It carries no rows: the browser decides what gets sent.
	assert.deepEqual(Object.keys(req).sort(), ['at', 'device', 'id', 'schema'])
	assert.match(r.out, /next sync/)
})

test('push-week records the day asked for', () => {
	const { clone, run } = brainSandbox()
	assert.equal(run('push-week', '--to', '2026-11-20').status, 0)
	assert.equal(requests(clone, month)[0].to, '2026-11-20')
})

test('push-week refuses a day it cannot read', () => {
	const { clone, run } = brainSandbox()
	const r = run('push-week', '--to', 'last friday')
	assert.notEqual(r.status, 0)
	assert.match(r.err, /YYYY-MM-DD/)
	assert.deepEqual(requests(clone, month), [], 'nothing written')
})

test('--help explains the command instead of running it', () => {
	const { clone, run } = brainSandbox()
	const r = run('push-week', '--help')
	assert.equal(r.status, 0, r.err)
	assert.match(r.out, /wp-brain/)
	// Asking what a write does must never do it.
	assert.deepEqual(requests(clone, month), [])
})

test('--all asks for everything waiting, not one week', () => {
	const { clone, run } = brainSandbox()
	assert.equal(run('push-week', '--all').status, 0)
	const req = requests(clone, month)[0]
	assert.equal(req.all, true)
	assert.equal(req.to, undefined)
})
