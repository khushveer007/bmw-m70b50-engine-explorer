import {defineConfig} from 'vite'
export default defineConfig({
  base:'./',
  build:{rollupOptions:{output:{manualChunks(id){
    if(id.includes('/node_modules/three/build/'))return 'three'
    if(id.includes('three-mesh-bvh')||id.includes('three-bvh-csg'))return 'solid'
    if(id.includes('typeface.json'))return 'casting-letters'
  }}}}
})
