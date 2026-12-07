# Asset Licences

Every third-party file in this repo is listed here with where it came from and when the
licence was checked. Add a row before committing a new asset.

## In the repository

| Asset | Files | Source | Creator | Licence | Attribution | Checked |
|---|---|---|---|---|---|---|
| Microsoft Rocketbox Avatar Library: 12 adult avatars (Male_Adult_01–06, Female_Adult_01–06), 7 profession avatars (Police_Male_01, Police_Male_02, Police_Female_01, Business_Male_01, Business_Female_01, Delivery_Male_01, Construction_Male_01) and 12 motion-capture clips (walk, run, idle, sit, talk, cheer; male and female) | `frontend/public/assets/people/` (FBX unmodified; textures shrunk from 2048 px TGA to 1024 px JPG colour/normal and 512 px PNG opacity; specular maps dropped). Licence text: `frontend/public/assets/people/LICENSE.md` | <https://github.com/microsoft/Microsoft-Rocketbox> (repository archived, read-only) | Microsoft | MIT ("Copyright (c) 2020 Microsoft") | MIT requires the copyright and licence notice to travel with the files: kept in `assets/people/LICENSE.md`. | 2026-12-05 |
| Poly Haven textures: asphalt_02, concrete_pavement, concrete_wall_001 (1k JPG colour, GL normal, roughness). concrete_wall_001 also weathers the building facades. | `frontend/public/assets/textures/` (unmodified) | <https://polyhaven.com> (files from dl.polyhaven.org) | Poly Haven | CC0 1.0 | Not required. Credited here anyway. | 2026-12-05 |
| Coventry city centre map database | `frontend/public/city/city_layout_coventry.json` (derived roads, building estimates, paths and opening hours) | [OpenStreetMap map API extract](https://api.openstreetmap.org/api/0.6/map?bbox=-1.51793,52.40355,-1.50319,52.41255) | OpenStreetMap contributors | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | Coventry's in-game credits and [map documentation](docs/COVENTRY.md). The derived database ships under ODbL 1.0. | 2026-12-06 |
| Kaushan Script font (title, district names) | `@fontsource/kaushan-script` 5.3.0 via npm, bundled into the build | <https://fontsource.org/fonts/kaushan-script> | Pablo Impallari, Igino Marini | SIL OFL 1.1 (licence text in the package) | Keep the copyright and licence with the font files; the npm package does this | 2026-12-05 |
| Bebas Neue font (clock, HUD labels, buttons) | `@fontsource/bebas-neue` 5.3.0 via npm, bundled into the build | <https://fontsource.org/fonts/bebas-neue> | Dharma Type (Bebas Neue Project Authors) | SIL OFL 1.1 (licence text in the package) | As above | 2026-12-05 |
| Sound effects (punch swing and hit) | synthesised at runtime in `frontend/src/ui/sounds.js` | this project | this project | MIT (project licence) | none | n/a |
| Sky shader | `three/examples/jsm/objects/Sky.js` via npm | three.js | three.js authors | MIT | Covered by the npm package licence | 2026-12-05 |
| Textures (roads, paving, grass, sand, facades, shopfronts, signs, palm leaves, bark) | generated at runtime in `frontend/src/world/textures.js` | this project | this project | MIT (project licence) | none | n/a |

Changes made at runtime, not to the files: each avatar's material groups are merged per
material to cut draw calls, the hips' forward travel is removed from the walk/run clips so the
game controls movement, and punches, flinches and falls are posed in code (Rocketbox has no
fighting clips).

Previously used, removed on 2026-12-05: Quaternius' Ultimate Animated Character Pack (CC0,
OpenGameArt). It is still in the git history.

The HUD and title screen are an original 1980s-Miami neon style. They do not reuse any
logo, font, layout artwork or text from Rockstar's games.

## Town visual update

