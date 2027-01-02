# Longview planning release

## What changed

The success threshold uses whole paths. At 90% it requires 4,500 of 5,000. The seed 1 default duration changes from 285 months to 280. At $7,400 per month it changes from 746 to 708. Duration measures spending coverage. A positive reserve adds a second test in real dollars at the horizon. Lifetime estimates use the existing life tables independently.

Open Advanced to mark wages eligible for extension. Unlabeled income keeps fixed dates. Combine changes accepts one chosen job or a new wage, tests selected combinations within limits and verifies each result on the full seeded markets. It samples guardrail limits and nearby monthly budgets and can miss other solutions. Starting savings changes, including annual checkups, preserve the account proportions.

Historical replay is chronological and rebalances yearly. There are 39 overlapping 60-year windows in the 1928–2025 observations. The PDF, CSV and backups are generated on the device. PDF charts are vector graphics. Characters outside the built-in Western font are represented by their Unicode identifiers.

## Handoff and persistence

BracketWise uses the fragment parameters from=bracketwise, bw=2 and net=1. The optional accounts object holds three integer balances in taxable, traditional, Roth order, percentage rates, an index permutation for withdrawal order, and a surplus index. Unsupported cash or inherited balances set other=1 and stay pooled. Transfers start with zero additional tax. Legacy handoffs also keep the included-tax assumption and show a review warning. Wages use a parallel marker string with w for fixed wages, e for explicitly extendable wages and - for other income. Old unclassified flows stay fixed.

Backups retain format 1 with settingsVersion 2. Do not roll back to a build that would discard version 2 fields on save. Download a backup before changing versions. To limit a regression, set VITE_LONGVIEW_OPTIMIZER, VITE_LONGVIEW_REPLAY or VITE_LONGVIEW_ACCOUNTS to false independently and rebuild. Disabling account entry preserves existing saved splits. Avoid passing plan values in query strings or logs.

## Optional synchronization

Local use is the default. To enable sync in a dedicated Supabase project, apply the migration under supabase/migrations and configure the email authentication template to send an OTP using {{ .Token }}. Use a separate staging project for sign-in and two-user acceptance tests. Never run the disposable SQL test fixture against a live project.

Set VITE_LONGVIEW_SYNC=true, VITE_SUPABASE_URL to the HTTPS project URL without a trailing slash, and VITE_SUPABASE_PUBLISHABLE_KEY to the publishable key. Keep privileged keys out of the build. Verify owner isolation, email delivery, revision conflicts, sign-out, offline deletion and recovery before enabling production. Disable the switch and rebuild to turn off sync.

Saved plans remain local until explicitly selected for upload. The sync dialog uses a memory-only login and disconnects on close. Unsent actions are retained by owner on this device and retried online in the dialog or on the next sign-in. An edit to an existing cloud copy prompts for a version choice and preserves both locally. A cloud deletion removes the payload and retains the identifier, revision, timestamp and owner to detect stale writes. Deleting a local plan leaves the cloud copy alone.

## Release verification

Run npm ci, npm run lint, npm run typecheck, npm test, node --test scripts/gate.test.mjs and npm run build. The workflow installs Playwright separately and runs npm run test:e2e against the build on desktop and 390-pixel phone viewports in Chromium and WebKit. For synthetic model timings bundle scripts/benchmark.ts with esbuild for Node and run the resulting script. Browser timing logs contain durations only.

Vercel builds every push to main straight away, but keeps it off the live site until the verify job in .github/workflows/ci.yml passes for that commit. This is a setting of the Vercel project (Settings, Build and Deployment, Deployment Checks), so nothing in this repository shows whether it is on. Vercel finds the job by name: after renaming it, choose it again there. A version whose checks fail or never finish stays off the live site, which keeps the last good one. Inspect CI, then push a fix or rerun the checks for the same commit. Force Promote in Vercel skips the checks.

scripts/gate.mjs did this before, by asking GitHub from inside the build, where GitHub's limit on unsigned requests could stop a good update. It is kept as a fallback. If the setting can't be used, put "node scripts/gate.mjs && " back at the start of buildCommand in vercel.json and enable Vercel system environment variables.
