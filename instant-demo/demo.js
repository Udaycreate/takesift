"use strict";
const E=TakeSift,C=CueFold,$=id=>document.getElementById(id);
const script=["The library opens at nine.","You can borrow 12 books at a time.","Bring a friend this Saturday."].join("\n");
const readings=[
 [0,3.2,"The library opens at night."],
 [5,8.2,"The library opens at nine."],
 [10,13.6,"You can borrow 20 books at a time."],
 [15,18.2,"You can borrow 12 books at a time."],
 [20,23.2,"Bring a friend this Saturday."],
 [25,28.8,"Bring a friend this Saturday."]
];
function stamp(t){let m=Math.round(t*1000);return "00:"+String(Math.floor(m/60000)).padStart(2,"0")+":"+String(Math.floor(m/1000)%60).padStart(2,"0")+","+String(m%1000).padStart(3,"0")}
const captions=readings.map(([a,b,t],i)=>[i+1,stamp(a)+" --> "+stamp(b),t].join("\n")).join("\n\n");
const rows=E.rank(script,E.parse(captions));
let picks=[],cutText="",notes=[],ready=[],valid=false;
function el(tag,text){const n=document.createElement(tag);n.textContent=text;return n}
function cuts(){return E.plan(rows,picks)}
function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=el("a","");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function show(){
 const c=$("choices");c.replaceChildren();
 rows.forEach((r,i)=>{
  const box=el("div","");box.className="line";box.append(el("h3",(i+1)+". "+r.line));
  r.takes.forEach((t,j)=>{
   const label=el("label","");label.className="option";
   const radio=document.createElement("input");radio.type="radio";radio.name="line"+i;radio.checked=picks[i]===j;
   const text=el("span",t.text);text.append(el("small",t.start.toFixed(3)+"–"+t.end.toFixed(3)+" s · "+Math.round(t.score*100)+"% match"+(t.flags.length?" · "+t.flags.join(", "):"")));
   radio.onchange=()=>{picks[i]=j;update();};label.append(radio,text);box.append(label);
  });c.append(box);
 });
 update();
}
function update(){
 try{
  const selected=cuts();cutText=JSON.stringify(selected,null,2);notes=C.parse(cutText);
  valid=true;$("status").textContent="Cut ready · "+(notes.at(-1).end/1000).toFixed(3)+" s total. Subtitles use the selected spoken text.";
 }catch(e){valid=false;$("status").textContent=e.message}
 $("json").disabled=$("transfer").disabled=!valid;
 preview();
}
function preview(){
 const p=$("preview");p.replaceChildren();ready=[];
 if(!valid){$("srt").disabled=true;return}
 try{
  const delta=Number($("change").value);
  const result=delta===0?{ready:notes,review:[]}:C.retime(notes,C.ms($("at").value),delta*1000);
  ready=result.ready;
  for(const n of ready){const b=el("div","");b.className="cue";b.append(el("small",C.clock(n.start)+" – "+C.clock(n.end)),el("div",n.text));p.append(b)}
  if(result.review.length)p.append(el("p",result.review.length+" cue(s) need review and are excluded from download."));
  $("srt").disabled=!ready.length;
 }catch(e){p.append(el("p",e.message));$("srt").disabled=true}
}
function route(){
 const cue=location.hash==="#cuefold";
 $("takesift").hidden=cue;$("cuefold").hidden=!cue;
 $("tab-t").setAttribute("aria-current",cue?"false":"page");$("tab-c").setAttribute("aria-current",cue?"page":"false");
}
function reset(){
 picks=rows.map(r=>0);$("change").value="0";$("at").value="0:03.200";show();
}
$("source").textContent=script+"\n\n"+captions;
$("reset").onclick=reset;
$("json").onclick=()=>download("takes.json",cutText,"application/json");
$("transfer").onclick=()=>{location.hash="cuefold";route()};
$("change").onchange=preview;$("at").oninput=preview;
$("srt").onclick=()=>download("rough-cut.srt",C.render(ready,"srt"),"application/x-subrip");
addEventListener("hashchange",route);reset();route();
