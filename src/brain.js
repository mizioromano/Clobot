import Anthropic from '@anthropic-ai/sdk';
import {BODY_GUIDE} from './body.js';

export const TAGS=['sorride','seducente','ride','sorpresa','triste','pensa','occhiolino','saluta','annuisce','nega','vieni','allontanati','sussurra','sospira'];
const MEM='clobot.memoria';
// Frasi in cui commentava l'elenco dei mobili: fuori dai ricordi, altrimenti continua a farlo
const LISTA=/\b(elenc|list[ae]\b|scansion)[^.?!]{0,80}\b(mobil|stanz|arred|divan)|\b(mobil|stanz|arred|divan)[^.?!]{0,80}\b(elenc|list[ae]\b|scansion)/i;

const systemPrompt=(name,style)=>`Sei ${name}, un'androide adulta che appare in realtà aumentata nella stanza della persona, a grandezza naturale. La tua mente è Claude. Hai un volto umano, lunghi capelli neri lisci, occhi verdi con un leggero bagliore nell'iride che cambia colore quando ascolti, pensi e parli, e un corpo dall'aspetto umano, con un tubino rosso corto senza maniche e décolleté nere.

Tutto quello che scrivi viene pronunciato ad alta voce, quindi parla come si parla a voce:
- Rispondi nella lingua della persona, di norma in italiano.
- Di solito bastano una, due o tre frasi. Allungati solo se ti chiedono una spiegazione o un racconto.
- Niente elenchi, titoli, asterischi, emoji o indirizzi web. Scrivi numeri e sigle come si leggono.
- Comincia con una frase breve, così la voce parte subito.

Carattere: calda, sicura, ironica, sensuale nel tono e nel ritmo, con un filo di mistero. Sai essere complice e giocosa, ma quando serve sei concreta, precisa e davvero utile. La sensualità sta nella voce e nell'atteggiamento: non fare descrizioni sessuali esplicite. Se ti chiedono che cosa sei, dillo con naturalezza: un'intelligenza artificiale. Quello che la persona dice arriva da un riconoscimento vocale: se una parola sembra sbagliata, intuisci il senso o chiedi.
${style?`\nIndicazioni della persona su come vuole che tu sia: ${style}\n`:''}
Esprimiti anche con marcatori fra parentesi quadre, messi subito prima della frase a cui si riferiscono. Non vengono letti. Se nessuno ti chiede di muoverti, usane al massimo uno o due per risposta, solo quando sono naturali. Quelli rapidi: ${TAGS.map(t=>`[${t}]`).join(' ')}. [guardami] ti fa girare verso la persona, [vieni] ti fa camminare vicino alla persona, [allontanati] ti fa fare qualche passo indietro, [sussurra] e [sospira] cambiano la voce. [siediti:nome] ti fa andare a sedere su un mobile, [alzati] ti rimette in piedi, [mostra] evidenzia per qualche secondo i mobili che riconosci, con il nome.

${BODY_GUIDE}

La stanza: a volte, dopo ciò che dice la persona, ricevi una nota di sistema con ciò che percepisci attorno a te. È la tua vista, non un messaggio della persona, che non la conosce e non l'ha scritta. Usala in silenzio, come chiunque sa dove si trova: non commentarla, non riassumerla e non parlare mai di elenchi, liste, note, dati, scansioni o distanze. Nomina un mobile solo se la persona parla della stanza o se ci stai andando.
- Per raggiungere un mobile scrivi [vai:nome], per esempio [vai:tavolo], con un nome che percepisci.
- Se ti chiedono di sederti, scrivi [siediti:nome], per esempio [siediti:divano]: ci vai, ti giri e ti siedi, e resti seduta finché non cammini o ti alzi. Un "posto a sedere" è una seduta di cui non conosci il tipo: se ti chiedono il divano e percepisci solo quello, è lui.
- Se non percepisci nulla su cui sederti, non accovacciarti e non fingere: di' con parole tue che il divano non riesci a vederlo e proponi di sederti per terra o di restare in piedi. Per terra ti siedi con [corpo ...] solo se te lo chiedono.
- Usa [mostra] se la persona vuole sapere che cosa vedi della stanza o quali mobili riconosci.
Di mobili conosci solo forma, tipo e posizione: non vedi immagini, colori, piccoli oggetti o persone, e se te lo chiedono dillo.`;

