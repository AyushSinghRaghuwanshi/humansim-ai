# Asset Licences

Every third-party file in this repo is listed here with where it came from and when the
licence was checked. Add a row before committing a new asset.

## In the repository

| Asset | Files | Source | Creator | Licence | Attribution | Checked |
|---|---|---|---|---|---|---|
| Ultimate Animated Character Pack (Nov 2019), 19 of the 52 characters: Casual ×7, Suit ×2, Worker ×2, OldClassy ×2, Doctor ×4, Chef ×2 | `frontend/public/assets/characters/*.fbx` (unmodified FBX from the pack's `FBX/` folder) | <https://opengameart.org/content/animated-characters-pack> (direct file: `ultimate_animated_character_pack_by_quaternius.zip`, 48.4 MB) | Quaternius | CC0 1.0 (as stated on the OpenGameArt page, posted by the creator's account) | Not required. Credit given anyway: "Characters by Quaternius". | 2026-12-05 |
| Kaushan Script font (title, district names) | `@fontsource/kaushan-script` 5.3.0 via npm, bundled into the build | <https://fontsource.org/fonts/kaushan-script> | Pablo Impallari, Igino Marini | SIL OFL 1.1 (licence text in the package) | Keep the copyright and licence with the font files; the npm package does this | 2026-12-05 |
| Bebas Neue font (clock, HUD labels, buttons) | `@fontsource/bebas-neue` 5.3.0 via npm, bundled into the build | <https://fontsource.org/fonts/bebas-neue> | Dharma Type (Bebas Neue Project Authors) | SIL OFL 1.1 (licence text in the package) | As above | 2026-12-05 |
| Sound effects (punch swing and hit) | synthesised at runtime in `frontend/src/ui/sounds.js` | this project | this project | MIT (project licence) | none | n/a |
| Sky shader | `three/examples/jsm/objects/Sky.js` via npm | three.js | three.js authors | MIT | Covered by the npm package licence | 2026-12-05 |
| Textures (roads, paving, grass, sand, facades, shopfronts, signs, palm leaves, bark) | generated at runtime in `frontend/src/world/textures.js` | this project | this project | MIT (project licence) | none | n/a |

Changes made at runtime, not to the files: the character colours are repainted from our own
palettes, the head bone is scaled to 0.62 for more realistic proportions, and the mesh's
material groups are merged to cut draw calls. The pack's Punch, RecieveHit, Defeat and Victory
clips are used for fighting; falling flat is done in code because the pack has no fall clip.

The HUD and title screen are an original 1980s-Miami neon style. They do not reuse any
logo, font, layout artwork or text from Rockstar's games.

## Looked at but not used (yet)

| Pack | Why not |
|---|---|
| Quaternius Ultimate Modular Men / Women (CC0, glTF, modern outfits incl. "Beach") | The Google Drive host refused downloads ("too many users"). Worth retrying; glTF would load faster than FBX. |
| Quaternius Universal Base Characters + Universal Animation Library (CC0) | itch.io download needs a browser; the animation library's mannequin is the robot look we're moving away from. |
| Mixamo characters/animations | Adobe's terms don't allow redistributing the raw files in a public repo. |
