# Project status

## 5 December 2026

HumanSim runs as an existing Three.js city with desktop pointer-lock controls, persistent residents and a trained PPO actor. The browser owns the live world and runs the actor locally.

| Check | Original baseline | Current |
|---|---:|---:|
| Frontend suite | 9 passed | 31 passed |
| Python suite | 44 passed | 51 passed |
| Vite production build | Passed | Passed |
| PettingZoo Parallel API test | Research environment absent | Passed |
| Browser actor versus PyTorch export | Model absent | Probabilities agree within 0.000001 |
| Desktop rendering, physical mouse and game FPS | Unmeasured | Unmeasured |

Verified laptop hardware was an Intel Core i5-12450H with 8 cores and 12 logical processors, 15.6 GiB RAM, and an NVIDIA GeForce RTX 2050 with 4,096 MiB VRAM. The run used Python 3.12.10, Node 24.14.0, CPU PyTorch and the pinned research libraries.

## Repository audit and changes

| Area | Implementation |
|---|---|
| Controls | Browser Pointer Lock, Escape pause and explicit resume, camera-relative movement, camera collision, shared orbit across driving transitions and a settings menu. |
| City and navigation | Python generates the shared town JSON. Browser and headless residents use the same destination data and A* graph. |
| Presentation | Rocketbox skinned avatars, instanced vehicle bodywork and steering wheels, tinted glazing, running lights, road markings and drain grates, plus animation throttling and day/night lighting. [Asset licences](ASSET_LICENSES.md) |
| Existing gameplay | Mouse or keyboard punches, visible door and driver pull-out animation for occupied cars, arcade driving, police and arrests, money and pickups, delivery, race and bounty jobs. |
| Residents | Stable profiles, routines, objectives, local perception and browser-local saves. Conversations can relay first-hand hazard warnings through trusted relationships. Tests exercise how those memories affect destination choice and expire. |
| Research | Native Python resident simulation, PettingZoo, parameter-sharing PPO, TensorBoard, checkpoint and resume, JSON actor export, matched evaluation on two layouts and observation ablations. FastAPI provides optional batch inference. A separate 208-episode study investigated assistance under a controlled incident and competing hunger needs. |
| Inspector | Resident selection and follow camera, activity and memory history, controller and action labels, probability bars, batch timing and controlled observation perturbations. |

## Desktop acceptance

The browser-control host was unavailable. HTTP delivery and the automated client integration were verified. A desktop play session and visual inspection remain open.

1. At `http://localhost:5173/`, click **Hit the streets** and orbit continuously without holding a mouse button. Try standing still, turning while holding W, moving in each direction, and sprinting.
2. Walk near walls and awnings, then turn the camera in both directions. Check wall clearance, follow smoothness and recapture after **Escape** and a window switch. Try separate mouse-axis sensitivity, inverted Y and zoom.
3. Use **G** near an occupied car and watch its seated driver move through the open door. Test braking, reversing and orbiting while driving, then exit. On foot, trade punches with an officer and check that cuffs follow at least three landed hits and a lead in that exchange. Smoke-test a greeting, cash and a job marker.
4. Press **I** to open the inspector, **J/K** to select a resident and **V** to follow. Try **Compare PPO and rules** in the pause menu. Revisit a resident after a reload to check persistence.
5. Record FPS and draw calls at the same town location, graphics preset, population and car count before and after a change. The HUD averages whole-frame draw counts across rendering passes. Browser rendering performance remains unmeasured.

The headless task uses simplified navigation motion and scheduled local disturbances. The live town adds Three.js movement and collision, player encounters, traffic, and specialised police and mission behaviour. Model quality and measured limitations are documented in [AI_RESEARCH.md](AI_RESEARCH.md).

## Original brief acceptance

The audit, controls, persistence, native PPO pipeline, browser inference, inspector and scientific comparisons have automated or headless evidence. The desktop control and rendering criteria still require the checks above. The cooperation benchmarks show limited learned helping, and hiding the nearby-need feature produced identical measured outcomes for the curriculum policy. Optional LLM and image-based perception features remain outside the core build.
