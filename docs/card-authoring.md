# Card editing and authoring

The Compendium is the single browser entry point for card editing. An authenticated Administrator selects a printing, including the displayed alternate printing or Fusion face, and chooses **Edit Card**. The former /tools/card-editor page redirects to the Compendium; its old component and styles are removed.

## Editor workflow

- **Properties:** fixed printing identity, contextual printed characteristics, faction identity, independent BakuCore indicators, artwork and source metadata. The original scan remains visible.
- **Printed Text:** canonical symbol insertion from the shared reference assets, rendered preview, token checks, advisory mechanic recognition and comparison with the authored rules. Regeneration is explicit and requires confirmation.
- **Rules:** structured controls generated from the existing typed model for play permissions, costs, choices, abilities, triggers, instructions, conditions, actions, expressions and provenance. The duplicate instruction actions alias is derived from effects. No raw JSON editor or new rules language. Unknown model fields are flagged instead of discarded.
- **Rolling:** audited live probabilities for applicable Character cards, with validation and reset to defaults. Existing matches retain their recorded thresholds.

Drafts are saved per account and printing in browser storage, tied to the reviewed catalogue and rules fingerprint. A stale draft requires an explicit review or discard. Matching older single-card browser drafts can be recovered. Review bundles can be imported and exported without affecting the active game. The editor keeps generated suggestions separate from the authored definition; exported definitions always remain draft/unreviewed.

## Publication boundary

Live card metadata writes are restricted to repository artwork paths, scan availability and source text. Server-side validation enforces the same allowlist; gameplay characteristics, printed rules text and authored rules are never written by the card-save endpoint. Rolling uses its existing dedicated audited endpoint. Older full-record overrides are not deleted by migration: unsafe fields are no longer applied to the active catalogue, are surfaced for export, and are preserved in the audit before a new metadata save or reset replaces the stored record. Review any existing legacy overrides before deploying this change.

**Test Card** opens the Gameplay Testing workspace with the current validated draft. The handoff is scoped to the current account and browser tab. For Character cards, the preview can use the current rolling fields without a live save. To test multiple printings together, export their review bundles and add them under **Draft presets** in the testing workspace. The test worker executes the authored rules in an isolated session.

## Command-line review and production workflow

The CLI and content gate remain the source-controlled authoring workflow. Numeric scaffold input still defaults to Battle Brawlers; set-qualified IDs are supported.

```bash
npm run card:author -- export bb-93 fireball-authoring.json
npm run card:author -- scaffold br-221-artulean-ultra draft.json
npm run card:author -- validate fireball-authoring.json
npm run card:author -- patch fireball-authoring.json
npm run test:authoring
```

Review bundles retain base identity, changed and removed fields, generated and manually authored definitions, issues, provenance, fingerprint and golden-test scaffold. A valid structural definition is not proof of correct gameplay. Review against original scans and rules authorities, implement changes in source control, add behavioural tests, update the content lock, run all production gates and deploy a versioned revision. Canonical card data and the engine's reviewed rules remain authoritative.

The schema generator reads the engine's existing data-only type declarations; run node scripts/generate-rule-authoring-schema.mjs after changing those declarations. The authoring suite checks the generated schema is current, the retirement boundary, supported rule variants and live override safety.
