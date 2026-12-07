import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const result=spawnSync(process.execPath,['scripts/deployment-files.mjs'],{encoding:'utf8',maxBuffer:12e6});
assert.equal(result.status,0,result.stderr);
const files=JSON.parse(result.stdout);
assert.equal(files.length,new Set(files.map(f=>f.file)).size);
for(const {file} of files){assert(existsSync(file));if(file.endsWith('.js')){const r=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});assert.equal(r.status,0,file);}}
await import('./run-tests.mjs');
