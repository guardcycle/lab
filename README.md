# Guardcycle Lab

An external consumer for Guardcycle’s dependency review prototype. All artifacts are synthetic. The mixed scenarios use public URL formats with an in-memory registry and disable live fetch. Run the tests without installing any example packages.

## Reproduce the checks

Use Node.js 24. Check out the [action source](https://github.com/guardcycle/actions) alongside this repository at the commit pinned in [consumer.yml](.github/workflows/consumer.yml). With sibling directories named `lab` and `actions`, run these commands inside `lab`.

```sh
node scripts/check.mjs ../actions
node scripts/check.mjs ../actions npm
node scripts/check.mjs ../actions composer
node --test
```

With a different checkout path, pass it as the first argument to the script and set `GUARDCYCLE_ACTIONS` for the test suite. The script prints validated JSON and exits successfully only if every expected result matched. It never uses a live registry. The fixed clock is supplied to the library in this harness only.

| Case | Expected observation |
| --- | --- |
| [npm](projects/javascript/npm) | Updating `demo-parent` introduces hoisted `demo-leaf`. The parent passes but the two-hour-old transitive release blocks the change. |
| [Composer](projects/php/composer) | A new runtime release blocks even though its author-supplied time looks old. |
| Boundary | Both releases pass at exactly 72 hours. |
| Missing catalog row | Both report `incomplete` with `missing-evidence`. |
| Changed origin | Both report `block` with `artifact-mismatch`. |
| Public and private together | One simulated lookup supplies the public date. The new unlisted package makes coverage incomplete and the fresh public release still blocks. |

Each mixed case reads a trusted `public-packages.json` and an independent `metadata.json` response next to the fixture. The test asserts the complete list of requests. Even the unlisted npm entry looks like a public registry download. Never use these synthetic policies for live lookups.

For a time-independent CLI comparison, run `node ../actions/src/cli.mjs projects/php/composer/base/composer.lock projects/php/composer/candidate/composer.lock projects/php/composer/releases.json`. The CLI uses the actual wall clock, so past fixtures can pass. Use the script above to reproduce the original 70 hours remaining.

CI exercises both fixtures through the exact engine checkout, then calls the standalone cooldown action directly in a separate job. The action project tests PR base/head isolation with Git. These cases do not simulate live Dependabot updates or prove compatibility with Java and Python yet.

## Updating the candidate

Replace both Guardcycle references in the consumer workflow with the same reviewed full commit. Verify the source first because the harness imports its code. Run both scenarios and the test suite before opening a PR. Keep the matrix read-only and use ephemeral runners.
