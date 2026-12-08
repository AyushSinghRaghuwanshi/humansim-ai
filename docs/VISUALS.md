# Town visuals

The British town is the default. Open `?town=coventry` for the mapped city centre or `?town=coastal` for the coastal layout. `?quality=low`, `medium` and `high` are available for all three.

The British shopfronts use a subdued paint palette. Brick, stone and render have material relief at medium and high quality. Gutters, downpipes and sills are batched by area and drop out of view at a distance. Houses retain pitched roofs, tiles and chimneys. Pavements have a separate kerb and the existing shops show their names and opening signs.

Rooms are built on entry and released on exit. Cafés have tables, chairs, counters and pendant lights. Pubs have bars and stools. Shops have stocked shelves, homes have living and kitchen furniture, and schools and workplaces have purpose-built desks. Floors use procedural wood or tile, with soft contact shadows beneath furniture.

### People indoors

The town clock and resident policy keep running while the player is inside. Residents walk around furniture to the seats, desks and aisles that fit their current activity. They enter when their town trip arrives and leave when it takes them somewhere else. Children who reach the school venue appear in its classroom.

Cafés, pubs, restaurants, markets, shops and schools have named staff during opening hours. With the local model enabled using **L**, use **E** for a greeting or hold **R** to ask staff and adult residents questions. At a staffed counter, **F** requests the item and price shown on screen. The staff member decides whether to accept. Payment and stock change on delivery, and stock replenishes on the next in-game day. Counter purchases provide a small health benefit.

The local harness exercises opening the café, preparing and charging for one order, and a resident arriving and leaving. Run `node frontend/scripts/visual-comparison.mjs interior british` with the dev server running, or replace `british` with `coventry` or `coastal`.

Outbound streets join a signposted ring road. Turn onto the ring at the junction and follow it for another lap, or use an exit to drive back into the town. Coastal uses the same circuit along its shoreline. The minimap shows the route, and you can park and walk on the approaches and ring. Traffic and resident journeys use the inner town's road and navigation graphs. Coventry has an empty hatchback parked near the opening for player driving.

Sedans, hatchbacks, SUVs and sports cars use CC0 models at distance. Supported cars that begin parked also use those sculpted shells up close and while the player drives, with animated steering, spinning wheels, and headlights and brake lights set to the model's own geometry. Occupied cars have transparent HumanSim cabins with rounded bodywork and animated takeover doors. Directional daylight and contact shadows ground the vehicles, and storefront glazing has deeper shading under the frames and sills. [Quaternius Cars Pack](https://quaternius.com/packs/cars.html)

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

Use `ring` in place of `after` to check the ring for obstructions, cross the former boundary at speed in a car, and get out by the road in a disposable browser session.

## Downtown overhaul (December 2026)

Aimed at a sunny, urban, colourful downtown. The layout files are unchanged: every addition sits on top of the published buildings, roads and navigation graph, and the trained policies see the same town.

- **Downtown.** Glass and stone towers rise from the office blocks, taller towards the middle of town, with set-back tiers, a plant storey and a mast on the tallest. Rooftop billboards carry made-up brands (Kestrel Cola, Halcyon Mobile and others). A skyline of distant towers stands past the ring road in every direction.
- **Colour and light.** A colour grade folded into tone mapping (no extra pass) adds saturation and contrast. The white haze is pushed out to the skyline, the sky is a deeper blue and the sun is warmer and stronger. British shops and flats mix painted render (cream, sage, sky, coral, mustard, teal) with brick. A photographed concrete texture adds stains and grain to every facade.
- **Trees and plants.** Street trees have leafy cut-out crowns instead of solid balls. Bushes are soft: a car pushes through them and they flatten, then spring back. Some bushes have a ring of flowers. Tree trunks, walls and buildings stay solid.
- **Endless loop.** Each outbound road crosses the ring road into a tunnel through a grassy hill. Half way through, you are carried to the middle of the matching tunnel on the far side of town, facing the same way, and drive back in. The far end of each tunnel glows like daylight, so the hand-over is not visible. Coastal has its loop east to west only, because the sea is to the south.
- **Hospital.** Town General Hospital stands outside the north-east bend of the ring road, with an A&E entrance, ambulance bays, two parked ambulances with chequered livery, a car park and a rooftop helipad.
- **People.** Some adult residents walk a dog on a lead, and some women are visibly pregnant. These are looks only, chosen by resident id. Where residents go still comes from the trained policy.
- **Cars.** Traffic cars have a smooth curved side profile over the nose, bonnet and boot, rounder edges and smooth shading across their panels. The paint is solid colour under a glossy clear coat, and the glass is dark and tinted, as on real cars. The parked low-poly cars get the same smooth shading. The frame rate is unchanged (42.0 fps on the same benchmark).
- **Realistic parked cars.** A car standing at the kerb near the camera with nobody in it is drawn with a realistic textured model: sedans, a hatchback, two SUVs, a sports car, a black cab and a white taxi, a step van and a minivan (free CC0 models from mint.gg, credited in ASSET_LICENSES.md). Their wheels are part of the model, so once a car pulls out it switches to the procedural body with turning wheels. A car that can show one of these models wears its colour all the time, so nothing changes colour at the swap. The low preset skips them. 41.4 fps on the same benchmark.
- **Blue sky (December 2026, second pass).** The physical sky shader read as almost white at midday. Its own output is now graded: deeper and more saturated blue overhead, paler towards the horizon, with a bluer daytime haze that starts a little further out. No extra rendering pass.
- **Leafier trees.** Street-tree crowns no longer show dark smooth balls inside the leaf cards; the inner mass is covered in a seamless leaf canopy texture. The hillside trees beyond the ring are lumpy three-lobe crowns covered in leaves instead of single smooth green balls.
- **Clean lawns from a distance.** The paving slab under each lawn used to flicker through in jagged pale steps when seen from far away or above (z-fighting). Lawns and park paths now carry a small fixed depth nudge, so the grass stays green and the paths, benches and flower ring still show.
- **Shop windows (third pass).** Shop and café fronts used to be pale frosted panels. They are now dark-framed plate glass with a lit room behind it in perspective: back wall, shelves, counters, stools and ceiling lights that suit the shop type. The windows also have a transom bar, a stone sill, panelled risers and a soft sky reflection with glints. At night the room lights glow through the glass.
- **Neutral shade.** The bluer sky had also tinted the light it casts, so shaded walls looked blue. The scene lighting now comes from the ungraded sky, and the ambient fill is close to neutral, so shade reads grey.
- **Room surfaces.** Walls, floors and counters inside rooms carry a faint photographic grain in world space, so large flat boxes no longer look like plain plastic.
- **Rooms.** Rooms gain framed pictures, windows onto the street, potted plants and, in cafés, restaurants and pubs, a chalk menu board. All of it is decoration, so routes and seats are unchanged.

