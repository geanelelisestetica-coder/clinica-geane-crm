/** Shared commercial arithmetic. Quotes and plans never confirm cash or care. */
export const MAX_OFFER_AMOUNT=99999999999;
const fail=message=>{const error=new Error(message);error.status=400;throw error;};
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'&&value.length>0&&value.length<=240;
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const keys=['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'];
const notes=value=>typeof value==='string'&&value.length<=8000;
const number=(value,max=MAX_OFFER_AMOUNT)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max;
const money=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=MAX_OFFER_AMOUNT;
function parts(value){if(typeof value!=='number'||!Number.isFinite(value)||value<0)fail('Informe um valor numérico válido.');const [base,e='0']=String(value).toLowerCase().split('e'),[whole,fraction='']=base.split('.');return {units:BigInt(whole+fraction),scale:fraction.length-Number(e)};}
function rounded({units,scale}){const places=scale-2;if(places>0){const divisor=10n**BigInt(places);units=(units+divisor/2n)/divisor;}else if(places<0)units*=10n**BigInt(-places);return Number(units);}
export const chartMoneyCents=value=>rounded(parts(value));
export function chartLineAmount(quantity,unitPrice){const a=parts(quantity),b=parts(unitPrice);return rounded({units:a.units*b.units,scale:a.scale+b.scale})/100;}
export function pricingDiscountCents(base,type,value){
 if(!money(base)||!money(value)||!['percent','amount'].includes(type)||type==='percent'&&value>100)fail('O desconto deve ficar entre zero e o valor do procedimento.');
 if(type==='amount')return chartMoneyCents(value);
 const a=parts(base),b=parts(value);return rounded({units:a.units*b.units,scale:a.scale+b.scale+2});
}
export function normalizeOfferPricing(value){
 if(value===undefined||value===null)return null;const p=value;
 if(!object(p)||!text(p.catalogId)||!text(p.name)||!money(p.listPrice)||!money(p.discountValue)||!money(p.finalPrice)||!['amount','percent'].includes(p.discountType)||!(p.sessions==null||Number.isInteger(p.sessions)&&p.sessions>=1&&p.sessions<=1000)||typeof p.isCombo!=='boolean'||!['https://painel-precificacao-geane.vercel.app/','clinic-catalog'].includes(p.source))fail('Confira o preço de tabela, o preço combinado e o desconto.');
 if(p.catalogType!==undefined&&!['procedure','combo','annual-club'].includes(p.catalogType)||p.clubKind!==undefined&&p.clubKind!==null&&!['skin','botox','other'].includes(p.clubKind)||p.procedureKey!==undefined&&!keys.includes(p.procedureKey))fail('Confira o tipo e o procedimento do item do catálogo.');
 const modern=['unitPrice','agreedPrice','priceOverride'].some(key=>Object.hasOwn(p,key)),list=chartMoneyCents(p.listPrice),base=modern?chartMoneyCents(p.unitPrice):list;
 if(modern&&(!money(p.unitPrice)||!money(p.agreedPrice)||typeof p.priceOverride!=='boolean'||p.priceOverride!==(base!==list)))fail('Confirme o preço combinado e sua alteração em relação ao preço de tabela.');
 const discount=pricingDiscountCents(modern?base/100:p.listPrice,p.discountType,p.discountValue),final=base-discount;
 if(discount>base||chartMoneyCents(p.finalPrice)!==final||modern&&chartMoneyCents(p.agreedPrice)!==final)fail('O desconto e o total devem corresponder ao preço combinado.');
 if(p.quotedAt!==undefined&&(typeof p.quotedAt!=='string'||p.quotedAt.length>40||!Number.isFinite(Date.parse(p.quotedAt))))fail('Confira a data da precificação.');
 if(p.courtesy!==undefined&&typeof p.courtesy!=='boolean'||p.costCents!==undefined&&p.costCents!==null&&(!Number.isInteger(p.costCents)||p.costCents<0))fail('Confira a cortesia e o preço de custo do item.');
 return {catalogId:p.catalogId,name:p.name,listPrice:list/100,discountType:p.discountType,discountValue:p.discountValue,finalPrice:final/100,sessions:p.sessions??null,isCombo:p.isCombo,source:p.source,...(p.quotedAt?{quotedAt:p.quotedAt}:{}),...(modern?{unitPrice:base/100,agreedPrice:final/100,priceOverride:base!==list}:{}),...(p.catalogType!==undefined?{catalogType:p.catalogType}:{}),...(p.clubKind!==undefined?{clubKind:p.clubKind}:{}),...(p.procedureKey!==undefined?{procedureKey:p.procedureKey}:{}),...(p.courtesy===true?{courtesy:true}:{}),...(p.costCents!=null?{costCents:p.costCents}:{})};
}
/** Largest remainders allocate every cent, with stable item IDs as the tie break. */
export function offerTotals({items=[],discountType,discountValue,discount}={}){
 if(!Array.isArray(items)||items.length>60)fail('Confira os itens da proposta.');
 const lines=items.map((item,index)=>{if(!object(item)||typeof item.quantity!=='number'||!Number.isFinite(item.quantity)||item.quantity<=0||item.quantity>10000||!money(item.unitPrice))fail('Informe a quantidade e o valor unitário de cada item.');const gross=chartMoneyCents(chartLineAmount(item.quantity,item.unitPrice));return {id:item.id??String(index),gross,index};});
 const subtotal=lines.reduce((sum,row)=>sum+row.gross,0);if(!Number.isSafeInteger(subtotal)||subtotal>chartMoneyCents(MAX_OFFER_AMOUNT))fail('O subtotal da proposta excede o valor permitido.');
 const type=discountType??(discount!==undefined?'amount':'percent'),value=discountValue??(type==='amount'?discount??0:0),reduction=pricingDiscountCents(subtotal/100,type,value);if(reduction>subtotal)fail('O desconto não pode superar o subtotal da proposta.');
 const denominator=BigInt(subtotal||1),allocated=lines.map(row=>{const numerator=BigInt(row.gross)*BigInt(reduction);return {...row,discount:Number(numerator/denominator),remainder:numerator%denominator};}),left=reduction-allocated.reduce((sum,row)=>sum+row.discount,0),ordered=[...allocated].sort((a,b)=>a.remainder===b.remainder?(String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0)||a.index-b.index:a.remainder>b.remainder?-1:1);for(let index=0;index<left;index++)ordered[index].discount++;
 return {subtotal:subtotal/100,discount:reduction/100,total:(subtotal-reduction)/100,discountType:type,discountValue:value,discountPercent:type==='percent'?value:subtotal?reduction/subtotal*100:0,lines:allocated.map(row=>({id:row.id,gross:row.gross/100,discount:row.discount/100,total:(row.gross-row.discount)/100}))};
}
/** Clinical snapshot of a quoted line; the original per-unit quote stays unchanged. */
export function pricingForQuantity(item,quotedAmount){
 const saved=normalizeOfferPricing(item?.pricing);if(!saved)return null;if(!money(quotedAmount)||typeof item.quantity!=='number'||item.quantity<=0||!money(item.unitPrice))fail('Confira o preço combinado deste item.');
 if((item.catalogType??saved.catalogType)==='annual-club'&&item.quantity!==1)fail('Registre cada clube anual em um item separado, com quantidade 1.');
 const sessions=saved.sessions==null?null:saved.sessions*item.quantity;if(sessions!==null&&(!Number.isInteger(sessions)||sessions<1||sessions>1000))fail('A quantidade deve resultar em um número inteiro de sessões, até 1.000.');
 const list=chartMoneyCents(chartLineAmount(item.quantity,saved.listPrice)),base=chartMoneyCents(chartLineAmount(item.quantity,item.unitPrice)),agreed=chartMoneyCents(quotedAmount);if(agreed>base)fail('O total contratado não pode superar o valor negociado da proposta.');
 return normalizeOfferPricing({...saved,listPrice:list/100,unitPrice:base/100,agreedPrice:agreed/100,priceOverride:list!==base,discountType:'amount',discountValue:(base-agreed)/100,finalPrice:agreed/100,sessions,...(item.catalogType?{catalogType:item.catalogType}:{}),...(item.clubKind?{clubKind:item.clubKind}:{}),...(item.procedureKey?{procedureKey:item.procedureKey}:{})});
}

