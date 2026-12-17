import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { Platform } from '@3flows/platform';
import { inHours, post, sentSms } from '../_shared/test-helpers.js';
import './domain.js';
import './appointments.js';
import './notifications.js';
import './exchange.js';
import './pipelines.js';
import './flows.js';
import './reception.js';

const base = 'http://127.0.0.1:3000';
const cancel = (id: string) =>
    fetch(`${base}/cancelAppointment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });

describe('Step 27: cancel by the rules', () => {
    before(async () => {
        await Platform.run('./steps/27-cancel-by-the-rules/platform.yml');
    });

    after(async () => {
        await Platform.shutdown();
    });

    test('only the services, the model and YAML changed since step 23', () => {
        for (const file of ['domain', 'exchange', 'flows', 'legacy', 'pipelines', 'reception', 'seed']) {
            assert.equal(
                readFileSync(`steps/27-cancel-by-the-rules/${file}.ts`, 'utf8'),
                readFileSync(`steps/23-vaults/${file}.ts`, 'utf8'),
                `${file}.ts differs from step 23`
            );
        }
    });

    test('two days ahead: cancelled, and the customer gets an SMS, because the policy obliges it', async () => {
        const booked = await post(`${base}/bookAppointment`, { name: 'Ada', phone: '+15550000001', at: inHours(48) });
        const response = await cancel(booked.id);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { id: booked.id, cancelled: true });

        const messages = sentSms('+15550000001').map((message) => message.body);
        assert.ok(messages.some((body) => /is cancelled/.test(body)), messages.join(' | '));
        const appointments = await post(`${base}/listAppointments`);
        assert.ok(!appointments.some((appointment: { id: string }) => appointment.id === booked.id));
    });

    test('in three hours: refused, with the policy\'s reason and code; the appointment stays', async () => {
        const booked = await post(`${base}/bookAppointment`, { name: 'Bob', phone: '+15550000002', at: inHours(3) });
        const response = await cancel(booked.id);
        assert.equal(response.status, 403);
        const problem = await response.json();
        assert.equal(problem.title, 'Forbidden');
        assert.equal(problem.code, 'too-late');
        assert.match(problem.detail, /24 hours before it starts/);

        const appointments = await post(`${base}/listAppointments`);
        assert.ok(appointments.some((appointment: { id: string }) => appointment.id === booked.id));
        assert.ok(!sentSms('+15550000002').some((message) => /is cancelled/.test(message.body)));
    });

    test('an appointment that is not there: 404', async () => {
        assert.equal((await cancel('no-such-appointment')).status, 404);
    });

    test('what the policy decided is visible, by effect', () => {
        const [policy] = Platform.inspect().policies;
        assert.equal(policy.name, 'appointments');
        assert.equal(policy.engine, 'rego');
        assert.deepEqual(policy.services, ['AppointmentsService']);
        assert.equal(policy.decisions.permit, 1);
        assert.equal(policy.decisions.deny, 1);
    });
});
