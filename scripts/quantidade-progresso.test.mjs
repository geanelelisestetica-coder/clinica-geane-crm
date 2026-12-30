import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
assert.match(src,/clampPercent=\(done,total\)=>total>0\?Math\.max\(0,Math\.min\(100/);
assert.match(src,/block\.total\+=Math\.max\(balance\.contracted,balance\.executed\)/);
assert.match(src,/botox\|toxina\|terço superior\|full face/);
const clamp=(d,t)=>t>0?Math.max(0,Math.min(100,Math.round(d/t*100))):0;
assert.equal(clamp(48,1),100); assert.equal(clamp(1,3),33);
console.log('quantidade-progresso ok');
