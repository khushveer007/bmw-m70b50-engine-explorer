// One-file interactive viewer for offline inspection. The two optional GLBs stay
// alongside the source in public/models, so loading the site never downloads them.
import {build} from 'vite'
import {readFile,writeFile} from 'node:fs/promises'
const {output}=await build({configFile:false,base:'./',publicDir:false,logLevel:'error',build:{
  write:false,assetsInlineLimit:250000,cssCodeSplit:false,modulePreload:false,
  rollupOptions:{input:'src/main.ts',output:{inlineDynamicImports:true}}
}})
const entry=output.find(f=>f.type==='chunk'&&f.isEntry)
const stylesheet=output.find(f=>f.fileName.endsWith('.css'))
if(!entry||!stylesheet)throw new Error('Missing compiled viewer or stylesheet')
const svg='data:image/svg+xml;base64,'+(await readFile('public/roundel.svg')).toString('base64')
const page=await readFile('index.html','utf8')
const code=entry.code.replaceAll('./models/','./public/models/').replaceAll('./roundel.svg',svg).replaceAll('</script','<\\/script')
const html=page.replace('/roundel.svg',svg).replace('</head>',()=>'<style>'+stylesheet.source+'</style></head>')
 .replace('<script type="module" src="/src/main.ts"></script>',()=>'<script type="module">'+code+'</script>')
await writeFile('M70B50.html',html)
console.log('Offline viewer written to M70B50.html')
