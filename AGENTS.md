# Building applications on the 3flows Platform – rules for agents

> **Status: draft.** This file tells a coding agent how to build applications with `@3flows/platform`.
> Read it completely before writing code. It's short on purpose.

## Why these rules exist

You write the code. A human reviews it and takes responsibility for it in production.
The platform gives both of you a small, shared vocabulary. **Code that only uses that vocabulary is fast to review.
Code that goes around it isn't.** When in doubt, choose the solution a reviewer understands in one read.

## 1. Pick the primitive

| You need… | Use | Not |
|---|---|---|
| An API endpoint | `handler(name, inputSchema, outputSchema, fn)` in a `Service`. Both schemas are enforced | Express routes, hand-written validation, `t.any()` contracts |
| Business data (documents) | `trigger.context.doc()` | A database driver |
| Small state: flags, markers, counters | `trigger.context.kv()` | A `docs` collection of booleans |
| A counter, rate limit or lock across instances | `kv().key(k).ttl(ms).increment()` and `compareAndSet(expected, next)` on a shared KV (`redis`, `memcached`), `trigger.tooManyRequests(...)` | Read, then write; a `memory` KV with more than one instance |
| Relational data, or a database you don't own | `trigger.context.sql(name)` | A SQL client library |
| Files | `trigger.context.blob()` | `fs`, cloud SDKs |
| Work that shouldn't block the caller | `mq().queue(name).send(...)` plus a queue route, with `retry` and `dlq` under `mqs[].routes` | `setTimeout`, fire-and-forget promises |
| Something on a schedule | A timer route, with its schedule in `timers` | `setInterval`, cron libraries |
| SMS or email | `sms()` / `email()` | Provider SDKs |
| A password, API key or token for a provider | A `$vault` reference in YAML | `${{ ENV }}`, literals in YAML, `process.env` |
| A secret the code itself needs at runtime | `trigger.context.vault().secret(path).key(k).get()` | Config files, `process.env` |
| Another service's logic | `service(name).method(m).input(x).call()` | Importing its class, HTTP clients |
| A domain model | A `domain(...)` with entities and relationships, returning the typed entities | Ad-hoc document shapes, separate `entity()` calls |
| What the model *means*, for people and agents | `.describe()`, `.alias()`, `.example()` in the domain, projected through `ontologies` | A wiki page that drifts |
| "The same thing" arriving twice | A **natural key** in the domain (`{ key: [...] }`) | Find-or-create lookups |
| A generated query API | `graphqls` in YAML | Hand-written resolvers per entity |
| An AI assistant or agent that acts on the app | `mcps` in YAML, listing the handlers it may call, plus the ontology | Giving it GraphQL, the admin API or a database |
| Data from another system (files, queues, databases) | A `Pipeline` | A handler that loops over records |
| Records that can't be processed | `.onError(stage).deadLetter()` | `try/catch` and `console.log` |
| A process with several steps, that may wait for a person or an event | A `Flow` | A `status` field and several handlers |
| An external application: Slack, a CRM, a ticket system | A **connector** from a connector package (`connectors` in YAML), its operations through `connector(name)` or the package's helper, its events through `route.connector(name).event(type)` | Provider SDKs, `fetch` with tokens, hand-written webhook routes |
| Who may do what, under which conditions | A policy (`policies` in YAML, `this.policy(name).from(trigger)…authorize()`), with `fulfils(...)` for its obligations | `if` statements on roles in handlers |
| A record of what happened that nobody may change | A journal (`journals` in YAML, `this.journal(name).type(...).actor(trigger)…append()` or `.around(action)`) | A `history` collection |
| Configuration a control plane decides | Signed artifacts (`artifacts` in YAML, `this.artifacts(name).content(schema)…consume()`) | Files copied into the image, unsigned JSON from a bucket |
| Calls between processes that only trusted workloads may make | `identities` and `runtime.identity` in the caller, `idps` and `auths` in the callee | Shared API keys in headers, IP allow-lists |
| HTTP to anything outside Platform | `this.http()` (`HttpClient`), `asFetch()` for a library | `fetch`, axios |
| Health, metrics, API description | Nothing, they're built in | Custom `/health` handlers |
| What is running, with which contracts and providers | `Platform.inspect()` and the admin API | Reading YAML and guessing |

If nothing in this table fits, stop and ask the human. Don't invent a new mechanism.

## 2. Hard rules

