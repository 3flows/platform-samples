import { randomUUID } from 'node:crypto';
import { Register, Route, Service, TriggerContext, handler, t } from '@3flows/platform';

const BookAppointment = t.object({
    name: t.string(),
    phone: t.string(),
    at: t.string().datetime().describe('Start of the appointment, ISO 8601, e.g. 2030-01-15T10:00:00Z')
});

const Appointment = BookAppointment.extend({ id: t.string() });
type Appointment = t.infer<typeof Appointment>;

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
                    const { doc, sms } = context;
                    const appointment: Appointment = { id: randomUUID(), ...input };
    
                    await doc().collection('appointments').by(appointment.id).set(appointment);
                    await sms()
                        .to(appointment.phone)
                        .body(`Hi ${appointment.name}, your appointment on ${appointment.at} is confirmed.`)
                        .send();
    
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
        return route;
    }
}
