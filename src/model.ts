import { Assembly } from './assembly'
import { buildBlock } from './geometry/block'
import { buildRotating } from './geometry/rotating'
import { buildHeads } from './geometry/heads'
import { buildDrives } from './geometry/drives'
import { buildIgnition } from './geometry/ignition'
import { buildInduction } from './geometry/induction'
import { simulate } from './simulation'

export function buildModel(){
  const a=new Assembly()
  a.root.name='BMW M70 B50 • E32 750i'
  buildBlock(a)
  buildRotating(a)
  buildHeads(a)
  buildDrives(a)
  buildIgnition(a)
  buildInduction(a)
  a.update(simulate(0))
  return a
}
