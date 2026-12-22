// Get started: three steps, one action each, and nothing else until they are done.
//
// The Connect page explains four ways to reach Zoho, which is right once you
// care, and too much on the first minute. This card is the first minute: your
// email, one button that opens Zoho and checks it can read you, and a yes to the
// shift times. Reuses what was already there (checkZoho, saveSettings, the
// readiness check, the .wp-steps list from Backup); the detail stays below.
// Checked before writing: Ready.tsx (answers "is it working", not "what next"),
// ZohoAreas.tsx and PageSourcePanel.tsx (the full set-up, kept under "More detail").

import type { DataCenter, ZohoMode } from '@/core/types'
import { call } from '@/lib/rpc'
import { Busy } from '@/ui/Busy'
import { useAction, useLive } from '@/ui/hooks'

import { MODES } from './SettingsView'

export function useGetStarted() {
	const { data: info, reload: reloadInfo } = useLive(() => call('setupInfo'))
	const { data: ready, reload: reloadReady } = useLive(() => call('readiness'))
	const { data: conf, reload: reloadConf } = useLive(() => call('getSettings'))
	const noZoho = !!conf?.settings.noZoho
	const email = noZoho || !!info?.email
	const sees = !!ready?.ready
	const shift = !!ready?.steps.find((s) => s.id === 'shift')?.ok
	// Only once it may write: a reminder needs no jobs, and asking for them would
	// be a step in the way of someone who never pushes anything.
	const writes = !noZoho && !!conf && conf.settings.zohoMode !== 'reminder'
	const jobs = !writes || !!ready?.steps.find((s) => s.id === 'jobs')?.ok
	const total = writes ? 4 : 3
	const done = [email, sees, shift, ...(writes ? [jobs] : [])].filter(Boolean).length
	return {
		info,
		ready,
		noZoho,
		mode: conf?.settings.zohoMode ?? 'reminder',
		writes,
		steps: { email, sees, shift, jobs },
		done,
		total,
		finished: done === total,
		loaded: !!info && !!ready && !!conf,
		reload: async () => {
			await reloadConf()
			await reloadInfo()
			await reloadReady()
		},
	}
}

function Step({ n, state, title, children }: { n: number; state: 'done' | 'on' | 'next'; title: string; children?: React.ReactNode }) {
	return (
		<li className={`wp-step ${state === 'done' ? 'wp-step-done' : state === 'on' ? 'wp-step-on' : ''}`}>
			<span className="wp-step-mark" aria-hidden>
				{state === 'done' ? '✓' : n}
			</span>
			<div className="wp-grow" style={{ minWidth: 0 }}>
				<div className="wp-step-title">{title}</div>
				{children}
			</div>
		</li>
	)
}

/** How much it may do in Zoho: the same choice as in Settings, where you first need it. */
function HelpLevel({ mode, reload }: { mode: ZohoMode; reload: () => Promise<unknown> }) {
	const { busy, error, run } = useAction()
	return (
		<div className="wp-stack-sm" data-wp="help-level">
			<span className="wp-small" style={{ fontWeight: 600 }}>
				How much may it do in Zoho?
			</span>
			<div className="wp-seg" role="group" aria-label="How much may it do in Zoho?" style={{ alignSelf: 'flex-start' }}>
				{MODES.map((m) => (
					<button
						key={m.id}
						aria-pressed={mode === m.id}
						disabled={busy}
						onClick={() =>
							run(async () => {
								await call('saveSettings', { zohoMode: m.id })
								await reload()
							})
						}
					>
						{m.label}
					</button>
				))}
			</div>
			<span className="wp-muted wp-small">{MODES.find((m) => m.id === mode)?.help}</span>
			{error && <span className="wp-error wp-small">{error}</span>}
		</div>
	)
}

