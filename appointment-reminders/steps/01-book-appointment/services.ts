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
    // Problem: this list lives in memory of this one instance and is lost on restart.
    appointments: Appointment[] = [];

    handlers() {
        return [
            handler('bookAppointment')
                .input(BookAppointment)
                .output(Appointment)
                .changes()
                .do(async (input) => {
                    const appointment = { id: randomUUID(), ...input };
                    this.appointments.push(appointment);
                    return appointment;
                }),
    
            handler('listAppointments')
                .input(t.object({}).optional())
                .output(t.array(Appointment))
                .reads()
                .do(async () => {
                    return this.appointments;
                })
        ];
    }
}
