"use strict";
/* TruePitch — real microphone pitch detection (autocorrelation DSP).
   Pure math is exported for Node unit tests; DOM code is guarded. */
const NOTE_NAMES=["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
function midiToFreq(midi,a4){return (a4||440)*Math.pow(2,(midi-69)/12);}
function freqToMidi(freq,a4){return 69+12*Math.log2(freq/(a4||440));}
function analyseFreq(freq,a4){
  if(!freq||!isFinite(freq)||freq<40||freq>2000)return null;
  const exact=freqToMidi(freq,a4), midi=Math.round(exact);
  const target=midiToFreq(midi,a4);
  const cents=Math.round(1200*Math.log2(freq/target));
  return {midi,name:NOTE_NAMES[((midi%12)+12)%12],octave:Math.floor(midi/12)-1,
    label:NOTE_NAMES[((midi%12)+12)%12]+(Math.floor(midi/12)-1),target,cents};
}
/* Autocorrelation pitch detector (time-domain, parabolic interpolation). */
function autoCorrelate(buf,sampleRate){
  const SIZE=buf.length; let rms=0;
  for(let i=0;i<SIZE;i++)rms+=buf[i]*buf[i];
  rms=Math.sqrt(rms/SIZE);
  if(rms<0.012)return {freq:-1,rms};
  let r1=0,r2=SIZE-1; const th=0.2;
  for(let i=0;i<SIZE/2;i++)if(Math.abs(buf[i])<th){r1=i;break;}
  for(let i=1;i<SIZE/2;i++)if(Math.abs(buf[SIZE-i])<th){r2=SIZE-i;break;}
  const b=buf.slice(r1,r2), n=b.length;
  if(n<64)return {freq:-1,rms};
  const c=new Float32Array(n);
  for(let lag=0;lag<n;lag++){let sum=0;for(let i=0;i<n-lag;i++)sum+=b[i]*b[i+lag];c[lag]=sum;}
  let d=0; while(d<n-1&&c[d]>c[d+1])d++;
  let maxVal=-1,maxPos=-1;
  for(let i=d;i<n;i++)if(c[i]>maxVal){maxVal=c[i];maxPos=i;}
  if(maxPos<=0)return {freq:-1,rms};
  let shift=0;
  if(maxPos>0&&maxPos<n-1){
    const a=c[maxPos-1],bb=c[maxPos],cc=c[maxPos+1];
    shift=0.5*(a-cc)/(a-2*bb+cc||1);
  }
  const freq=sampleRate/(maxPos+shift);
  if(freq<50||freq>1600)return {freq:-1,rms};
  return {freq,rms,clarity:maxVal/(c[0]||1)};
}
if(typeof module!=="undefined"&&module.exports){module.exports={midiToFreq,freqToMidi,analyseFreq,autoCorrelate,NOTE_NAMES};}

if(typeof document!=="undefined"){
const $=id=>document.getElementById(id);
const store={get(k,d){try{const v=localStorage.getItem("truepitch-"+k);return v?JSON.parse(v):d;}catch(e){return d;}},
  set(k,v){try{localStorage.setItem("truepitch-"+k,JSON.stringify(v));}catch(e){}}};
let a4=store.get("a4",440);
let ctx=null,analyser=null,stream=null,micOn=false,demoOsc=null,demoGain=null,raf=null;
let smoothFreq=0,lastGood=0,readings=0,inTune=0,notesFound=new Set(),lockStart=0,bestLock=0;
let challengeMidi=64,score=store.get("score",0),streak=0,bestStreak=store.get("bestStreak",0),holdMs=0,lastFrame=0;
let history=[];
const GUITAR=[["E2",40,"6th · thickest"],["A2",45,"5th"],["D3",50,"4th"],["G3",55,"3rd"],["B3",59,"2nd"],["E4",64,"1st · thinnest"]];
const PIANO=[["C",60,0,"A"],["C♯",61,1,"W"],["D",62,0,"S"],["D♯",63,1,"E"],["E",64,0,"D"],["F",65,0,"F"],["F♯",66,1,"T"],["G",67,0,"G"],["G♯",68,1,"Y"],["A",69,0,"H"],["A♯",70,1,"U"],["B",71,0,"J"],["C",72,0,"K"]];

function toast(msg){const t=$("toast");t.textContent=msg;t.hidden=false;clearTimeout(t._h);t._h=setTimeout(()=>t.hidden=true,2600);}
function ensureCtx(){if(!ctx){ctx=new (window.AudioContext||window.webkitAudioContext)();
  analyser=ctx.createAnalyser();analyser.fftSize=2048;}if(ctx.state==="suspended")ctx.resume();return ctx;}
function playTone(freq,seconds){
  ensureCtx();const t=ctx.currentTime,o=ctx.createOscillator(),g=ctx.createGain(),o2=ctx.createOscillator(),g2=ctx.createGain();
  o.type="sine";o.frequency.value=freq;o2.type="triangle";o2.frequency.value=freq*2;
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.22,t+.03);g.gain.exponentialRampToValueAtTime(.0001,t+(seconds||1.6));
  g2.gain.setValueAtTime(.05,t);g2.gain.exponentialRampToValueAtTime(.0001,t+(seconds||1.2));
  o.connect(g).connect(ctx.destination);o2.connect(g2).connect(ctx.destination);
  o.start(t);o2.start(t);o.stop(t+(seconds||1.6)+.05);o2.stop(t+(seconds||1.2)+.05);
}
function setStatus(s){$("status").textContent=s;}

async function toggleMic(){
  if(micOn){stopMic();return;}
  try{
    ensureCtx();stopDemo(false);
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    const src=ctx.createMediaStreamSource(stream);src.connect(analyser);
    micOn=true;$("micBtn").textContent="■ Stop listening";$("micBtn").classList.add("live");
    setStatus("Listening… sing or play one note, close to the microphone.");loop();
  }catch(e){setStatus("Microphone permission was not given. You can still use reference tones and the demo tone.");toast("Mic blocked — demo tone still works");}
}
function stopMic(){micOn=false;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;
  $("micBtn").textContent="● Start listening";$("micBtn").classList.remove("live");
  setStatus("Microphone off. Your tuning log is saved in this browser only.");idle();}
function startDemo(freq,label){
  ensureCtx();if(micOn)stopMic();stopDemo(false);
  demoOsc=ctx.createOscillator();demoGain=ctx.createGain();
  demoOsc.type="sine";demoOsc.frequency.value=freq;demoGain.gain.value=.5;
  demoOsc.connect(demoGain);demoGain.connect(analyser);demoGain.connect(ctx.destination);
  demoOsc.start();
  setStatus("Demo tone playing: "+label+" ("+freq.toFixed(1)+" Hz) — fed through the same pitch detector as the microphone.");
  $("demoBtn").textContent="■ Stop demo tone";loop();
}
function stopDemo(update=true){if(demoOsc){try{demoOsc.stop();}catch(e){}demoOsc.disconnect();demoOsc=null;}
  $("demoBtn").textContent="Try demo tone A4";if(update&&!micOn){setStatus("Demo stopped.");idle();}}

function idle(){cancelAnimationFrame(raf);raf=null;smoothFreq=0;
  $("noteName").textContent="—";$("noteOctave").textContent="waiting for sound";
  $("freq").textContent="0.0";$("targetFreq").textContent="—";$("cents").textContent="—";
  $("cents").className="";$("verdict").textContent="LISTENING ROOM QUIET";$("verdict").className="";
  $("needle").style.transform="rotate(0deg)";$("needle").classList.remove("locked");
  $("levelBar").style.width="0%";$("levelText").textContent="0%";$("stableBar").style.width="0%";$("stableText").textContent="—";
  drawWave(null);
}
function drawWave(buf){
  const cv=$("wave"),g=cv.getContext("2d"),W=cv.width,H=cv.height;
  g.clearRect(0,0,W,H);g.strokeStyle="#2c362d";g.beginPath();g.moveTo(0,H/2);g.lineTo(W,H/2);g.stroke();
  if(!buf)return;g.strokeStyle="#a7c957";g.lineWidth=2.5;g.beginPath();
  const step=Math.ceil(buf.length/W);
  for(let x=0;x<W;x++){const v=buf[x*step]||0,y=H/2+v*H*.46;x?g.lineTo(x,y):g.moveTo(x,y);}
  g.stroke();
}
function loop(){
  if(raf)return;
  const buf=new Float32Array(analyser.fftSize);
  const frame=ts=>{
    if(!micOn&&!demoOsc){raf=null;return;}
    raf=requestAnimationFrame(frame);
    analyser.getFloatTimeDomainData(buf);drawWave(buf);
    const dt=lastFrame?Math.min(100,ts-lastFrame):16;lastFrame=ts;
    const {freq,rms}=autoCorrelate(buf,ctx.sampleRate);
    const level=Math.min(100,Math.round(rms*420));
    $("levelBar").style.width=level+"%";$("levelText").textContent=level+"%";
    if(freq>0){
      smoothFreq=smoothFreq? (Math.abs(freq-smoothFreq)/smoothFreq>.06?freq:smoothFreq*.72+freq*.28) : freq;
      lastGood=ts;render(smoothFreq,dt);
    }else if(ts-lastGood>650){
      smoothFreq=0;$("verdict").textContent=micOn?"NO CLEAR NOTE — TRY CLOSER":"NO CLEAR NOTE";
      $("verdict").className="";$("stableBar").style.width="0%";$("stableText").textContent="—";holdMs=0;$("holdBar").style.width="0%";
    }
  };
  raf=requestAnimationFrame(frame);
}
let frameCount=0;
function render(freq,dt){
  const a=analyseFreq(freq,a4);if(!a)return;
  frameCount++;
  $("noteName").textContent=a.name;$("noteOctave").textContent="octave "+a.octave+" · "+a.label;
  $("freq").textContent=freq.toFixed(1);$("targetFreq").textContent=a.target.toFixed(1);
  const cEl=$("cents");cEl.textContent=(a.cents>0?"+":"")+a.cents;
  const good=Math.abs(a.cents)<=8;cEl.className=good?"good":"off";
  const angle=Math.max(-50,Math.min(50,a.cents))*1.55;
  $("needle").style.transform="rotate("+angle+"deg)";$("needle").classList.toggle("locked",good);
  const v=$("verdict");
  v.textContent=good?"✓ IN TUNE — LOCKED":(a.cents<0?"FLAT — TIGHTEN / SING HIGHER ↑":"SHARP — LOOSEN / SING LOWER ↓");
  v.className=good?"good":"";
  const stability=Math.max(0,100-Math.abs(a.cents)*2);
  $("stableBar").style.width=stability+"%";$("stableText").textContent=stability+"%";
  if(frameCount%4===0){
    readings++;if(good)inTune++;notesFound.add(a.label);
    history.push(a);if(history.length>48)history.shift();renderHistory();renderStats();
  }
  if(good){if(!lockStart)lockStart=performance.now();
    bestLock=Math.max(bestLock,(performance.now()-lockStart)/1000);
  }else lockStart=0;
  /* challenge */
  if(a.midi===challengeMidi&&good){holdMs+=dt;
    if(holdMs>=1000){score++;streak++;bestStreak=Math.max(bestStreak,streak);
      store.set("score",score);store.set("bestStreak",bestStreak);
      toast("🎯 "+a.label+" held in tune! Score "+score);holdMs=0;newChallenge(false);}
  }else holdMs=Math.max(0,holdMs-dt*2);
  $("holdBar").style.width=Math.min(100,holdMs/10)+"%";
}
function renderHistory(){
  $("historyStrip").innerHTML=history.map(a=>{
    const h=8+Math.min(34,Math.abs(a.cents)*.7),cls=Math.abs(a.cents)<=8?"good":"off";
    return '<i class="'+cls+'" style="height:'+h+'px" title="'+a.label+" "+(a.cents>0?"+":"")+a.cents+' cents"></i>';}).join("");
}
function renderStats(){
  $("statReadings").textContent=readings;
  $("statInTune").textContent=readings?Math.round(inTune/readings*100)+"%":"—";
  $("statNotes").textContent=notesFound.size;
  $("statLock").textContent=bestLock.toFixed(1)+"s";
}
function renderStrings(){
  $("strings").innerHTML=GUITAR.map(([n,m,sub])=>
    '<button type="button" class="string" data-midi="'+m+'"><b>'+n+'</b><span>'+midiToFreq(m,a4).toFixed(1)+' Hz · '+sub+'</span></button>').join("");
  document.querySelectorAll(".string").forEach(b=>b.addEventListener("click",()=>{
    document.querySelectorAll(".string").forEach(x=>x.classList.remove("active"));b.classList.add("active");
    const m=+b.dataset.midi,f=midiToFreq(m,a4);playTone(f,2.2);
    setStatus("Reference "+b.querySelector("b").textContent+" playing at "+f.toFixed(1)+" Hz. Now pluck that string and match the needle.");
  }));
}
function renderPiano(){
  const p=$("piano");let whiteIdx=0;const whites=PIANO.filter(k=>!k[2]).length;
  p.innerHTML=PIANO.map(([n,m,black,key])=>{
    if(!black){const left=whiteIdx*(100/whites);whiteIdx++;
      return '<button type="button" class="key" data-midi="'+m+'" aria-label="'+n+(Math.floor(m/12)-1)+'">'+n+(m===72?5:4)+'</button>';}
    const left=whiteIdx*(100/whites);
    return '<button type="button" class="key black" data-midi="'+m+'" style="left:'+left+'%" aria-label="'+n+'4">'+n+'</button>';
  }).join("");
  p.querySelectorAll(".key").forEach(k=>k.addEventListener("click",()=>strike(k)));
}
function strike(k){const m=+k.dataset.midi;playTone(midiToFreq(m,a4),1.8);
  k.classList.add("playing");setTimeout(()=>k.classList.remove("playing"),450);}
function newChallenge(announce=true){
  const pool=[57,59,60,62,64,65,67,69,71,72];
  let m;do{m=pool[Math.floor(Math.random()*pool.length)];}while(m===challengeMidi);
  challengeMidi=m;holdMs=0;$("holdBar").style.width="0%";
  const a=analyseFreq(midiToFreq(m,a4),a4);
  $("challengeNote").textContent=a.label;$("challengeFreq").textContent=midiToFreq(m,a4).toFixed(1)+" Hz";
  $("challengeMsg").textContent="Score "+score+" · Streak "+streak+" · Best streak "+bestStreak;
  if(announce)toast("New target: "+a.label);
}
function renderSaved(){
  const list=store.get("sessions",[]);
  $("savedList").innerHTML=list.map((s,i)=>"<li><span>"+s.date+" · "+s.readings+" readings · "+s.pct+" in tune · "+s.notes+" notes</span>"+
    '<button type="button" data-del="'+i+'" aria-label="Delete saved session">✕</button></li>').join("");
  document.querySelectorAll("[data-del]").forEach(b=>b.addEventListener("click",()=>{
    const l=store.get("sessions",[]);l.splice(+b.dataset.del,1);store.set("sessions",l);renderSaved();}));
}

/* ticks on dial */
(function(){let s="";for(let c=-50;c<=50;c+=5){const ang=(c*1.55-90)*Math.PI/180,major=c%25===0;
  const r1=major?218:228,r2=242;
  s+='<line class="tick'+(major?" major":"")+'" x1="'+(280+r1*Math.cos(ang))+'" y1="'+(225+r1*Math.sin(ang))+'" x2="'+(280+r2*Math.cos(ang))+'" y2="'+(225+r2*Math.sin(ang))+'"/>';}
  $("ticks").innerHTML=s;})();

$("micBtn").addEventListener("click",toggleMic);
$("demoBtn").addEventListener("click",()=>{if(demoOsc)stopDemo();else startDemo(midiToFreq(69,a4),"A4");});
$("a4").value=a4;$("a4Out").textContent=a4+" Hz";
$("a4").addEventListener("input",e=>{a4=+e.target.value;$("a4Out").textContent=a4+" Hz";store.set("a4",a4);
  renderStrings();const a=analyseFreq(midiToFreq(challengeMidi,a4),a4);
  $("challengeFreq").textContent=midiToFreq(challengeMidi,a4).toFixed(1)+" Hz";});
$("newChallenge").addEventListener("click",()=>newChallenge());
$("hearChallenge").addEventListener("click",()=>playTone(midiToFreq(challengeMidi,a4),1.8));
$("demoChallenge").addEventListener("click",()=>{
  const a=analyseFreq(midiToFreq(challengeMidi,a4),a4);
  startDemo(midiToFreq(challengeMidi,a4)*1.001,a.label+" (demo singer)");});
$("saveSession").addEventListener("click",()=>{
  if(!readings){toast("Pehle kuch sunao — no readings yet");return;}
  const list=store.get("sessions",[]);
  list.unshift({date:new Date().toLocaleDateString("en-IN",{day:"numeric",month:"short"}),
    readings,pct:Math.round(inTune/readings*100)+"%",notes:notesFound.size});
  store.set("sessions",list.slice(0,8));renderSaved();toast("Session saved in this browser ✓");});
$("resetSession").addEventListener("click",()=>{readings=0;inTune=0;notesFound=new Set();bestLock=0;history=[];
  renderHistory();renderStats();toast("Session reset");});
$("copyBtn").addEventListener("click",async()=>{
  const txt="🎵 TruePitch session — "+readings+" readings, "+(readings?Math.round(inTune/readings*100):0)+
    "% in tune, "+notesFound.size+" notes found ("+[...notesFound].join(", ")+"), best lock "+bestLock.toFixed(1)+
    "s, practice score "+score+". Tune yours: https://siddhesh3586.github.io/truepitch-tuner/";
  try{await navigator.clipboard.writeText(txt);toast("Summary copied ✓");}catch(e){toast(txt);} });
document.addEventListener("keydown",e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  const k=PIANO.find(p=>p[3]===e.key.toUpperCase());
  if(k){const el=document.querySelector('.key[data-midi="'+k[1]+'"]');if(el)strike(el);}
});
renderStrings();renderPiano();renderSaved();renderStats();
challengeMidi=64;{const a=analyseFreq(midiToFreq(64,a4),a4);
  $("challengeNote").textContent=a.label;$("challengeFreq").textContent=midiToFreq(64,a4).toFixed(1)+" Hz";
  $("challengeMsg").textContent="Score "+score+" · Streak "+streak+" · Best streak "+bestStreak;}
drawWave(null);
}
