# Asset layout

All tracked public runtime images live under `public/assets/`; public URLs omit the `public` prefix.

- `cards/sets/<set>/full/`, `thumb/`: pair by stable printing ID, e.g. `bb-1.webp`. Do not rename a printing ID to a card title. Keep generated illustrations in `cards/illustration/` and shared back/placeholder artwork in `cards/`.
- `bakucores/sets/<set>/full/`: core faces by set; `thumb/` contains smaller legacy core previews. `bakucores/backs/` contains compact backs, and `backs/full/` contains the separate full-quality variants.
- `factions/`: large faction artwork. Game-rule faction icons stay in `symbols/factions/`; mechanics and stat icons stay in `symbols/`.
- `branding/`, `app-icons/`, `backgrounds/home/`, `playmats/`, `effects/`, `profile/`: purpose-specific images. Use lowercase kebab-case filenames for new assets.
- Public fonts, favicon, service worker and versioned article illustrations retain their existing locations.

The runtime resolves historical asset URLs via `lib/asset-paths.ts`. Preserve the compatibility mapping if adding another move; never change catalogue IDs, card geometry or image bytes merely to move files. Importers generate the canonical layout. Use `npm run assets:clean` for a read-only card asset cleanup report. The two sets of BakuCore backs are not duplicates: the compact and full variants have different image content and file sizes.

Use `npm run assets:validate` to report misplaced legacy files or missing card image variants.

## Card artwork updates

Replace or add artwork under `cards/sets/<set>/full/`, using its stable printing filename. The production build and `npm run dev` synchronize matching thumbnails automatically before serving or hashing assets. WebP thumbnails are generated at 160 × 224 pixels, quality 84, with transparent rounded corners; SVG placeholders are copied unchanged. A missing, changed, or manually modified thumbnail is regenerated, and orphaned WebP/SVG thumbnails are removed. Existing card illustration crops are also refreshed by the production build. No image processing runs in the deployed Worker.

Use `npm run assets:thumbnails` to synchronize locally without building, or `npm run assets:thumbnails -- --force` to regenerate every pair. The tracked `scripts/card-thumbnail-sources.json` stores content fingerprints for existing pairs; commit updated thumbnails and this manifest after local generation to avoid repeating work on clean CI checkouts. Replacing only the full artwork is sufficient for the deployed build to generate the correct thumbnail automatically. Initial fingerprints adopt the existing paired artwork without recompressing it.
