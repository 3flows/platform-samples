import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Platform, Service } from '@3flows/platform';
import { inHours, post, sentSms } from '../_shared/test-helpers.js';
import './appointments.js';
import './notifications.js';

describe('Step 07: a dedicated notifications service', () => {
    before(async () => {
        await Platform.run('./steps/07-notifications-service/platform.yml');
    });

    after(async () => {
        await Platform.shutdown();
    });

    test('booking calls the notifications service, which confirms by SMS', async () => {
        await post('http://127.0.0.1:3000/bookAppointment', { name: 'Ada', phone: '+15550000001', at: inHours(20) });

        const confirmations = sentSms('+15550000001').filter((m) => m.body.includes('is confirmed'));
        assert.equal(confirmations.length, 1);
    });

    test('reminders are sent through the notifications service exactly once', async () => {
        assert.equal((await post('http://127.0.0.1:3000/sendDueReminders')).sent, 1);
        assert.equal((await post('http://127.0.0.1:3000/sendDueReminders')).sent, 0);

        const reminders = sentSms('+15550000001').filter((m) => m.body.startsWith('Reminder'));
        assert.equal(reminders.length, 1);
    });

    test('a confirmation that cannot be sent is retried and kept as a dead letter; booking still answers and the API stays up', async () => {
        const booked = await post('http://127.0.0.1:3000/bookAppointment', { name: 'Bob', phone: '', at: '2030-01-01T10:00:00.000Z' });

        assert.equal(booked.name, 'Bob');
        assert.equal((await fetch('http://127.0.0.1:3000/health')).status, 200);

        const failed = await Platform.runtime().get<Service>('NotificationsService').doc().collection('failed_confirmations').find({}).all<any>();
        assert.equal(failed.length, 1);
        assert.equal(failed[0].appointment.name, 'Bob');
        assert.equal(failed[0].attempts, 3);
        assert.match(failed[0].error, /without recipient address/);
    });
});
