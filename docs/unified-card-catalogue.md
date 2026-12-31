# Unified card catalogue

`content/cards/<set>.json` is the editable source for all registered printings. All sets share `content/card-catalogue.schema.json`. Each record uses the same named fields, with optional Fusion, collector suffix and armor fields. The original catalogue identities, printed characteristics, mechanics tags, artwork and source labels are preserved. Construction identity is derived from the canonical name and effect as before; alternate printings and evolution matching retain existing rules.

`content/sets.json` defines catalogue order, display order, names, collector totals, record counts, duplicate-number policies and expected type totals. Keep the two orderings distinct to preserve existing behaviour. When adding a set, add its JSON and metadata and update the type totals. Review format eligibility and mechanics separately.

Edit the JSON source, run `npm run catalogue:compact`, then commit the source plus `lib/catalog.compact.generated.json` and `lib/content/card-sets.generated.ts`. These generated files are not separate sources. `npm run validate:content` and the production build reject stale generated data. The compact format preserves absent optional properties rather than replacing them with null.

The former BB and Armored Alliance import scripts now export draft JSON outside the canonical catalogue. Review printed characteristics against your supplied scans, merge deliberately and regenerate; do not overwrite reviewed records from an older workbook. Existing artwork imports and thumbnail generation are independent of catalogue authoring.

## Canonical identity and reprints

A card's construction identity is now `identity:<canonical printing ID>`, separate from each registered physical printing ID. The source-controlled `content/card-identity-registry.lock.json` pins alternate links and historical text-key aliases. The compact generator emits only exceptional aliases into `lib/content/card-identity-registry.json`; the frozen source catalogue supplies all other historical keys, independently of live overrides. A new card defaults to its own printing ID; import review can associate an equivalent printing with an existing identity. Never change an established identity as a side effect of editing text, rarity or artwork. Existing restrictions are normalized on read and write, merging overlapping legacy limits using the strictest value. Previous deck codes retain physical printing IDs and preferred artwork is recovered from validated legacy preferences.

The initial source audit compared all 1,734 bundled records and 191 SG import records by name, rules wording, faction, cost, combat stats, armor, indicators, evolution and complete Fusion profile. The reviewed SG cross-set links are SG-1→BR-6, SG-52→BB-134, SG-109→BB-158 and SG-115→BB-180, plus five Elemental printings. Different Character statlines remain separate. Add further proven alternate links to the source lock without renaming established anchors, then regenerate with `npm run catalogue:compact`. Historical aliases survive source text corrections because the generator retains all lock entries that no longer derive from the catalogue.

Meta legality uses the set of currently approved printings of an identity, not the artwork selected in a deck. Pending imports do not unlock other printings. Existing server and client deck validation, AI eligibility and Competitive restrictions share this identity mapping. A publication preserves the identity chosen before first approval; published-rule revisions remain independent immutable snapshots.



The compact catalogue uses lossless field-relative tokens for display names, single-faction lists, collector numbers and slugs when their exact values can be reconstructed from other fields. The generator and runtime share one decoder; the build verifies an exact roundtrip of every source record, including optional fields and escaped literals.
