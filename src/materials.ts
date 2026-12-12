import * as T from 'three'
const recipes = {
  cast: [0x979796,0.65,0.56,'Cast Al–Si alloy'],
  aluminum: [0xc4c5c2,0.70,0.40,'Aluminum alloy'],
  machined: [0xd6d9da,0.84,0.25,'Machined aluminum'],
  steel: [0x83878a,0.84,0.36,'Forged steel'],
  polished: [0xc9cdd1,0.95,0.17,'Polished steel'],
  brushed: [0xa8a9a6,0.82,0.32,'Brushed metal'],
  dark: [0x494c50,0.79,0.42,'Darkened steel'],
  rubber: [0x17191b,0.01,0.71,'Elastomer'],
  plastic: [0x27292c,0.08,0.45,'Molded polymer'],
  copper: [0xb66432,0.82,0.30,'Copper'],
  ceramic: [0xece7d9,0.05,0.22,'Ceramic'],
  oil: [0x663508,0.24,0.10,'Engine oil'],
  gasket: [0x4b4036,0.38,0.64,'Composite gasket'],
  brass: [0xbb9051,0.78,0.31,'Brass'],
  iron: [0x655851,0.59,0.68,'Cast iron'],
  black: [0x26292c,0.48,0.37,'Black-coated alloy'],
  red: [0xb02010,0.10,0.42,'Red polymer'],
  blue: [0x156caa,0.36,0.29,'Blue enamel'],
  white: [0xe8e9e8,0.37,0.29,'White enamel']
} as const
export type Mat = keyof typeof recipes
export const materialName=(m:Mat)=>recipes[m][3]
export const createMaterials=()=>Object.fromEntries(Object.entries(recipes).map(([name,[color,metalness,roughness]])=>{
  const m=new T.MeshStandardMaterial({name,color,metalness,roughness})
  return [name,m]
})) as Record<Mat,T.MeshStandardMaterial>
