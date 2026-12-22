import { randomUUID } from 'node:crypto';
import { Register, Route, Service, TriggerContext, handler, t } from '@3flows/platform';
import { Appointment, BookAppointment } from './model.js';

const DAY = 24 * 60 * 60 * 1000;

function isDueForReminder(appointment: Appointment, now = Date.now()): boolean {
    const at = new Date(appointment.at).getTime();
    return at > now && at - now <= DAY;
}

async function sendDueReminders({ doc, kv, service }: TriggerContext): Promise<number> {
    const appointments = await doc().collection('appointments').find({}).all<Appointment>();
    let sent = 0;

    for (const appointment of appointments.filter((appointment) => isDueForReminder(appointment))) {
        const reminded = kv().bracket('reminded').key(appointment.id);
        if (await reminded.exists()) continue;

        await service('NotificationsService').method('sendReminder').input(appointment).call();
        await reminded.set(new Date().toISOString());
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
                    const { doc, service } = context;
                    const appointment: Appointment = { id: randomUUID(), ...input };
    
                    await doc().collection('appointments').by(appointment.id).set(appointment);
                    await service('NotificationsService').method('appointmentBooked').input(appointment).call();
    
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
