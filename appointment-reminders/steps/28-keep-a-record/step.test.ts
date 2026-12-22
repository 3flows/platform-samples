import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { Platform, Service } from '@3flows/platform';
import { inHours, post } from '../_shared/test-helpers.js';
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

describe('Step 28: keep a record', () => {
    before(async () => {
        await Platform.run('./steps/28-keep-a-record/platform.yml');
    });

    after(async () => {
        await Platform.shutdown();
    });

    test('only appointments.ts, the model and YAML changed since step 27', () => {
        for (const file of ['domain', 'exchange', 'flows', 'legacy', 'notifications', 'pipelines', 'reception', 'seed']) {
            assert.equal(
                readFileSync(`steps/28-keep-a-record/${file}.ts`, 'utf8'),
                readFileSync(`steps/27-cancel-by-the-rules/${file}.ts`, 'utf8'),
                `${file}.ts differs from step 27`
            );
        }
    });

    test('a booking and a cancellation: booked, then the intent, then its outcome', async () => {
        const booked = await post(`${base}/bookAppointment`, { name: 'Ada', phone: '+15550000001', at: inHours(48) });
        assert.equal((await cancel(booked.id)).status, 200);

        const trail = await post(`${base}/auditTrail`);
        assert.equal(trail.intact, true);
        const forAda = trail.entries.filter((entry: { subject?: string }) => entry.subject === `appointment:${booked.id}`);
        assert.deepEqual(
            forAda.map((entry: { type: string; phase?: string }) => [entry.type, entry.phase ?? null]),
            [
                ['appointment.booked', null],
                ['appointment.cancelled', 'intent'],
                ['appointment.cancelled', 'outcome']
            ]
        );
        assert.deepEqual(forAda[2].outcome, { ok: true });
        assert.ok(!JSON.stringify(trail).includes('+15550000001'), 'no phone number in the record');
    });

    test('a cancellation the policy refuses is not in the record: nothing happened', async () => {
        const booked = await post(`${base}/bookAppointment`, { name: 'Bob', phone: '+15550000002', at: inHours(3) });
        assert.equal((await cancel(booked.id)).status, 403);
        const trail = await post(`${base}/auditTrail`);
        const types = trail.entries
            .filter((entry: { subject?: string }) => entry.subject === `appointment:${booked.id}`)
            .map((entry: { type: string }) => entry.type);
        assert.deepEqual(types, ['appointment.booked']);
    });

    test('every entry is signed by the service, and a checkpoint by both keys', async () => {
        const journal = Platform.runtime().get<Service>('AppointmentsService').journal('appointments');
        const [first] = await journal.read();
        assert.equal(first.entry.producer.algorithm, 'EdDSA');
        assert.ok(first.entry.producerSignature);

        const manifest = Platform.inspect().journals[0];
        assert.deepEqual(
            manifest.signers.map((signer) => signer.algorithm),
            ['ES384', 'ML-DSA-87']
        );
        assert.equal(manifest.ready, true);
        assert.equal(manifest.production, false);
    });

    test('no update, no delete: the journal has none', () => {
        const journal = Platform.runtime().get<Service>('AppointmentsService').journal('appointments') as unknown as Record<string, unknown>;
        for (const operation of ['update', 'delete', 'remove', 'set']) assert.equal(journal[operation], undefined);
    });
});
