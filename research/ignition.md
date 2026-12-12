# Ignition and cooling

Each bank uses a camshaft-mounted distributor and an ignition coil. The cap outlets follow the pictured side-exit order from top to bottom. Zero is the coil outlet.

| Bank | Cable outlets from top to bottom | Reference pickup |
| --- | --- | --- |
| 1–6 | 2, 4, 6, coil, 3, 1, 5 | Spark lead 6 |
| 7–12 | 11, 7, 9, coil, 12, 10, 8 | Spark lead 12 |

The photographed outlet order is verified by the labeled service photographs. BMW training and the E32 service information document the cylinder-reference pickups and the cam-driven ignition arrangement. Cap diameter, mounting ears, coil dimensions, and exact harness contours are estimated. The display places the two coils near the forward outer banks and shows the loose engine with its relevant vehicle-side equipment. [Distributor lead reference](https://www.meeknet.co.uk/E32/V12_Distributor_Leads.htm), [BMW M70 training, PDF p. 42](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=42), [E32 cylinder identification](https://charm.li/BMW/1989/750iL%20%28E32%2F2%29%20V12-4988cc%205.0L%20SOHC%20%28M70%29/Repair%20and%20Diagnosis/Powertrain%20Management/Computers%20and%20Control%20Systems/Cylinder%20Identification%20Sensor/Description%20and%20Operation/)

The rotor's 2:1 speed ratio follows its camshaft connection. Contacts are derived from the firing order and clocks at each bank's first firing TDC. That uses the phase origin of the mechanical simulation. The Motronic spark advance tables remain unknown and the visual rotor does not model timing correction. Each of the 12 cable meshes resolves its exact geometric endpoint from the corresponding plug boot's bank-local terminal in the head module.

The cooling parts show the paired front molded radiator hoses, longitudinal valley pipes, rear coolant collector, heater takeoff, clamps and temperature sensor. The flow branches follow the training schematic. Pipe section, bend radii, wall thickness, hose routing outside the engine and rear crossover dimensions are estimated using the full engine section and installed references. The two radiator hoses have 3.8 mm modeled wall thickness and open ends. The radiator and heater core are vehicle equipment outside this assembly. [BMW training Figs. 4, 26 and 28](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf#page=24), [Installed engine photograph](https://upload.wikimedia.org/wikipedia/commons/d/d4/BMW_850_V12.JPG)

Run `npm exec -- tsx scripts/check-ignition.ts` to verify the 12 procedural cable endpoints, both distributor rotor phases from 0° to 720° in 0.5° steps, contact alignment at all 12 firing TDCs, and inward-facing wall presence along both front hose interiors. Maximum cable endpoint residual was 0.00000238 mm. Cylinder pressure, ignition chemistry, electrical discharge energy and coolant flow are outside these checks.
