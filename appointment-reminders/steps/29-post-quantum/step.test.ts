import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, afterEach, before, describe, test } from 'node:test';
import { Configuration, Platform } from '@3flows/platform';
import './domain.js';
import './appointments.js';
import './notifications.js';
import './exchange.js';
import './pipelines.js';
import './flows.js';
import './reception.js';

const yml = readFileSync('./steps/29-post-quantum/platform.yml', 'utf8');

describe('Step 29: post-quantum ready', () => {
    before(async () => {
        await Platform.run('./steps/29-post-quantum/platform.yml');
    });

    after(async () => {
        await Platform.shutdown();
    });

    test('the code is identical to step 28; only YAML changed', () => {
        for (const file of ['appointments', 'domain', 'exchange', 'flows', 'legacy', 'model', 'notifications', 'pipelines', 'reception', 'seed']) {
            assert.equal(
                readFileSync(`steps/29-post-quantum/${file}.ts`, 'utf8'),
                readFileSync(`steps/28-keep-a-record/${file}.ts`, 'utf8'),
                `${file}.ts differs from step 28`
            );
        }
    });

    test('the process prefers hybrid post-quantum key exchange, and says so', () => {
        const { crypto } = Platform.inspect();
        assert.equal(crypto.postQuantum, 'prefer');
        assert.equal(crypto.signatures, 'prefer');
        assert.equal(crypto.postQuantumAvailable, true, `OpenSSL ${crypto.openssl} has no post-quantum groups`);
        assert.match(crypto.tls.groups, /^X25519MLKEM768/);
        assert.ok(Array.isArray(crypto.connections), 'every TLS connection of the process, with who uses it');
    });

    test('the admin API serves the same manifest, for a control plane', async () => {
        const manifest = await (await fetch('http://127.0.0.1:3000/admin/api/manifest')).json();
        assert.equal(manifest.crypto.postQuantum, 'prefer');
        assert.equal(manifest.journals[0].name, 'appointments');
    });
});

describe('Step 29: strict', () => {
    afterEach(async () => {
        await Platform.shutdown().catch(() => undefined);
    });

    test('with strict, no provider may ask for less than the runtime', async () => {
        const strict = yml
            .replace('  signatures: prefer\n', '  signatures: prefer\n  strict: true\n')
            .replace("  - name: practice\n    type: memory", "  - name: practice\n    crypto: { postQuantum: 'off' }\n    type: memory");
        assert.match(strict, /strict: true/);
        assert.match(strict, /postQuantum: 'off'/);
        await assert.rejects(
            Platform.run({ load: async () => Configuration.parse(strict) }),
            /sqls\[0\]\.crypto\.postQuantum[\s\S]*below crypto\.postQuantum "prefer"/
        );
    });
});
