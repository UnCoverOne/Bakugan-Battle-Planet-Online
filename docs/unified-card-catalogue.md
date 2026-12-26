# Unified card catalogue

`content/cards/<set>.json` is the editable source for all registered printings. All sets share `content/card-catalogue.schema.json`. Each record uses the same named fields, with optional Fusion, collector suffix and armor fields. The original catalogue identities, printed characteristics, mechanics tags, artwork and source labels are preserved. Construction identity is derived from the canonical name and effect as before; alternate printings and evolution matching retain existing rules.

`content/sets.json` defines catalogue order, display order, names, collector totals, record counts, duplicate-number policies and expected type totals. Keep the two orderings distinct to preserve existing behaviour. When adding a set, add its JSON and metadata and update the type totals. Review format eligibility and mechanics separately.

Edit the JSON source, run `npm run catalogue:compact`, then commit the source plus `lib/catalog.compact.generated.json` and `lib/content/card-sets.generated.ts`. These generated files are not separate sources. `npm run validate:content` and the production build reject stale generated data. The compact format preserves absent optional properties rather than replacing them with null.

The former BB and Armored Alliance import scripts now export draft JSON outside the canonical catalogue. Review printed characteristics against your supplied scans, merge deliberately and regenerate; do not overwrite reviewed records from an older workbook. Existing artwork imports and thumbnail generation are independent of catalogue authoring.
