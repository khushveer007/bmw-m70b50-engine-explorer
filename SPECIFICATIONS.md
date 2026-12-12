# BMW M70 B50 • E32 750i

Design basis for a real-time educational assembly, early production through March 1990. The TIS links reproduce BMW AG workshop data. The scanned [BMW V-12 Light Alloy Engine M70 course manual](https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf) supplies drawings and nominal mechanisms. Page references below use printed numbers. See REFERENCES.md for provenance and the individual TIS URLs. All positions, radii and lengths use mm.

## Input register

|Class|Parameter|Source / method|
|---|---|---|
|Verified|60° V12, bore 84, stroke 75, geometric compression 8.8, 4988 cm³ quoted, limit 6000 rpm, 220 kW at 5200, 450 N·m at 4100|[BMW TIS 11 00](https://workshop-manuals.com/bmw/7_series_e32/750i_m70_sal/3_technical_data/11__engine_(m70)/0__engine_general/1_td__engine_in_general_m70_b_50/) and course p.3. Ratings apply only at the stated conditions.|
|Verified|91 cylinder pitch, 7 main bearings, 6 throws in three 120° planes, 2 rods per pin, 135 between eyes, bank 7–12 rearward by 17|Course pp.7, 10–11, figs. 6, 9, 10|
|Verified|Ø75 main nominal, Ø45 pin nominal, bare Ø48 big end, Ø22.005–22.010 bush, piston skirt Ø83.976 at stage 0 A lower limit|BMW TIS 11 21, 11 24, 11 25. Nominal geometry omits running fits except as stated in the model.|
|Verified|2 single overhead cams, 7 bearings per cam, 24 valves, Ø42 intake, Ø35 exhaust, 14° included angle, double springs, 10.6 max lift, 248° duration each, 104°/108° centerlines|Course pp.14–17 figs. 14–18 and BMW TIS 11 34 for the pre-April 1990 exhaust|
|Verified|Firing sequence 1 · 7 · 5 · 11 · 3 · 9 · 6 · 12 · 2 · 8 · 4 · 10|Course p.3, [1989 750iL workshop data](https://charm.li/BMW/1989/750iL%20%28E32%2F2%29%20V12-4988cc%205.0L%20SOHC%20%28M70%29/Repair%20and%20Diagnosis/Specifications/Mechanical%20Specifications/Ignition%20System/Firing%20Order/)|
|Derived|37.5 crank throw, 60° firing spacing, 720° cycle, 360° cam turn per cycle|Half stroke and even four-stroke phasing|
|Derived|Exhaust 128–376° centered at 252°, inlet 340–588° centered at 464°, 36° overlap|Zero lash, symmetric around the documented centers in fig.16. Degrees after firing TDC.|
|Estimated|Deck 206.5 from crank, crown 34.45 above wrist pin, cam radius from crank 320, head width ~145, intake flange radial 260, plenum centers ~266 from centerline|Scaled relative to 84 bore and 135 rod in figs.4, 5 and 14. Allow about ±4 mm on deck and crown and ±15–30 mm on peripheral proportions. See ASSUMPTIONS.md.|
|Unknown|Factory lift samples between endpoints, ECU spark surface versus load and speed, full as-cast contours and internal drillings, exact tolerances for unlisted dimensions|Only the published values above and those individually cited in REFERENCES.md count as sourced. All remaining construction coordinates are estimates.|

The nominal 22 mm wrist pin is derived from the service bushing class. The 34.45 mm modeled compression height equals the 206.5 mm estimated deck plus 0.45 mm selected protrusion less the 172.5 mm maximum wrist height. The selected protrusion is within the [E31 manual one-hole gasket range](https://www.wokke.de/wokke_performance/DOWNLOADS/SHOP_MANUALS/DEUTSCH/Reparaturanleitung_E31_1990.pdf#page=91). The illustrative spark is 8° before firing TDC. See the [dimensional register](reports/dimensional-coverage.json) for individual sources.

## Datums and constraints

Right-handed world space. +Y up, +Z forward toward the pulley, +X toward vehicle left. Seen from the front, 1–6 are on the viewer's left (s = −1), 7–12 on the right (s = +1). For bank-local points rotate about Z by −s·30°. Local +Y is the bore axis. The crank center is the origin, the shared pin station at index i=0…5 is z=(2.5−i)·91 and the cylinder station is z−s·8.5. Main journals lie at (3−i)·91. Cylinders are numbered front to rear. Crank rotation is clockwise viewed from +Z. The paired cylinders hit TDC successively at 60° intervals. The six front-to-rear right-bank firing angles are 0, 480, 240, 600, 120, 360°. Left bank adds 60°.

At local angle θ from firing TDC, the common pin in the bank plane is (r sin θ, r cos θ). Wrist center lies at (0, r cos θ + √(L² − r² sin² θ)). Its projection and analytical derivative drive position and physical velocity. Displaced volume is π·42²·75 per cylinder, in mm³. The equivalent clearance volume divides this by 7.8. It includes the head chamber and crown well. The graph and cycle readout use this ideal equivalent volume.

At zero the first cylinder enters power. Local intervals are power [0,180), exhaust [180,360), intake [360,540), compression [540,720). Valve opening extends across stroke boundaries. Firing TDC is a kinematic marker. Ignition is a separately identified illustration unless an operating point has documented timing.
