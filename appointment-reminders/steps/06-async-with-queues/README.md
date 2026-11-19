# Step 06 – Don't block booking

Booking publishes to a queue and answers right away. A queue route sends the SMS.
A confirmation that fails is retried three times, then logged and kept by a dead-letter route.

```sh
yarn step:06
```

Tutorial: https://3flows.github.io/platform-docs/docs/tutorial/dont-block-booking