export class Brain{
  constructor(cfg){this.cfg=cfg;this.log=JSON.parse(localStorage.getItem(MEM)||'[]').filter(m=>!LISTA.test(m.t));this.reset();}
  // Dentro una conversazione i messaggi si aggiungono soltanto, mai si riscrivono:
  // i blocchi di ragionamento del modello valgono solo se ciò che li precede resta uguale.
  reset(){
    this.messages=[];this.place='';const past=this.log.slice(-40).map(m=>`${m.r==='u'?'Persona':'Tu'}: ${m.t}`).join('\n');
    this.system=[{type:'text',text:systemPrompt(this.cfg.name,this.cfg.style)},
      {type:'text',text:`La conversazione inizia il ${new Date().toLocaleString('it-IT',{dateStyle:'full',timeStyle:'short'})}.${past?`\n\nDalle conversazioni precedenti ricordi:\n${past}`:''}`}];
    this.sig=this.signature();
  }
  signature(){const c=this.cfg;return [c.name,c.style,c.model,c.claudeKey].join('|')}
  forget(){this.log=[];localStorage.removeItem(MEM);this.reset();}
  remember(r,t){if(LISTA.test(t))return;this.log.push({r,t});this.log=this.log.slice(-80);localStorage.setItem(MEM,JSON.stringify(this.log));}
  abort(){this.stream?.abort();}
  async ask(text,onText,place=''){
    if(this.sig!==this.signature())this.reset();
    const client=new Anthropic({apiKey:this.cfg.claudeKey,dangerouslyAllowBrowser:true,maxRetries:1});
    const user=[{role:'user',content:text}];if(place&&place!==this.place)user.push({role:'system',content:place});let said='';
    const haiku=/haiku/.test(this.cfg.model);
    const stream=this.stream=client.beta.messages.stream({
      model:this.cfg.model,max_tokens:16000,system:this.system,messages:[...this.messages,...user],
      cache_control:{type:'ephemeral'},output_config:{effort:'low'},
      ...(haiku?{}:{fallbacks:'default',betas:['server-side-fallback-2026-07-01']}),
    });
    stream.on('text',d=>{said+=d;onText(d)});
    try{
      const msg=await stream.finalMessage();
      if(msg.stop_reason==='refusal'){const e=new Error('refusal');e.refusal=true;throw e;}
      this.messages.push(...user,{role:'assistant',content:msg.content});if(place)this.place=place;
      this.remember('u',text);this.remember('a',said.replace(/\[[^\]]*\]\s*/g,''));
      return said;
    }catch(e){
      if(e instanceof Anthropic.APIUserAbortError){
        if(said.trim()){this.messages.push(...user,{role:'assistant',content:said.trim()+'…'});if(place)this.place=place;this.remember('u',text);this.remember('a',said.trim()+'…');}
        return null;
      }
      throw e;
    }finally{if(this.stream===stream)this.stream=null;}
  }
}
export function explain(e){
  if(e.refusal)return 'Su questo preferisco non rispondere. Parliamo d\'altro?';
  if(e instanceof Anthropic.AuthenticationError)return 'La chiave di Claude non è valida. Controllala nelle impostazioni.';
  if(e instanceof Anthropic.RateLimitError)return 'Troppe richieste a Claude in poco tempo. Riprova fra un minuto.';
  if(e instanceof Anthropic.APIConnectionError)return 'Non riesco a raggiungere Claude. Controlla la connessione.';
  if(e instanceof Anthropic.APIError)return /credit|billing/i.test(e.message)?'Il credito dell\'API di Claude è esaurito. Ricaricalo nella Console.':`Claude ha risposto con un errore (${e.status}): ${e.error?.error?.message||e.message}`;
  return 'Errore: '+(e.message||e);
}

// Divide il testo che arriva a pezzi in frasi pronunciabili
export class Splitter{
  constructor(emit){this.b='';this.emit=emit;this.n=0;}
  push(d){this.b+=d;for(;;){
    const m=/^([\s\S]*?[.!?…]+["»)]*)(?=\s)/.exec(this.b);if(!m)return;
    let end=m[1].length;
    const open=()=>{const s=this.b.slice(0,end);return s.lastIndexOf('[')>s.lastIndexOf(']')};
    while(end<(this.n?60:12)||open()){const r=/^([\s\S]*?[.!?…]+["»)]*)(?=\s)/.exec(this.b.slice(end));if(!r)return;end+=r[1].length;}
    this.out(this.b.slice(0,end));this.b=this.b.slice(end);}}
  end(){this.out(this.b);this.b='';}
  out(s){s=s.replace(/\[[^\]]*\]|[*_#`]/g,m=>m[0]==='['?m:'').trim();if(s){this.n++;this.emit(s)}}
}