export function validateOfferItems(value,{prices=true,requireItems=true}={}){
 if(!Array.isArray(value)||value.length>60||requireItems&&!value.length)fail('Inclua pelo menos um procedimento na proposta.');const seen=new Set();
 return value.map(raw=>{if(!object(raw)||!uuid(raw.id)||seen.has(raw.id.toLowerCase())||(!text(raw.name)||!raw.name.trim())||!keys.includes(raw.procedureKey)||!number(raw.quantity,prices?10000:1000000)||raw.quantity<=0||raw.notes!==undefined&&!notes(raw.notes)||raw.status!==undefined&&!['planned','pending','in_progress','in-progress','completed','performed','contracted','cancelled'].includes(raw.status))fail('Confira os procedimentos, as quantidades e as anotações de cada item.');seen.add(raw.id.toLowerCase());if(prices&&(!number(raw.unitPrice)||raw.quantity*raw.unitPrice>99999999999))fail('Informe o valor unitário combinado de cada item.');for(const key of ['contractId','procedureId'])if(raw[key]!=null&&!uuid(raw[key]))fail('Confira os vínculos já registrados deste item.');
  const pricing=normalizeOfferPricing(raw.pricing),catalogId=raw.catalogId??pricing?.catalogId;if(catalogId!==undefined&&(typeof catalogId!=='string'||!catalogId||catalogId.length>240||pricing&&pricing.catalogId!==catalogId))fail('Confira o item escolhido do catálogo.');if(prices&&pricing&&pricing.finalPrice!==raw.unitPrice)fail('O valor unitário deve corresponder ao preço combinado salvo para o item.');const type=raw.catalogType??pricing?.catalogType;if(type!==undefined&&(!['procedure','combo','annual-club'].includes(type)||pricing?.catalogType&&pricing.catalogType!==type)||raw.clubKind!==undefined&&raw.clubKind!==null&&!['skin','botox','other'].includes(raw.clubKind)||pricing?.clubKind&&raw.clubKind&&pricing.clubKind!==raw.clubKind||pricing?.procedureKey&&pricing.procedureKey!==raw.procedureKey)fail('Confira o tipo do item do catálogo.');if(type==='annual-club'&&raw.quantity!==1)fail('Registre cada clube anual em um item separado, com quantidade 1.');if(prices&&pricing?.sessions!=null&&(!Number.isInteger(pricing.sessions*raw.quantity)||pricing.sessions*raw.quantity<1||pricing.sessions*raw.quantity>1000))fail('A quantidade deve resultar em um número inteiro de sessões, até 1.000.');
  const normalized=structuredClone(raw);for(const key of ['contractId','procedureId'])if(normalized[key]==null)delete normalized[key];return {...normalized,...(catalogId!==undefined?{catalogId}:{}),...(pricing?{pricing}:{}),...(type?{catalogType:type}:{}),...(raw.clubKind??pricing?.clubKind?{clubKind:raw.clubKind??pricing.clubKind}:{})};
 });
}
