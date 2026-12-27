# Card Creator
The standalone /card-creator route uses local React state and native Canvas 2D. It does not import the runtime catalogue, store projects, upload artwork, or publish records. Guests reach it through the profile utilities; registered users find it below Collection.

The 21 owner-supplied WebP frames share 731 × 1026 native dimensions. The initial Action and Hero templates use the shared baseline. Layout coordinates are provisionally calibrated against those frames, not a set of approved typography reference renders. Embedded copyright text remains part of the frame; the collection field displays only the user-entered collector number or set. Card names use a faction-tinted downward shadow based on the frame’s leading faction; dual-faction selection order does not affect it.

Add a type to lib/card-creator/templates.ts when its assets are available. Define its artwork rectangle, ordered overlay paths, text rectangles, and optional energy/B-Power/damage boxes. Put registered transparent overlays in public/assets/card-creator/overlays; match the template canvas dimensions. New types automatically appear in the selector and only their configured numeric inputs are shown. A fundamentally different orientation or additional editable field may require extending template configuration.

The owner-supplied Helvetica Neue LT Pro Roman, Light Condensed and Swiss 721 Medium BT files are loaded on demand through FontFace. Confirm that the owner's respective licences permit public web embedding and redistribution before deployment. Card art filenames and user text remain local. WebP is requested at 95% quality by default, PNG is lossless; browser WebP encoding is not guaranteed lossless even at 100%.

The renderer uses the repository's existing symbol identifiers and draws their image assets inline. Bold and italic use ** and * markers (synthetic styling with the provided base fonts). No rule compilation or gameplay integration is performed.
