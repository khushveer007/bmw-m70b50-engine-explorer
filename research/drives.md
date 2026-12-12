# Timing and accessory drives

## References and model dimensions

| Class | Item | Evidence or derivation |
| --- | --- | --- |
| Verified | Single-row roller timing chain, two camshaft sprockets, upper bridge guide, right fixed guide and slack-side pivoting rail | [BMW M70 training manual, printed pp. 17–19, Figs. 18–19](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=19) |
| Verified | Two belt circuits. One drives the water pump and A/C compressor. The other drives the alternator and tandem hydraulic pump. Each uses a tensioning roller and hydraulic damper. | [BMW M70 training manual, printed pp. 22–23, Figs. 22–24](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=24) |
| Verified | K-profile belt and 40° rib angle. Integrated water pump and 80 °C thermostat opening point. | [BMW M70 training manual, printed pp. 23–25, Figs. 23–27](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=25) |
| Derived | The cam sprockets rotate clockwise at half crank speed. The modeled chain advances by 19 pitches each crank turn. | Four-stroke cycle and modeled tooth counts. |
| Derived | For a belt with no slip, each wheel has angular velocity `−crank_speed × crank_pitch_radius / signed_wheel_pitch_radius` as seen from the front. Back-face idlers have negative pitch radii. | Tangency and conservation of belt pitch-line speed. |
| Estimated | 19 crank teeth, 38 cam teeth, 9.525 mm nominal pitch, 134 links, 315 mm axial chain plane, 40.143 mm slack-span bow. | Pitch-circle size scaled from Fig. 18 against the bank and camshaft geometry. Tooth counts and pitch chosen to reproduce the scaled sizes and 2:1 reduction. Loop count is the next even count providing a curved slack span. Factory chain pitch and roller count remain unverified. |
| Estimated | Accessory effective diameters and axle positions | Scaled from Fig. 22 and adjusted for tangent clearances. Allow about ±12 mm on XY centers, ±5 mm on diameters and ±15 mm on axial locations. The rear and front belt planes are at z = +354 and +380 mm. |
| Estimated | Covers, drive hubs, castings, mounting arms, tensioners, missing-tooth trigger and 5-rib sections | Modeled from the illustrations and installed-engine photos, with local clearances for the reconstructed envelopes. Fastener locations and accessory internals are simplified. |

Coordinates use the crank center and the world datums in SPECIFICATIONS.md.

| Component | Center X | Center Y | Effective diameter | Revolutions per crank revolution |
| --- | ---: | ---: | ---: | ---: |
| Crank belt pulleys | 0 | 0 | 128 | 1 |
| Water pump | 48 | 116 | 98 | 1.30612 |
| A/C compressor | −212 | 0 | 106 | 1.20755 |
| Alternator | 219 | 26 | 58 | 2.20690 |
| Tandem hydraulic pump | 173 | −111 | 108 | 1.18519 |
| A/C belt tensioning pulley | −113 | 14 | 68 | −1.88235 |
| Alternator belt tensioning pulley | 111 | −5 | 70 | −1.82857 |

## Motion and clearances

The belt meshes use common tangents and circular wrap sections at the effective wheel radii. Five trapezoidal ribs follow the profile around the loop. The same path and crank-driven belt displacement position the moving seam. Groove radii and rib geometry share dimensions. Pulse, elastic extension and slip are outside the model. The A/C clutch face shows the engaged state. The water pump models the shaft, curved impeller and fan coupling hub. The vehicle fan and the temperature- and speed-dependent viscous clutch response are outside the engine assembly scope.

The chain uses arc-equivalent pitch radii. Every primary roller center advances by the crank sprocket tooth count times nominal pitch per crank turn. The two cam gear phases follow the master angle at half speed and begin with the matching tooth pockets on the track. Each link plate connects the centers of adjacent pins. Its mesh scales longitudinally by the current chord length divided by 9.525 mm. The minimum at the crank wrap is 9.48166 mm, approximately 0.043 mm below nominal. The model keeps the seats centered but approximates the polygonal action of a rigid roller chain. Guide shoe preload and belt dampers do not simulate dynamic flex. Each belt wheel, belt seam and chain link uses an unwrapped master angle so the mechanical motion remains continuous across the 720-degree combustion-cycle mark. Individual pins and driven accessories can occupy distinct poses after two crank revolutions.

The trigger wheel and sensor envelope illustrate the operating principle. Angular indexing to a production TDC sensor, ignition control and clearance under load remain unverified.

## Mesh validation

Run `npx tsx scripts/check-drives.ts` to sweep 0–720° at 0.5° increments and regenerate `reports/drive-clearance.json`. The six selected groups produced zero observed triangle intersections. The checks cover the modeled timing guides, chain, sprockets, cover clearances, damper, trigger wheel, both accessory belts, water pump rotor and alternator rotor. They report intersections at sample poses and do not bound the gaps between samples. Other static and accessory mating surfaces require separate checks.
