# Dimensional accuracy and source coverage

The assembly represents an early E32 750i M70 B50 with 35 mm exhaust valve heads. The model uses factory nominal dimensions where the BMW service literature verifies them. Component inspection labels state which dimensions are published, derived from other dimensions, or estimated. The complete source register and image measurements record the supporting BMW publications and the applicable tolerances. [Specifications](SPECIFICATIONS.md) · [Sources](REFERENCES.md) · [Scaled drawing measurements](research/DIMENSIONAL_COVERAGE.md)

## Audit the delivered model

[Machine-readable dimensional coverage](reports/dimensional-coverage.json) records the actual model inputs and a list of all logical components with their dimension labels and evidence status. Its system summaries link to the source documents used for each subsystem. Counts can overlap because one part can have a nominal factory diameter, estimated outer contours and missing factory dimensions. For example, a rod has a verified 135 mm eye separation, while the forging exterior and individual part thicknesses are estimates.

Run `npx tsx scripts/dimensional-coverage.ts` after a geometry change. It reads the actual component registry used by the viewer and validates the citation keys against REFERENCES.md.

| Evidence | Geometry covered |
|---|---|
| Manufacturer dimensions | Cylinder bore, stroke, bank angle, pitch and stagger, connecting rod center distance, journal diameters and selected bearing widths, piston skirt service reference, valve widths, lift and published cam timing |
| Derived dimensions | Crank throw and six pin phases, crank-to-cam ratio, front and rear rod stations on the same pin, nominal swept and clearance volumes, firing spacing |
| Illustration-derived estimates | Main external envelope, compression height, crank-to-deck and cam location, intake and exhaust castings, accessory placement, pulley and chain dimensions, cooling and ignition packaging |
| Simplified portions | Surface finishing and service-fit details, fastener thread profiles, chain and belt contact models, internal fluid routing shown with modeled passages, sectioned oil pump, combustion gas visualization |
| Missing factory geometry or dimensional evidence | Complete casting drawings, production surface deviations, exact hidden gallery cross-sections and drill entry coordinates, measured rocker and lobe contour, exact accessory and fuel-system models, Motronic timing tables by load and speed |

The numerical and collision reports quantify the model’s linkage and mesh behavior under nominal room-temperature rigid geometry. Factory fit requires the applicable E32 service tolerances, wear grade, gasket class and physical part measurements. [Validation](VALIDATION.md)
