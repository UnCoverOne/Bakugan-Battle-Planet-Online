# Release workflow

All production changes belong to one version-numbered pull request per release. Never commit directly to main. Check existing release PRs before starting; add related work to the existing release branch rather than opening individual feature PRs.

- Hotfix: hotfix/vX.Y.Z.N, title Hotfix vX.Y.Z.N. Increment the fourth component (starting at 1).
- Patch: patch/vX.Y.Z, title Patch vX.Y.Z. Increment the third component and drop any hotfix suffix.
- Major update: release/vX.Y.0 or release/vX.0.0, title Major Update vX.Y.0 or Major Update vX.0.0. Increment minor or major respectively and reset lower components.

Set release.json once per release, with previousVersion matching main. Keep package.json and package-lock.json at the three-component base version (npm does not support four-component versions). Do not bump versions per commit. Keep technical implementation details and test results in the PR. Start urgent hotfixes from main; reconcile pending release branches with the new main before merging.

Exception: owner-authorised silent rollouts may be committed directly to main without a version increment, only through the single-use compatibility declaration and production artifact safeguards in `docs/silent-rollouts.md`. If verification fails or the scope is uncertain, use the standard release workflow.

Run existing CI and release validation before merging. Merge and deploy only with owner authorisation. Use the existing Cloudflare deployment procedure and verify /api/version on the live site. A merge alone is not proof of deployment.

Patch notes are exclusively administered through the website. Administrators may write and publish them before or after deployment. Never require, generate, edit, publish or synchronise patch notes as part of development, CI or deployment. Published notes do not determine the deployed application version.
