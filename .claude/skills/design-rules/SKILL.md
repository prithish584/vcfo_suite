---
name: design-rules
description: Checks and fixes UI against the craft rules AI-made interfaces usually break, such as concentric nested corner radius, spacing scale, grouping, one primary action, optical alignment, layered shadows, loader timing and AI-look tells, and routes accessibility, code-level and critique checks to the right skills. Use whenever UI, a component, screen, landing page or design is built or reviewed, before showing UI work to the user, and when the user says "check design", "polish this", "looks off", "looks cheap" or "looks AI made".
---

# Design rules

AI-made UI usually fails on small craft details, not big layout. This skill checks those details with
a validator loop and hands broad checks to skills that already do them well.

```
 screenshot (desktop + phone) ─▶ check rules ─▶ fix ─▶ screenshot again ─▶ all pass ─▶ show user
                                     ▲                        │
                                     └──────── fails ─────────┘
```

## Rules this skill owns
Full rules, numbers, examples and sources: `references/rules.md`.

| ID | Rule (short) |
|---|---|
| DR-RAD | Nested corners are concentric: inner = outer − (padding + border); clamp at 0 |
| DR-RADSIZE | Radius grows with element size (input < card < modal); not one radius everywhere |
| DR-SPACE | Spacing only from the scale 4, 8, 12, 16, 24, 32, 48, 64 |
| DR-GROUP | Space inside a group is smaller than space between groups |
| DR-PRIMARY | One filled primary action per view; destructive is never the primary color |
| DR-SEPARATE | Separate with one tool: space, or border, or fill, or shadow; not all four |
| DR-SHADOW | Shadows have 2 layers (ambient + direct), tinted, not pure black |
| DR-OPTICAL | Align by eye: icons to text cap height, play triangles nudged right |
| DR-NUM | Tabular digits; numbers right-aligned; same decimals per column |
| DR-TYPE | … not ..., curly quotes, non-breaking space between number and unit |
| DR-INPUT | Inputs ≥16px font on mobile so iOS does not zoom |
| DR-MOTION | Animate transform/opacity only; no `transition: all`; respect reduced motion |
| DR-LOAD | Delay loaders 150–300 ms; once shown, keep 300–500 ms to avoid flicker |
| DR-STATES | Hover, focus-visible, active, disabled, loading, empty, error all designed |
| DR-SLOP | None of the AI-look tells in `references/anti-slop.md` |

## Delegate (do not repeat their work)
| Check | Skill |
|---|---|
| Contrast, target size, keyboard, screen reader | `design:accessibility-review` |
| Code-level review against Vercel guidelines | `web-design-guidelines` |
| Hierarchy, first impression, usability | `design:design-critique` |
| Full pre-delivery checklist, palettes, fonts | `ui-ux-pro-max` |
| Redesign of an existing UI | `taste-redesign` |
| The user's personal rules | `taste-keeper` (TASTE.md) |

## How to run
1. Screenshot the UI at desktop and phone width (browser tools).
2. Check each owned rule. Run delegated skills when their area is in scope.
3. Report fails, one per line: `ID → where → fix`.
4. Fix, screenshot again, repeat until everything passes.
5. Show the user before/after as a small ASCII sketch or the screenshots.
