# Battle Planet catalogue semantic audit — 20 December 2026

**Repository baseline:** main at \`ee865dcc0941618c5a03d2dcd75505f98d9905f3\` (after Energy Charge PR #322).  
**Audit implementation:** \`tests/catalogue-semantic-audit.test.ts\` in PR #323.  
**Status:** Complete **automated static coverage pass**, with targeted source and implementation triage. **Not** an assertion that all printed semantics are correct or that all flagged cards have been independently replay-tested.

## Scope and reproducibility

The audit compiles and inspects all **1,734 canonical card printings** with \`ruleDefinitionForCard\`. It traverses nested \`sequence\`, \`conditional\`, \`replacement\` and \`schedule\` actions, checks common printed effect families against typed actions, compares numeric Energy destruction quantities, examines explicit opponent-choice alternatives and multifaction attack typings, and checks rule text for obvious truncation or unbalanced symbols. It emits machine-readable \`CATALOGUE_AUDIT_SUMMARY\` and \`CATALOGUE_AUDIT_FINDING\` records in the Node regression test output, sorted in source catalogue order.

| Type | Printings |
| --- | ---: |
| Action | 448 |
| Flip | 128 |
| Hero | 83 |
| Evo | 336 |
| Character | 644 |
| Flip Hero | 5 |
| Baku-Gear | 90 |
| **Total** | **1,734** |

The initial full run found **2,219 typed instruction records**, including **760 instructions containing only an empty effect-sequence placeholder**, **61 cards whose entire immediate action tree was inert**, and **77 heuristic flags** across various categories. These are **not counts of broken cards**: many represent static abilities, payment alternatives, intrinsic abilities, choices or rule permissions evaluated outside the spell-resolution action tree. The refined audit explicitly recognizes intrinsic Reroll, ongoing extra card draws and payment alternatives to reduce those false alarms.

This is a **static semantic audit**, not a card-by-card full-game simulation or independent review of 1,734 card scans. It cannot prove a particular game state resolves correctly merely because a suitable action node is present. The audit's high-severity findings mean strong *static* evidence of an omission or source corruption; runtime verification remains necessary for mechanics-specific conclusions.

## Confirmed defects and high-priority candidates

The following IDs refer to canonical source printings, not user-deck instances.

| Priority | Card | Finding and evidence | Disposition |
| --- | --- | --- | --- |
| **P0 — confirmed data defect** | \`av-31\` **Incendiary Flames** | \`lib/content/generated/av-1.ts\` ends at \`...of one of your Bakuga\`; its rule text is cut off mid-word. The compiler yields no executable attack. External card references show this is a Pyrus attack based on a Bakugan's Damage Rating, rather than a fixed-damage attack. | Restore accurately sourced full text; implement typed selected-Bakugan damage-valued attack and genuine match regression (damage, eligible factions, and damage-reveal Flip interaction). |
| **P0 — confirmed data defect** | \`ff-127\` **Aquos Titan Eenoch Ultra** | \`lib/content/generated/ff-3.ts\` ends \`Boost: If you have seven or more Energy cards in play, +5 [Damage\` with an unmatched opening bracket. The intended Boost +5 effect cannot be correctly parsed from that text. | Verify the physical printing before changing locked text. Restore the complete symbol and ensure the Boost-gated stat effect is executable. |
| **P1 — strong implementation evidence** | \`br-23\` **Shadow Dogs** | Printed conditional Reroll-success clause grants +400 B-Power and a Victor ability requiring an opponent to discard two cards. The audit finds no \`discard\` action. \`parseAtomicEffects\` deliberately suppresses discard when it detects both \`if you open on the Reroll\` and \`Victor:\` in the same clause. | Reconcile the printed Victor grant, Reroll-open gating and discard timing; add a targeted Reroll + Victor regression. |
| **P1 — strong implementation evidence** | \`ff-27\` **Hyperpyrus** | Printed \`The next Action card you play this turn costs 2 [Energy] less to play.\` compiles into an empty immediate effect. The next-card cost regex accepts \`next card\` but not \`next Action card\`. | Add typed next-Action cost-reduction effect, preserve card-type restriction and one-shot duration; test paid Action after resolution. |
| **P1 — strong implementation evidence** | \`ff-69\` **Block and Bite** | Printed \`The next flip card you play this turn is free.\` compiles into an empty immediate effect. This phrasing is absent from the typed next-card free-cost parser. | Model one-shot Flip cost-free permission and verify against damage-revealed and normally playable Flip timing; avoid making every next card free. |
| **P1 — strong implementation evidence** | \`ff-73\` **Merciless Bakubrawler** | Printed \`Opposing Energy cards do not recharge at the end of this turn.\` compiles into an empty immediate effect. The current no-recharge flag is tied to \`uncharge-energy\` actions; this Flip instead specifies a freestanding opponent-wide end-turn restriction. | Add a duration-scoped recharge prevention; test that opponent Energy remains uncharged and restriction expires correctly. |
| **P1 — requires runtime check** | \`ps1-19\` **Lia, Calm and Collected** | Printed opposing-Bakugan attack damage cap of five; immediate action tree is empty. The card's Instabrawl payment is handled separately, but that does **not** by itself account for the damage cap. | Locate any existing defender-damage cap policy; if absent, implement as source-lifetime replacement/prevention and regression-test incoming attacks over five damage. |

**Confidence boundary:** The two P0 findings are confirmed corrupted source strings. For the other five, the audit confirms a missing immediate typed action or apparent parser mismatch; final determination of gameplay impact requires a targeted exercise of the actual match engine. No assertion is made that all seven are already replay-proven failures.

### Why some findings are *not* defects

- **27 intrinsic Rerolls** are intentionally omitted from the spell action tree and handled by \`playerCanActivateIntrinsicReroll\`/\`activateIntrinsicReroll\`; the existing \`tests/reroll-mechanic.test.ts\` explicitly distinguishes 27 intrinsic abilities from 33 regular Reroll actions.
- **Ongoing extra draws** (e.g. \`bb-192\` Strata, \`av-85\` Lily, \`sv-99\` Sophie Judson Warfield) are compiled by \`lib/rules/turn-draw.ts\`, not immediate \`draw\` effects.
- **Additional hand Energize / after-play Energize** (Lily and \`ps1-21\` Wynton) use \`lib/rules/energize-permissions.ts\`.
- **Cost changes and free-play alternatives** (e.g. \`bb-191\` Shun Kazami, \`bb-198\` Lightning, \`aa-112\` Darkus Hyper Vicerox, Rapid Fire cards) use \`CardPlayDefinition.costModifiers\` and the payment calculator, sometimes without a corresponding spell action.
- **Instabrawl** has a separate paid play mode; this does not establish that unrelated text on the same card has been implemented.
- **Sophie maximum hand-size effect** lives in \`lib/rules/hand-limit.ts\`; it should not be misclassified as a missing immediate action.

## Architectural finding: unsupported text can pass validation

\`lib/rules/catalogue-primitives.ts\` deliberately inserts \`{ kind: "sequence", effects: [] }\` when no action parser matches. \`lib/rules/catalogue-structure.ts\` preserves an equivalent placeholder for empty instructions. In \`lib/rules/catalogue.ts\`, \`validateCardAgainstRules\` rejects a zero-length effects array or an explicitly \`unsupported\` action but **does not reject recursively empty sequence effects**. Its extra coverage guards recognize a few particular attack/Energy-destruction phrasings only.

This is the failure mode behind a card such as the formerly broken Energy Charge: a structurally valid but semantically inert program can pass the content-lock workflow.

**Do not replace this with a blanket ban on empty sequences.** Some clauses are legitimate play-cost changes, intrinsic permissions, static modifications or selections. The correct fix is a compiler-owned explicit representation of *why* a clause has no immediate effect, plus a reviewable exception/coverage policy for non-actionable clauses and a failure on unrecognized actionable clauses. The validation must inspect nested executable leaf actions, mandatory-choice semantics, quantity/owner fidelity and all rule-bearing components, not just \`instruction.effects.length\`.

## Recommended implementation order

1. **P0 content repair** for \`av-31\` and \`ff-127\` after image/printing verification; use normal catalogue update mechanisms, refresh content lock and authoring outputs, and add affected-card tests.
2. **P1 rules fixes** for \`ff-27\`, \`ff-69\`, \`ff-73\` and \`br-23\`; investigate \`ps1-19\` via runtime damage tests. Avoid generic string matching where a typed choice or ongoing modifier is required.
3. **Preventative validator** with an explicit compiler metadata classification (\`runtime-effect\`, \`static-permission\`, \`payment-only\`, \`intrinsic-ability\`, \`viewer-only\`, \`unrecognized\`) and a small reviewed non-actionable allowlist. Reject new unexplained empty programs and malformed symbols in CI; never silently coerce to an empty sequence.
4. **Broader runtime matrix** for every distinct effect family and printed conditional branch, including opponent choices, X values, multi-faction attacks, ownership/scarcity, free-play and damage-reveal effects. Freeze each discovered regression as a golden test.
5. Keep the **audit test** in \`test:core\` so coverage is repeated. Convert diagnostic flags into failing invariants only after classifying exceptions, repairing baseline defects and avoiding incidental false positives.

## Evidence and limits

- Audit execution: [PR #323](https://github.com/UnCoverOne/Bakugan-Battle-Planet-Online/pull/323); initial run [CI #50652541211](https://github.com/UnCoverOne/Bakugan-Battle-Planet-Online/actions/runs/50652541211).
- Current audited source: [\`lib/rules/catalogue.ts\`](https://github.com/UnCoverOne/Bakugan-Battle-Planet-Online/blob/ee865dcc0941618c5a03d2dcd75505f98d9905f3/lib/rules/catalogue.ts), [\`lib/rules/catalogue-primitives.ts\`](https://github.com/UnCoverOne/Bakugan-Battle-Planet-Online/blob/ee865dcc0941618c5a03d2dcd75505f98d9905f3/lib/rules/catalogue-primitives.ts), [\`lib/rules/catalogue-structure.ts\`](https://github.com/UnCoverOne/Bakugan-Battle-Planet-Online/blob/ee865dcc0941618c5a03d2dcd75505f98d9905f3/lib/rules/catalogue-structure.ts).
- External reference for the truncated Incendiary Flames printed effect: [Bakugan Wiki](https://www.bakugan.wiki/wiki/Incendiary_Flames) and [CardAverage](https://cardaverage.com/games/bakugan-tcg/sets/av/31-incendiary-flames). These are corroborating community references, not verified card scans.
- **Not completed by the static pass:** independent manual comparison to all 1,734 original printed scans; full-state playthrough for each card; empirical proof that each candidate fails in every legal situation; fixing any identified card defects; comprehensive CI-blocking semantic validation. Those remain explicitly scoped follow-up engineering work, not presumed completed by a green test run.
