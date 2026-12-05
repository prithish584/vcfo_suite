# Design rules with numbers, examples and sources

## Contents
DR-RAD, DR-RADSIZE, DR-SPACE, DR-GROUP, DR-PRIMARY, DR-SEPARATE, DR-SHADOW, DR-OPTICAL, DR-NUM,
DR-TYPE, DR-INPUT, DR-MOTION, DR-LOAD, DR-STATES, Reference numbers, Sources

## DR-RAD Concentric nested radius
inner radius = outer radius − gap, where gap = padding + border width.
Both curves then share one center: one circle inside another.
```
WRONG  outer 16, inner 16          RIGHT  outer 24, pad 12, inner 12
╭──────────────────╮               ╭────────────────────╮
│╭────────────────╮│               │  ╭──────────────╮  │
││    Pay now     ││               │  │   Pay now    │  │
│╰────────────────╯│               │  ╰──────────────╯  │
╰──────────────────╯               ╰────────────────────╯
```
CSS: `--inner: max(0px, calc(var(--outer) - var(--pad) - var(--border)));`
If the gap is bigger than the outer radius, the inner radius becomes 0 or a small 2–4px.
Child radius is never bigger than parent radius.

## DR-RADSIZE Radius scales with size
Example scale: chip/input 6, button 8, card 12, modal/sheet 16–20. One radius everywhere looks stamped.

## DR-SPACE Spacing scale
4, 8, 12, 16, 24, 32, 48, 64. No 13, 15, 22. Start with too much space, then remove.

## DR-GROUP Proximity
Label → input 4–8. Field → field 16–24. Section → section 32–64. Inside < between, always.

## DR-PRIMARY One primary action
One filled button per view. Others outline or text. Destructive actions use red and are not the default.

## DR-SEPARATE One separator
Pick one: whitespace, border, background fill, or shadow. Not every block needs to be a card.

## DR-SHADOW Layered shadows
Two layers: soft wide ambient + small tight direct. Tint toward the background hue.
`box-shadow: 0 1px 2px hsl(220 30% 20% / .08), 0 8px 24px hsl(220 30% 20% / .08);`

## DR-OPTICAL Optical alignment
Trust the eye over the box. Nudge ±1px when needed. Play icon in a circle shifts right. Round shapes
look smaller than squares: make them 5–10% larger. Icons align to text cap height.

## DR-NUM Numbers
`font-variant-numeric: tabular-nums`. Right-align in tables. Same decimals in a column. Units in the header.

## DR-TYPE Typography details
`…` not `...`. Curly quotes. Non-breaking space between number and unit (10 kg). Numerals for counts.
Body line length 50–75 characters (~`max-width: 70ch`). Body line-height 1.4–1.6, headings 1.1–1.25.
Max 2 families, 4–5 sizes. Uppercase labels get +0.04em to +0.1em letter-spacing.

## DR-INPUT Mobile inputs
Input font ≥16px on mobile, or iOS zooms. Never disable zoom.

## DR-MOTION Motion
Animate only `transform` and `opacity`. Never `transition: all`. 150–250 ms for UI.
Ease-out entering, ease-in leaving. Respect `prefers-reduced-motion`.

## DR-LOAD Loading
Wait 150–300 ms before showing a spinner or skeleton. Once shown, keep it at least 300–500 ms.
Set image width/height so layout does not jump.

## DR-STATES States
Interactive: default, hover, focus-visible, active, disabled, loading. Hover/active/focus have more
contrast than rest. Lists: empty, loading, error, one item, many items, very long text.

## Reference numbers (checked by delegated skills, kept here for quick lookup)
| Item | Value | Source |
|---|---|---|
| Text contrast | 4.5:1 normal; 3:1 large (24px, or ~18.5px bold) | WCAG 1.4.3 |
| Non-text contrast | 3:1 | WCAG 1.4.11 |
| Target size min | 24×24 CSS px (AA); 44×44 (AAA) | WCAG 2.5.8 / 2.5.5 |
| iOS target | 44×44 pt default, 28 min | Apple HIG |
| Android target | 48×48 dp, 8 dp apart | Material |
| Line length | 50–75 chars | Baymard |

## Sources
- Nested radius: https://cloudfour.com/thinks/the-math-behind-nesting-rounded-corners/
- Vercel Web Interface Guidelines: https://github.com/vercel-labs/web-interface-guidelines
- WCAG 2.2 target size: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- WCAG contrast: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- Apple HIG accessibility: https://developer.apple.com/design/human-interface-guidelines/accessibility
- Line length: https://baymard.com/blog/line-length-readability
- Laws of UX: https://lawsofux.com
- Refactoring UI (book by Adam Wathan and Steve Schoger)
