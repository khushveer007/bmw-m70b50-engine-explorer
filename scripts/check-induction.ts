import {writeFileSync} from 'node:fs'
import {MeshBVH} from 'three-mesh-bvh'
import {Mesh,Box3,Matrix4,BufferGeometry} from 'three'
import type {Part} from '../src/assembly'
import {buildModel} from '../src/model'

// Independent check of each newly routed part against the other systems at #1 TDC.
const assembly=buildModel()
const meshes:{mesh:Mesh,owner:Part,bounds:Box3}[]=[]
assembly.root.traverse(o=>{
  if(o instanceof Mesh)meshes.push({mesh:o,owner:assembly.owner(o)!,bounds:new Box3().setFromObject(o,true)})
})
const transform=new Matrix4(), keySystems=new Set(['intake','fuel','exhaust'])
const trees=new WeakMap<BufferGeometry,MeshBVH>()
const label=(part:Part)=>part.id+' '+part.name
function interfaceType(l:Part,r:Part){
  const names=[l.name,r.name].sort().join(' / ')
  if(/^Cylinder head .* \/ (Intake|Exhaust) runner /.test(names))return 'Port entry at head face'
  if(/^(Intake|Exhaust) port flange /.test(names)&&
    (names.includes('runner ')||names.includes('Port gasket '))&&r.cylinder===l.cylinder)return 'Port seal or neck on corresponding register'
  if(l.cylinder===r.cylinder&&/^Fuel injector .* \/ (Injector connector branch|Intake runner) /.test(names))
    return 'Injector electrical connector or nozzle in corresponding runner'
  if(names.startsWith('Ignition and injection wiring trunk')&&names.includes('Throttle actuator'))
    return 'Cable terminating at wiring harness'
}
let candidates=0,possible=0
const hits=new Map<string,{pair:string[],contact:string,status:string}>()
for(const left of meshes){
  if(!keySystems.has(left.owner.system))continue
  for(const right of meshes){
    const a=left.owner,b=right.owner
    if(a===b||a.parentId===b.id||b.parentId===a.id)continue
    if(a.system===b.system&&(!a.name.startsWith('Intake runner')||!b.name.startsWith('Intake runner')))continue
    if(keySystems.has(b.system)&&b.id<a.id)continue
    possible++
    if(!left.bounds.intersectsBox(right.bounds))continue
    const key=a.id+'-'+b.id
    if(hits.has(key))continue
    const g=left.mesh.geometry
    if(!trees.has(g))trees.set(g,new MeshBVH(g,{indirect:true}))
    candidates++
    if(trees.get(g)!.intersectsGeometry(right.mesh.geometry,transform.copy(left.mesh.matrixWorld).invert().multiply(right.mesh.matrixWorld))){
      const contact=interfaceType(a,b)
      hits.set(key,{pair:[label(a),label(b)],contact:contact??'Unclassified',status:contact?'interface':'fail'})
    }
  }
}
const contacts=[...hits.values()], failures=contacts.filter(c=>c.status==='fail')
const report={engine:'BMW M70B50',pose:'Assembled · 0°',scope:'Intake, fuel and exhaust against other systems, plus runner-to-runner intake. Excludes direct parent-child joints, contained solids without surface crossing, and other within-system pairs. Interface contacts include intentional insertions, approximated as overlapping solids. Penetration depth not measured.',toleranceMm:0,possible,candidates,contacts,unexpected:failures.length,expectedUnexpected:0,pass:!failures.length}
writeFileSync('reports/induction.json',JSON.stringify(report,null,2)+'\n')
console.log({possible,candidates,classedInterfaces:contacts.length-failures.length,failures})
if(failures.length)process.exitCode=1
