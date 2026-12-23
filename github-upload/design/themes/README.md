# PetrolMeets style packs (design baseline, Dec 23 2026)

Approved baseline from the theme demo (claude.ai artifact "PetrolMeets theme demos").
Not served by the website: Netlify only publishes `deploy/`.

- `themes.json`: every token for the 16 looks (8 themes × light/dark): colors, fonts, radii, backgrounds, buttons, tiles, map colors, and optional `css` (glow/tube effects).
- `demo.src.html`: the clickable demo. Build it by replacing `__LOGO__` with the base64 of `deploy/assets/pm-emblem-md.webp` and `__THEMES__` with `themes.json`.

| Theme | Look |
|---|---|
| PetrolMeets Classic | The current app. Must not change. |
| Neon Night | Light: pearl white, torii vermilion, ink black, torii gates + red sun + sakura header. Dark: real neon tubes (pink/cyan glow), lit skyline header. No orange text. |
| Clean Euro | White and blue. Light: matte white. Dark: navy Alcantara. Suede-textured blue buttons. |
| Muscle Garage | Daytona-inspired: matte black (dark) / studio gray (light), red-orange wing color, Anton lettering, high rear wing rising to the top right, diagonal tread pattern. |
| Classic Chrome | Polished chrome background (silver / black chrome), candy-red gloss buttons with chrome ring, sunset glow. No header graphic. |
| Trail | Forest green, marigold, bright orange; line-art mountains + sun header, hex date badges. |
| Midnight Carbon | Plain satin color backgrounds (black / pale champagne), champagne-gold or black satin buttons, carbon fiber tab bar and active chip. |
| Liquid Glass | Minimal frosted glass, minimal color. |

Rules: the PetrolMeets logo never changes color; no stitching; no real brand logos or trade dress; all graphics are drawn in code (no photos); text meets 4.5:1 contrast.

## Map colors (approved Dec 23)
`map-palettes.json`: street-contrast map palettes for every pack, light and dark, in the app's `restyle()` palette shape
(bg, built, park/land, water, waterway, road, casing, text, halo). Highways use each pack's accent.
`classic-now` is the Classic map as it is today (unchanged); `classic-plus` is a stronger-streets option that is NOT applied.
