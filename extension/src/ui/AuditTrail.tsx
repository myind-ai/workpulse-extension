// What left WorkPulse, a line each: under Review for one day, under Team for
// what was shared. Folded, because it is an answer to a question and not a task.

import { auditText, auditWhen } from '@/core/audit'
import { call } from '@/lib/rpc'
import { Fold } from '@/ui/Fold'
import { useLive } from '@/ui/hooks'

export function AuditTrail({ date, team, title }: { date?: string; team?: boolean; title: string }) {
	const { data } = useLive(() => call('auditTrail', { date, team }), [date, team])
	if (!data?.length) return null
	return (
		<div data-wp="audit">
			<Fold title={title} count={data.length}>
				<div className="wp-stack-sm wp-small wp-scroll-sm">
					{data.map((l, i) => (
						<div key={`${l.at}-${i}`} className="wp-between">
							<span>{auditText(l)}</span>
							<span className="wp-muted wp-num">{auditWhen(l, Date.now())}</span>
						</div>
					))}
				</div>
			</Fold>
		</div>
	)
}
