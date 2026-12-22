import { Register, Route, Service, handler, t } from '@3flows/platform';
import { Appointment } from './model.js';

/** Reception's phone. In a real deployment, this would come from configuration. */
export const RECEPTION_PHONE = '+15550000100';

/** What arrives in a dead-letter queue: the message, how often its route was tried, and why it failed. */
type FailedConfirmation = {
    message: { correspondenceID: string; content: { data: Appointment } };
    attempts: number;
    failedAt: string;
    error: { message: string };
};

@Register()
export class NotificationsService extends Service {
    handlers() {
        return [
            // Accept the event quickly; the SMS is sent asynchronously from the queue.
            handler('appointmentBooked')
                .input(Appointment)
                .output(t.object({ queued: t.boolean() }))
                .changes()
                .do(async (appointment, { context }) => {
                    await context.mq().queue('confirmations').send(appointment);
                    return { queued: true };
                }),
    
            handler('sendReminder')
                .input(Appointment)
                .output(t.object({ sent: t.boolean() }))
                .changes()
                .do(async ({ name, phone, at }, { context }) => {
                    await context.sms().to(phone).body(`Reminder: ${name}, your appointment is on ${at}.`).send();
                    context.log().stack(`Reminder SMS sent to ${phone}`).info();
                    return { sent: true };
                }),
    
            // A partner practice referred patients. Reception has to review them.
            handler('referralsReceived')
                .input(t.object({ runId: t.string(), practice: t.string(), count: t.number() }))
                .output(t.object({ sent: t.boolean() }))
                .changes()
                .do(async ({ runId, practice, count }, { context }) => {
                    await context.sms().to(RECEPTION_PHONE).body(`${count} referrals from ${practice} are waiting for review: ${runId}`).send();
                    return { sent: true };
                }),
    
            // Reception reviewed a batch. The practice hears how it went.
            handler('referralsReviewed')
                .input(t.object({ phone: t.string(), accepted: t.boolean(), booked: t.number(), referred: t.number() }))
                .output(t.object({ sent: t.boolean() }))
                .changes()
                .do(async ({ phone, accepted, booked, referred }, { context }) => {
                    const body = accepted
                        ? `Your referrals were accepted: ${booked} of ${referred} patients are booked.`
                        : `We can't take your ${referred} referrals at the moment. Please call reception.`;
                    await context.sms().to(phone).body(body).send();
                    return { sent: true };
                }),
    
            // Shows what the SMS provider delivered; handy while developing with the memory provider.
            handler('outbox')
                .input(t.object({}).optional())
                .output(t.any())
                .changes()
                .do(async (_input, { context }) => {
                    return await context.sms().info();
                })
        ];
    }

    routes(): Route {
        const route = super.routes();
        route.mq().queue('confirmations').do(async (appointment, trigger) => {
            const { name, phone, at } = appointment as Appointment;
            await trigger.context.sms().to(phone).body(`Hi ${name}, your appointment on ${at} is confirmed.`).send();
            trigger.context.log().stack(`Confirmation SMS sent to ${phone}`).info();
        });

        // Confirmations that failed every attempt arrive here, with the error. Nothing is lost silently.
        route.mq().queue('confirmations.failed').do(async (failure, trigger) => {
            const { message, attempts, failedAt, error } = failure as FailedConfirmation;
            const appointment = message.content.data;
            trigger.context.log().stack(`Confirmation for ${appointment.name} failed ${attempts} times: ${error.message}`).warn();
            await trigger.context
                .doc()
                .collection('failed_confirmations')
                .by(message.correspondenceID)
                .set({ appointment, attempts, failedAt, error: error.message });
        });
        return route;
    }
}
