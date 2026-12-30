import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildContractDocument,defaultDocumentTemplates,isDuplicateContractTitle,refreshLegacyContract} from '../lib/patient-chart-documents.js';
const texto='Preenchimento com ácido hialurônico na região de malar, olheiras, bigode chinês e marionete + Botox terço superior';
test('título igual aos serviços é duplicado; título diferente fica',()=>{
 assert.equal(isDuplicateContractTitle({contractTitle:texto,contractedItems:texto+' (1 un.)'}),true);
 assert.equal(isDuplicateContractTitle({contractTitle:'Clube do Botox',contractedItems:'Botox terço superior (3 sessões)'}),false);
});
test('contrato novo não repete o texto e não perde o dado',()=>{
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-contract');
 const doc=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{professionalName:'Dra. Geane Lelis'},contract:{title:texto,contractedOn:'2026-12-30',amount:1000,items:[{name:texto,quantity:1,unit:'un.',unitPrice:1000}]},template,today:'2026-12-30'});
 assert.doesNotMatch(doc.body,/Modalidade e título:/);
 assert.equal(doc.body.split(texto).length-1,1,'texto uma vez só no contrato');
 assert.equal(doc.fields.contractTitle,texto,'dado guardado, só não exibido duplicado');
 assert.match(doc.fields.contractedItems,/Preenchimento/);
});
test('contrato já gerado: conferir remove a linha duplicada, mantém serviços',()=>{
 const doc=refreshLegacyContract({category:'contract',fields:{contractTitle:texto,contractedItems:texto},body:'QUADRO-RESUMO DA CONTRATAÇÃO\nModalidade e título: '+texto+'\nProcedimentos efetivamente contratados:\n'+texto});
 assert.doesNotMatch(doc.body,/Modalidade e título:/);
 assert.equal(doc.fields.contractTitle,texto);
});
test('tela Editar rascunho esconde Contratação duplicada, mantém Serviços',async()=>{
 const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(ui,/key==='contractTitle'&&D\.isDuplicateContractTitle/);
 assert.match(ui,/'contractedItems'/);
});
test('mensagem da anamnese é da secretária, sem diminutivo',async()=>{
 const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(ui,/Aqui é da clínica da Dra\. Geane 💛/);
 assert.match(ui,/É rápido e ajuda a Dra\. a cuidar de você do jeito certo:/);
 assert.match(ui,/Seu código é '\+code\+'\./);
 assert.doesNotMatch(ui,/Aqui é a Dra\. Geane|rapidinho|jeitinho|pra mim neste link/);
});

test('quadro simples: sem instrução entre parênteses, sem ____, campo vazio some',()=>{
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-contract');
 const doc=buildContractDocument({patient:{name:'Paciente Teste',cpf:'123.456.789-01',birthDate:'1990-05-10',phone:'(31) 99999-9999',email:'teste@exemplo.com',address:'Rua Exemplo, 123 – Viçosa/MG'},clinic:{name:'Geane Lelis Estética Avançada',professionalName:'Dra. Geane Lelis'},contract:{title:'Preenchimento + Botox',contractedOn:'2026-12-30',amount:9690.30,total:null,discount:null,finalAmount:9690.30,paymentSummary:'Parcelado via cartão de crédito em 10 vezes',items:[{name:'Preenchimento',quantity:1,unit:'un.',unitPrice:9690.30}]},template,today:'2026-12-30'});
 const quadro=doc.body.split('CLÁUSULA')[0];
 assert.match(quadro,/Paciente: Paciente Teste/);
 assert.match(quadro,/CPF: 123\.456\.789-01/);
 assert.match(quadro,/Data de nascimento: 10\/05\/1990/);
 assert.match(quadro,/Telefone: \(31\) 99999-9999/);
 assert.match(quadro,/E-mail: teste@exemplo\.com/);
 assert.match(quadro,/Endereço: Rua Exemplo, 123 – Viçosa\/MG/);
 assert.match(quadro,/Serviços contratados: Preenchimento/);
 assert.match(quadro,/Validade das sessões: 30\/12\/2027/);
 assert.match(quadro,/Valor final contratado: R\$\s9\.690,30/);
 assert.doesNotMatch(quadro,/informar data de término|se houver|_{3,}|Valor total antes|Desconto:|Condições específicas|Objetivos do tratamento/);
 assert.ok(!doc.missingFields.includes('total')&&!doc.missingFields.includes('discount')&&!doc.missingFields.includes('specificConditions')&&!doc.missingFields.includes('birthDate')&&!doc.missingFields.includes('address'));
});
test('quadro simples: com fonte, mostra valor antes, desconto em R$ e condições preenchidas',()=>{
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-contract');
 const doc=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{professionalName:'Dra. Geane Lelis'},contract:{title:'Clube do Botox',contractedOn:'2026-12-30',amount:9690.30,total:10767,discount:1076.70,finalAmount:9690.30,paymentSummary:'Pix',specificConditions:'Retorno em 15 dias.',items:[{name:'Botox',quantity:1,unit:'un.',unitPrice:9690.30}]},template,today:'2026-12-30'});
 const quadro=doc.body.split('CLÁUSULA')[0];
 assert.match(quadro,/Valor total antes do desconto: R\$\s10\.767,00/);
 assert.match(quadro,/Desconto: R\$\s1\.076,70/);
 assert.match(quadro,/Condições específicas da contratação: Retorno em 15 dias\./);
 assert.doesNotMatch(quadro,/_{3,}|se houver|informar data/);
});
test('contrato já gerado: conferir limpa o quadro antigo sem inventar valor',()=>{
 const doc=refreshLegacyContract({category:'contract',fields:{name:'Paciente Teste',contractTitle:texto,contractedItems:texto,total:'',discount:'',finalAmount:'R$ 9.690,30',paymentTerms:'Parcelado via cartão de crédito em 10 vezes.',specificConditions:'',sessionValidity:'30/12/2027',contractedOn:'30/12/2026'},body:'CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS\n\nQUADRO-RESUMO DA CONTRATAÇÃO\n\nCONTRATANTE\nNome: Paciente Teste\nCPF: 123.456.789-01\nData de nascimento: 10/05/1990\nTelefone: 31999999999\nE-mail: teste@exemplo.com\nEndereço: Rua Exemplo, 123\n\nCONTRATADA\nGeane Lelis Estética Avançada (EstetikHub)\nEndereço: Avenida da Clínica, 155\nTelefone/WhatsApp: 31993126906\nE-mail: clinica@exemplo.com\nProfissional responsável: Dra. Geane, registro CRBM 13923\n\nCONTRATAÇÃO\nModalidade e título: '+texto+'\nProcedimentos efetivamente contratados (descrição, região):\n'+texto+'\nObjetivos do tratamento: Melhorar a pele\nData da contratação: 30/12/2026\nValidade das sessões (informar data de término): 30/12/2027\nValor total antes dos descontos:\nDescontos:\nValor final contratado: R$ 9.690,30\nForma e condições de pagamento: Parcelado via cartão de crédito em 10 vezes.\nCondições específicas da contratação (se houver): ______________________________________\n\nCLÁUSULA 1ª – DO OBJETO\nTexto.'});
 assert.match(doc.body,/Paciente: Paciente Teste/);
 assert.match(doc.body,/Data de nascimento: 10\/05\/1990/);
 assert.match(doc.body,/Telefone: 31999999999/);
 assert.match(doc.body,/E-mail: teste@exemplo\.com/);
 assert.match(doc.body,/Endereço: Rua Exemplo, 123/);
 assert.doesNotMatch(doc.body,/Avenida da Clínica|31993126906|clinica@exemplo\.com/);
 assert.match(doc.body,/Serviços contratados: Preenchimento/);
 assert.match(doc.body,/Validade das sessões: 30\/12\/2027/);
 assert.doesNotMatch(doc.body,/informar data de término|se houver|_{3,}|Valor total antes|Desconto:|Condições específicas|Objetivos do tratamento|CONTRATANTE|Modalidade e título/);
 assert.match(doc.body,/CLÁUSULA 1ª – DO OBJETO\nTexto\./);
});

