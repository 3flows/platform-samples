# Step 28 – Keep a record

A journal of what happened to appointments: bookings with `append()`, cancellations with `around()` (the intent first, then the action, then its outcome). Every entry is signed by the service that wrote it, every checkpoint by a classical and a post-quantum key from the vault. `auditTrail` shows the record, and whether it is intact.

```sh
yarn step:28
curl -X POST localhost:3000/auditTrail
```

Tutorial: https://3flows.github.io/platform-docs/docs/tutorial/keep-a-record
