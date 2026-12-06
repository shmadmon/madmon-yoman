/* מדמון – לשונית דוחות. הכנסות ותפוסה לפי תאריך השהייה (לילות בתוך התקופה). */
(function(){
"use strict";
const A=()=>window.madmonApp;
const $=s=>document.querySelector(s);
const st={period:"month",from:"",to:"",tab:"units"};
const MONTHS=["ינו׳","פבר׳","מרץ","אפר׳","מאי","יוני","יולי","אוג׳","ספט׳","אוק׳","נוב׳","דצמ׳"];
const MONTHS_L=["ינואר","פברואר","מרץ","אפריל","מאי","יוני","יולי","אוגוסט","ספטמבר","אוקטובר","נובמבר","דצמבר"];
const DOWL=["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const PAYL={transfer:"🏦 העברה",cash:"💵 מזומן",credit:"💳 אשראי","":"לא צוין"};
const INVOICE_FROM="2026-11-01"; // החשבוניות מהאפליקציה התחילו בנובמבר 2026

function pad(n){return String(n).padStart(2,"0")}
function toStr(d){return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())}
function parse(s){const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d,12)}
function addDays(s,n){const d=parse(s);d.setDate(d.getDate()+n);return toStr(d)}
function diff(a,b){return Math.round((parse(b)-parse(a))/864e5)}
function today(){return toStr(new Date())}
function shiftYear(s,n){const [y,m,d]=s.split("-").map(Number);const dd=(m===2&&d===29)?28:d;return (y+n)+"-"+pad(m)+"-"+pad(dd)}
function money(n){return "₪"+Math.round(Number(n)||0).toLocaleString("he-IL")}
function pct(n){return isFinite(n)?Math.round(n*100)+"%":"—"}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function dm(s){const d=parse(s);return pad(d.getDate())+"/"+pad(d.getMonth()+1)}
function dmy(s){const d=parse(s);return pad(d.getDate())+"/"+pad(d.getMonth()+1)+"/"+String(d.getFullYear()).slice(2)}

/* ---------- period ---------- */
function range(){
  const t=today(),d=parse(t),y=d.getFullYear(),m=d.getMonth();
  if(st.period==="month")return [toStr(new Date(y,m,1,12)),toStr(new Date(y,m+1,0,12)),"החודש – "+MONTHS_L[m]+" "+y];
  if(st.period==="prev"){const a=new Date(y,m-1,1,12);return [toStr(a),toStr(new Date(a.getFullYear(),a.getMonth()+1,0,12)),MONTHS_L[a.getMonth()]+" "+a.getFullYear()]}
  if(st.period==="year")return [y+"-01-01",y+"-12-31","שנת "+y];
  if(st.period==="lastyear")return [(y-1)+"-01-01",(y-1)+"-12-31","שנת "+(y-1)];
  let f=st.from||toStr(new Date(y,m,1,12)),to=st.to||t;if(to<f)[f,to]=[to,f];
  return [f,to,dmy(f)+" – "+dmy(to)];
}

/* ---------- data ---------- */
function allBookings(){
  const out=[];
  for(const [id,b] of A().bookings()){
    if(!b||b.deleted||b.type==="block"||b.status==="cancelled")continue;
    if(!b.arrival||!b.departure||b.departure<=b.arrival)continue;
    out.push([id,b]);
  }
  return out;
}
// לילות של ההזמנה בתוך [from,to] (כולל), וההכנסה היחסית שלהם
function slice(b,from,to){
  const s=b.arrival>from?b.arrival:from;const e=b.departure<addDays(to,1)?b.departure:addDays(to,1);
  const n=diff(s,e);if(n<=0)return null;const all=diff(b.arrival,b.departure)||1;
  return {nights:n,rev:(Number(b.total)||0)*n/all,start:s,end:e};
}
function rentUnits(){return A().units().filter(u=>u.type!=="אחר")}
function paid(b){return A().paidSum(b)}
function balance(b){return Math.max(0,(Number(b.total)||0)-paid(b))}
function custKey(b){return b.customerId||("n:"+(b.guestName||""))}

function compute(from,to){
  const list=allBookings();const days=diff(from,to)+1;
  const rentIds=new Set(rentUnits().map(u=>u.id));
  let rev=0,nights=0,rentNights=0;const inP=[];
  for(const [id,b] of list){const x=slice(b,from,to);if(!x)continue;rev+=x.rev;nights+=x.nights;if(rentIds.has(b.unitId))rentNights+=x.nights;inP.push([id,b,x])}
  const arrivals=list.filter(([,b])=>b.arrival>=from&&b.arrival<=to);
  const avgN=arrivals.length?arrivals.reduce((a,[,b])=>a+diff(b.arrival,b.departure),0)/arrivals.length:0;
  const t=today();
  const open=inP.filter(([,b])=>b.departure<=t&&balance(b)>0).map(([id,b])=>[id,b,balance(b)]);
  return {list,inP,rev,nights,occ:rentNights/((rentIds.size||1)*days),arrivals,avgN,open,openSum:open.reduce((a,x)=>a+x[2],0),days};
}

/* ---------- render ---------- */
function render(){
  const body=$("#repBody");if(!body||!A())return;
  const [from,to,label]=range();
  const cur=compute(from,to);const prev=compute(shiftYear(from,-1),shiftYear(to,-1));
  const delta=(a,b)=>{if(!b)return "";const p=(a-b)/b;const up=p>=0;return `<span class="rp-d ${up?"up":"dn"}">${up?"▲":"▼"}${Math.abs(Math.round(p*100))}%</span>`};
  body.innerHTML=`
  <div class="seg rp-per">${[["month","החודש"],["prev","חודש קודם"],["year","השנה"],["lastyear","שנה קודמת"],["custom","טווח"]].map(([v,l])=>`<button data-p="${v}" class="${st.period===v?"on":""}">${l}</button>`).join("")}</div>
  ${st.period==="custom"?`<div class="rp-custom"><label>מ-<input type="date" id="rpFrom" value="${esc(from)}"></label><label>עד<input type="date" id="rpTo" value="${esc(to)}"></label></div>`:""}
  <div class="rp-label">${esc(label)}</div>
  <div class="rp-kpis">
    <div class="rp-kpi" data-k="rev"><div class="l">הכנסות</div><div class="v">${money(cur.rev)}</div><div class="s">${delta(cur.rev,prev.rev)} מול שנה שעברה ${prev.rev?"("+money(prev.rev)+")":""}</div></div>
    <div class="rp-kpi" data-k="occ"><div class="l">תפוסה</div><div class="v">${pct(cur.occ)}</div><div class="s">${cur.nights.toLocaleString("he-IL")} לילות · שנה שעברה ${pct(prev.occ)}</div></div>
    <div class="rp-kpi" data-k="bk"><div class="l">הזמנות</div><div class="v">${cur.arrivals.length}</div><div class="s">ממוצע ${cur.avgN?cur.avgN.toFixed(1):"0"} לילות להזמנה</div></div>
    <div class="rp-kpi ${cur.openSum>0?"warn":""}" data-k="open"><div class="l">פתוח לגבייה</div><div class="v">${money(cur.openSum)}</div><div class="s">${cur.open.length} הזמנות שכבר הסתיימו</div></div>
  </div>
  <div class="seg rp-tabs">${[["units","יחידות"],["months","חודשים"],["days","ימים בשבוע"],["pay","גבייה"],["src","מקורות"],["cust","לקוחות"]].map(([v,l])=>`<button data-t="${v}" class="${st.tab===v?"on":""}">${l}</button>`).join("")}</div>
  <div id="rpSec"></div>
  <div class="rp-note">הכנסות ותפוסה מחושבות לפי תאריך השהייה: הזמנה שחוצה חודש מתחלקת לפי הלילות. תפוסה לא כוללת את חדר האוכל.</div>`;
  body.querySelectorAll("[data-p]").forEach(b=>b.onclick=()=>{st.period=b.dataset.p;render()});
  body.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>{st.tab=b.dataset.t;render()});
  const f=$("#rpFrom"),t=$("#rpTo");if(f)f.onchange=()=>{st.from=f.value;render()};if(t)t.onchange=()=>{st.to=t.value;render()};
  body.querySelector('[data-k="open"]').onclick=()=>{st.tab="pay";render();$("#rpSec").scrollIntoView({behavior:"smooth"})};
  body.querySelector('[data-k="bk"]').onclick=()=>drill("הזמנות שמגיעות ב"+label,cur.arrivals.map(([id,b])=>[id,b]));
  const S={units,months,days,pay,src,cust}[st.tab];S($("#rpSec"),cur,from,to,label);
}

