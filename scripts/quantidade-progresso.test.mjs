import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
assert.match(src,/clampPercent=\(done,total\)=>total>0\?Math\.max\(0,Math\.min\(100/);
// Total do bloco é só o contratado (Geane, 30/12/2026 19:58:
// planejado 10 + contratado 7 somavam "10 de 17 feitos")
assert.match(src,/block\.total\+=balance\.contracted/);
assert.doesNotMatch(src,/block\.total\+=Math\.max\(balance\.contracted,balance\.executed\)/);
assert.match(src,/botox\|toxina\|terço superior\|full face/);
const clamp=(d,t)=>t>0?Math.max(0,Math.min(100,Math.round(d/t*100))):0;
assert.equal(clamp(48,1),100); assert.equal(clamp(1,3),33);
console.log('quantidade-progresso ok');
