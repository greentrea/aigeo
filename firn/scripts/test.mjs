import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),temp=await mkdtemp(path.join(tmpdir(),'firn-tests-'));
try{
 const outfile=path.join(temp,'regressions.test.mjs');
 await build({entryPoints:[path.join(root,'tests/regressions.test.ts')],bundle:true,platform:'node',format:'esm',target:'node22',outfile});
 const result=spawnSync(process.execPath,['--test',outfile,path.join(root,'tests/field.test.mjs')],{stdio:'inherit'});process.exitCode=result.status??1;
}finally{await rm(temp,{recursive:true,force:true});}
