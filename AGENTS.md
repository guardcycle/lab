# Guardcycle Lab

This is a public consumer. Add an example only when it demonstrates a missing part of the documented external contract. Keep development diagnostics, production inputs, pilot data and performance measurements out of this project.

1. Inspect both action references in [consumer.yml](.github/workflows/consumer.yml). Review the sibling engine checkout before importing it. Record any difference between its HEAD and the workflow pin.
2. Follow [guardcycle-scenario](.agents/skills/guardcycle-scenario/SKILL.md) for a fixture or assertion change. Keep base, candidate and catalog independent. Never install fixture packages or execute proposed scripts.
3. With Node 24 and both checkouts mounted read-only as siblings in an offline, digest-pinned container, run `node scripts/check.mjs ../actions` then `node --test`. No package install is needed.

Report the ecosystem, expected outcome and observed rule. An exception or a generic failure cannot prove a policy block. The harness uses a fixed clock. CI also invokes the standalone action with wall time. Claim root-action coverage only with a corresponding invocation.
