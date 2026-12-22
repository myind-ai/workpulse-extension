// node --test cli/ticket-mention.test.mjs
//
// A ticket the prompt names ties the session to it when the branch does not, and every hook in hooks/hooks.json
// runs as Claude Code runs it (JSON on stdin) against a temp Brain: a bare local remote, never GitHub.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { promptTicket } from './claude-files.mjs'
import { brainSandbox } from './sandbox.mjs'

const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('promptTicket: an upper-case key in prose, never a standard or a lower-case word', () => {
	assert.equal(promptTicket('please fix the refund retry for PAY-123 today'), 'PAY-123')
	assert.equal(promptTicket('PAY-12 and then OPS-9'), 'PAY-12', 'the first one wins')
	assert.equal(promptTicket('(see ABC2-77)'), 'ABC2-77')
	for (const no of ['encode it as UTF-8', 'hash with SHA-256', 'dates in ISO-8601', 'ask GPT-4', 'fix pay-123', 'CVE-2024-1234', 'step-2', 'a v1-2 build', 'https://x.io/feature/PAY-1-x', '']) {
		assert.equal(promptTicket(no), undefined, no)
	}
})

/** A repo on a branch with no ticket in its name, one commit in. */
function repoOn(box, branch) {
	const repo = join(box.root, 'repo')
	mkdirSync(repo, { recursive: true })
	const g = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
	g('init', '-q', '-b', branch)
	g('config', 'user.email', 't@example.com')
	g('config', 'user.name', 'T')
	g('remote', 'add', 'origin', 'https://github.com/acme/payments.git')
	writeFileSync(join(repo, 'a.txt'), 'a')
	g('add', 'a.txt')
	g('commit', '-q', '-m', 'init')
	const commit = (name) => (writeFileSync(join(repo, name), name), g('add', name), g('commit', '-q', '-m', name))
	return { repo, commit }
}

test('a prompt naming PAY-123 on a branch without a key: the stop check asks for PAY-123', () => {
	const box = brainSandbox()
	const { repo, commit } = repoOn(box, 'main')
	const sid = 'sess-prompt-1'
	box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo, source: 'startup' }) }, 'hook')
	box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo, prompt: 'Look at PAY-123: refunds double-charge' }) }, 'recall')
	assert.equal(JSON.parse(readFileSync(join(box.sessions, `${sid}.json`), 'utf8')).promptKey, 'PAY-123')

	// Nothing committed yet: nothing to ask.
	assert.equal(box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo }) }, 'stop-check').out, '')
	commit('b.txt')
	const r = box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo }) }, 'stop-check')
	assert.match(JSON.parse(r.out).reason, /committed work on PAY-123/)
})

test('a later mention of another ticket does not move the session, and the branch key always wins', () => {
	const box = brainSandbox()
	const { repo, commit } = repoOn(box, 'fix/OPS-7-cache')
	const sid = 'sess-prompt-2'
	box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo, source: 'startup' }) }, 'hook')
	box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo, prompt: 'this is like PAY-123' }) }, 'recall')
	assert.equal(JSON.parse(readFileSync(join(box.sessions, `${sid}.json`), 'utf8')).promptKey, undefined)
	commit('b.txt')
	assert.match(JSON.parse(box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo }) }, 'stop-check').out).reason, /OPS-7/)

	// A session the start hook never marked: the first ticket named is kept, a later one does not replace it.
	const other = 'sess-prompt-3'
	box.runWith({ input: JSON.stringify({ session_id: other, cwd: repo, prompt: 'start on PAY-5' }) }, 'recall')
	box.runWith({ input: JSON.stringify({ session_id: other, cwd: repo, prompt: 'and compare with PAY-6' }) }, 'recall')
	const mark = JSON.parse(readFileSync(join(box.sessions, `${other}.json`), 'utf8'))
	assert.equal(mark.promptKey, 'PAY-5')
})

