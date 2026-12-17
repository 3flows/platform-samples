import { t } from '@3flows/platform';

export const BookAppointment = t.object({
    name: t.string(),
    phone: t.string(),
    at: t.string().datetime().describe('Start of the appointment, ISO 8601, e.g. 2030-01-15T10:00:00Z')
});

export const Appointment = BookAppointment.extend({ id: t.string() });
export type Appointment = t.infer<typeof Appointment>;

export const CancelAppointment = t.object({ id: t.string() });

/** What the journal keeps of an appointment: when, never who. The customer is in the domain, the journal refers to it. */
export const AppointmentRecord = t.object({ at: t.string() });

export const AuditTrail = t.object({
    intact: t.boolean().describe('The journal verified: every entry, signature and checkpoint as written'),
    entries: t.array(
        t.object({
            sequence: t.number(),
            at: t.string(),
            type: t.string(),
            phase: t.string().optional(),
            subject: t.string().optional(),
            outcome: t.any().optional()
        })
    )
});
export const Cancelled = t.object({ id: t.string(), cancelled: t.boolean() });
