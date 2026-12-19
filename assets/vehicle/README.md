# Jetour X70 Plus static vehicle scene

Six individually stored 768×512 RGBA PNGs. The four front/rear images were extracted from a generated atlas based on the provided black Jetour references; side and top are separate generated renders. These are illustrative renders, not a measured CAD model. Lamp masks, exhaust particles and silhouette glow are CSS effects, so no alternate image is needed to change the state.

- **Auto** shows front ¾, rear ¾ when the engine is running, or top for an open confirmed security zone. A manual selection stays fixed until Auto is chosen.
- The demo selector is local-only, and appears only without live/cached vehicle data. It does not send any vehicle commands.
- Real engine and arm visuals use the existing StarLine status booleans independently; red represents the API alarm flag, not a confirmed severe impact. The yellow/weak impact is demo-only because the current Worker does not distinguish severity.
- In the top view the front is at the bottom; open areas are indicated by approximate red markers, with the existing textual zone list retained.
- Existing navigation, maps, telemetry, controls, confirmation prompts and Worker API remain unchanged.
- CSS supports reduced motion. All scene files are precached by the PWA service worker.

## Checks
Run `node tests/static-vehicle.test.cjs` from the repository root.
For the browser smoke test on a mobile device, open the home page without an API key, select each of the six views, then each demo effect. Set Auto and confirm that engine running picks the rear ¾ view with smoke. Verify controls and navigation, install as PWA and load once online, then reload offline. Test actual StarLine status only with the vehicle owner; no real commands are required for a visual check.
