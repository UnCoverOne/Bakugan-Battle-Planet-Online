# Gameplay playmats

Playmats are cosmetic backgrounds, independent of the Hide Matrix, card zones,
gameplay geometry and engine state. Playmat.tsx defines the catalogue of stable
IDs and display names. Playmat.module.css owns each design. GameScreen accepts
an optional playmatId; missing or unknown IDs resolve to classic-red.
Live play, the lab and replay share this component.

To add a design, append a unique permanent ID and dedicated CSS class.
Use CSS gradients or locally hosted background images. Never place interactive
elements or board geometry in the playmat. Future player preferences can pass
the selected ID into GameScreen; selection UI and persistence are not yet wired.

Classic Red copies the original main-branch gradients. Its rim is inset to
avoid shifting board coordinates. The existing hex grid is unchanged.
