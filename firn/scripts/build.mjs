import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const hash=content=>createHash('sha256').update(content).digest('hex').slice(0,12);
const result=await build({entryPoints:[path.join(root,'src/main.ts')],bundle:true,minify:true,format:'esm',target:'es2022',sourcemap:'external',outfile:path.join(root,'app.js'),write:false,plugins:[{
 name:'github-pages-assets',setup(builder){builder.onLoad({filter:/\.ts$/},async args=>({loader:'ts',contents:(await readFile(args.path,'utf8')).replace(/(["'`])\/(data(?:\/|-worker\.js)|docs\/|photos\/|projections\/|icebody\/|dynamics(?:\/|-worker\.js)|analysis\/|export-worker\.js)/g,'$1/aigeo/firn/$2')}));}
}]});
for(const file of result.outputFiles)await writeFile(file.path,file.contents);
const app=result.outputFiles.find(file=>file.path.endsWith('/app.js'));
const name=`app.${hash(app.contents)}.js`;await writeFile(path.join(root,name),app.contents);
let html=await readFile(path.join(root,'index.html'),'utf8');
html=html.replace(/app\.[a-f\d]{12}\.js/,name);
for(const name of ['style.css','responsive.css'])html=html.replace(new RegExp(name.replace('.','\\.')+'\\?v=[a-f\\d]+'),`${name}?v=${hash(await readFile(path.join(root,name)))}`);
await writeFile(path.join(root,'index.html'),html);
console.log(`Built ${name}`);
