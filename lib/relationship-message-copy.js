/** Generic WhatsApp wording drafted with Gemini and reviewed by a human-style
 * editorial pass. No patient data was sent to generate these templates.
 * Facts and substitution stay local; these phrases never decide a workflow.
 */
import {SKIN_CLUB_NAME} from './clinic-settings.js';
export const RELATIONSHIP_COPY_VERSION='2026-10-27';
export const RELATIONSHIP_MESSAGE_OPENINGS=[
  'Oi{nome}!',
  'Olá{nome}!',
  'Oi{nome}, tudo bem?',
  'Olá{nome}, como você está?',
];
export const RELATIONSHIP_MESSAGE_CLOSINGS=[
  '',
  'Se quiser, pode me responder por aqui.',
  'Se ficou alguma dúvida, pode me chamar.',
  'Se preferir conversar em outro momento, me avisa.',
];
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function procedureReference(label){
  const name=String(label||'').trim(),key=fold(name);
  if(!name)return 'do procedimento';
  if(/limpeza/.test(key))return 'da '+name;
  if(key==='capilar'||key==='hair')return 'do tratamento capilar';
  return 'do '+name;
}
function choose(variants,index,history){
  const start=Math.max(0,Number.isFinite(index)?Math.trunc(index):0)%variants.length;
  for(let offset=0;offset<variants.length;offset++){
    const candidate=variants[(start+offset)%variants.length];
    if(!history.some(text=>text.includes(candidate)))return candidate;
  }
  return variants[start];
}
/** Factual fields are passed by the deterministic engine after permissions. */
export function relationshipMessageCopy({kind='manual',stepKey='',related='',interest='',performedLabel='',variant=1,history=[],maintenance=false,botoxReview=false,reactivationPerformed=false,botoxMember=false,skinMember=false,vip=false}={}){
  const ref=procedureReference(related),topic=String(interest||'').trim(),date=String(performedLabel||'').trim();
  const recent=(Array.isArray(history)?history:[]).map(item=>typeof item==='string'?item:String(item?.message??item?.text??item?.prepared_message??'')).filter(Boolean).slice(-5);
  const stage=/^D(\d+)$/i.exec(stepKey),offset=stage?Number(stage[1]):0;
  let variants,closing='';
  if(kind==='procedure'){
    if(maintenance){
      variants=[
        `Podemos marcar uma avaliação para conversar sobre a manutenção ${ref}?`,
        `Quer conversar sobre a manutenção ${ref}? Podemos combinar uma avaliação.`,
        `Como você está? Se quiser, combinamos uma avaliação para ver a manutenção ${ref}.`,
      ];
    }else if(botoxReview){
      variants=[
        'Como você está depois do Botox? Podemos combinar seu retorno para avaliar o resultado?',
        'Queria saber como você está depois do Botox e combinar seu retorno. Qual horário fica bom para você?',
        'Podemos marcar seu retorno para avaliar o Botox? Se ficou alguma dúvida, me conta por aqui.',
      ];
    }else{
      const when=date?' que fez em '+date:'';
      variants=offset>=30?[
        `Como você tem se sentido depois ${ref}${when}? Me conta por aqui.`,
        `Queria saber como você está depois ${ref}${when}. Ficou com alguma dúvida?`,
        `Como está sendo para você depois ${ref}${when}? Se quiser conversar, pode me chamar.`,
      ]:[
        `Como você está se sentindo depois ${ref}${when}?`,
        `Queria saber como você está depois ${ref}${when}. Ficou com alguma dúvida?`,
        `Está tudo bem com você depois ${ref}${when}? Me conta como tem se sentido.`,
      ];
    }
  }else if(kind==='quote'){
    variants=[
      `Ficou alguma dúvida sobre o orçamento${related?' '+ref:''}? Posso te ajudar por aqui.`,
      `Queria saber se ficou alguma dúvida sobre o orçamento${related?' '+ref:''}.`,
      `Se quiser conversar sobre o orçamento${related?' '+ref:''}, pode me chamar.`,
    ];
  }else if(kind==='reactivation'||/^reactivation/i.test(stepKey)){
    variants=related&&reactivationPerformed?[
      `Como você está? Se quiser retomar o acompanhamento ${ref}, podemos conversar.`,
      `Quer conversar sobre o acompanhamento ${ref}? Podemos combinar uma avaliação.`,
      `Se quiser avaliar como está o resultado ${ref}, me avisa. Podemos combinar um horário.`,
      `Passando para saber como você está e se ficou alguma dúvida sobre o acompanhamento ${ref}.`,
      `Queria saber se você quer retomar o acompanhamento ${ref}. Pode me responder por aqui.`,
      `Se precisar de alguma informação sobre o acompanhamento ${ref}, pode me chamar.`,
    ]:related?[
      `Ficou alguma dúvida sobre ${related}? Se quiser conversar, pode me chamar.`,
      `Quer conversar sobre ${related}? Posso te ajudar por aqui.`,
      `Se quiser alguma informação sobre ${related}, pode me responder por aqui.`,
      `Queria saber se ficou alguma dúvida sobre ${related}.`,
      `Se quiser conversar sobre ${related} ou combinar uma avaliação, pode me chamar.`,
      `Posso te ajudar com alguma informação sobre ${related}?`,
    ]:[
      'Como você está? Se quiser conversar sobre algum atendimento na clínica, pode me chamar.',
      'Passando para saber se precisa de alguma informação sobre os nossos atendimentos.',
      'Se quiser conversar ou marcar uma avaliação, pode me responder por aqui.',
      'Queria saber como você está. Se precisar de alguma informação da clínica, estou por aqui.',
    ];
  }else{
    variants=topic?[
      `Ficou alguma dúvida sobre ${topic}? Se quiser conversar, pode me chamar.`,
      `Queria saber se ficou alguma dúvida sobre ${topic}. Posso te ajudar por aqui.`,
      `Se quiser conversar sobre ${topic} ou combinar uma avaliação, pode me responder por aqui.`,
    ]:[
      'Posso te ajudar com alguma informação sobre os atendimentos da clínica?',
      'Se quiser conversar sobre algum atendimento, pode me chamar por aqui.',
      'Ficou alguma dúvida que eu possa te ajudar a esclarecer?',
    ];
  }
  const index=kind==='reactivation'||/^reactivation/i.test(stepKey)?Math.max(0,Number(variant||1)-1):stage?[0,1,3,7,15,30,60,90,180,270].indexOf(offset):0;
  let body=choose(variants,index,recent);
  if(botoxMember)body+=' Podemos conversar também sobre seu acompanhamento no Clube do Botox.';
  if(skinMember)body+=' Podemos conversar também sobre seu acompanhamento no '+SKIN_CLUB_NAME+'.';
  if(vip)closing='Estou por aqui se quiser conversar.';
  return {body,closing,sender:'Aqui é da Geane Lelis Estética Avançada.'};
}
