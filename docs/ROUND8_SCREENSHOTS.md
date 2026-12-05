# Round 8 screenshots

These were captured from the running game (5 December 2026) with `frontend/scripts/capture.mjs`, which drives headless Chrome on the local dev server. Rendering was in software (SwiftShader), so the 1–2 FPS in the corner of each image says **nothing** about real performance. No benchmark is included here.

To reproduce them, run `npm run dev` in `frontend`, then `node scripts/capture.mjs`.

## Residents' minds (round 8 society layer)

**Mind tab.**

![Mind tab](media/round8-inspector-mind.png)

It shows the resident's:
- ambition and reputation;
- moral weights;
- what-if chance of helping a stranger or a friend;
- feelings, promises, beliefs and messages.

This resident has a 44% chance of helping a stranger. Residents differ; they are not uniformly altruistic.

**Town tab, event timeline.** A wallet was dropped as a scripted circumstance. The resident who found it chose to return it using their own moral weights (return 84%, police 16%, keep 0%, leave 0%), and the owner got it back.

![Town events](media/round8-inspector-town-events.png)

**Ties tab:** the relationship graph and the new respect, gratitude and help fields.

![Ties tab](media/round8-inspector-ties.png)

**Decision tab:** the round 8 cooperative rules explain which rule fired.

![Decision tab](media/round8-inspector-decision.png)

**Pause menu.**

![Settings](media/round8-settings-menu.png)

- The round 8 model is selectable: "MAPPO, multi-objective society (round 8, experimental)". It is not the default.
- There are new scenario buttons: "Someone loses something" and "A resident invites friends".

## Distinct building designs

**Overview** of part of the town: towers, apartment blocks, pitched-roof homes and shopfronts.

![Overview](media/round8-overview.png)

**Shops.**

| Shop with a striped awning | Market |
|---|---|
| ![Shop](media/round8-shops.png) | ![Market](media/round8-market.png) |

**Food.**

| Café | Restaurant |
|---|---|
| ![Café](media/round8-cafe.png) | ![Restaurant](media/round8-restaurant.png) |

**Housing.**

| Apartment block | Homes |
|---|---|
| ![Apartments](media/round8-apartments.png) | ![Homes](media/round8-homes.png) |

**Offices and civic buildings.**

| Office tower | Police station |
|---|---|
| ![Office](media/round8-office.png) | ![Police station](media/round8-police.png) |

**Community centre.**

![Community centre](media/round8-community-centre.png)

The style is clean and stylised, not photorealistic. Textures are generated in code, with no third-party, branded or GTA assets.

The character standing in the building shots is the player avatar in its idle pose; the camera was placed there by the script.

## Vehicles and parking

These were taken with the "high" traffic preset (`?traffic=high`, 60 moving vehicles plus parked cars). The vehicles are procedural, with no brands or logos.

**Junction:** moving and parked traffic, signals and crossings.

![Traffic](media/round8-traffic.png)

**Parked at the kerb.**

| Taxi | Delivery van |
|---|---|
| ![Taxi](media/round8-vehicle-taxi.png) | ![Delivery van](media/round8-vehicle-delivery-van.png) |

| Small van | Sports car |
|---|---|
| ![Small van](media/round8-vehicle-small-van.png) | ![Sports car](media/round8-vehicle-sports.png) |

| Pickup |
|---|
| ![Pickup](media/round8-vehicle-pickup.png) |

Known limits:
- Car bodies are extruded side profiles, so their sides are flat.
- Residents don't own or drive cars yet. The parking and fleet API is in place for that.

To reproduce these: `node scripts/capture.mjs "http://localhost:5173/?traffic=high" ../docs/media vehicles`.
