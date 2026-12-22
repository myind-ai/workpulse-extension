// wp-brain sync and a write that stopped between writing its file and committing it.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { brainSandbox } from './sandbox.mjs'

/** This device's entries file for the month the sandbox just wrote to. */
function ownEntries(clone) {
	const months = readdirSync(join(clone, 'bridge', 'entries'))
	return join('bridge', 'entries', months[0], 'cli-test.jsonl')
}

test("sync commits and pushes this device's files a stopped write left behind, and nothing else", () => {
	const { run, clone, remote, root, git } = brainSandbox()
	assert.equal(run('add', 'learning', 'First lesson #test').status, 0)
	const rel = ownEntries(clone)

	// A write that stopped half way: the line and its record are on disk, never committed.
	appendFileSync(join(clone, rel), `${JSON.stringify({ type: 'learning', title: 'Stranded lesson', at: new Date().toISOString(), id: 'strand01', by: 'cli-test' })}\n`)
	const recDir = join(clone, 'bridge', 'records', 'cli-test', '2026-12')
	mkdirSync(recDir, { recursive: true })
	writeFileSync(join(recDir, 'stranded-lesson-strand01.md'), '# Stranded lesson\n')
	// Another device's file, dirty here by hand: not ours to commit.
	const other = join(clone, 'bridge', 'entries', 'other-device.jsonl')
	writeFileSync(other, '{"by":"someone-else"}\n')

	// Someone else pushed meanwhile, so sync must pull before it can push.
	const second = join(root, 'second')
	git('clone', '-q', remote, second)
	git('-C', second, 'config', 'user.email', 'b@example.com')
	git('-C', second, 'config', 'user.name', 'B')
	writeFileSync(join(second, 'from-b.txt'), 'b\n')
	git('-C', second, 'add', 'from-b.txt')
	git('-C', second, 'commit', '-q', '-m', 'b')
	git('-C', second, 'push', '-q', 'origin', 'HEAD:main')

	const r = run('sync')
	assert.equal(r.status, 0, r.err)
	assert.match(r.out, /In step/)
	assert.match(r.out, /2 files .*committed/)
	assert.doesNotMatch(r.err, /pull failed/)

	const pushed = git('-C', remote, 'show', `main:${rel}`)
	assert.match(pushed, /Stranded lesson/)
	assert.match(git('-C', remote, 'ls-tree', '-r', '--name-only', 'main'), /stranded-lesson-strand01\.md/)
	assert.doesNotMatch(git('-C', remote, 'ls-tree', '-r', '--name-only', 'main'), /other-device\.jsonl/)
	assert.match(git('-C', clone, 'status', '--porcelain'), /other-device\.jsonl/)
})

test('sync with nothing left behind says nothing about committing', () => {
	const { run } = brainSandbox()
	assert.equal(run('add', 'learning', 'Only lesson #test').status, 0)
	const r = run('sync')
	assert.equal(r.status, 0, r.err)
	assert.doesNotMatch(r.out, /committed/)
	assert.match(r.out, /In step/)
})