| View | British | Coventry | Coastal |
| --- | --- | --- | --- |
| Downtown street | [British](visuals/british-after-downtown.jpg) | [Coventry](visuals/coventry-after-downtown.jpg) | [Coastal](visuals/coastal-after-downtown.jpg) |
| Loop tunnel | [British](visuals/british-after-tunnel.jpg) | [Coventry](visuals/coventry-after-tunnel.jpg) | [Coastal](visuals/coastal-after-tunnel.jpg) |
| Hospital | [British](visuals/british-after-hospital.jpg) | [Coventry](visuals/coventry-after-hospital.jpg) | [Coastal](visuals/coastal-after-hospital.jpg) |
| Dog walker | [British](visuals/british-after-dog.jpg) | [Coventry](visuals/coventry-after-dog.jpg) | [Coastal](visuals/coastal-after-dog.jpg) |
| Pregnant resident | [British](visuals/british-after-pregnant.jpg) | [Coventry](visuals/coventry-after-pregnant.jpg) | [Coastal](visuals/coastal-after-pregnant.jpg) |
| Car close-up | [British](visuals/british-after-car.jpg) | [Coventry](visuals/coventry-after-car.jpg) | [Coastal](visuals/coastal-after-car.jpg) |
| Parked car (realistic model) | [British](visuals/british-after-parked.jpg) | [Coventry](visuals/coventry-after-parked.jpg) (no kerb-parked match near the centre, falls back to a procedural car) | [Coastal](visuals/coastal-after-parked.jpg) |

The fixed street, aerial, edge, night and café cameras above also show the overhaul. `frontend/tests/loopTunnels.test.js` checks every tunnel hand-over in the three layouts.

### Frame rate after the overhaul

Same laptop (Intel UHD Graphics, Direct3D 11), medium preset, 70 residents, 45 moving and 30 parked vehicles. Each run was taken back to back with headless Chrome at 1244 × 608, with resident training running in the background. Absolute numbers are therefore not comparable with the older benchmark under Default performance, only with each other.

| Revision | Mean fps | 95th-percentile frame time | Draw calls | Triangles |
| --- | ---: | ---: | ---: | ---: |
| Before the overhaul (`b85772a`) | 34.9 | 34.9 ms | 157 | 0.95 million |
| After the overhaul | 33.5–34.8 | 35.0 ms | 196 | 0.97 million |
| After leafy trees and the lighting pass (`0c7025a`) | 42.5 | 27.9 ms | 196 | 0.80 million |

The leaf-card crowns use fewer triangles than the old solid crowns. Runs vary by a few fps with the background training load.

### What still differs from commercial open-world games

Commercial games of this kind get their look from artist-made, photo-textured buildings and vehicles, baked lighting and console-class GPUs. This town is generated in code from the layout and runs in a browser on integrated graphics. Gaps that remain:

- Building facades are painted canvas textures with some photo weathering, not photographed materials. Walls are flat planes with painted depth rather than modelled recesses.
- Parked cars near the camera are realistic models, but moving traffic is still built in code (and from the CC0 Quaternius set), because the realistic models' wheels cannot turn. Bumpers on moving cars still read as separate blocks. Pickups, luxury saloons, police cars and ambulances have no realistic model yet.
- Shadows reach about 45 m from the player, and there are no real-time reflections in glass, only a blurred sky.
- Off-road, the hills still end about 340 m past the town; the loop works along the roads.
- The night street view still has an over-strong lamp glow.
- The fixed Coventry street camera sits inside a mapped building.

## Default performance

The comparisons and startup checks use Chromium with SwiftShader. A separate short benchmark used the laptop’s Intel UHD Graphics through Direct3D 11 at 1262 × 704. Each run measured 20 seconds after a five-second warm-up with the default medium preset, 70 residents, 45 moving vehicles and 30 parked vehicles.

| Renderer revision | Mean fps | 95th-percentile frame time | Mean triangles per frame |
| --- | ---: | ---: | ---: |
| Visual update before the rendering optimisation | 17.6 | 76.5 ms | 1.34 million |
| Visible vehicle batches and lighter daytime postprocessing | 23.3 | 62.4 ms | 0.97 million |

Medium quality renders ordinary daylight directly and uses bloom near dusk and at night. Vehicle batches submit only the bodies, glass and wheels selected for the frame. The two short runs show a gain on Intel UHD Graphics. The 60 fps target remains open.
