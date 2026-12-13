# Working on Tankmonitor

Read [README.md](README.md), [ARCHITECTURE.md](ARCHITECTURE.md), [the state contract](docs/STATE.md) and [ROADMAP.md](ROADMAP.md). Check the current files and test results before relying on a chat summary. For offline handover, provide this repository or at least the relevant modules, tests and expected fixtures. Never include private data.

Also read [installation](docs/INSTALLATION.md), [validation](docs/VALIDATION.md), [data usage](DATA-NOTICE.md) and the [internal storage model](docs/DATENMODELL.md). [Task-Instruktionen.txt](Task-Instruktionen.txt) is a prompt for external AI clients, not developer instructions. The [2.1.0 audit](docs/AUDIT-2.1.0.md) and [2.2.0 audit](docs/AUDIT-2.2.0.md) are historical records. Keep both and the [2.2.0 reproduction files](docs/audit-2.2.0) verbatim.

## Local workflow

Use Node.js 22 or newer. No packages are required. Run commands from the repository root.

- `npm test` checks the tracked single-file build and runs the isolated Node tests, including the editor self-test.
- Change modules under `src/`. The editor build in `dist/` is generated. Run `npm run build` after source changes.
- Use `npm run examples` only for intentional fixture updates. Inspect the JSON changes before accepting them. Run `npm test` again.
- `npm run berlin` is a separate public network check. CI and unit tests must stay offline. Keep live data out of commits.
- Keep user documentation and the common task instructions in German. Include the user-visible consequence of any model or contract change.

## Invariants

1. Filter by actual information availability before rounding to slots. Never backdate a decision. Score only frozen choices, including their original set of eligible windows. Keep historical reconstruction outside live outcome metrics.
2. Keep base prices in integer thousandths of a euro per litre. Only `super_plus` adds an offset to E5. Never infer ROZ 98 from brands, premium grades or a price. Preserve the confirmed option through any result truncation.
3. Enforce lead time at delivery, a full hour, known overrides, closing buffer and deadline. Expose ambiguous data instead of presenting it as verified.
4. Keep model C out of the production decision. Measure changed actions, paired errors, missing observations and distinct days. Changes to live rules need regression coverage and an explicit version entry.
5. Keep network, persistence and notifications outside the model. The Apps Script runtime is shared. No native ES module syntax, external npm runtime, hidden setup side effects or duplicate globals. Keep the public functions in the contract test synchronized.
6. Credentials, real coordinates, account references, mail recipients and private URLs must stay out of version control, public examples, logs and issue reports. Avoid full HTTP errors. Preserve provider attribution and the opt-in for direct Tankerkönig access.
7. Do not mix deployment methods in a project. Keep the browser path working without clasp. Never infer a live deployment, message delivery or platform write permission from simulated tests.

Record release versions, live-rule changes, compatibility and user-visible effects in [CHANGELOG.md](CHANGELOG.md). Keep package.json and TM.version in sync. Change TM.dataFormat only for incompatible observation formats. For each handover, record the version, changed assumptions, commands actually run, unresolved evidence and the next test in [ROADMAP.md](ROADMAP.md). The user controls publication, deployment, notifications and time changes.
