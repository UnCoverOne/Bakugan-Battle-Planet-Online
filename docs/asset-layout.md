# Asset layout

All tracked public runtime images live under `public/assets/`; public URLs omit the `public` prefix.

- `cards/sets/<set>/full/`, `thumb/`: pair by stable printing ID, e.g. `bb-1.webp`. Do not rename a printing ID to a card title. Keep generated illustrations in `cards/illustration/` and shared back/placeholder artwork in `cards/`.
- `bakucores/sets/<set>/full/`: core faces by set; `thumb/` contains smaller legacy core previews. `bakucores/backs/` contains compact backs, and `backs/full/` contains the separate full-quality variants.
- `factions/`: large faction artwork. Game-rule faction icons stay in `symbols/factions/`; mechanics and stat icons stay in `symbols/`.
- `branding/`, `app-icons/`, `backgrounds/home/`, `playmats/`, `effects/`, `profile/`: purpose-specific images. Use lowercase kebab-case filenames for new assets.
- Public fonts, favicon, service worker and versioned article illustrations retain their existing locations.

The runtime resolves historical asset URLs via `lib/asset-paths.ts`. Preserve the compatibility mapping if adding another move; never change catalogue IDs, card geometry or image bytes merely to move files. Importers generate the canonical layout. Use `npm run assets:clean` for a read-only card asset cleanup report. The two sets of BakuCore backs are not duplicates: the compact and full variants have different image content and file sizes.

Use `npm run assets:validate` to report misplaced legacy files or missing card image variants.
