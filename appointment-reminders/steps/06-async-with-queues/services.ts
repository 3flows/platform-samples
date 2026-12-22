import { randomUUID } from 'node:crypto';
import { Register, Route, Service, TriggerContext, handler, t } from '@3flows/platform';

const BookAppointment = t.object({
    name: t.string(),
    phone: t.string(),
    at: t.string().datetime().describe('Start of the appointment, ISO 8601, e.g. 2030-01-15T10:00:00Z')
});

const Appointment = BookAppointment.extend({ id: t.string() });
type Appointment = t.infer<typeof Appointment>;

/** What arrives in a dead-letter queue: the message, how often its route was tried, and why it failed. */
type FailedConfirmation = {
    message: { correspondenceID: string; content: { data: Appointment } };
    attempts: number;
    failedAt: string;
    error: { message: string };
};

const DAY = 24 * 60 * 60 * 1000;

/** Appointments in the next 24 hours get a reminder. */
function isDueForReminder(appointment: Appointment, now = Date.now()): boolean {
    const at = new Date(appointment.at).getTime();
    return at > now && at - now <= DAY;
}

async function sendDueReminders({ doc, kv, sms, log }: TriggerContext): Promise<number> {
    const appointments = await doc().collection('appointments').find({}).all<Appointment>();
    let sent = 0;

    for (const appointment of appointments.filter((appointment) => isDueForReminder(appointment))) {
        const reminded = kv().bracket('reminded').key(appointment.id);
        if (await reminded.exists()) continue;

        await sms()
            .to(appointment.phone)
            .body(`Reminder: ${appointment.name}, your appointment is on ${appointment.at}.`)
            .send();
        await reminded.set(new Date().toISOString());

        log().stack(`Reminder SMS sent to ${appointment.phone}`).info();
        sent++;
    }
    return sent;
}

@Register()
export class AppointmentsService extends Service {
    handlers() {
        return [
            handler('bookAppointment')
                .input(BookAppointment)
                .output(Appointment)
                .changes()
                .do(async (input, { context }) => {
                    const { doc, mq } = context;
                    const appointment: Appointment = { id: randomUUID(), ...input };
    
                    await doc().collection('appointments').by(appointment.id).set(appointment);
                    // Don't wait for the SMS provider: publish an event and answer right away.
                    await mq().queue('appointment-booked').send(appointment);
    
                    return appointment;
                }),
    
            handler('listAppointments')
                .input(t.object({}).optional())
                .output(t.array(Appointment))
                .reads()
                .do(async (_input, { context }) => {
                    const appointments = await context.doc().collection('appointments').find({}).all<Appointment>();
                    return appointments;
                }),
    
            // Lets you trigger the reminder run manually, e.g. from curl or a test.
            handler('sendDueReminders')
                .input(t.object({}).optional())
                .output(t.object({ sent: t.number() }))
                .changes()
                .do(async (_input, { context }) => {
                    return { sent: await sendDueReminders(context) };
                })
        ];
    }

    routes(): Route {
        const route = super.routes();
        route.timer('reminders').do(async (_params, trigger) => {
            await sendDueReminders(trigger.context);
        });

        route.mq().queue('appointment-booked').do(async (appointment, trigger) => {
            const { name, phone, at } = appointment as Appointment;
            await trigger.context.sms().to(phone).body(`Hi ${name}, your appointment on ${at} is confirmed.`).send();
            trigger.context.log().stack(`Confirmation SMS sent to ${phone}`).info();
        });

        // Confirmations that failed every attempt arrive here, with the error. Nothing is lost silently.
        route.mq().queue('appointment-booked.failed').do(async (failure, trigger) => {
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