export function GetStarted({ state }: { state: ReturnType<typeof useGetStarted> }) {
	const { info, ready, noZoho, steps, done, total, mode, writes, finished, reload } = state
	const setNoZoho = (v: boolean) =>
		run(async () => {
			await call('saveSettings', { noZoho: v })
			await reload()
		})
	const { busy, error, run } = useAction()
	if (!info || !ready) return null

	const shiftStep = ready.steps.find((s) => s.id === 'shift')
	const readStep = ready.steps.find((s) => s.id === 'read')
	// The first step not yet done is the one with the button in focus.
	const on = !steps.email ? 1 : !steps.sees ? 2 : !steps.shift ? 3 : !steps.jobs ? 4 : 0
	const state3 = (n: number, ok: boolean) => (ok ? 'done' : on === n ? 'on' : 'next') as 'done' | 'on' | 'next'

	if (finished) {
		return (
			<section className="wp-card wp-stack-sm" aria-label="Get started">
				<div className="wp-between">
					<div>
						<span className="wp-eyebrow">Get started</span>
						<div className="wp-ok-text" style={{ fontWeight: 600 }}>
							{noZoho
								? 'You are set. WorkPulse reminds you to start and end your day, asks once an hour, and keeps the timesheet for you to copy or export.'
								: 'You are set. WorkPulse reminds you to check in, asks once an hour, and fills the timesheet from your answers.'}
						</div>
					</div>
					<div className="wp-row-wrap">
						{/* The whole loop once, now, rather than waiting an hour to see it. */}
						<button className="wp-btn" disabled={busy} data-wp="try-log" onClick={() => run(() => call('logNow'))}>
							Try one log now
						</button>
						<a className="wp-btn wp-btn-primary" href="#/today">
							Go to Today →
						</a>
					</div>
				</div>
				{!noZoho && <HelpLevel mode={mode} reload={reload} />}
				{error && <div className="wp-error">{error}</div>}
				{!noZoho && <span className="wp-muted wp-small">
					Want it to send the timesheet to Zoho for you as well? Use <strong>Set it up for me</strong> under “How WorkPulse reads your Zoho” below, once.
				</span>}
			</section>
		)
	}

	return (
		<section className="wp-card wp-stack" aria-label="Get started">
			<div className="wp-between">
				<div>
					<span className="wp-eyebrow">Get started · about a minute</span>
					<h2 className="wp-h2" style={{ margin: 0 }}>
						{total === 4 ? 'Four' : 'Three'} steps, then it looks after itself
					</h2>
				</div>
				<span className="wp-chip">{done} of {total} done</span>
			</div>
			<div className="wp-progress" aria-hidden>
				<span style={{ width: `${(done / total) * 100}%` }} />
			</div>

			<ol className="wp-steps">
				<Step n={1} state={state3(1, steps.email)} title={noZoho ? 'Without Zoho People' : 'Your Zoho email'}>
					{noZoho ? (
						<span className="wp-muted wp-small">
							Reminders, the hourly question and your work log, with the timesheet copied or exported.{' '}
							<button className="wp-action" disabled={busy} onClick={() => setNoZoho(false)}>
								I use Zoho after all
							</button>
						</span>
					) : steps.email ? (
						<span className="wp-muted wp-small">
							{info.email} · {info.dataCenter === 'com' ? 'US' : info.dataCenter === 'eu' ? 'EU' : info.dataCenter === 'com.au' ? 'Australia' : 'India'} data centre
						</span>
					) : (
						<form
							className="wp-row-wrap"
							onSubmit={(e) => {
								e.preventDefault()
								const f = new FormData(e.currentTarget)
								const email = String(f.get('email') ?? '').trim()
								if (!email) return
								void run(async () => {
									await call('saveSettings', { email, dataCenter: String(f.get('dc')) as DataCenter })
									await reload()
								})
							}}
						>
							<input className="wp-input wp-grow" name="email" type="email" required placeholder="you@company.com" aria-label="Zoho email" autoFocus style={{ minWidth: 220 }} />
							<select className="wp-select" name="dc" defaultValue={info.dataCenter} aria-label="Zoho data centre" style={{ width: 'auto' }}>
								<option value="in">people.zoho.in</option>
								<option value="com">people.zoho.com</option>
								<option value="eu">people.zoho.eu</option>
								<option value="com.au">people.zoho.com.au</option>
							</select>
							<button className="wp-btn wp-btn-primary" disabled={busy}>
								Save
							</button>
							<button type="button" className="wp-action wp-small" disabled={busy} onClick={() => setNoZoho(true)}>
								I don&rsquo;t use Zoho People
							</button>
						</form>
					)}
				</Step>

				<Step n={2} state={state3(2, steps.sees)} title={noZoho ? 'Nothing to connect' : 'Let it see your Zoho'}>
					{noZoho ? (
						<span className="wp-muted wp-small">You check in and out from WorkPulse itself.</span>
					) : steps.sees ? (
						<span className="wp-muted wp-small">{readStep?.detail}</span>
					) : (
						<div className="wp-stack-sm">
							<span className="wp-muted wp-small">
								Opens Zoho People in a tab (sign in if Zoho asks) and reads your attendance from it. No password, no admin, nothing sent anywhere.
							</span>
							<div className="wp-row-wrap">
								<button
									className={`wp-btn ${on === 2 ? 'wp-btn-primary wp-btn-lg' : ''}`}
									disabled={busy}
									onClick={() =>
										run(async () => {
											await call('checkZoho')
											await reload()
										})
									}
								>
									<Busy busy={busy} doing="Opening Zoho…">
										Open Zoho and check
									</Busy>
								</button>
								{readStep && !readStep.ok && readStep.detail !== 'Nothing read back yet' && <span className="wp-warn-text wp-small">{readStep.detail}</span>}
							</div>
						</div>
					)}
				</Step>

				<Step n={3} state={state3(3, steps.shift)} title="Your shift">
					{steps.shift ? (
						<span className="wp-muted wp-small">{shiftStep?.detail}</span>
					) : (
						<div className="wp-row-wrap">
							<span className="wp-small">
								{shiftStep?.detail.match(/\d\d:\d\d–\d\d:\d\d/)?.[0] ?? 'Not set'}. Is that your shift?
							</span>
							<button
								className={`wp-btn wp-btn-sm ${on === 3 ? 'wp-btn-primary' : ''}`}
								disabled={busy}
								onClick={() =>
									run(async () => {
										const { settings: s } = await call('getSettings')
										await call('saveSettings', { shiftStart: s.shiftStart, shiftEnd: s.shiftEnd })
										await reload()
									})
								}
							>
								That is right
							</button>
							<a className="wp-btn wp-btn-sm wp-btn-ghost" href="#/settings/schedule">
								Change it
							</a>
						</div>
					)}
				</Step>

				{writes && (
					<Step n={4} state={state3(4, steps.jobs)} title="Your Zoho jobs">
						{steps.jobs ? (
							<span className="wp-muted wp-small">{ready.steps.find((s) => s.id === 'jobs')?.detail}</span>
						) : (
							<div className="wp-stack-sm">
								<span className="wp-muted wp-small">Zoho files every time log under a job, so it needs your list before it can send one.</span>
								<div>
									<button
										className={`wp-btn wp-btn-sm ${on === 4 ? 'wp-btn-primary' : ''}`}
										disabled={busy}
										onClick={() =>
											run(async () => {
												await call('checkZoho')
												await reload()
											})
										}
									>
										<Busy busy={busy} doing="Reading Zoho…">
											Read my jobs
										</Busy>
									</button>
								</div>
							</div>
						)}
					</Step>
				)}
			</ol>
			{!noZoho && steps.email && <HelpLevel mode={mode} reload={reload} />}
			{error && <div className="wp-error">{error}</div>}
		</section>
	)
}
