# BMW M70B50 dimensional coverage

The model uses millimeters. The right and left banks follow the vehicle's directions. A front elevation places the right bank on the viewer's left. Published values, calculations, and measurements from drawings have different uncertainties.

| Class | Examples | Confidence and interpretation |
|---|---|---|
| Verified manufacturer nominal | Bore Ø84, stroke 75, bank angle 60°, pitch 91, bank stagger 17 rearward for 7–12, rod centers 135, main journals Ø75, rod journals Ø45, shell widths 22.6/16, valve heads Ø42/35 for the initial variant, maximum valve lift 10.6, valve included angle 14° | Direct manufacturer data. Applicable grades and tolerances are listed in the [source register](../REFERENCES.md). |
| Mathematically derived | Crank radius 37.5, nominal total displacement 4,987.5925 cm³, per-cylinder clearance volume 53.2862 cm³, equal firing-TDC spacing 60°, valve overlap 36°, bank position at each shared crankpin ±8.5 from pin center | Computed from cited inputs. The linkage and angular phase validation quantify agreement with the mathematical design. |
| Estimated from scaled drawings | Selected envelope, crown-to-wrist distance, deck height, cam axis position, pin widths, pulley positions and chain wheel geometry | Measurements from technical illustrations with the procedure and uncertainties below. The drawings show representative sections and configurations. |
| Simplified construction | Contoured external castings, head internals, chain and belt geometry, schematic coolant and oil passages, surface finishes, bolt details, two-stage oil pump and exhaust-manifold packaging | Geometric reconstruction from engineering and photographic references. Component inspection describes the modeling status. |
| Unknown without further evidence | OEM solid models, detailed casting sections and wall stock, all oil and coolant drill coordinates, wrist-pin and piston profile callouts, valve lobe lift tables, precise cam base radius and follower geometry, accessory pulley dimensions and compliance, ignition maps by controller and load, deformation and temperature corrections | These require additional manufacturer data or direct metrology. |

## Reproducible measurements from manufacturer illustrations

Render the BMW training PDF at 140 dpi with a PDF image renderer. With the same scan and size, the full page is 1,190 × 2,380 pixels. Pixel coordinates below use the top-left of the untrimmed page. Trace measured centers, divide a distance by a scale from a nearby published dimension, and report the result to a precision supported by the illustration. Use independent views to assess projection and scanning effects. The quoted uncertainty ranges are engineering estimates. They are applicable to the measurement process and supersede any suggested precision implied by a rendered coordinate.

| Item | Image method and result | Working uncertainty |
|---|---|---|
| Longitudinal scale | Fig. 5 shows rearward cylinder stations near x=485, 583, 680, 778, 877 and 975 px. Their 490 px span equals five 91 mm steps, or 1.077 px/mm. The longitudinal drawing spans approximately x=224–1112, yielding 825 mm including front fan and rear drive plate. Omitting the fan, x≈290–1112 yields 763 mm. [Training Fig. 5, PDF p. 8][sections] | ±20 mm on envelope. Include the fan only in configurations that model it. |
| Transverse scale | In Fig. 4 the visible rod small- and big-end center points are about (674, 350) and (748, 472) px. 142.7 px / 135 mm gives 1.057 px/mm. Section extensions seen behind the primary plane can add apparent width. [Training Fig. 4, PDF p. 8][sections] | About 2–4% scale uncertainty for positions in that plane. |
| Cam axis and front envelope | Fig. 4 crank center near (768, 507) px and cam axes near (584, 183) and (949, 185) px give approximately ±173 mm transverse and +305 mm vertical. Absolute radius is about 351 mm. The section's throttle-edge span around x=440–1105 yields 629 mm. Sump bottom near y=743 is about 223 mm below the crank. [Training Fig. 4, PDF p. 8][sections] | ±13 mm on axes and ±25 mm on envelopes. A cam axis must still fit the selected parametric head and follower. |
| Piston compression height and crank-to-deck estimate | Fig. 14's bore diameter is about 291 px at the deck for Ø84 mm, giving 3.46 px/mm. Highest crown y≈962–967 and wrist center y≈1090 yield about 36 mm. At TDC, 37.5 + 135 + 36 gives ~208.5 mm from crank to crown. Subtract about 0.45 mm nominal protrusion to estimate a 208 mm crank-to-deck distance. The modeled crown and deck dimensions may vary within their estimates. [Training Fig. 14, PDF p. 16][head] [E31 workshop 11-70/11][protrusion] | ±3 mm for crown-to-wrist and ±4 mm for deck. Crown profile in Fig. 14 is a section through the piston bowl. |
| Crankshaft axial envelope | Fig. 9's seven main stations provide six × 91 mm of known interval for calibration. Scaling the full nose-to-flange distance yields about 750 mm. The illustrated paired pin region is about 41–44 mm wide between web edges, including blends. The 16 mm bearing-shell face dimensions and 17 mm center stagger give a 33 mm minimum combined shell envelope before outer clearance and fillets. [Training Fig. 9, PDF p. 12][crank] [shell widths, PDF p. 14][bearings] | ±20 mm full length. ±5 mm for illustrative pin land between web edges. Bearing-shell face widths are verified. |
| Timing layout | Fig. 18 shows cam centers around (422, 594) and (849, 594) px and crank center around (636, 977) px. Comparing with Fig. 4 gives about 1.22 px/mm. Pin centers on the drawn sprockets suggest approximately 38 teeth per cam sprocket and 19 crank teeth, inferred from the equal chord subdivision and the required 2:1 ratio. Exact tooth counts and chain pitch remain unverified. [Training Fig. 18, PDF p. 19][timing] | 2:1 is a kinematic requirement. Tooth counts are an illustration-based estimate. |
| Pulley centers | Fig. 22 crank origin is near (616, 1116) px. Scale comparison with Fig. 18 gives about 1.22 px/mm. Front-view coordinates in mm, positive right and up, are water pump (+57,+136), A/C compressor (−247,−2), alternator (+258,+30), hydraulic pump (+202,−126), left idler (−130,+14), and right idler (+132,−7). [Training Figs. 18 and 22][timing] [accessory illustration, PDF p. 24][belts] | ±8–15 mm. The belt paths use the model's chosen pulley locations and radii. |
| Accessory belt pitch radii | Trace the belt centerline where it wraps each pulley in Fig. 22. Approximate radii in mm are crank 74, water pump 57, A/C 59, alternator 30, hydraulic pump 63 and idlers 41. [Training Fig. 22, PDF p. 24][belts] | ±4–8 mm. The grooves sit below the pulley outer diameter, and line weight makes the pitch line approximate. |

