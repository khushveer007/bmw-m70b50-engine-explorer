# Implementation contracts

Vite, vanilla TypeScript, Three.js. Browser and Node build the identical part graph. Right handed mm. Read SPECIFICATIONS.md for axes. Images of BMW course figures at /tmp/bmwx/t7.jpg (cross sections), t4.jpg (cutaway), t8,t10–t20,t23 (accessory datum), t35, t36, t39, ref.jpg (installed M70).

## Shared API

Imports relative without .ts. src/spec.ts named export D = { bore:84, stroke:75, r:37.5, rod:135, pitch:91, offset:17, bank:30, deck:206.5, crown:34.45, piston:83.976, main:75, pin:45, wrist:22, cam:320, intake:42, exhaust:35, lift:10.6, duration:248, compression:8.8, limit:6000, timingZ:315, fire:[1,7,5,11,3,9,6,12,2,8,4,10] }, RAD=Math.PI/180, cylZ(n:number), side(n:number):number (-1 or +1), tdc(n:number), throwZ(i:number) (i=0..5).
src/simulation.ts exports type State = { angle:number, cam:number, rpm:number, firing:number, cylinders:Cylinder[] }, function simulate(angle:number,rpm=0):State. cylinders[n-1] = { n, side, z, phase, x, y, pinX, pinY, rodAngle, travel, velocity, volume, intake, exhaust, stroke }. x,y are wrist coords in WORLD, pinX,pinY WORLD, rodAngle is Z-rotation from +Y in WORLD RADIANS. angle/cam/phase degrees normalized 0–720, 0–360 and [0,720), respectively. travel mm down from TDC, velocity m/s upward, volume cm³. stroke string. export lift(phase:number,intake:boolean):number. Model updates by absolute state each time.

src/assembly.ts exports class Assembly with a.root:THREE.Group, a.parts:Part[], a.update(state:State, explosion=0) and these methods.
- a.part(system:System,name:string,material:Mat,purpose:string,explode:V,options?:{cylinder?:number,bank?:number,dimensions?:string,status?:string,relation?:string,parent?:THREE.Object3D,detail?:boolean}):THREE.Group. Creates identifiable, selectable component. Default parent a.root, default status Estimated. explode is additional translation in PARENT coordinates at 100%. For moving parts or explosion the returned group is nested in an identity wrapper under parent. Set its position, rotation normally. Parts can contain child parts. Each material string is the inspection label key, you can mix actual materials inside. Fasteners should have identity. Mark minor items detail:true to cull far away. bank is -1 or 1. System union 'block'|'sump'|'crank'|'pistons'|'rods'|'heads'|'valves'|'cams'|'covers'|'timing'|'intake'|'fuel'|'exhaust'|'accessories'|'ignition'|'cooling'. 
- a.drive((state:State)=>{...}) registers an absolute pose function. No delta movement or state mutations.
- a.mesh(parent:THREE.Object3D,geo:THREE.BufferGeometry,mat:Mat,pos:V=[0,0,0],rot:V=[0,0,0]):THREE.Mesh. V is [number,number,number], rotations radians XYZ.
- a.box(parent,mat,size:V,pos:V,bevel=0,rot:V=[0,0,0]):THREE.Mesh. 
- a.cyl(parent,mat,r:number,h:number,pos:V,axis:'x'|'y'|'z'='y',segments=32,topRadius=r):THREE.Mesh. 
- a.ring(parent,mat,outer:number,inner:number,h:number,pos:V,axis='y',segments=40,bevel=0):THREE.Mesh. 
- a.torus(parent,mat,r:number,tubeRadius:number,pos:V,axis='y',segments=36):THREE.Mesh.
- a.tube(parent,mat,points:V[],r:number,segments=24,sides=10):THREE.Mesh. CatmullRom. 
- a.bolt(parent,pos:V,r=5,axis='y',dir=1):THREE.Group. Hex with washer normal to specified axis, dir ±1, r=head radius. Places base at pos, creates child part.
- a.group(parent,pos?:V,rot?:V):THREE.Group. 
- Exports type V, System, Mat, Part={id:string,name:string,system:System,object:THREE.Group,material:Mat,purpose:string,dimensions?:string,status:string,relation?:string,cylinder?:number,bank?:number,detail?:boolean}. a.parts has named parts ONLY. All child meshes belong to nearest ancestor part. a.materials is Record<Mat,THREE.MeshStandardMaterial>. Mat union 'cast'|'aluminum'|'machined'|'steel'|'polished'|'brushed'|'dark'|'rubber'|'plastic'|'copper'|'ceramic'|'oil'|'gasket'|'brass'|'iron'|'black'|'red'|'blue'|'white'.
- Workers each export their named build function receiving a:Assembly, no side-effects, runs in Node (no browser dependencies). Organize filenames as assigned. Reuse geometry where possible. Use THREE.Group nodes for transformations. No instancing required in part construction, display batching handled by main thread.
