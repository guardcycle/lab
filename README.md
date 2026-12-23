# Guardcycle Lab

An external consumer for Guardcycle’s first dependency review prototype. All artifacts are synthetic. URLs use the reserved `.invalid` domain. Run the tests without installing any of the example packages.

For a complete local run from a blocked change to a verified rollout, see the [delivery example](lifecycle/README.md). Use the same action source revision for the delivery and dependency examples.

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

For a wall-clock CLI comparison, run `node ../actions/src/cli.mjs projects/php/composer/base/composer.lock projects/php/composer/candidate/composer.lock projects/php/composer/releases.json`. The CLI uses the actual wall clock, so past fixtures can pass. Use the script above to reproduce the original 70 hours remaining.

CI exercises both fixtures through the exact engine checkout, then calls the standalone cooldown action directly in a separate job. The action project tests PR base/head isolation with Git. These cases do not simulate live Dependabot updates or prove compatibility with Java and Python yet.

## Choose the example

| Starting point | Run | Boundary |
| --- | --- | --- |
| Library | The npm or Composer check above | Node.js 24 and Git, offline. No Docker required |
| Service with a CI artifact | The [bundle example](lifecycle/README.md#try-the-individual-profiles) | Hashes the supplied bytes. The sample inventory is self-declared |
| Shared base images | The [base graph and rollout](lifecycle/README.md) | Plans affected roles offline. The full drill needs Docker and matching source directories |

Use a trusted checkout for the harness. Treat proposed locks as input only. The consumer workflow grants `contents: read`, checks out both repositories without persistent credentials and invokes the standalone age check. Local fixture checks never contact a package registry. The image download step of the full drill may need network access.

## Updating the candidate

Replace both Guardcycle references in the consumer workflow with the same reviewed full commit. Verify the source first because the harness imports its code. Run both scenarios and the test suite before opening a PR. Keep the matrix read-only and use ephemeral runners.

If a pin is revoked, stop using its results and identify every run, artifact and permission that relied on it. Recheck the same inputs with an independently reviewed replacement before resuming. Keep the compromised commit denied even after a rollback.

## Contribute or report a problem

Include the ecosystem, expected rule and smallest synthetic input with a change. Check that the positive case still passes and a deliberately incomplete case remains visible. Do not include production logs, private names or credentials. See the [MIT license](LICENSE).

For a suspected vulnerability in **Guardcycle Actions**, use [Report a vulnerability](https://github.com/guardcycle/actions/security/advisories) while signed in. For a lab-only concern, request a private contact from the maintainers without describing the issue publicly. Do not assume the Actions reporting setting applies to this repository.
