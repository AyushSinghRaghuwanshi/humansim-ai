# Asset Licences

Every third-party asset shipped in this repository must have a row here **before** it is
committed: source URL, creator, licence, attribution requirement and the date the licence page
was checked.

## Assets currently in the repository

| Asset | Source | Creator | Licence | Attribution | Checked |
|---|---|---|---|---|---|
| All textures (asphalt, paving, grass, sand, facades, signs, foliage) | Generated at runtime by `frontend/src/world/textures.js` | This project | Project licence (MIT) | — | n/a |
| Characters (procedural humanoid) | `frontend/src/characters/humanoid.js` | This project | Project licence (MIT) | — | n/a |
| Sky shader | `three/examples/jsm/objects/Sky.js` (three.js npm package) | three.js authors | MIT | Included via npm licence | 2026-12-05 |

No external model, texture or audio files are included yet.

## Candidate sources (licence to be verified per pack at download time)

| Need | Candidate | Expected licence |
|---|---|---|
| Rigged humanoids + animations | Quaternius (quaternius.com) character packs | CC0 |
| Humanoids (alt.) | Kenney "Animated Characters" packs (kenney.nl) | CC0 |
| City props, cars, street furniture | Kenney City Kit packs; Quaternius city/props packs | CC0 |
| PBR textures, HDRIs | Poly Haven (polyhaven.com) | CC0 |
| Ambient audio | Kenney audio packs; individually checked CC0 sounds | CC0 |

"Expected licence" is not verification. Each pack's licence file and page will be read
when it is downloaded and recorded in the table above.