1. **Import only from `@3flows/platform`.** Never from `dist/...` or internal paths.
2. **Use Yarn** (`packageManager: yarn@4.18.0`, `nodeLinker: node-modules`). Start new projects from `starter/`.
3. **No infrastructure SDKs or drivers in application code.** No `mongodb`, `pg`, `redis`, `amqplib`, `twilio`, `@aws-sdk/*`. The platform owns them.
4. **Reach infrastructure through the context**: a handler's `call.context` (`.do(async (input, { context }) => …)`), a route's `trigger.context`, or `this.doc()`, `this.kv()`, … inside a service. Never construct providers yourself.
5. **Code says *what*. YAML says *where* and *with what*.** Ports, providers (`memory`, `mongo`, `postgres`, …), connection strings, schedules, which services run in which process: all YAML. Secrets come from a vault: `connectionString: { $vault: { path: mongo, key: connectionString } }`. Environment variables (`${{ … }}`) are for settings that aren't secret, and for bootstrapping the vault itself.
6. **Every class used in YAML has `@Register()`**, and its module is imported by `main.ts`.
7. **Every handler is `handler(name)…do(fn)`** (Platform 0.10), with input and output schemas built with `t` (Zod), and says what it does: `.reads()`, `.changes()` or `.destroys()`. Handlers without input leave `.input` out.
8. **Return the answer** from `do`. A failure the caller can act on is declared (`.errors({ SLOT_TAKEN: 409 })`) and raised with `call.fail('SLOT_TAKEN')`.
9. **Services call each other by name** through `service(...)`. They never import each other. Where a service runs is decided in YAML (`remotes`, `discovery`), not in code.
10. **Identity belongs in the domain.** If two records should be "the same", declare a natural key. Normalize key fields (phone numbers, e-mail case) *before* they reach the entity.
11. **Pipelines go in `pipelines.register`, flows in `flows.register`**, not in `services`. Their HTTP triggers are exposed through `https` like any other service. Queue triggers need an `mqs[].use` entry.
12. **Mapping is data.** Put mappings from external formats into their own file (`legacy.ts`, `crm.ts`) as `EntityTarget[]` or small pure functions. Reviewers read these closely.
13. **Development and tests use `memory` providers.** Every provider type must be switchable in YAML without code changes.
14. **Don't use platform internals** to reach services: `Platform.get(...)`, `registry[...]`, delegates. Resume a flow with `context.flows().resume(...)`, run a pipeline with `context.pipeline(name).run(...)`.
15. **External applications go through connectors.** Credentials are `$vault` references in the connector's `parameters`. Connector events reach your code through `route.connector(name).event(type)`, never through a hand-written HTTP route. Use the provider's memory type (`slack-memory`) in development and tests.
16. **MCP exposes handlers you list, never everything.** List each tool under `mcps[].services[].handlers` with a description that says what it changes. Destructive operations stay out unless a human asked for them.
17. **Every configuration starts with `schema: 1` and has `tenants`.** The samples serve one customer: a catalog of one tenant, and the code knows nothing of tenants. Several customers are configuration (a `claim`, a catalog), never a `customerId` filtered by hand.

## 3. The shapes to copy

**A service**

```ts
import { Register, Route, Service, handler, t } from '@3flows/platform';

@Register()
export class AppointmentsService extends Service {
    handlers() {
        return [
            handler('bookAppointment')
                .describe('Books an appointment and confirms it by SMS')
                .input(BookAppointment)
                .output(Appointment)
                .changes()
                .do(async (input, { context }) => {
                    const appointment = await Appointments.create(/* … */);
                    await context.mq().queue('appointment-booked').send(appointment);
                    return appointment;
                })
        ];
    }

    routes(): Route {
        const route = super.routes();
        route.timer('reminders').do(async (_params, trigger) => { /* … */ });
        route.mq().queue('appointment-booked').do(async (message, trigger) => { /* … */ });
        return route;
    }
}
```

**A domain model**: typed entities, their meaning, keys and relationships in one place.

```ts
export const Scheduling = domain('Scheduling', (d) => {
    const Customer = d
        .entity('Customer', { name: d.string(), phone: d.string().describe('E.164, without spaces') }, { key: ['phone'] })
        .describe('A person who books appointments. One customer per mobile number.');
    const Appointment = d.entity(
        'Appointment',
        { at: d.string(), customer: d.one(Customer).inverse('appointments') },
        { key: ['customer', 'at'] }
    );
    return { Customer, Appointment };
});
export const Customers = Scheduling.Customer;
```

**A dead-letter route**: every `dlq` queue has a route that keeps what arrives.

```ts
route.mq().queue('confirmations.failed').do(async (failure, trigger) => {
    const { message, attempts, failedAt, error } = failure as FailedConfirmation;
    trigger.context.log().stack(`Confirmation failed ${attempts} times: ${error.message}`).warn();
    await trigger.context.doc().collection('failed_confirmations').by(message.correspondenceID)
        .set({ appointment: message.content.data, attempts, failedAt, error: error.message });
});
```