/* ---------- breakdowns ---------- */
function bars(rows,fmt){ // rows: [label, value, extra, key]
  const max=Math.max(1,...rows.map(r=>r[1]));
  return `<div class="rp-bars">${rows.map((r,i)=>`<div class="rp-bar" data-i="${i}"><div class="n">${esc(r[0])}</div><div class="tr"><div class="fl" style="width:${Math.max(2,r[1]/max*100)}%"></div></div><div class="v">${fmt(r[1])}</div>${r[2]?`<div class="rx">${r[2]}</div>`:""}</div>`).join("")}</div>`;
}
function table(head,rows){return `<div class="rp-tw"><table class="rp-t"><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r,i)=>`<tr data-i="${i}">${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`}
function head(title,exp){return `<div class="rp-h"><h3>${esc(title)}</h3>${exp?`<button class="btn sm" id="rpExp">⬇ ייצוא לאקסל</button>`:""}</div>`}
function bindExport(name,headRow,rows){const b=$("#rpExp");if(b)b.onclick=()=>csv(name,[headRow,...rows])}
function bindRows(el,fn){el.querySelectorAll("[data-i]").forEach(r=>r.onclick=()=>fn(+r.dataset.i))}

function units(el,cur,from,to,label){
  const U=A().units();const m=new Map(U.map(u=>[u.id,{u,nights:0,rev:0,items:[]}]));
  for(const [id,b,x] of cur.inP){if(!m.has(b.unitId))m.set(b.unitId,{u:{id:b.unitId,name:A().unitName(b.unitId)},nights:0,rev:0,items:[]});const o=m.get(b.unitId);o.nights+=x.nights;o.rev+=x.rev;o.items.push([id,b])}
  const rows=[...m.values()];
  el.innerHTML=head("לפי יחידה – "+label,true)+bars(rows.map(o=>[o.u.name,o.rev,`${o.nights} לילות · ${pct(o.nights/cur.days)}`]),money)+
    table(["יחידה","לילות","תפוסה","הכנסה","ממוצע ללילה"],rows.map(o=>[esc(o.u.name),o.nights,pct(o.nights/cur.days),money(o.rev),o.nights?money(o.rev/o.nights):"—"]));
  bindRows(el,i=>drill(rows[i].u.name+" – "+label,rows[i].items));
  bindExport("דוח יחידות "+label,["יחידה","לילות","תפוסה","הכנסה","ממוצע ללילה"],rows.map(o=>[o.u.name,o.nights,Math.round(o.nights/cur.days*100)+"%",Math.round(o.rev),o.nights?Math.round(o.rev/o.nights):""]));
}
function months(el,cur,from,to){
  const y=parse(to).getFullYear();
  const calc=yy=>MONTHS.map((_,i)=>{const f=toStr(new Date(yy,i,1,12)),t=toStr(new Date(yy,i+1,0,12));let rev=0,n=0;const items=[];for(const [id,b] of cur.list){const x=slice(b,f,t);if(x){rev+=x.rev;n+=x.nights;items.push([id,b])}}return {rev,n,items,f,t}});
  const a=calc(y),p=calc(y-1);const max=Math.max(1,...a.map(o=>o.rev),...p.map(o=>o.rev));
  el.innerHTML=head("לפי חודש – "+y+" מול "+(y-1),true)+
  `<div class="rp-cols">${a.map((o,i)=>`<div class="rp-col" data-i="${i}"><div class="bx"><div class="b2" style="height:${p[i].rev/max*100}%" title="${y-1}: ${money(p[i].rev)}"></div><div class="b1" style="height:${o.rev/max*100}%" title="${y}: ${money(o.rev)}"></div></div><div class="m">${MONTHS[i]}</div></div>`).join("")}</div>
  <div class="rp-leg"><span><i class="c1"></i>${y}</span><span><i class="c2"></i>${y-1}</span></div>`+
  table(["חודש",String(y),String(y-1),"שינוי","לילות "+y],a.map((o,i)=>[MONTHS_L[i],money(o.rev),money(p[i].rev),p[i].rev?((o.rev>=p[i].rev?"▲":"▼")+Math.abs(Math.round((o.rev-p[i].rev)/p[i].rev*100))+"%"):"—",o.n]));
  bindRows(el,i=>drill(MONTHS_L[i]+" "+y,a[i].items));
  bindExport("דוח חודשים "+y,["חודש","הכנסה "+y,"הכנסה "+(y-1),"לילות "+y,"לילות "+(y-1)],a.map((o,i)=>[MONTHS_L[i],Math.round(o.rev),Math.round(p[i].rev),o.n,p[i].n]));
}
function days(el,cur,from,to,label){
  const D=DOWL.map(()=>({n:0,rev:0}));
  for(const [,b,x] of cur.inP){const per=(Number(b.total)||0)/(diff(b.arrival,b.departure)||1);for(let d=x.start;d<x.end;d=addDays(d,1)){const w=parse(d).getDay();D[w].n++;D[w].rev+=per}}
  const tot=D.reduce((a,o)=>a+o.rev,0)||1;const wk=D[4].rev+D[5].rev+D[6].rev;const wkN=D[4].n+D[5].n+D[6].n,allN=D.reduce((a,o)=>a+o.n,0)||1;
  const order=[0,1,2,3,4,5,6];
  el.innerHTML=head("לפי לילה בשבוע – "+label,true)+
  `<div class="rp-split"><div class="a" style="width:${wk/tot*100}%">סופ״ש ${pct(wk/tot)}</div><div class="b">אמצע שבוע ${pct(1-wk/tot)}</div></div>
   <div class="rp-sub">סופ״ש = לילות חמישי, שישי ושבת: ${wkN} לילות (${pct(wkN/allN)}) · ${money(wk)}</div>`+
  bars(order.map(i=>["ליל "+DOWL[i],D[i].rev,`${D[i].n} לילות`]),money);
  bindExport("דוח ימים "+label,["לילה","לילות","הכנסה"],order.map(i=>["ליל "+DOWL[i],D[i].n,Math.round(D[i].rev)]));
}
function pay(el,cur,from,to,label){
  const open=cur.open.slice().sort((a,b)=>b[2]-a[2]);
  const meth={};for(const [,b,x] of cur.inP){for(const p of A().paysOf(b)){const k=PAYL[p.method]?p.method:"";meth[k]=(meth[k]||0)+(Number(p.amount)||0)*(x.nights/(diff(b.arrival,b.departure)||1))}}
  const mrows=Object.entries(meth).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
  const noInv=cur.inP.filter(([,b])=>b.arrival>=INVOICE_FROM&&balance(b)===0&&(Number(b.total)||0)>0&&!(b.invoice&&b.invoice.draft===false)&&!b.receiptSent).map(([id,b])=>[id,b]);
  el.innerHTML=head("גבייה – "+label,true)+
  `<div class="rp-box"><h4>פתוח לגבייה (${open.length}) · ${money(cur.openSum)}</h4>${open.length?open.slice(0,40).map(([id,b,bal])=>row(id,b,`יתרה <b>${money(bal)}</b> מתוך ${money(b.total)}`)).join("")+(open.length>40?`<div class="rp-sub">ועוד ${open.length-40} – בייצוא לאקסל</div>`:""):`<div class="rp-sub">אין יתרות פתוחות 🎉</div>`}</div>
   <div class="rp-box"><h4>לפי אופן תשלום</h4>${mrows.length?bars(mrows.map(([k,v])=>[PAYL[k],v]),money):`<div class="rp-sub">אין תשלומים רשומים בתקופה</div>`}<div class="rp-sub">הזמנות ישנות מ-Check-in נרשמו בלי אופן תשלום ומופיעות כ"לא צוין".</div></div>
   <div class="rp-box"><h4>שולם במלואו ועוד אין חשבונית (${noInv.length})</h4>${noInv.length?noInv.slice(0,40).map(([id,b])=>row(id,b,money(b.total))).join(""):`<div class="rp-sub">הכול מסודר ✓</div>`}<div class="rp-sub">רק הזמנות מנובמבר 2026 ואילך, מאז שהחשבוניות יוצאות מהאפליקציה.</div></div>`;
  bindOpen(el);
  bindExport("גבייה "+label,["שם","טלפון","יחידה","הגעה","עזיבה","מחיר","שולם","יתרה"],open.map(([,b,bal])=>[b.guestName,b.phone,A().unitName(b.unitId),dmy(b.arrival),dmy(b.departure),Math.round(b.total||0),Math.round(paid(b)),Math.round(bal)]));
}
function src(el,cur,from,to,label){
  const m=new Map();for(const [id,b] of cur.arrivals){const k=(b.source||"").replace(/^[\s\/]+|[\s\/]+$/g,"")||"לא צוין";const o=m.get(k)||{n:0,rev:0,items:[]};o.n++;o.rev+=Number(b.total)||0;o.items.push([id,b]);m.set(k,o)}
  const rows=[...m.entries()].sort((a,b)=>b[1].rev-a[1].rev);const tot=cur.arrivals.length||1;
  el.innerHTML=head("מקורות הזמנה – "+label,true)+(rows.length?bars(rows.map(([k,o])=>[k,o.rev,`${o.n} הזמנות · ${pct(o.n/tot)}`]),money)+
    table(["מקור","הזמנות","אחוז","הכנסה","ממוצע להזמנה"],rows.map(([k,o])=>[esc(k),o.n,pct(o.n/tot),money(o.rev),money(o.rev/o.n)])):`<div class="rp-sub">אין הזמנות בתקופה</div>`)+
    `<div class="rp-sub">לפי הזמנות שמגיעות בתקופה. הזמנות מ-Check-in נרשמו לפי שדה "מקור הגעה" שלהן.</div>`;
  el.querySelectorAll(".rp-bar,[data-i]").forEach(r=>r.onclick=()=>{const i=+r.dataset.i;if(rows[i])drill(rows[i][0]+" – "+label,rows[i][1].items)});
  bindExport("מקורות "+label,["מקור","הזמנות","הכנסה"],rows.map(([k,o])=>[k,o.n,Math.round(o.rev)]));
}
function cust(el,cur,from,to,label){
  const first=new Map(),last=new Map(),life=new Map();
  for(const [,b] of cur.list){const k=custKey(b);if(!first.has(k)||b.arrival<first.get(k))first.set(k,b.arrival);if(!last.has(k)||b.arrival>last.get(k).arrival)last.set(k,b);life.set(k,(life.get(k)||0)+(Number(b.total)||0))}
  const inK=new Map();for(const [id,b,x] of cur.inP){const k=custKey(b);const o=inK.get(k)||{rev:0,n:0,b,items:[]};o.rev+=x.rev;o.n++;o.items.push([id,b]);inK.set(k,o)}
  const ret=[...inK.keys()].filter(k=>first.get(k)<from).length;
  const top=[...inK.entries()].sort((a,b)=>b[1].rev-a[1].rev).slice(0,10);
  const t=today(),yAgo=shiftYear(t,-1),cut=shiftYear(t,-4);
  const lapsed=[...last.entries()].filter(([k,b])=>b.arrival<yAgo&&b.arrival>=cut&&!k.startsWith("n:")).sort((a,b)=>(life.get(b[0])||0)-(life.get(a[0])||0)).slice(0,30);
  const names=new Map(A().allCustomers().map(c=>[c.key,c]));
  const nm=(k,b)=>esc((names.get(k)||{}).name||b.guestName||"");
  el.innerHTML=head("לקוחות – "+label,true)+
  `<div class="rp-kpis two"><div class="rp-kpi"><div class="l">לקוחות בתקופה</div><div class="v">${inK.size}</div></div><div class="rp-kpi"><div class="l">לקוחות חוזרים</div><div class="v">${pct(ret/(inK.size||1))}</div><div class="s">${ret} שכבר היו אצלכם בעבר</div></div></div>
   <div class="rp-box"><h4>10 הלקוחות המובילים</h4>${top.map(([k,o],i)=>`<div class="card lrow" data-c="${esc(k)}"><div class="grow"><div class="t">${i+1}. ${nm(k,o.b)}</div><div class="s">${o.n} הזמנות בתקופה · סה״כ אצלכם ${money(life.get(k))}</div></div><b>${money(o.rev)}</b></div>`).join("")||`<div class="rp-sub">אין לקוחות בתקופה</div>`}</div>
   <div class="rp-box"><h4>לא חזרו יותר משנה (${lapsed.length})</h4><div class="rp-sub">הלקוחות הכי שווים שהגיעו בשנים האחרונות ולא חזרו מאז. אפשר לשלוח להם הודעה בוואטסאפ.</div>${lapsed.map(([k,b])=>`<div class="card lrow"><div class="grow" data-c="${esc(k)}"><div class="t">${nm(k,b)}</div><div class="s">ביקור אחרון ${dmy(b.arrival)} · סה״כ ${money(life.get(k))}</div></div>${b.phone?`<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${waNum(b.phone)}?text=${encodeURIComponent("שלום "+(b.guestName||"")+", מתגעגעים אליכם במדמון במירון! נשמח לארח אתכם שוב 🙂")}">וואטסאפ</a>`:""}</div>`).join("")}</div>`;
  el.querySelectorAll("[data-c]").forEach(r=>r.onclick=()=>A().openCustomer(r.dataset.c));
  bindExport("לקוחות "+label,["שם","טלפון","הכנסה בתקופה","הזמנות בתקופה","סה״כ אצלכם","ביקור ראשון"],[...inK.entries()].sort((a,b)=>b[1].rev-a[1].rev).map(([k,o])=>[(names.get(k)||{}).name||o.b.guestName,o.b.phone||"",Math.round(o.rev),o.n,Math.round(life.get(k)||0),dmy(first.get(k))]));
}
function waNum(p){let d=String(p||"").split(/[\/,;]/)[0].replace(/\D/g,"");if(d.startsWith("0"))d="972"+d.slice(1);return d}

/* ---------- drill-down ---------- */
function row(id,b,right){return `<div class="card lrow" data-b="${esc(id)}"><div class="grow"><div class="t">${esc(b.guestName||"—")}</div><div class="s">${esc(A().unitName(b.unitId))} · ${dm(b.arrival)}–${dm(b.departure)} · ${diff(b.arrival,b.departure)} לילות</div></div><div style="text-align:left;font-size:14px">${right}</div></div>`}
function bindOpen(el){el.querySelectorAll("[data-b]").forEach(r=>r.onclick=()=>A().openDetails(r.dataset.b))}
function drill(title,items){
  items=items.slice().sort((a,b)=>a[1].arrival.localeCompare(b[1].arrival));
  const sum=items.reduce((a,[,b])=>a+(Number(b.total)||0),0);
  A().openSheet(title,`<div class="rp-sub" style="margin-bottom:8px">${items.length} הזמנות · ${money(sum)}</div>${items.map(([id,b])=>row(id,b,money(b.total))).join("")||'<div class="rp-sub">אין הזמנות</div>'}`,
    `<button class="btn" id="rpDrillExp">⬇ ייצוא לאקסל</button>`);
  bindOpen($("#shBody"));
  $("#rpDrillExp").onclick=()=>csv(title,[["שם","טלפון","יחידה","הגעה","עזיבה","לילות","מחיר","שולם","מקור"],...items.map(([,b])=>[b.guestName,b.phone||"",A().unitName(b.unitId),dmy(b.arrival),dmy(b.departure),diff(b.arrival,b.departure),Math.round(b.total||0),Math.round(paid(b)),b.source||""])]);
}

/* ---------- Excel (CSV) ---------- */
function csv(name,rows){
  const q=v=>{v=v==null?"":String(v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
  const blob=new Blob(["﻿"+rows.map(r=>r.map(q).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name.replace(/[\\/:*?"<>|]/g,"-")+".csv";document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
}

window.renderReports=render;
})();
