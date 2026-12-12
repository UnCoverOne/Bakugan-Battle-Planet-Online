# Card asset contract

Card scans are stored in two variants:

- `full/` preserves the supplied scan's native pixel dimensions (with EXIF
  orientation normalized and a transparent rounded-corner mask). Full images
  use quality-90 lossy WebP to keep repository and download sizes practical.
- `thumb/` is a proportional 160x224 canvas for hands, catalogues and other
  repeated small surfaces (quality 84 WebP).

Use `cardArtSource(card, "thumbnail")` (or the shared responsive card image)
for dense surfaces and `cardArtSource(card, "full")` for inspectors, enlarged
previews and exports. Flip cards use the same physical portrait canvas; the
readable presentation applies the shared rotate/scale transform in `CardArt`.

## Importing any set

The native importer recognizes all current set codes: BB, BR, AA, AV, FF, SV,
PS1, CP, DI, EX and GG. Card filenames normally include the code (for example
`Aquofreeze_Beam_ENG_2_CO_FF.png`). If an exported filename omits the final
`_{SET}` token, the importer infers the code from the archive name (for
example `Armored Elite Card Images.zip` → AV or `DI Card Images.zip` → DI).

Pass one `--archive` option for each ZIP. The first copy of a duplicate card
wins; byte-identical duplicates are skipped and conflicting copies stop the
import so an incorrect image cannot silently replace a card.

```sh
npm run assets:native -- \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Age of Aurelus Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Armored Elite Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Bakugan Resurgence Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Battle Brawlers Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/CP Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/DI Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/EX Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Fusion Force Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Geogan Generations Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Missing Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/PS1 Card Images.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Shields of Vestroia Card Images 1.zip" \
  --archive "D:/Channel/B2/Card Images/ZIP Files/Shields of Vestroia Card Images 2.zip"
```

Known Flip/Flip Hero ranges are applied automatically for BB, BR, AA, AV, FF
and SV. For a new set, add its range without changing the importer, for example:

```sh
npm run assets:native -- --archive "path/to/new-set.zip" --flip-range GG:1-20
```


## Cleaning unused files

The cleanup tool scans repository source files for references under
`public/assets/cards`. It is read-only by default and always preserves the
shared `card-missing.svg` fallback.

Preview the files and total size that would be removed:

```sh
npm run assets:clean -- --repo .
```

Review the list, then remove exactly those files with:

```sh
npm run assets:clean -- --repo . --apply
```

Run this only after the catalogue references have been regenerated. The tool
never removes ZIP archives or files outside `public/assets/cards`.

## Compact illustrations
The build generates upright 240 × 209 WebP illustrations per printing under public/assets/cards/illustration/ using the common geometry in lib/content/card-illustration.ts. The flat-top hexagonal mask is applied at render time. The raw physical scans are unchanged. Flip and Flip Hero scans are rotated −90° once at the rendering or extraction boundary, never again on extracted art. Defaults (width, centre x, centre y) are Action/Hero 81%, 50%, 38.5%; Evo/Character 75%, 50%, 37%; Baku-Gear 70%, 50%, 38.5%; Flip/Flip Hero 35%, 50%, 40.5%. Administrators can override a printing from Card Inspector → Edit illustration; persisted normalized coordinates use the same geometry on compact scans at runtime. Reset restores the build-generated default. Migration 0027 adds revisioned crop settings, with administrator authorization and audit records. Run npm run assets:illustrations for development builds.
