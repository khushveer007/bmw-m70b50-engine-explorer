# BMW M70B50 engine explorer

[Open the live engine explorer](https://khushveer007.github.io/bmw-m70b50-engine-explorer/)

Open [M70B50.html](M70B50.html) in a WebGL2 browser to inspect the early BMW E32 750i V12 offline. Keep the [models folder](public/models) under public beside that file to use its GLB downloads. The entire engine is built procedurally at launch. The website never loads the GLBs to draw the engine.

[Assembled model](public/models/assembled.glb) · [Exploded model](public/models/exploded.glb) · [12.5-second film](qa/M70B50.mp4) · [Rendered views](qa/screenshots)

## Controls

- **Start engine** powers playback at the selected RPM. It opens at the reference 700 RPM idle with 0.025× playback for inspection. Stop returns to cylinder 1 firing TDC. The round transport button preserves the phase while paused. Select a playback rate from 0.001× to 1×, reverse, step by 0.5°, or jump by a firing event. The speed slider and numeric field accept 0 to 6000 RPM.
- Drag the degree ruler to seek. Select **Telemetry** for a cylinder, piston travel, physical velocity, rod inclination, volume, both valve lifts and the linked graph. The amber mark tracks the most recent firing TDC. The physical RPM field remains at its set point on pause. Power and torque are reference ratings only.
- Drag to orbit, right-drag to pan and scroll to zoom. Use one finger to orbit and two fingers to pan or pinch. The orientation widget opens camera presets. The sliders icon opens the grid, turntable, focus, exposure and key guide.
- Select the assembled, cutaway or exploded view, or open **More views** for running, transparent, crank and pistons, valvetrain, single cylinder, combustion and wireframe. Adjust section axis, orientation and plane position, or explosion separation. Use the cylinder selector in the two detailed cylinder modes.
- Click geometry or use **Parts** to search by name, cylinder or ID. Focus, isolate, hide or restore components. The download menu contains two static poses at cylinder 1 firing TDC plus a high-resolution PNG of the current 3D view.
- Space toggles playback. R reverses. Left and right arrows step. Shift with the arrows moves between firing events. Home restores the camera. Escape closes the current panel or exits isolation.

## Development and installation

Use Node 22.12 or later and npm. The test environment used Node 22.22.1.

```sh
npm ci
npm run dev
```

Vite prints the local URL, normally http://localhost:5173. To build static hosting files in dist and regenerate the portable document, use the commands below. Serve the dist directory with a static server or use the offline HTML directly. No API key, network data source or server-side rendering is needed.

```sh
npm run build
npm run portable
npm run preview
```

## Regeneration and checks

| Command | Output |
|---|---|
| `npm test` | Numerical and adaptive mesh reports. The sweep takes several minutes. |
| `npm run check:parts` | Block, ignition, gas, manifold, valvetrain, display and accessory checks. The drive sweep can take several minutes. |
| `npm run coverage` | Registry audit with source URLs |
| `npm run export` | Rebuild and round-trip both static GLBs under public/models |
| `npx playwright install chromium` | Install the browser for the next checks |
| `npm run qa` | Browser interactions, performance samples and PNGs |
| `node scripts/check-delivery.mjs` | Test the portable HTML and built production site including download |
| `npm run record` | Render the silent film offline using Chromium and FFmpeg with libx264. Set FFMPEG to an executable path if needed. |

For an additional standards check, install gltf-validator in a separate npm prefix and pass the module folder with `npm run export -- --khronos-validator /path/to/node_modules/gltf-validator`. Generate exports before rebuilding the static site when geometry changes. Playwright scripts create and close their own local test servers.

## Evidence and limitations

[Specifications](SPECIFICATIONS.md) · [Source register](REFERENCES.md) · [Modeling decisions](ASSUMPTIONS.md) · [Dimensions](DIMENSIONAL_ACCURACY.md) · [Architecture](ARCHITECTURE.md) · [Validation](VALIDATION.md) · [Performance](PERFORMANCE.md) · [Project history](PROGRESS.md)

This independent engineering visualization combines verified nominal dimensions and kinematic relationships with reconstructed castings and estimated installation details. It has no manufacturing or service certification. The selected 8° advance and gas effects are illustrative. Refer to the original BMW literature for physical servicing.

![BMW M70B50 assembled model](qa/screenshots/desktop.png)

## GitHub Pages

Pushes to main trigger the [Pages workflow](.github/workflows/pages.yml). It installs the locked dependencies, runs a production build and deploys the contents of dist with the two metric GLBs included. The app uses relative paths for the project subdirectory. The live site is [khushveer007.github.io/bmw-m70b50-engine-explorer](https://khushveer007.github.io/bmw-m70b50-engine-explorer/).
