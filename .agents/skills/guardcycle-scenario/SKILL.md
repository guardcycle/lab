---
name: guardcycle-scenario
description: Use when reproducing a Guardcycle consumer regression or adding an npm or Composer lab scenario with synthetic lockfiles.
---

# Add a consumer regression

Keep base and candidate snapshots separate in `projects/<language>/<manager>/`. Use an independent `releases.json` with reserved `.invalid` origins. Never install fixtures or derive trusted timestamps from a candidate lock.

1. Add the expected behavior to `test/lab.test.mjs` before extending `scripts/check.mjs`.
2. Assert the decision, component, coverage and exact rule. For example, removing the row for `npm:demo-leaf@1.0.0` must yield `incomplete` with `missing-evidence`. A thrown exception is a harness failure.
3. Run `node scripts/check.mjs ../actions npm` or the Composer equivalent, then `node --test`. If a candidate pin changes, check both external references in the workflow.

A fixture's historical clock belongs only in the consumer harness. Keep a separate smoke check that invokes the actual action with wall time.
