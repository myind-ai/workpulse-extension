// node --test cli/auto-log.test.mjs
//
// The Stop hook that makes the timesheet fill itself. Everything here is a temp
// folder and a local bare "remote": no real Claude transcripts, no GitHub.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { brainSandbox } from './sandbox.mjs'

/** A Claude transcript: user and assistant events a minute apart. */
function transcriptAt(home, project, startMs, minutes) {
	const dir = join(home, 'projects', project)
	mkdirSync(dir, { recursive: true })
	const lines = []
	for (let i = 0; i <= minutes; i++) {
		lines.push(JSON.stringify({ type: i % 2 ? 'assistant' : 'user', timestamp: new Date(startMs + i * 60_000).toISOString() }))
	}
	writeFileSync(join(dir, 'session.jsonl'), lines.join('\n') + '\n')
}

/** Every worklog record the bridge holds, across months and devices. */
function worklogs(clone) {
	const root = join(clone, 'bridge', 'worklogs')
	if (!existsSync(root)) return []
	const out = []
	for (const month of readdirSafe(root)) {
		for (const file of readdirSafe(join(root, month))) {
			for (const line of readFileSync(join(root, month, file), 'utf8').split('\n')) {
				if (line.trim()) out.push(JSON.parse(line))
			}
		}
	}
	return out
}

const readdirSafe = (d) => {
	try {
		return readdirSync(d)
	} catch {
		return []
	}
}

test('the Stop hook records Claude’s own intervals without being asked', () => {
	const box = brainSandbox()
	const home = join(box.root, 'claude-home')
	transcriptAt(home, 'payments', Date.now() - 2 * 3_600_000, 40)

	const r = box.run('auto-log')
	assert.equal(r.status, 0)
	// A Stop hook's stdout is read as a decision: this one must say nothing.
	assert.equal(r.out, '')

	const logs = worklogs(box.clone)
	assert.equal(logs.length, 1)
	assert.equal(logs[0].schema, 'workpulse.worklog/1')
	assert.equal(logs[0].source, 'claude-transcript')
	assert.ok(logs[0].to > logs[0].from)
})

test('it is throttled, so a long session does not push at every turn', () => {
	const box = brainSandbox()
	const home = join(box.root, 'claude-home')
	transcriptAt(home, 'payments', Date.now() - 2 * 3_600_000, 40)

	box.run('auto-log')
	const after = worklogs(box.clone).length
	// A second Stop seconds later must do nothing at all.
	transcriptAt(home, 'other', Date.now() - 6 * 3_600_000, 40)
	box.run('auto-log')
	assert.equal(worklogs(box.clone).length, after)

	// Once the window has passed, the new interval is taken.
	writeFileSync(join(box.sessions, 'auto-log.json'), JSON.stringify({ at: Date.now() - 60 * 60_000 }))
	box.run('auto-log')
	assert.ok(worklogs(box.clone).length > after)
})

test('it records nothing twice, however often the hook fires', () => {
	const box = brainSandbox()
	transcriptAt(join(box.root, 'claude-home'), 'payments', Date.now() - 2 * 3_600_000, 40)

	box.run('auto-log')
	const first = worklogs(box.clone).length
	writeFileSync(join(box.sessions, 'auto-log.json'), JSON.stringify({ at: 0 }))
	box.run('auto-log')
	assert.equal(worklogs(box.clone).length, first)
})

test('this session’s own hours carry this branch’s ticket, and no other project’s do', () => {
	const box = brainSandbox()
	const home = join(box.root, 'claude-home')
	// A repo on a ticket branch, which is what the hook is told about on stdin.
	const repo = join(box.root, 'repo')
	mkdirSync(repo, { recursive: true })
	box.git('init', '-q', '-b', 'fix/PAY-2952-webhooks', repo)

	// This session's transcript is found by its id; the other project's is not.
	mkdirSync(join(home, 'projects', 'mine'), { recursive: true })
	transcriptAt(home, 'mine', Date.now() - 2 * 3_600_000, 40)
	renameSync(join(home, 'projects', 'mine', 'session.jsonl'), join(home, 'projects', 'mine', 'sess-1.jsonl'))
	transcriptAt(home, 'elsewhere', Date.now() - 5 * 3_600_000, 40)

	const r = box.runWith({ input: JSON.stringify({ session_id: 'sess-1', cwd: repo }) }, 'auto-log')
	assert.equal(r.status, 0)

	const logs = worklogs(box.clone)
	assert.equal(logs.length, 2, 'both projects are recorded')
	const mine = logs.filter((l) => l.text.includes('mine'))
	const other = logs.filter((l) => l.text.includes('elsewhere'))
	assert.equal(mine.length, 1)
	assert.equal(mine[0].ticket, 'PAY-2952', "this session's hours carry the branch ticket")
	assert.equal(other[0].ticket, undefined, "another project's hours are not stamped with this branch")
})

test('it stays quiet and succeeds when there is no Brain to write to', () => {
	const box = brainSandbox()
	// No transcripts at all: the common case on a machine that has not run Claude.
	const r = box.run('auto-log')
	assert.equal(r.status, 0)
	assert.equal(r.out, '')
	assert.equal(worklogs(box.clone).length, 0)
})

test('parallel sessions are written as wall-clock time, once', () => {
	const box = brainSandbox()
	const home = join(box.root, 'claude-home')
	const start = Date.now() - 3 * 3_600_000
	transcriptAt(home, 'payments', start, 60)
	transcriptAt(home, 'reader-app', start + 30 * 60_000, 60)
	assert.equal(box.run('auto-log').status, 0)
	const logs = worklogs(box.clone)
	const minutes = logs.reduce((n, r) => n + (r.to - r.from) / 60_000, 0)
	// 60 + 60 with 30 shared is 90 minutes of wall clock, not 120.
	assert.ok(minutes >= 88 && minutes <= 92, `got ${minutes}`)
	const sorted = [...logs].sort((a, b) => a.from - b.from)
	for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].from >= sorted[i - 1].to, 'no two records overlap')
	// The next Stop finds nothing new.
	writeFileSync(join(box.root, 'sessions-reset'), '')
	assert.equal(box.run('auto-log', '--every', '0').status, 0)
	assert.equal(worklogs(box.clone).length, logs.length)
})
