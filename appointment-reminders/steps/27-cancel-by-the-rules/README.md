# Step 27 – Cancel by the rules

A `cancelAppointment` handler that asks a policy whether it may: from 24 hours ahead, with the obligation to tell the customer; later, a `403` with the policy's code. The rule is a Rego policy in `policies/`, compiled to WebAssembly. Builds on step 23, in one process again.

```sh
yarn step:27
curl -X POST localhost:3000/cancelAppointment -H 'Content-Type: application/json' -d '{"id":"…"}'
```

Tutorial: https://3flows.github.io/platform-docs/docs/tutorial/cancel-by-the-rules
