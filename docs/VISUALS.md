# Town visuals

The British town is the default. Open `?town=coventry` for the mapped city centre or `?town=coastal` for the coastal layout. `?quality=low`, `medium` and `high` are available for all three.

The British shopfronts use a subdued paint palette. Brick, stone and render have material relief at medium and high quality. Gutters, downpipes and sills are batched by area and drop out of view at a distance. Houses retain pitched roofs, tiles and chimneys. Pavements have a separate kerb and the existing shops show their names and opening signs.

Rooms are built on entry and released on exit. Cafés have tables, chairs, counters and pendant lights. Pubs have bars and stools. Shops have stocked shelves, homes have living and kitchen furniture, and schools and workplaces have purpose-built desks. Floors use procedural wood or tile, with soft contact shadows beneath furniture.

### People indoors

The town clock and resident policy keep running while the player is inside. Residents walk around furniture to the seats, desks and aisles that fit their current activity. They enter when their town trip arrives and leave when it takes them somewhere else. Children who reach the school venue appear in its classroom.

Cafés, pubs, restaurants, markets, shops and schools have named staff during opening hours. With the local model enabled using **L**, use **E** for a greeting or hold **R** to ask staff and adult residents questions. At a staffed counter, **F** requests the item and price shown on screen. The staff member decides whether to accept. Payment and stock change on delivery, and stock replenishes on the next in-game day. Counter purchases provide a small health benefit.

The local harness exercises opening the café, preparing and charging for one order, and a resident arriving and leaving. Run `node frontend/scripts/visual-comparison.mjs interior british` with the dev server running, or replace `british` with `coventry` or `coastal`.

Roads and rows of low-detail houses continue outside the playable rectangle. Coastal roads join a promenade. Instanced trees, rolling terrain, haze and the shoreline soften the distance. The player slows as they walk towards the invisible limit. Exterior scenery is visual only. The building, road, navigation and resident data are sourced from the same layout files.

The fleet uses CC0 sedan, hatchback, SUV and sports-car meshes at distance, with each car's paint colour. Close vehicles use the detailed HumanSim meshes with revised wheels, body seams and front and rear plates. They retain the animated wheels and driver’s door, plus head, tail and brake lighting. Cloud cover, sunlight, fog and street lighting change with the time of day and weather. [Quaternius Cars Pack](https://quaternius.com/packs/cars.html)

## Fixed-camera comparison

Each link opens a JPEG captured from the dev renderer at the same camera, time and medium preset for that pair. The local headless runs used eight residents for these frames. Each game variant also has a separate startup smoke mode that uses its normal defaults.

| Town | View | Before | After |
| --- | --- | --- | --- |
| British | Street | [Before](visuals/british-before-street.jpg) | [After](visuals/british-after-street.jpg) |
| British | Aerial | [Before](visuals/british-before-aerial.jpg) | [After](visuals/british-after-aerial.jpg) |
| British | Edge | [Before](visuals/british-before-edge.jpg) | [After](visuals/british-after-edge.jpg) |
| British | Night | [Before](visuals/british-before-night.jpg) | [After](visuals/british-after-night.jpg) |
| British | Café | [Before](visuals/british-before-cafe.jpg) | [After](visuals/british-after-cafe.jpg) |
| Coventry | Street | [Before](visuals/coventry-before-street.jpg) | [After](visuals/coventry-after-street.jpg) |
| Coventry | Aerial | [Before](visuals/coventry-before-aerial.jpg) | [After](visuals/coventry-after-aerial.jpg) |
| Coventry | Edge | [Before](visuals/coventry-before-edge.jpg) | [After](visuals/coventry-after-edge.jpg) |
| Coventry | Night | [Before](visuals/coventry-before-night.jpg) | [After](visuals/coventry-after-night.jpg) |
| Coventry | Café | [Before](visuals/coventry-before-cafe.jpg) | [After](visuals/coventry-after-cafe.jpg) |
| Coastal | Street | [Before](visuals/coastal-before-street.jpg) | [After](visuals/coastal-after-street.jpg) |
| Coastal | Aerial | [Before](visuals/coastal-before-aerial.jpg) | [After](visuals/coastal-after-aerial.jpg) |
| Coastal | Edge | [Before](visuals/coastal-before-edge.jpg) | [After](visuals/coastal-after-edge.jpg) |
| Coastal | Night | [Before](visuals/coastal-before-night.jpg) | [After](visuals/coastal-after-night.jpg) |
| Coastal | Café | [Before](visuals/coastal-before-cafe.jpg) | [After](visuals/coastal-after-cafe.jpg) |

The `504c244` revision introduced the comparison cameras before the visual changes. With the local Vite dev server running, `node frontend/scripts/visual-comparison.mjs after british` regenerates the British comparison. Use `coventry` or `coastal` for the other layouts. `smoke` in place of `after` exercises four normal startup frames and checks for console errors.

## Default performance

The comparisons and startup checks use Chromium with SwiftShader. A separate short benchmark used the laptop’s Intel UHD Graphics through Direct3D 11 at 1262 × 704. Each run measured 20 seconds after a five-second warm-up with the default medium preset, 70 residents, 45 moving vehicles and 30 parked vehicles.

| Renderer revision | Mean fps | 95th-percentile frame time | Mean triangles per frame |
| --- | ---: | ---: | ---: |
| Visual update before the rendering optimisation | 17.6 | 76.5 ms | 1.34 million |
| Visible vehicle batches and lighter daytime postprocessing | 23.3 | 62.4 ms | 0.97 million |

Medium quality renders ordinary daylight directly and uses bloom near dusk and at night. Vehicle batches submit only the bodies, glass and wheels selected for the frame. The two short runs show a gain on Intel UHD Graphics. The 60 fps target remains open.
