# PetrolMeets brand · use this for every new page, tool and graphic

The current look is the one on petrolmeets.com (Dec 2026). The old mark (a small red square + "PETROLMEETS" in Barlow Condensed) is retired: don't use it anywhere new.

## Logo
- **Emblem:** the cyan/orange "PM" map pin. Files: `deploy/assets/pm-emblem-sm.webp` (96 px tall, for UI) and `deploy/assets/pm-emblem.png` (full size, for print/social).
- **Wordmark:** "Petrol" in **Yellowtail** (script) + "MEETS" in **Archivo 900 italic, width 125%**, sitting on the same baseline, 3–4 px apart.
- Emblem goes to the left of the wordmark. On dark backgrounds both words are `#FAF9FA`; on light, `#15161A`.
- Code (admin pages): `<a class="ax-brand"><img src="/assets/pm-emblem-sm.webp"><span class="ax-wm"><i>Petrol</i><b>MEETS</b></span></a>`.

## Type
- **Archivo** for everything (variable: weight 100–900, width 62–125%). Files in `deploy/fonts/`.
- Page titles: Archivo 900 italic, slightly wide (110–115%).
- Section kickers / labels: Archivo 800, 10–11 px, letter-spacing .22em, uppercase.
- **Yellowtail** only for the "Petrol" in the wordmark and the occasional friendly heading (empty states, hero lines). Never for body text.
- No IBM Plex Mono or Barlow in new work.

## Colour
| Token | Hex | Use |
|---|---|---|
| Ink | `#15161A` | text, dark panels, sidebar |
| Paper | `#EFECEE` | page background |
| Card | `#FAF9FA` | cards, inputs |
| Line | `#E4E0E3` | borders |
| Mute | `#5E5A5E` | secondary text |
| Cyan | `#22E4FE` | primary action (with ink text), selected item |
| Orange | `#FE5807` | attention, counts that need you, hard accent shadows |
| Hot | `#C2440A` | orange text on light backgrounds, warnings |
| Teal | `#0B6878` | icons on cyan-soft (`#E7F9FC`) |

## Shapes
- Radius 16 px for cards, 10 px for buttons and inputs, 7 px for pills.
- Signature "hard shadow": `3px 3px 0` in cyan or orange on the thing that matters (primary button, highlighted tile, current card).
- Soft card shadow: `0 1px 0 #fff inset, 6px 14px 30px -16px rgba(60,50,56,.25)`.

## Where it's implemented
- Admin shell (sidebar, buttons, tiles, cards): CSS inside `deploy/admin/index.html` and `deploy/admin/review/index.html` (classes `ax-*`, `rq-*`).
- Public site tokens: `:root` in `deploy/index.html`.

## Brand files (Dec 2026)
- `deploy/icons/*` app icons and favicon: emblem on ink (`#15161A`).
- `deploy/og.png` link-share image (1200×630).
- `deploy/assets/pm-logo-email.png` logo lockup for emails (show at 200 px wide).
- Emails: light paper background, card, cyan buttons with ink text, orange kickers (see the `newsletter` edge function `shell`).
