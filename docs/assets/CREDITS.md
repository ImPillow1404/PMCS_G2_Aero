# Design credits and asset provenance

Design concept "Descent": each tab is one layer, from deep space (01 Overview) down to the runway (09 Methodology). The background is a dot-matrix map that zooms from the globe to Taiwan and Taoyuan airport.

| Asset | Source | License |
|---|---|---|
| Dot-matrix background: stars, meteors, satellites, Kármán line, halftone clouds, airliner, birds, runway lights | Drawn on a 2D canvas by `js/fx.js`, written for this site; no images. Runway ends, lengths and widths at TPE come from [SkyVector RCTP](https://skyvector.com/airport/RCTP/Taiwan-Taoyuan-International-Airport); the terminal apron position and the runway markings and lights (standard ICAO pattern) are illustrative | Project code |
| Background globe land dots | Natural Earth land polygons (public domain) via `world-atlas` 2, sampled into `js/land-dots.js` | Public domain / ISC |
| Route arcs on the globe | Drawn by `js/fx.js` from Taoyuan. North America, Prague, Sydney and Auckland come from the Strategy tab events (S-JX-AA, S-JX-FY2025, S-JX-CALL-2026); Japan and Southeast Asia arcs are illustrative of the regions in the business-model canvas | Project code |
| Layer residents (shooting stars, satellites, airliners, birds, fireflies, star dust) | Procedural 2D canvas animation in `js/fx.js` | Project code |
| Interface icons | Solar icon set by 480 Design, via `@iconify-json/solar` (`js/icons.js`) | CC BY 4.0 |
| Barlow, Barlow Condensed | Jeremy Tribby, via `@fontsource` (`fonts/`) | SIL OFL 1.1 (`fonts/LICENSE-barlow.txt`) |
| JetBrains Mono | JetBrains, via `@fontsource` (`fonts/`) | SIL OFL 1.1 (`fonts/LICENSE-jetbrains-mono.txt`) |
| GSAP 3.12.7 | GreenSock (`vendor/gsap.min.js`) | GSAP Standard License (free) |
| Lenis 1.1.20 | darkroom.engineering (`vendor/lenis.min.js`) | MIT |
| Chart.js 4.4.7 | Chart.js contributors (`vendor/chart.umd.min.js`) | MIT |

No photographs, logos or trademarks of the airlines are used.