**A connector event route**

```ts
route.connector('reception').event('reaction.added').do(async (event, trigger) => {
    const { payload } = event as ConnectorEvent<Reaction>;
    // …
});
```

**A pipeline**, read top to bottom: trigger, source, steps, errors, sink.

```ts
@Register()
export class CrmCustomersPipeline extends Pipeline {
    define() {
        return this.pipeline('crm-customers')
            .on.mq().queue('crm-customers')
            .from.trigger().payload()
            .toEntity(Customers, { name: (customer) => customer.fullName })
            .onError('entity').deadLetter()
            .deadLetters().to.doc().db('datahub').collection('dead_letters')
            .lineage().to.doc().db('datahub').collection('lineage');
    }
}
```

**A flow**: steps in the order the business describes them.

```ts
@Register()
export class ReferralFlow extends Flow {
    define() {
        return this.flow('referrals')
            .on.http().post('/referrals')
            .from.trigger().payload()
            .step('notify-reception').call('NotificationsService').method('referralsReceived').input((ctx) => ({ … }))
                .retry({ attempts: 3, backoffMs: 1000 })
            .waitFor('review').event('referrals.reviewed').correlate((ctx) => ctx.runId).timeout('3d')
            .when('accepted', (ctx) => ctx.event.accepted)
                .step('import').pipeline('referral-import').input((ctx) => ctx.input.referrals)
            .end()
            .output((ctx) => ({ accepted: ctx.event.accepted }));
    }
}
```

**The YAML**, in this order: what runs, how it's exposed, what it needs.

```yaml
name: appointment-reminders

services:
  - name: AppointmentsService

pipelines:
  register:
    - name: CrmCustomersPipeline

flows:
  state: { type: doc, db: datahub, collection: flow_runs }
  register:
    - name: ReferralFlow

https:
  - name: api
    port: 3000
    services:
      - name: AppointmentsService
      - name: ReferralFlow
        basepath: /data/flows   # every service on a server needs its own path

docs:
  - name: DEFAULT
    type: memory

entities:
  backend: docs
  db: appointments
  domains:
    - Scheduling

mqs:
  - name: DEFAULT
    type: memory
    use:
      - AppointmentsService
      - CrmCustomersPipeline
    routes:
      appointment-booked:      # what happens when the queue route throws
        retry: { attempts: 3, backoffMs: 1000 }
        dlq: { queue: appointment-booked.failed }

timers:
  - service: AppointmentsService
    name: reminders
    cron: '0 * * * * *'
    runImmediatly: false   # sic: this is the field name

mcps:
  - name: assistant
    useHttp: api
    path: /mcp
    services:
      - name: AppointmentsService
        handlers:
          - handler: bookAppointment
            name: book_appointment
            description: Book an appointment and send the confirmation SMS.

connectors:
  - name: reception
    type: slack-memory          # slack in production
    useHttp: slack              # mounts only the event intake, /connectors/reception/events
    parameters:
      botToken: { $vault: { path: slack-reception, key: botToken } }
      signingSecret: { $vault: { path: slack-reception, key: signingSecret } }
    events:
      retry: { attempts: 3, backoffMs: 1000 }
      dlq: { queue: reception.failed }
```

## 4. Anti-patterns

| Instead of… | Do… |
|---|---|
| `find(...)` then `create(...)` to avoid duplicates | A natural key. `create` with a known key updates |
| A handler that parses a file, loops, saves and counts | A pipeline. It streams, batches, reports and dead-letters |
| Wrapping a file in JSON (`{ "csv": "…" }`) | `.from.trigger().stream()` with `Content-Type: text/csv` |
| `status: 'pending'` fields and "check later" handlers | A flow with `waitFor` |
| Swallowing errors to keep a run alive | An error policy: `skip()` only if losing the record is acceptable, otherwise `deadLetter()` |
| Arrays or maps on a service instance as storage | `docs` or `kv`. Instances restart and scale |
| Sending SMS inside a booking request | Publish to a queue, send from the queue route |
| A URL of another service in code | `service(name)` in code, `remotes` or `discovery` in YAML |
| Custom health or OpenAPI endpoints | `wellknown` in the `https` configuration |
| A password in YAML, or `${{ DB_PASSWORD }}` | A `$vault` reference. Between environments, only the `vaults` entry changes |
| One vault entry with every secret for every process | Each process's YAML references only the secrets that process uses |
| Exposing `admins` on a public server | `readonly: true`, `auth`, or an internal `https` server |
| `t.any()` as a handler's input or output | A schema. Contracts are enforced and show up in OpenAPI, MCP and the manifest |
| Not awaiting a promise so the caller doesn't wait | A queue. An unawaited rejection crashes the whole process |
| `setInterval` in a service | A timer route. Intervals ignore shutdown and run in every instance |
| An HTTP route that receives a provider's webhooks | A connector. It verifies signatures, drops duplicates, retries and dead-letters |
| Pointing an agent at GraphQL or the admin API | An `mcps` entry with the handlers it may call |

