import { Flows, Platform, Register, Service, handler, t } from '@3flows/platform';
import type { ReferralBatch } from './flows.js';

export const PendingReview = t.object({
    runId: t.string(),
    practice: t.string(),
    referrals: t.array(t.object({ name: t.string(), phone: t.string(), at: t.string() })),
    since: t.string()
});
export type PendingReview = t.infer<typeof PendingReview>;

export const ReviewReferrals = t.object({
    runId: t.string().describe('The run of the referral flow, from the SMS to reception'),
    accepted: t.boolean(),
    by: t.string()
});

export const ReviewResult = t.object({ status: t.string(), output: t.any() });

@Register()
export class ReceptionService extends Service {
    handlers() {
        return [
            // Referral batches waiting for a decision. Flow runs are documents, so this is a query.
            handler('pendingReviews')
                .input(t.object({}).optional())
                .output(t.array(PendingReview))
                .changes()
                .do(async (_input, { context }) => {
                    const runs = await context
                        .doc()
                        .db('datahub')
                        .collection('flow_runs')
                        .find({ name: 'referrals', status: 'waiting' })
                        .sort({ startedAt: 1 })
                        .all<any>();
    
                    return runs.map(({ runId, input, startedAt }: { runId: string; input: ReferralBatch; startedAt: string }) => ({
                            runId,
                            practice: input.practice,
                            referrals: input.referrals,
                            since: startedAt
                        }));
                }),
    
            // Reception's decision resumes the waiting flow exactly where it stopped.
            handler('reviewReferrals')
                .input(ReviewReferrals)
                .output(ReviewResult)
                .changes()
                .do(async ({ runId, accepted, by }) => {
                    const report = await Platform.runtime().get<Flows>('flows').resume({
                        event: 'referrals.reviewed',
                        correlation: runId,
                        payload: { accepted, by }
                    });
                    return { status: report.status, output: report.output };
                })
        ];
    }
}
