# From a blocked change to a verified rollout

Use the reviewed example archive or matching source directories named `lab` and `actions`. The latter needs `src/change.mjs`, `src/promotion.mjs` and `src/fleet.mjs`. Use the action revision in [the consumer workflow](../.github/workflows/consumer.yml). The revision inside the synthetic change is fixture data.

From the directory containing both folders, review the scripts and run

```sh
bash lab/lifecycle/run.sh
```

You need Bash 3.2 or newer and Docker with Linux containers. The script pulls the pinned Node, Alpine, PHP and Distribution images only when absent. After that it runs offline. The registry uses a private loopback interface and exposes no host port. No account, token, host scheduler, package installation or mounted Docker socket is needed. The script removes its temporary files and containers on exit. Docker keeps the downloaded images and the two untagged builds.

For a supplied archive, verify the signature against a key obtained independently and compare the archive digest to the signed statement before extraction. Use an empty directory. Stop if the archive has unexpected paths, links or files. The demonstration does not require the rest of either repository.

## What to look for

1. A temporary Git repository contains two independent lock snapshots and a trusted release catalog. A new transitive dependency and a mutable action block the change. The proposed one-hour policy cannot override the base. Pinning the action leaves 70 hours to wait. The same commit passes at 72 hours.
2. The admitted commit becomes the first signed image. Its application layer contains npm metadata and Supervisor 4.2.4 metadata. The builder reads the layer back, checks its contents against the source, applies a small denylist and signs the result. The deployer pulls by digest and checks the configuration of the running workers.
3. A new advisory identifies all ten workers with one analysis of the deployed image. Only then does a second commit update Supervisor to 4.2.5. The npm lock stays unchanged.
4. The example replaces nine workers, omits the last reading, rolls one worker back, then replaces both old workers. It checks FPM and the pending cron definition at every stage. Both FPM pings must return `pong`. The same scheduled container must complete as UID 65534.

| Phase | Verified at desired digest | Exposed | Unknown | Incident |
| --- | ---: | ---: | ---: | --- |
| initial | 10 | 10 | 0 | open |
| partial | 9 | 1 | 0 | open |
| lost | 9 | 0 | 1 | open, incomplete |
| rollback | 8 | 2 | 0 | open |
| final | 10 | 0 | 0 | resolved |

The first row illustrates why verifying the running digest and checking for vulnerabilities are separate operations. A new advisory can affect every replica even when the deployment matches its target.

## How to decide whether to close the incident

```mermaid
flowchart TD
    A["Admitted commit at 72 hours"] --> B["Sign, verify and deploy by digest"]
    B --> C["Next day · one advisory, ten exposed workers"]
    C --> D["Patch Supervisor in a later commit"]
    D --> E["Verify the new digest and replace nine workers"]
    E --> F["One old worker · keep open"]
    F --> G["Missing reading · incomplete"]
    G --> H["Reverify and roll back one worker · two exposed"]
    H --> I["Replace both old workers"]
    I --> J{"Ten healthy and corrected, FPM and cron unchanged?"}
    J -->|Yes| K["Resolve and run the scheduled job"]
    J -->|No| L["Keep open and investigate"]
```

| Symptom | Who checks and what to do |
| --- | --- |
| Missing input or older engine | The maintainer checks the sibling directories and `actions/src/change.mjs`. Restore the reviewed pair, then run the command again. Never relax the test or run a proposed script |
| Image pull fails or registry refuses connections | The operator checks Docker availability with `docker version` and reviews the four image pins in `lab/lifecycle/run.sh`. The client retries the local readiness probe for about five seconds. Restore access to the pinned images before a fresh run. Never expose a host port |
| Signature, digest, health or role check fails | Stop the rollout. The operator verifies the source and build identity with the maintainer. Discard unverified results. Retry the full isolated drill from clean inputs. A known-good rollback still requires verification |
| One reading is missing or a replica still runs the old digest | The service owner compares the phase table with the output. Keep the incident assigned, restore observations, then recheck every replica. Escalate unexplained drift or failed rollback to the operator |

A successful run ends with `final resolved verified 10 exposed 0 unknown 0 complete`, a second FPM response and `cron uid=65534 job=done`. If any of these is absent, keep the case open. The script exercises both the failure and recovery paths in one run.

## Scope and trust

The clock, provider receipt and advisory are simulated. Supervisor is represented by distribution metadata. No proposed package or workflow is executed. The inventory covers the application layer only. It does not replace an OS or third-party vulnerability scan. The example uses an ephemeral Ed25519 key per build and a local session directory. A deployment system needs independently provisioned trust, an enforced review and a separate policy for rollback. The example deliberately permits a temporary return to the affected version inside the isolated environment and keeps the alert open.

## Try the individual profiles

With Node.js 24, run the following from the same directory. The library demonstration works without Docker. The service reads an example artifact and the shared-base demonstration calculates which roles need a new build.

```sh
node actions/docs/try.mjs library
printf '%s\n' '{"components":[{"type":"npm","name":"demo","version":"1.0.0"}]}' > bundle.json
node actions/docs/try.mjs service bundle.json
node actions/docs/try.mjs bases
```
