# M70 B50 engineering validation

Run `npm test` from the project directory. Use `npm test -- --verbose` for sweep progress. The suite exits with status 1 for a failure or an unexecuted category. It writes [validation.json](reports/validation.json) and [collisions.json](reports/collisions.json). The collision sweep normally uses four subprocesses to cover contiguous crank-angle ranges, with shared endpoints between ranges. Set `M70_COLLISION_WORKERS=1` to use one process.

## Numerical method

| Check | Method | Acceptance |
|---|---|---|
| Factory data and derived dimensions | Compare to independent constants from the BMW documents and the even-firing four-stroke schedule | Count and event values exact. 0.01 mm for nominal linear dimensions. |
| Full crank cycle | Sweep 0°–720° inclusive in 0.5° steps at 0, 1, 100, 700, 1500, 3000, 4500 and 6000 rpm | 1,441 samples per setting. Cylinder phase, firing TDC, strokes and valve event windows agree at every sample. |
| Slider-crank constraints | Measure wrist projection, pin radius, rod eye separation and phase from simulated Cartesian coordinates. Compare physical wrist velocity with central differences. | 0.01 mm maximum linear residual. 0.00001 m/s for velocity. |
| Rendered geometry and poses | Raycast each bore in 24 directions. Compare scene-space pin and wrist joints, cam phase, poppet displacement, spring coil endpoints, belt wheel ratios and chain-link endpoints against expected motion. | Geometry joints within 0.01 mm. Cast-bore diameter has a separate 0.02 mm tessellation tolerance. |
| Repeated playback | Sample the playback clock at 60 Hz over 24,000 forward turns, reverse the same duration and seek to crank events. Verify reassembly restores scene matrices at the same initial pose. | Visible phase and assembly poses repeat within floating-point tolerances. The transported links and belt-driven shafts have their own mechanical periods. |

The numerical tests use the BMW nominal lift endpoints and peak values. The rocker geometry and cam envelope interpolate between the documented values. The cam profile interpolation and estimated spring and head dimensions carry their own source status in the specification.

## Mesh clearance method

The sweep uses the same triangulated geometry and world-space transforms as the application. It checks pistons against valves and head castings, rods against the crankcase, crankshaft vs. case and pistons, crank webs vs. rods and opposing rods sharing a pin. A pair that stays separated along the crankshaft axis has a positive axial clearance throughout the cycle. Remaining pairs use axis-aligned boxes and a triangle BVH with an exact triangle distance calculation within the search radius. The report records the nearest evaluated sample and whether it reports a measured triangle distance or a lower bound.

Conservative material-point motion limits drive adaptive refinement. For an interval with distances \(d_0, d_1\) shown to exceed zero, a combined bound \(d_0+d_1 > V\,\Delta\theta\) rules out a surface crossing within the interval. Here \(V\) bounds the rate at which the two surfaces can approach in mm per degree. The solver checks additional poses down to 0.03125° when the inequality remains unresolved. It reports unresolved intervals separately from contact. The minimum distance is evaluated against the modeled meshes with a computational contact threshold of 0.000001 mm. That threshold represents triangle math precision. Dimensions used in the model have the uncertainties stated in SPECIFICATIONS.md and the component research notes.

The report itemizes intended bearing fits and their exclusions. Ring-to-bore and static assembled contacts fall outside the sweep. The geometry tests cover crossings and small gaps between triangle surfaces. At 0° the suite also checks ray parity on watertight shells, using one representative vertex per connected mesh component to detect bodies already enclosed by another shell. The collision report counts pairs eligible for that test. Open and non-manifold shells receive surface checks only. Bolted interfaces, split shells, other unlisted pairs, deformation, oil-film dynamics, backlash, thermal growth, tolerance stackup and CFD remain unverified. Accessory and timing tests evaluate path and velocity consistency. Chain pitch-circle engagement and belt contact stress extend beyond that scope.

## Reference basis

- Cylinder geometry and engine performance ratings follow [BMW TIS 11 00](https://workshop-manuals.com/bmw/7_series_e32/750i_m70_sal/3_technical_data/11__engine_(m70)/0__engine_general/1_td__engine_in_general_m70_b_50/).
- The rods, crankshaft and valve schedule follow the [BMW M70 training manual](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf).
- The even firing sequence agrees with the [1989 750iL service data](https://charm.li/BMW/1989/750iL%20%28E32%2F2%29%20V12-4988cc%205.0L%20SOHC%20%28M70%29/Repair%20and%20Diagnosis/Specifications/Mechanical%20Specifications/Ignition%20System/Firing%20Order/).
