import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../public/estetikhub.css',import.meta.url),'utf8');
const index=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('lembrete: texto em largura total, botões abaixo, sem quebra no meio',()=>{
 // Seletor com tema: vence a grade antiga de especificidade maior que
 // espremia o nome letra por letra ao lado dos botões.
 assert.match(css,/body:not\(\.luxury-dark\) \.eh-reminder-row,body\.luxury-dark \.eh-reminder-row\{display:flex;flex-direction:column;align-items:stretch/);
 assert.match(css,/\.eh-reminder-row>div:first-child,body\.luxury-dark \.eh-reminder-row>div:first-child\{flex:none;width:100%;min-width:0\}/);
 assert.match(css,/\.eh-reminder-actions,body\.luxury-dark \.eh-reminder-actions\{display:flex;[^}]*justify-content:flex-start;margin-left:0;width:100%\}/);
 assert.match(css,/body\.luxury-dark \.eh-reminder-row strong,body\.luxury-dark \.eh-reminder-row span\{overflow-wrap:break-word;word-break:normal;hyphens:none\}/);
});
test('versão de cache consistente .16',()=>{
 assert.match(index,/2026-12-17\.16/); assert.doesNotMatch(index,/2026-12-17\.15/);
 assert.match(app,/ASSET_VERSION='2026-12-17\.16'/);
});
