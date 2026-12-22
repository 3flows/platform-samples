import { Register, Route, Service, TriggerContext, handler, t } from '@3flows/platform';
import { Appointments, Customers } from './domain.js';
import { Appointment, AppointmentRecord, AuditTrail, BookAppointment, CancelAppointment, Cancelled } from './model.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function isDueForReminder(appointment: Appointment, now = Date.now()): boolean {
    const at = new Date(appointment.at).getTime();
    return at > now && at - now <= DAY;
}

/** The API shape of an appointment: the entity plus its customer. */
async function toAppointment(appointment: InstanceType<typeof Appointments>): Promise<Appointment> {
    const customer = await Customers.resolve(appointment.data.customer);
    return {
        id: appointment.data._id,
        at: appointment.data.at,
        name: customer?.data.name ?? 'unknown',
        phone: customer?.data.phone ?? 'unknown'
    };
}

async function listAppointments(): Promise<Appointment[]> {
    const appointments = await Appointments.find({}).all();
    return Promise.all(appointments.map(toAppointment));
}

async function sendDueReminders({ kv, service }: TriggerContext): Promise<number> {
    let sent = 0;

    for (const appointment of (await listAppointments()).filter((appointment) => isDueForReminder(appointment))) {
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
                .do(async ({ name, phone, at }, call) => {
                    // The phone number identifies the customer: same phone, same customer. No lookup needed.
                    const customer = await Customers.create({ name, phone });
    
                    // Customer and time identify the appointment, so booking twice returns the same appointment.
                    const id = Appointments.identify({ customer: customer.reference(), at })!;
                    const existing = await Appointments.findById(id);
                    if (existing) return await toAppointment(existing);
    
                    const appointment = await toAppointment(await Appointments.create({ at, customer: customer.reference() }));
                    await this.journal('appointments')
                        .type('appointment.booked', AppointmentRecord)
                        .actor(call)
                        .subject(`appointment:${appointment.id}`)
                        .data({ at })
                        .append();
                    await call.context.service('NotificationsService').method('appointmentBooked').input(appointment).call();
                    return appointment;
                }),
    
            // Whether it may be cancelled is not decided here: the policy decides, the handler does what it says.
            handler('cancelAppointment')
                .input(CancelAppointment)
                .output(Cancelled)
                .changes()
                .errors({ NOT_FOUND: 404 })
                .do(async ({ id }, call) => {
                    const found = await Appointments.findById(id);
                    if (!found) return call.fail('NOT_FOUND', `There is no appointment ${id}`);
                    const appointment = await toAppointment(found);
    
                    await this.policy('appointments')
                        .from(call) // who asks, from their token (nobody yet: the app has no login)
                        .action('appointment.cancel')
                        .resource({ type: 'appointment', id, hoursAhead: (new Date(appointment.at).getTime() - Date.now()) / HOUR })
                        .fulfils('notify-customer') // the obligations this handler carries out
                        .authorize(); // anything but a permit: 403, with the policy's code
    
                    // The intent is written first; only then is it cancelled, and how that went is written after.
                    await this.journal('appointments')
                        .type('appointment.cancelled', AppointmentRecord)
                        .actor(call)
                        .subject(`appointment:${id}`)
                        .data({ at: appointment.at })
                        .around(async () => {
                            await found.delete();
                            await call.context.service('NotificationsService').method('appointmentCancelled').input(appointment).call();
                        });
                    return { id, cancelled: true };
                }),
    
            // For reception and auditors: what happened, and whether the record is intact.
            handler('auditTrail')
                .input(t.object({}).optional())
                .output(AuditTrail)
                .reads()
                .do(async () => {
                    const journal = this.journal('appointments');
                    const entries = (await journal.read()).map(({ sequence, entry }) => ({
                        sequence,
                        at: entry.at,
                        type: entry.type,
                        ...(entry.phase ? { phase: entry.phase } : {}),
                        ...(entry.subject ? { subject: entry.subject } : {}),
                        ...(entry.phase === 'outcome' ? { outcome: entry.data } : {})
                    }));
                    return { intact: (await journal.verify()).ok, entries };
                }),
    
            handler('listAppointments')
                .input(t.object({}).optional())
                .output(t.array(Appointment))
                .reads()
                .do(async () => {
                    return await listAppointments();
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