test('every plugin hook runs from hooks/hooks.json with Claude Code’s stdin, exits 0, and only the right ones speak', () => {
	const box = brainSandbox()
	const { repo, commit } = repoOn(box, 'feature/PAY-123-refunds')
	box.run('add', 'mistake', 'Refund webhook retried twice: no idempotency key #webhooks', '--ticket', 'PAY-100', '--project', 'acme/payments', '--root-cause', 'no idempotency key')
	const hooks = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks
	const env = {
		...process.env,
		CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT,
		WP_BRAIN_REPO_VISIBILITY: 'private',
		WP_BRAIN_CONFIG: box.configPath,
		WP_BRAIN_SESSIONS: box.sessions,
		WP_BRAIN_DB: box.dbFile,
		CLAUDE_HOME: join(box.root, 'claude-home'),
		WP_BRAIN_RULE_INDEX: join(box.root, 'rule-index.json'),
		WP_SESSIONS_MD: join(box.root, 'sessions-md'),
		WP_SESSIONS_PACK: join(box.root, 'session-files.db'),
		WP_BACKUP_STATUS: join(box.root, 'backup-status.json'),
		WP_LAUNCH_AGENTS_DIR: join(box.root, 'launch-agents'),
		WP_LAUNCHCTL: join(box.root, 'no-launchctl'),
		WP_ICLOUD_DESKTOP: '0',
		WP_MEMORY_DB: join(box.root, 'memory.db'),
	}
	const sid = 'sess-hooks-1'
	const fire = (event, extra = {}) =>
		hooks[event].flatMap((group) =>
			group.hooks.map((h) => {
				const r = spawnSync('sh', ['-c', h.command], { input: JSON.stringify({ session_id: sid, cwd: repo, transcript_path: join(box.root, 'claude-home', 'projects', 'p', `${sid}.jsonl`), hook_event_name: event, ...extra }), encoding: 'utf8', env })
				assert.equal(r.status, 0, `${event}: ${h.command}`)
				return r.stdout.trim()
			}),
		)

	const start = fire('SessionStart', { source: 'startup' }).filter(Boolean)
	assert.equal(start.length, 1, 'only the brief speaks at start')
	const brief = JSON.parse(start[0]).hookSpecificOutput.additionalContext
	assert.match(brief, /PAY-123/)
	assert.match(brief, /idempotency key/, 'a related mistake from this repository is offered back')

	const recall = fire('UserPromptSubmit', { prompt: 'fix the refund webhook idempotency retry' }).filter(Boolean)
	assert.match(JSON.parse(recall[0]).hookSpecificOutput.additionalContext, /idempotency/)

	commit('b.txt')
	const stop = fire('Stop', { stop_hook_active: false }).filter(Boolean)
	assert.equal(stop.length, 1, 'only the stop check speaks')
	assert.equal(JSON.parse(stop[0]).decision, 'block')
	assert.deepEqual(fire('SessionEnd', { reason: 'exit' }).filter(Boolean), [])
})

test('Claude’s own hours from a session that named PAY-123 in a prompt carry PAY-123', () => {
	const box = brainSandbox()
	const { repo } = repoOn(box, 'main')
	const sid = 'sess-hours-1'
	const dir = join(box.root, 'claude-home', 'projects', 'payments')
	mkdirSync(dir, { recursive: true })
	const start = Date.now() - 2 * 3_600_000
	writeFileSync(join(dir, `${sid}.jsonl`), Array.from({ length: 41 }, (_, i) => JSON.stringify({ type: i % 2 ? 'assistant' : 'user', timestamp: new Date(start + i * 60_000).toISOString() })).join('\n') + '\n')
	box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo, source: 'startup' }) }, 'hook')
	box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo, prompt: 'Work on PAY-123 please' }) }, 'recall')
	assert.equal(box.runWith({ input: JSON.stringify({ session_id: sid, cwd: repo }) }, 'auto-log').status, 0)
	const month = new Date(start).toISOString().slice(0, 7)
	const logs = readFileSync(join(box.clone, 'bridge', 'worklogs', month, 'cli-test.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
	assert.equal(logs.length, 1)
	assert.equal(logs[0].ticket, 'PAY-123')
})
