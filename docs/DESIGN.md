# Design

Design inspired by Vercel's Geist design system. Not affiliated with Vercel.
LocalHub uses its own text wordmark; no Vercel logo, name or mark appears in the UI.

## Sources (read 2026-12-15)

| Source | Used for |
|---|---|
| `vercel.com/geist/colors.md` | Scale roles: 100-300 backgrounds, 400-600 borders, 700-800 high contrast, 900-1000 text |
| `vercel.com/geist/typography.md` | Label / copy / heading / button roles |
| `vercel.com/geist/materials.md` | Radii: 6px surfaces, 12px menus and modals |
| `vercel.com/geist/grid.md` | Not used: Grid is for marketing layouts; the docs advise plain CSS grids for lists |
| `vercel.com/design.md` | Foundation values: type scale, weights, 4px spacing, 6px controls / 8px surfaces |
| `vercel.com/geist/vercel-brand.css` | Exact color values (oklch, `light-dark()`), control height 36px, focus ring, button/input/table rules |
| `vercel.com/geist/{button,badge,table,empty-state}.md` | Component behavior and content rules |

`vercel.com/design.md` is a brand guide for content published *as Vercel*. LocalHub only
takes its token values, not its voice or marks.

## Tokens

All colors, spacing and radii in `public/style.css` are copied from the published stylesheet.
Light and dark themes come from `light-dark()`: the theme follows the system and can be set
to Light or Dark in the top bar (stored in `localStorage`).

Fonts: Geist and Geist Mono variable woff2 from the `geist` npm package v1.10.0, served
locally (`public/fonts`, SIL OFL 1.1, license in `public/fonts/OFL.txt`). No CDN is used.

## Comparison with the Geist docs

Each component was screenshotted next to its Geist docs page (light theme).

| Component | Difference found | Action |
|---|---|---|
| Button | None: primary = gray-1000 fill, secondary = bordered, tertiary = text; 6px radius; 36px / 32px heights | — |
| Badge | None: pill shape, `-subtle` tones (X-100 background, X-900 text) | — |
| Table | Geist header row has no background fill | Removed the fill |
| Empty state | Geist uses a solid border and a ~48px icon box | Changed dashed border to solid, icon box 40 → 48px |
| Input | Geist placeholder is gray-700 (3.2:1 on white, below WCAG AA) | Kept a deliberate difference: placeholder uses gray-900 (8.4:1) |
| Modal | Not compared visually (radius 12px from materials.md; shadow values are not published) | Shadow built from gray-alpha tokens, as colors.md advises for shadows |

## Accessibility checks (measured in Edge, both themes)

| Pair | Light | Dark |
|---|---|---|
| Primary text on background | 17.9 | 17.9 |
| Secondary text on background | 8.5 | 8.0 |
| Green badge text on green-100 | 4.95 | 7.5 |
| Red badge text on red-100 | 4.76 | 5.7 |
| Amber badge text on amber-100 | 5.17 | 7.7 |
| Blue badge text on blue-100 | 4.95 | 6.9 |
| Focus ring on background (needs 3:1) | 4.6 | 8.3 |

- Status is never color-only: every badge has text, live states also a dot.
- Keyboard: `/` focuses search, `r` refreshes, `Esc` clears search / closes the output panel /
  closes dialogs; arrow keys move between tabs; skip link; visible 2px focus ring.
- `prefers-reduced-motion` disables all transitions and the loading pulse.
- At 390px wide the page does not overflow; tables scroll inside their own box.
- Dialogs are native `<dialog>` elements (focus trap and `Esc` from the browser).
- Not done: a screen reader pass (NVDA / VoiceOver) and an automated axe audit.
