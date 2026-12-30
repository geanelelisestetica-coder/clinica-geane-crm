import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const chart=read('public/patient-chart-documents-ui.js');
const remote=read('public/assinar.js');
const chartCss=read('public/patient-chart.css');
const remoteCss=read('public/assinar.css');
// Um quadro só: vídeo e prévia dentro do mesmo frame, hidden respeitado
assert.match(chart,/doc-selfie-frame[\s\S]*doc-selfie-video[\s\S]*doc-selfie-preview/);
assert.match(remote,/pub-selfie-frame[\s\S]*pub-selfie-video[\s\S]*pub-selfie-preview/);
assert.match(chartCss,/\.doc-selfie-media\[hidden\][^{]*\{display:none!important\}/);
assert.match(remoteCss,/\.pub-selfie-media\[hidden\][^{]*\{display:none!important\}/);
// Sem galeria: nenhum input de arquivo na selfie, nenhum Tirar/escolher
for(const src of [chart,remote]){assert.doesNotMatch(src,/Tirar\/escolher foto/);assert.doesNotMatch(src,/selfie-file/);}
// Câmera direto: getUserMedia frontal e abertura automática ao assinar
assert.match(chart,/getUserMedia\(\{video:\{facingMode:'user'\}/);
assert.match(remote,/getUserMedia\(\{video:\{facingMode:'user'\}/);
assert.match(chart,/openCamera\(\);\n  return \{data/);
assert.match(remote,/openSelfieCamera\(\);\n \/\/ Assinatura/);
// Sem permissão: mensagem manda permitir câmera, nunca anexar
assert.match(chart,/Câmera não autorizada — permita a câmera/);
assert.match(remote,/Câmera não autorizada — permita a câmera/);
console.log('assinatura-selfie-camera: ok');