## 5. Tests and the definition of done

- Every change has a test with `node:test` that starts the platform with the app's YAML and **memory providers**:
  `before(() => Platform.run('./…/platform.yml'))`, `after(() => Platform.shutdown())`.
- Tests use a `memory` vault with fake values in its `secrets`. Never put a real secret in YAML, tests or code.
- Test through the public surface: HTTP, JSON-RPC, GraphQL, queues. Check effects through entities or `docs`.
- `yarn test` passes. Don't mark work done that you haven't run.
- Finish every change with a **reviewer's view**, three to five lines:
  - what the change does, in domain words,
  - which primitives it uses,
  - what changed in YAML (exposure, providers, processes, secrets),
  - the one question the reviewer should really think about (a key, a mapping, who may call an endpoint, what happens to bad data).

  If the reviewer's view is hard to write, the change is too big or goes around the platform.

## 6. Known gaps (as of 0.10.0-next.1)

These are platform limitations. Work around them as described, and mention them in the reviewer's view.

- **Discovery resolves to the first registered instance.** It doesn't spread load. Give each instance its own `runtime.id`, or registrations overwrite each other.
- **Secrets are resolved when the configuration loads.** `Platform.reload()` resolves `$vault` references again, even with unchanged YAML, and restarts the configured services (memory providers lose their data). `runtime.configuration.refresh.vaults` does it on a schedule. If code must see rotations without a reload, read the secret with `vault()` when it's used.
- **A queue route that throws fails the delivery.** Without a policy, the error is logged and reaches the broker. Give every queue a policy under `mqs[].routes.<queue>`: `retry` and a `dlq` queue, and consume the dead-letter queue with a route that keeps what arrives (a broker keeps it without one; `memory` doesn't). The `memory` queue delivers inside `send()`: without a `dlq`, the sender gets the route's error.
- **`$vault` can't be used inside `vaults`.** The vault's own credentials come from `${{ … }}` or from the environment's identity (Azure managed identity, Kubernetes service account JWT for HashiCorp).
- **Secret names must work in every backend.** Azure Key Vault allows only letters, digits and dashes: use `practice-database`, not `databases/practice`.
- **A connector's `useHttp` mounts only its event intake** (`/connectors/<name>/events`). Its operations are handlers of a service named like the connector: they're reachable over HTTP only with an `https[].services` entry for it. The samples do that for `slack-memory`'s `outbox` and `inject` on a development server. Don't do it in production without `auths`.
- **Connector routes are delivered through a queue.** The service with `route.connector(...)` needs an `mqs[].use` entry, like any queue route.
- **GraphQL descriptions**: generated operations, handlers' arguments and inverse relationships have none; the domain's types and fields do. (A handler is a `Query` when it `.reads()`, a `Mutation` otherwise.)
- **`/health` includes readiness** (journals, artifacts, policy bundles, providers). Use it as the readiness probe, never as liveness: a liveness probe on it restarts a pod in a loop.
- **No built-in rate limit.** Count with `kv().…increment()` on a shared KV (`redis`, `memcached`) and answer `call.tooManyRequests(seconds)`, or limit at the ingress.
- **Journal checkpoint keys live in the process** (no HSM signer yet). In production the journal says so in `inspect().journals[].risks`. Keep the keys in the vault and exports with the auditors.

## 7. Where to look

1. **This file.**
2. **The tutorial samples:** `appointment-reminders/steps/`. Find the step closest to your task and copy its patterns. Each step is small, tested and continues from the one before:
   services 00–07, model, GraphQL, ontology and MCP 08–13, data hub 14–19, connectors 20, operations and secrets 21–23, processes and identity 24–26, policies, journals and post-quantum 27–29.
3. **The docs:** https://3flows.github.io/platform-docs/, especially *Core concepts* and the *Configuration reference*.
4. **The public types** of `@3flows/platform` (`.d.ts` files) for exact signatures.
5. **The platform's own tests** for usage of features the samples don't cover.
6. The platform source only to confirm a behavior. Never copy internals from it.

If the right way to do something isn't covered here, ask the human rather than improvising. The answer probably belongs in this file.
- **No tenant lifecycle in Platform.** Forgetting a customer's data or moving it to another cell is the control plane's, not a handler's.