| Asset | Source | Licence |
|---|---|---|
| Masonry and relief maps, roof and kerb detail, room floors and furniture, exterior terrain, roofs and trees, updated wheel and number-plate meshes, downtown towers and curtain walls, billboard adverts for made-up brands, the hospital, loop tunnels, leaf-card tree crowns, dogs, pregnancy bumps, room pictures and menu boards | [Original HumanSim code](frontend/src/world/) and [vehicle meshes](frontend/src/traffic/vehicleModels.js). The game builds them at runtime. | [MIT](LICENSE) |
| Sedan, hatchback, SUV and sports car models | [Quaternius Cars Pack, November 2018](https://quaternius.com/packs/cars.html). NormalCar1, NormalCar2, SUV and SportsCar OBJ/MTL converted to [compressed glTF](frontend/public/assets/vehicles/traffic.glbpack). The pack includes distant meshes and close shells for empty parked cars, with anchors for independently animated wheels and lamps. | [CC0 1.0, publisher notice](frontend/public/assets/vehicles/LICENSE.txt), verified 2026-12-07. |
| Realistic parked cars: beige, gold and black sedans, blue hatchback, black SUV, blue electric SUV, red sports car, black city taxi, white taxi, white step van, blue minivan | [mint.gg free 3D models](https://mint.gg/free-3d-models/beige-sedan-car) (one page per model, e.g. `/free-3d-models/white-step-van`), downloaded 2026-12-07 with no account. The site says it generated them with its Mint Modeler tool. Stored in `frontend/public/assets/vehicles/mint/`; textures shrunk from 2048 px to 1024 px colour and 512 px roughness/normal by `frontend/scripts/pack-mint-cars.mjs`, geometry unchanged. No real makes, badges or logos are named. | CC0 1.0, as stated on each model page ("dedicated to the public domain under CC0 1.0 Universal"). Checked 2026-12-07. |
| Town comparison screenshots | [Own game captures](docs/visuals/) using the assets credited above | Screenshot content retains the licences of assets and map data shown. |

## Looked at but not used (yet)

| Pack | Why not |
|---|---|
| Other Rocketbox Professions avatars | Same MIT licence if added later. |
| Quaternius Ultimate Modular Men / Women (CC0, glTF, modern outfits incl. "Beach") | The Google Drive host refused downloads ("too many users"). Worth retrying; glTF would load faster than FBX. |
| Quaternius Universal Base Characters + Universal Animation Library (CC0) | itch.io download needs a browser; the animation library's mannequin is the robot look we're moving away from. |
| Mixamo characters/animations | Adobe's terms don't allow redistributing the raw files in a public repo. |

## Optional local downloads

| Asset | Source | Licence | Checked |
|---|---|---|---|
| Whisper Tiny English, quantised ONNX conversion | [Xenova model card](https://huggingface.co/Xenova/whisper-tiny.en/tree/79fb389fc764e7c395bd330e9531d9d32ada7049), pinned in `scripts/setup-whisper.ps1` | The conversion's model card declares Apache-2.0. [OpenAI's original Whisper](https://github.com/openai/whisper/blob/main/LICENSE) uses MIT. The model files are kept in a local ignored directory. | 2026-12-06 |
| Kokoro-82M voices, quantised ONNX conversion | [onnx-community model card](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231), pinned with a checksum in `scripts/setup-voice.ps1`; the eight British voice styles come with the `kokoro-js` package | Apache-2.0 (model and `kokoro-js`). Kokoro's `phonemizer` dependency bundles eSpeak NG, which is **GPL-3.0**, so the voice runs only in the local dev server (`frontend/voiceServer.js`) from `node_modules` and the ignored model folder. It is not in the repository or the public build, where residents use the browser's voices. | 2026-12-06 |
| Transformers.js browser inference | [Hugging Face Transformers.js](https://github.com/huggingface/transformers.js/blob/main/LICENSE) via the pinned npm dependency | Apache-2.0 | 2026-12-06 |

The visible school-age children use Microsoft's `Female_Child_01` and `Male_Child_01` Rocketbox
avatars. The FBX files are unchanged and the body and head textures are converted to 1024 px JPEG.
The copyright and MIT notice are in `frontend/public/assets/people/LICENSE.md`. [Pinned Rocketbox source](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Avatars/Children)
