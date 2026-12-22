import { randomUUID } from 'node:crypto';
import { Register, Service, handler, t } from '@3flows/platform';

const BookAppointment = t.object({
    name: t.string(),
    phone: t.string(),
    at: t.string().datetime().describe('Start of the appointment, ISO 8601, e.g. 2030-01-15T10:00:00Z')
});

const Appointment = BookAppointment.extend({ id: t.string() });
type Appointment = t.infer<typeof Appointment>;

@Register()
export class AppointmentsService extends Service {
    handlers() {
        return [
            handler('bookAppointment')
                .input(BookAppointment)
                .output(Appointment)
                .changes()
                .do(async (input, { context }) => {
                    const { doc, sms, log } = context;
                    const appointment: Appointment = { id: randomUUID(), ...input };
    
                    await doc().collection('appointments').by(appointment.id).set(appointment);
    
                    await sms()
                        .to(appointment.phone)
                        .body(`Hi ${appointment.name}, your appointment on ${appointment.at} is confirmed.`)
                        .send();
                    log().stack(`Confirmation SMS sent to ${appointment.phone}`).info();
    
                    return appointment;
                }),
    
            handler('listAppointments')
                .input(t.object({}).optional())
                .output(t.array(Appointment))
                .reads()
                .do(async (_input, { context }) => {
                    const appointments = await context.doc().collection('appointments').find({}).all<Appointment>();
                    return appointments;
                })
        ];
    }
}
