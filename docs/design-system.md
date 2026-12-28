# Bakugan Battle Planet Online design system

## Source typography

The archived official Bakugan website stylesheet included with the project imports:

- **Lato** — 400, 400 italic, 700 and 700 italic
- **Titillium Web** — 400, 400 italic, 700 and 700 italic

The stylesheet assigns Lato to body copy and Titillium Web to navigation, buttons, page titles and section headings. It also declares a custom `Bakugan` font, but that font is an icon glyph set rather than a text face and should not be used for interface copy.

## Type roles

| Role | Family | Weight | Style | Casing |
| --- | --- | --- | --- | --- |
| Body copy, descriptions, form values and tables | Lato | 400 | Normal | Sentence case |
| Emphasised body copy | Lato | 700 | Normal | Sentence case |
| Page and section headings | RBNo3.1 / Titillium Web | 700 | Italic | Uppercase |
| Navigation, buttons, badges and compact labels | Titillium Web | 700 | Normal or italic | Uppercase |
| Numerical game data | Lato | 700 | Normal, tabular figures where useful | As written |

Use the loaded font weights and the shared typography roles in the design stylesheet. RBNo3.1 is locally hosted in regular and italic display weights.

## Current colour anchors

| Token | Value | Use |
| --- | --- | --- |
| `--bb-pyrus` | `#e60012` | Primary actions |
| `--bb-focus` | `#7cc9ff` | Focus and active navigation |
| `--bb-page` | `#10151c` | Main page background |
| `--bb-nav` | `#151b23` | Inset and navigation surfaces |
| `--bb-panel` | `#202832` | Panels and ordinary controls |
| `--bb-text` | `#f1f5f9` | Primary text |
| `--bb-muted` | `#a5b2c2` | Secondary information |
| `--bb-border` | `#34404d` | Control and panel borders |

Faction colours remain contextual and should not replace the core red/blue interface hierarchy.

## Visual rules

1. Use dark, high-contrast surfaces with restrained red and cyan accents.
2. Use italic uppercase display type for major headings, not for paragraphs.
3. Use one clear primary action per panel. Secondary actions should be visually quieter.
4. Keep corner cuts, hexagonal geometry and glow effects as accents rather than applying them to every element.
5. Use the shared spacing, colour and typography variables from `app/design-system.css` instead of introducing local alternatives.
6. Preserve a visible cyan focus ring for keyboard users.
7. Do not use `Impact`, `Arial Narrow` or device-only fonts in components. Use `var(--bb-font-display)`, `var(--bb-font-interface)` or `var(--bb-font-content)`.
8. Do not use the custom Bakugan icon font for readable text.

## Component guidance

### Headings

- H1: RBNo3.1 700 italic, uppercase, compact line height.
- H2–H3: same family and weight with progressively reduced scale.
- Eyebrows and labels: Titillium Web 700, uppercase, increased tracking.

### Body content

- Lato 400 with a line height around 1.45–1.6.
- Avoid all-uppercase paragraphs.
- Use Lato 700 for important values rather than increasing the font weight beyond 700.

### Controls

- Buttons and navigation use Titillium Web 700.
- Interactive focus uses `--bb-focus`.
- Disabled state must remain legible and must not rely on colour alone.

### Game screen

- Zone labels use Titillium Web 700 and the shared display token.
- Rules text, card descriptions and logs use Lato.
- Numerical counters should use tabular figures where alignment matters.

## Current shared interface controls

`app/design-system.css` is the canonical visual source for common controls. The React wrappers in `components/design-system/primitives.tsx` emit the same shared classes used by native controls; they do not carry a second stylesheet. Use `bb-button` with the primary, blue (save), danger, quiet, compact and icon variants; use `bb-field` for standalone inputs, and `Field` for labelled form controls. Secondary actions use the base button. Use `bb-status`, `bb-tabs` and `bb-panel` for ordinary semantic status, navigation and surfaces.

Existing composite controls use `data-bb-control` (button, field, choice, tab, dialog, search or stepper) to share the same visual defaults while local CSS owns layout, sizes and specialized states. Do not copy generic button or field color rules into new editor modules. Gameplay, art tiles, faction artwork, native card presentation and window docking remain specialized; do not apply ordinary control geometry to them.
