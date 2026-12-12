# Crankcase and lubrication

All geometry is procedural and uses millimeters in the engine coordinate system described in SPECIFICATIONS.md.

## Source coverage

| Parameter or construction | Status | Evidence or method |
| --- | --- | --- |
| 84 mm nominal bore, 91 mm pitch, 60° bank angle and 17 mm bank stagger | Verified | [BMW training manual, PDF pp. 9 and 13](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=9) |
| High-silicon aluminum crankcase, cylinders machined directly in the casting, and closed-deck construction | Verified | [BMW training manual, PDF pp. 9–10](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=10) |
| Seven main supports, cast iron caps, two vertical plus two angled bolts per cap, rear thrust cap | Verified arrangement | [BMW training manual, PDF pp. 11–12 and 14](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=11) |
| Nominal 75 mm main journal diameter and 22.6 mm shell width | Verified nominal | [BMW training manual, PDF p. 14](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=14) |
| Main bearing clearance used in the scene is 0.042 mm radial | Estimated visualization fit within the listed service interval | [BMW TIS 11 21](https://workshop-manuals.com/bmw/7_series_e32/750i_m70_sal/3_technical_data/11__engine_(m70)/21__crankshaft_with_bearing/1_td__crankshaft_and_bearings_m70_b_50/) |
| Two oil pan sections, windage grid and tandem internal gear pump with chain drive | Verified arrangement | [BMW training manual, PDF pp. 8 and 30](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=30) |
| Remotely mounted 1-liter filter, replaceable cartridge, thermostat, check and bypass valves | Verified arrangement and nominal fill | [BMW training manual, PDF pp. 31–33](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=31) |
| Closed deck at ±68 mm bank-local width from the bore axis, 13 mm deck thickness, 206.5 mm height | Estimated geometry | Section width and deck from Fig. 4 scaled against the 84 mm nominal bore. The reference is a scan and the section line is oblique. An approximate ±8 mm bound applies to the deck dimensions. [PDF p. 8](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=8) |
| Side walls, starter flanges, bridge, cap outlines and 29° splayed bolts | Estimated geometry | Block and caps profiled against visible Fig. 7 and Fig. 8 geometry. Scale fitted to the main bearing circle and adjust for line thickness. Expect differences around ±10 mm in the outer casting contours and ±4° in the splayed angle. [PDF p. 11](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=11) |
| Sump flange y = −78 mm, deep well base y ≈ −196 mm | Estimated geometry | Longitudinal section Fig. 5. Scale using the 455 mm span across the six equal cylinder stations. Main-axis to deep-well underside measures about 160 px against a roughly 380 px station span in the reference raster. Allow around ±15–25 mm on pan proportions. [PDF p. 8](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=8) |
| Coolant and oil full internal drillings and wall topology | Partly documented, estimated geometry | Real deck coolant apertures, jacket space, return drains and longitudinal gallery bore follow the documented closed-deck coolant and oil circuit. Exact casting draft, water-jacket core profile, drilling diameters and passage intersections are unknown. [PDF pp. 27–28 and 32–33](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=27) |

## Procedural geometry

The block comprises twelve machined bore surfaces with 160-sample nominal circular sections. Rounded deck contours are tessellated with the bore, coolant, bolt and oil openings as holes. The cylinders emerge into the crankcase at scalloped spigots whose modeled contours clear an 81 mm radial crank envelope. The outside wells, valley tie web and separate skirt surfaces form the closed-deck casting. Head bolt threads are triangular helical surfaces within the apertures. The block is represented by adjoining surfaces and overlapping static cast ribs. Casting and machining surfaces share the Alusil material description and receive separate appearance properties.

The seven saddles and independently removable caps use explicit partial circular contours. Half-shells have separate radial surfaces and axial width. The thrust shell cheeks fit the model's estimated rear bearing shoulder geometry. Outer cap, housing flange, engine mount bracket and gasket thicknesses are display estimates. Station names run from front to rear.

The upper cast oil pan includes a shallow floor, open deep-well flange, windage tray, gasket and rear transmission flange. The skirt remains open beneath the crank as a continuous volume. The lower deep steel bowl has wall thickness, surface ribs, lower gasket, plug and level sender. Its static oil surface is illustrative and volume is lower than the published whole-system fill. The rear scavenge tube and screened front pickup show the two stages of the oil circuit. The depicted remote filter has an internal cartridge and thermostat. The hose paths and chassis-side mounting position are visual estimates. The oil cooler is outside the reconstructed engine assembly.

## Drive model and numerical checks

The oil pump drive uses two 18-tooth sprockets on an estimated 8 mm pitch line. A 56-link path is solved around the two circles with exact length closure along the straight and wrapped segments. Link plates follow the chord between each successive pitch-line sample. This keeps adjacent joints coincident while approximating tooth polygon effects. The shortest chord is 7.95945 mm, 0.04055 mm below nominal pitch. Each tandem pump stage uses an illustrative six-lobe inner rotor and seven-lobe outer rotor. The outer cavity follows the sampled swept envelope of the inner rotor in the eccentric outer rotor frame. The model contains no pressure, flow-rate or pumping loss prediction.

Run `npm exec -- tsx scripts/check-block.ts` for 864 inward ray checks of the bore meshes, dimensional checks of the 14 main shell halves, and a 1,441-pose sweep at 0.5° step through one mechanical cycle. Maximum measured bore radial deviation from 42 mm is 0.00811 mm. Per-link joint residual is below 0.000001 mm. Mesh BVH intersection checks on both pump rotor pairs found zero contacts at all sampled poses. This test also checks rigid reassembly of rendered mesh transforms at its sampled pose. Full-engine rod, crank and block clearance checks are reported separately.
