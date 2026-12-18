import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),temp=await mkdtemp(path.join(tmpdir(),'firn-tests-'));
try{
 const suites=['regressions','field'];
 await build({entryPoints:suites.map(name=>path.join(root,'tests',name+'.test.ts')),bundle:true,platform:'node',format:'esm',target:'node22',outdir:temp,outExtension:{'.js':'.mjs'}});
 const result=spawnSync(process.execPath,['--test',...suites.map(name=>path.join(temp,name+'.test.mjs'))],{stdio:'inherit',cwd:root});process.exitCode=result.status??1;
}finally{await rm(temp,{recursive:true,force:true});}