test('contratante sem fonte: nascimento/telefone/e-mail/endereço vazios somem, sem faltar campo',()=>{
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-contract');
 const doc=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{professionalName:'Dra. Geane Lelis'},contract:{title:'Botox',contractedOn:'2026-12-30',amount:990,finalAmount:990,paymentSummary:'Pix',items:[{name:'Botox',quantity:1,unit:'un.',unitPrice:990}]},template,today:'2026-12-30'});
 const quadro=doc.body.split('CLÁUSULA')[0];
 assert.doesNotMatch(quadro,/Data de nascimento:|Telefone:|E-mail:|Endereço:/);
 assert.ok(!doc.missingFields.some(key=>['birthDate','phone','email','address'].includes(key)));
});

test('quadro simples: Contratada aparece uma vez só, mesmo com clinicName no campo',()=>{
 const doc=refreshLegacyContract({category:'contract',fields:{name:'Paciente Teste',cpf:'123.456.789-01',birthDate:'10/05/1990',phone:'31999999999',email:'teste@exemplo.com',address:'Rua Exemplo, 123',clinicName:'Geane Lelis Estética Avançada',clinicCnpj:'12.345.678/0001-90',contractTitle:texto,contractedItems:texto,total:'',discount:'',finalAmount:'R$ 9.690,30',paymentTerms:'Pix',specificConditions:'',sessionValidity:'30/12/2027',contractedOn:'30/12/2026'},body:'CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS\n\nQUADRO-RESUMO DA CONTRATAÇÃO\n\nCONTRATANTE\nNome: Paciente Teste\nCPF: 123.456.789-01\n\nCONTRATADA\nGeane Lelis Estética Avançada (EstetikHub)\nCNPJ: 12.345.678/0001-90\nProfissional responsável: Dra. Geane, registro CRBM 13923\n\nCONTRATAÇÃO\nModalidade e título: '+texto+'\nProcedimentos efetivamente contratados:\n'+texto+'\nValor total antes dos descontos:\nDescontos:\nValor final contratado: R$ 9.690,30\nForma e condições de pagamento: Pix\nCondições específicas da contratação (se houver): ____\n\nCLÁUSULA 1ª – DO OBJETO\nTexto.'});
 const quadro=doc.body.split('CLÁUSULA')[0];
 assert.equal(quadro.split('Contratada:').length-1,1,'Contratada uma vez só');
 assert.match(quadro,/Contratada: Geane Lelis Estética Avançada/);
 assert.match(quadro,/Paciente: Paciente Teste/);
 assert.match(quadro,/Endereço: Rua Exemplo, 123/);
 assert.doesNotMatch(quadro,/informar data|se houver|_{3,}|Valor total antes|Desconto:/);
});