The installed E31 reference photograph is perspective-dependent. It documents intake shape, the cover treatment, the location of the throttle assemblies and the distributor covers. The photograph served as a qualitative cross-check. [Installed M70 photograph][photo]

## Cycle derivation and timing evidence

The factory plot expresses angles in crank degrees. The app places firing TDC at local 0° and overlap TDC at local 360°. Exhaust reaches peak lift at 252°, intake at 464°. Equal 248° nominal durations give exhaust 128–376° and intake 340–588°. Fig. 21 corroborates all four endpoints. The diagram shows timing under a theoretical zero-clearance condition. A continuous procedural lobe profile can preserve the endpoints and peak. The drawing cannot verify every point of the physical rocker/valve motion. [BMW Training Figs. 16 and 21][valves] [events][events]

A 60° V with shared throws and the documented firing order puts cylinders in pairs 1/7, 2/8, 3/9, 4/10, 5/11 and 6/12. Aligning each right-bank pin with its bore axis at its firing-TDC angle determines the six relative pin phases. Right-bank firing angles mod 360° are [0°, 120°, 240°, 240°, 120°, 0°]. The bank stagger shifts rods and cylinders along the crank axis. It fits two rods on each shared pin without adding an axial swing term to the planar linkage when rod and bore planes match. [BMW Training crank and rod sections][crank] [rod and bank offset][rods] [firing schedule][order]

For a bore radius \(R\), crank throw \(r\), rod length \(L\), local crank angle \(\theta\), and angular velocity \(\omega\) in rad/s, the validated ideal quantities are

- Wrist distance to crank axis \(x=r\cos\theta+\sqrt{L^2-r^2\sin^2\theta}\).
- Wrist velocity toward the head \(\dot x=\omega(-r\sin\theta-r^2\sin\theta\cos\theta/\sqrt{L^2-r^2\sin^2\theta})\).
- Equivalent volume \(V=(\pi R^2(2r)/(8.8-1))+\pi R^2(L+r-x)\) in mm³.

The model volume uses the published compression ratio to include the chamber and crown-well contribution. The simplified procedural chamber’s solid volume remains unmeasured. The combustion color, flame motion, gas particles, and any fixed spark-advance marker are illustrative.

[sections]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=8>
[crank]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=12>
[rods]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=13>
[bearings]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=14>
[head]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=16>
[valves]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=17>
[timing]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=19>
[events]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=23>
[belts]: <https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=24>
[order]: <https://charm.li/BMW/1989/750iL%20%28E32%2F2%29%20V12-4988cc%205.0L%20SOHC%20%28M70%29/Repair%20and%20Diagnosis/Specifications/Mechanical%20Specifications/Ignition%20System/Firing%20Order/>
[protrusion]: <https://www.wokke.de/wokke_performance/DOWNLOADS/SHOP_MANUALS/DEUTSCH/Reparaturanleitung_E31_1990.pdf#page=91>
[photo]: <https://upload.wikimedia.org/wikipedia/commons/d/d4/BMW_850_V12.JPG>
