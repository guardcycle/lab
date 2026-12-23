---
name: guardcycle-scenario
description: Use to verify or extend the public npm or Composer consumer examples or update the engine pin in the consumer workflow.
---

# Demonstrate one public behavior

1. Compare the requested behavior with [existing examples](../../../README.md). If an existing case covers it, run that case and report its evidence. Avoid adding another fixture.
2. Review the engine checkout. For npm use `node scripts/check.mjs ../actions npm`. For Composer substitute `composer`. Reproduce the missing expectation in [the consumer tests](../../../test/lab.test.mjs) before editing [the harness](../../../scripts/check.mjs).
3. Keep base and candidate locks separate under `projects/`. Use an independent catalog with reserved `.invalid` hosts. Never install fixtures or derive publication time from the proposed lock. The fixed clock belongs in the harness.
4. Assert decision, coverage, checked count, component and rule. Missing evidence for `npm:demo-leaf@1.0.0` must yield `incomplete` and `missing-evidence`. A parser error is a test failure.
5. For a pin update, change both the engine checkout and standalone action to the same reviewed full SHA. Run both managers and `node --test`. Report the engine SHA and distinguish library assertions from the wall-clock action invocation.
