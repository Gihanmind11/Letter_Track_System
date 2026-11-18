var KEY="letters_v3",D=864e5,data=[],cur=null,view="Dash",LATE=3,scope="all",audit=[],outbox=[],EM={},PROF={},PW={};
var STAGES=["Created","In Review","Approved","Closed"],TYPES=["Incoming","Outgoing","Internal"],TC={Incoming:"IN",Outgoing:"OUT",Internal:"INT"};
var ACC={},SYS=[],ESC=2,TZ="Asia/Colombo",LANG="en",SID=null,TF=null;
// Client-side table and analytics state. Declared here because render() runs at
// load time, before the enhancement block further down the file is evaluated.
var LS={k:"start",d:-1,p:1,n:25},MS={q:"",k:"u",d:1,p:1,n:25},SF={r:0,s:""},FLASH={},TSYNC=0,TSTATE="idle",PWGATE=null,KPV={};
// Letter column accessors. Defined here, not in the enhancement block, because
// render() runs while the document is still being parsed.
var LKEY={refNo:function(l){return String(l.refNo||l.ref||"").toLowerCase()},subject:function(l){return String(l.subject||"").toLowerCase()},
  type:function(l){return String(l.type||"")},section:function(l){return String(l.section||"")},status:function(l){return String(l.status||"")},
  due:function(l){return dueOf(l)},start:function(l){return l.start},admin:function(l){return String(l.admin||"").toLowerCase()}};
var B3={r:null,s:null,c:null,raf:0,on:false,mx:0,my:0,items:[],pts:null,last:0};
var PL=[["users","User management"],["letters","Letter management"],["analytics","Analytics access"],["alerts","Escalation and alert management"],["reports","Reports and export"],["settings","System settings"],["backup","Backup and restore"],["sign","Sign and approve letters"],["delete","Delete letters"]];
var DP=[["chart","Activity chart"],["donut","Section chart"],["esc","Escalations panel"],["att","Waiting the longest"],["feed","Recent activity"],["load","Admin workload"],["banner","Photo banner"]];
var NP=[["assign","Letter assigned or reassigned"],["approval","Approval requests and decisions"],["overdue","Overdue letters"],["security","Security alerts"]];
var T9={en:{Dash:"Dashboard",List:"All letters",Stats:"Analytics",Notes:"Notifications",Audit:"Audit log",Prof:"My profile",Team:"Admin team",Mem:"Members",New:"New letter",Out:"Sign out"},si:{Dash:"උපකරණ පුවරුව",List:"සියලු ලිපි",Stats:"විශ්ලේෂණ",Notes:"දැනුම්දීම්",Audit:"විගණන සටහන",Prof:"මගේ පැතිකඩ",Team:"පරිපාලක කණ්ඩායම",Mem:"සාමාජිකයින්",New:"නව ලිපිය",Out:"පිටවන්න"}};
var ROUTE={"ගිණුම්":"Admin 4","විභාග":"Admin 3","ආයතන":"Admin 2"},KW={"ගිණුම්":/fee|refund|salary|payment|fund|bill/i,"විභාග":/exam|result|hall|marks|timetable/i,"ආයතන":/board|mou|visit|meeting|partner/i};
var ADMINS=["Admin 1","Admin 2","Admin 3","Admin 4","Admin 5","Admin 6","Admin 7","Admin 8","Admin 9"],NORECV={"Admin 1":1},SECS=["ගිණුම්","විභාග","ආයතන"],PRE={"ගිණුම්":"ACC","විභාග":"EXM","ආයතන":"INS"};
function $(i){return document.getElementById(i)}
function esc(s){var d=document.createElement("div");d.textContent=s;return d.innerHTML}
function fmt(ms){if(!ms)return"—";var d=new Date(new Date(ms).toLocaleString("en-US",{timeZone:TZ})),h=d.getHours(),ap=h>=12?"pm":"am";h=h%12||12;return d.getFullYear()+"/"+String(d.getMonth()+1).padStart(2,"0")+"/"+String(d.getDate()).padStart(2,"0")+", "+String(h).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0")+" "+ap}
function loc(ms){return new Date(ms-new Date(ms).getTimezoneOffset()*6e4).toISOString().slice(0,16)}
function dur(a,b){var m=Math.max(0,Math.round((b-a)/6e4)),d=Math.floor(m/1440),h=Math.floor(m%1440/60);return(d?d+"d ":"")+h+"h "+m%60+"m"}
function ago(ms){var m=Math.round((Date.now()-ms)/6e4);return m<60?Math.max(m,1)+" min ago":m<1440?Math.round(m/60)+" h ago":Math.round(m/1440)+" d ago"}
function tag(t){return '<span class="tag '+t.replace(" ","")+'">'+t+'</span>'}
var USER=null;function me(){return USER?USER.name:ADMINS[0]}
function jcopy(x){return JSON.parse(JSON.stringify(x))}
// Shared-backend sync layer. API is confirmed only after the server answers a
// ping; the standalone file (file://) and a static-only dev server stay in
// local mode with unchanged behaviour.
var API=false,NET=location.protocol=="http:"||location.protocol=="https:";var MAILEN=false;
var TOK=null;try{TOK=sessionStorage.getItem("lt_tok")||null}catch(e){}
var Q={lt:{},dl:[],au:[],sy:[],ob:0,dc:{}},PT=null;
function qSave(){if(!API)return;try{localStorage.setItem("lt_sync",JSON.stringify(Q))}catch(e){}}
function qLoad(){try{var q=JSON.parse(localStorage.getItem("lt_sync")||"null");if(q&&typeof q=="object"){Q.lt=q.lt||{};Q.dl=q.dl||[];Q.au=q.au||[];Q.sy=q.sy||[];Q.ob=q.ob||0;Q.dc=q.dc||{}}}catch(e){}}
function qDirty(){return Q.dl.length||Q.au.length||Q.sy.length||Q.ob||Object.keys(Q.lt).length||Object.keys(Q.dc).length}
function pushSoon(){if(!API)return;clearTimeout(PT);PT=setTimeout(doPush,1200)}
function qDel(id){Q.dl.push(String(id));qSave();pushSoon()}
function api(url,opts){opts=opts||{};opts.headers=opts.headers||{};if(TOK)opts.headers["x-app-token"]=TOK;var p=fetch(url,opts);p.then(function(r){if(r.status==401){TOK=null;try{sessionStorage.removeItem("lt_tok")}catch(e){}}});return p}
function setUsers(list){if(!Array.isArray(list)||!list.length)return;var ch=JSON.stringify(list.map(function(x){return[x.u,x.name]}))!=JSON.stringify(USERS.map(function(x){return[x.u,x.name]}));USERS.length=0;list.forEach(function(x){USERS.push({u:x.u,name:x.name,h:""})});ADMINS.length=0;list.forEach(function(x){ADMINS.push(x.name)});if(ch)fillAdmins()}
function applySnap(j){if(!j||!j.ok)return;
  setUsers(j.users);
  data=j.letters||[];data.forEach(migrate);
  for(var id in Q.lt){var i=-1;for(var k=0;k<data.length;k++)if(String(data[k].id)==id){i=k;break}var cp=jcopy(Q.lt[id]);if(i>-1)data[i]=cp;else data.push(cp)}
  Q.dl.forEach(function(id){for(var k=0;k<data.length;k++)if(String(data[k].id)==String(id)){data.splice(k,1);break}});
  try{localStorage.setItem(KEY,JSON.stringify(data))}catch(e){}
  audit=j.audit||[];outbox=j.outbox||[];SYS=j.sys||[];
  ACC=j.acc||{};EM=j.em||{};PROF=j.prof||{};INSTS=j.insts||[];MEMB=j.mem||[];
  var ST=j.set||{};if(ST.late)LATE=ST.late;if(ST.esc)ESC=ST.esc;
  buildEmGrid();try{fillInst($("nInst").value)}catch(e){}
  if(USER){applyPrefs();applyPerms();render();try{if(!$("vProf").hidden)drawAcct()}catch(e){}}}
function fetchSnap(){return api("/functions/v1/app?action=snapshot").then(function(r){if(r.status==401){if(USER)forceOut("Your session expired. Please sign in again.");return null}if(!r.ok)return null;return r.json()}).catch(function(){return null})}
function doPush(){if(!API||!TOK)return;clearTimeout(PT);PT=null;
  var letters=[],ids=Q.dl.slice(),au=Q.au.slice(),sy=Q.sy.slice(),docs={},docsSent={},ob=null;
  for(var id in Q.lt)letters.push(Q.lt[id]);
  for(var k in Q.dc){docs[k]=({acc:ACC,em:EM,prof:PROF,insts:INSTS,mem:MEMB,set:{late:LATE,esc:ESC}})[k];docsSent[k]=1;delete Q.dc[k]}
  if(Q.ob)ob=outbox.slice();
  if(!letters.length&&!ids.length&&!au.length&&!sy.length&&!ob&&!Object.keys(docs).length)return;
  var body={action:"push",letters:letters};if(ids.length)body.delIds=ids;if(au.length)body.audit=au;if(sy.length)body.sys=sy;if(ob)body.outbox=ob;if(Object.keys(docs).length)body.docs=docs;
  api("/functions/v1/app?action=push",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
    .then(function(r){return r.json().then(function(j){if(!r.ok||!j.ok)throw new Error(j&&j.error||"push_failed")})})
    .then(function(){letters.forEach(function(l){delete Q.lt[String(l.id)]});Q.dl.splice(0,ids.length);Q.au.splice(0,au.length);Q.sy.splice(0,sy.length);if(ob)Q.ob=0;qSave();if(qDirty())pushSoon()})
    .catch(function(){for(var k in docsSent)Q.dc[k]=1;qSave();PT=setTimeout(doPush,5000)})}
function poll(){if(!API||!TOK||!USER||PT||qDirty())return;if(document.querySelector("dialog[open]"))return;fetchSnap().then(function(j){if(j&&j.ok)applySnap(j)})}
var POLLT=null;
function startPoll(){if(POLLT)return;POLLT=setInterval(poll,20000);document.addEventListener("visibilitychange",function(){if(!document.hidden)poll()})}
function stopPoll(){if(POLLT){clearInterval(POLLT);POLLT=null}}
function forceOut(msg){if(!USER)return;stopPoll();try{$("out").click()}catch(e){}if(msg)err(msg)}
function localAutoLogin(){try{var su=sessionStorage.getItem("lt_user"),sv=USERS.filter(function(x){return x.u==su})[0];if(sv&&acc(sv.u).status=="Active")enter(sv)}catch(e){}}
function apiBoot(){
  fetch("/functions/v1/app?action=ping").then(function(r){if(!r.ok)throw 0;API=true;return r.json()}).then(function(p){MAILEN=!!(p&&p.email);setMailHint();if(!TOK)return null;return fetchSnap()}).then(function(j){
    if(!API)return;fillAdmins();
    if(!j)return;applySnap(j);
    var su=null;try{su=sessionStorage.getItem("lt_user")}catch(e){}
    var u=USERS.filter(function(x){return x.u==su})[0];
    if(u&&acc(u.u).status=="Active"){if(!USER){if(acc(u.u).pw_tmp)openGate(u,null);else enter(u)};startPoll()}
    else{TOK=null;try{sessionStorage.removeItem("lt_tok")}catch(e){}}
  }).catch(function(){API=false;localAutoLogin()})}
function save(l){try{localStorage.setItem(KEY,JSON.stringify(data))}catch(e){}
  if(!API)return;if(Array.isArray(l))l.forEach(function(x){Q.lt[String(x.id)]=jcopy(x)});
  else if(l&&l.id)Q.lt[String(l.id)]=jcopy(l);else if(l===true)for(var i=0;i<data.length;i++)Q.lt[String(data[i].id)]=jcopy(data[i]);
  qSave();pushSoon()}
function load(){try{if(localStorage.getItem("letters_v2"))["letters_v2","lt_audit","lt_outbox"].forEach(function(k){localStorage.removeItem(k)})}catch(e){}try{var r=localStorage.getItem(KEY);if(r)data=JSON.parse(r)}catch(e){}try{audit=JSON.parse(localStorage.getItem("lt_audit")||"[]");outbox=JSON.parse(localStorage.getItem("lt_outbox")||"[]");EM=JSON.parse(localStorage.getItem("lt_em")||"{}");PROF=JSON.parse(localStorage.getItem("lt_prof")||"{}");PW=JSON.parse(localStorage.getItem("lt_pw")||"{}");ACC=JSON.parse(localStorage.getItem("lt_acc")||"{}");SYS=JSON.parse(localStorage.getItem("lt_sys")||"[]");var ST=JSON.parse(localStorage.getItem("lt_set")||"{}");if(ST.late)LATE=ST.late;if(ST.esc)ESC=ST.esc}catch(e){}data.forEach(migrate)}

function migrate(l){var M={"Started":"Created","In Progress":"In Review","Completed":"Closed"};l.status=M[l.status]||l.status;var SEC={"Account":"ගිණුම්","Exam":"විභාග","Institution":"ආයතන"};l.section=SEC[l.section]||l.section;l.type=l.type||"Incoming";l.due=l.due||l.start+5*D;l.files=l.files||[];l.link=l.link||null;l.returned=l.returned||null;l.approver=l.approver||null;l.appr=l.appr||((l.status=="Approved"||l.status=="Closed")?"Approved":null);l.apprNote=l.apprNote||"";l.nOver=l.nOver||0;l.sigs=l.sigs||[];l.via=l.via||[];l.apprDate=l.apprDate||null;l.comDate=l.comDate||null;l.noFinal=l.noFinal||"";l.mailSig=l.mailSig||null;l.smsSent=l.smsSent||null;backfill(l)}
function dueOf(l){return l.due||l.start+LATE*D}
function fd(ms){var d=new Date(new Date(ms).toLocaleString("en-US",{timeZone:TZ}));return d.getFullYear()+"/"+String(d.getMonth()+1).padStart(2,"0")+"/"+String(d.getDate()).padStart(2,"0")}
function kindOf(t){return/^Stage changed/.test(t)?"stage":/^(Approval requested|Approved|Rejected)/.test(t)?"approval":/^Signed/.test(t)?"sign":/^Step added/.test(t)?"step":/^(Reassigned|Letter created)/.test(t)?"assign":/(Scanned|Document attached|Removed scanned)/.test(t)?"scan":/emailed/.test(t)?"email":/(Marked returned|Returned flag)/.test(t)?"return":/PDF downloaded/.test(t)?"export":"other"}
function aud(l,t){var aid=Date.now()+"-"+me().replace(/\s+/g,"").toLowerCase()+"-"+Math.random().toString(36).slice(2,7),e={aid:aid,at:Date.now(),by:me(),id:l.id,ref:l.ref,t:t};audit.push(e);if(audit.length>400)audit.shift();try{localStorage.setItem("lt_audit",JSON.stringify(audit))}catch(e){}
  if(API){Q.au.push(e);qSave();pushSoon()}
  if(t!="Viewed"){(l.ev=l.ev||[]).push({at:Date.now(),by:me(),t:t,k:kindOf(t)})}}
function backfill(l){
  if(!l.ev){l.ev=[];audit.filter(function(a){return a.id==l.id&&a.t!="Viewed"}).forEach(function(a){l.ev.push({at:a.at,by:a.by,t:a.t,k:kindOf(a.t)})});
    if(!l.ev.length)l.steps.forEach(function(x){l.ev.push({at:x.at,by:x.by,t:"Step added: "+x.t,k:"step"})});
    if(!l.ev.some(function(e){return/^Letter created/.test(e.t)}))l.ev.push({at:l.start,by:l.admin,t:"Letter created and routed to "+l.admin,k:"assign"});
    if(l.end&&!l.ev.some(function(e){return/to Closed/.test(e.t)}))l.ev.push({at:l.end,by:l.admin,t:"Stage changed to Closed",k:"stage"});
    l.ev.sort(function(a,b){return a.at-b.at})}
  if(!l.apprs){l.apprs=[];if(l.appr)l.apprs.push({at:null,by:l.admin,to:l.approver||"",d:"Requested",note:""});if(l.appr=="Approved"||l.appr=="Rejected")l.apprs.push({at:null,by:l.approver||"",to:l.approver||"",d:l.appr,note:l.apprNote||""})}}
function stagesOf(l){var f=(l.ev.filter(function(e){return/^Letter created/.test(e.t)})[0]||{}).by||l.admin,o=[{s:"Created",at:l.start,by:f}];
  l.ev.filter(function(e){return e.k=="stage"}).forEach(function(e){var m=e.t.match(/to (Created|In Review|Approved|Closed)/);if(m&&m[1]!=o[o.length-1].s)o.push({s:m[1],at:e.at,by:e.by})});return o}
function isOpen(l){return l.status!="Closed"}
function saveOb(){try{localStorage.setItem("lt_outbox",JSON.stringify(outbox))}catch(e){}if(API){Q.ob=1;qSave();pushSoon()}}
function notify(to,sub,body,lid){if(!to)return;
  if(typeof USERS!="undefined"){var nu=USERS.filter(function(x){return x.name==to})[0];if(nu){var nk=/^(New letter|Letter reassigned)/.test(sub)?"assign":/^(Approval|Approved|Rejected)/.test(sub)?"approval":/^Overdue/.test(sub)?"overdue":/^Security/.test(sub)?"security":"";if(nk&&acc(nu.u).prefs.n[nk]===false)return}}outbox.push({id:Date.now()+"-"+outbox.length,at:Date.now(),to:to,sub:sub,body:body,read:to==me(),sent:false,lid:lid});if(outbox.length>200)outbox.shift();saveOb()}
function sweep(){var n=Date.now(),chd=[];data.forEach(function(l){if(isOpen(l)&&n>dueOf(l)&&!l.nOver){l.nOver=1;chd.push(l);notify(l.admin,"Overdue: "+l.ref,l.subject+" passed its due date ("+fd(dueOf(l))+").",l.id)}});if(chd.length)save(chd)}
function hay(l,q){var t=[l.ref,l.serial,l.refNo,l.institution,l.subject,l.type,l.section,l.status,l.admin,l.approver,l.apprNote,l.returned&&l.returned.reason].concat(l.steps.map(function(x){return x.t+" "+x.by}),l.files.map(function(f){return f.name}),l.emails.map(function(e){return e.to})).join(" ").toLowerCase();return q.split(/\s+/).every(function(w){return t.indexOf(w)>-1})}
var C39={"0":"nnnwwnwnn","1":"wnnwnnnnw","2":"nnwwnnnnw","3":"wnwwnnnnn","4":"nnnwwnnnw","5":"wnnwwnnnn","6":"nnwwwnnnn","7":"nnnwnnwnw","8":"wnnwnnwnn","9":"nnwwnnwnn","A":"wnnnnwnnw","B":"nnwnnwnnw","C":"wnwnnwnnn","D":"nnnnwwnnw","E":"wnnnwwnnn","F":"nnwnwwnnn","G":"nnnnnwwnw","H":"wnnnnwwnn","I":"nnwnnwwnn","J":"nnnnwwwnn","K":"wnnnnnnww","L":"nnwnnnnww","M":"wnwnnnnwn","N":"nnnnwnnww","O":"wnnnwnnwn","P":"nnwnwnnwn","Q":"nnnnnnwww","R":"wnnnnnwwn","S":"nnwnnnwwn","T":"nnnnwnwwn","U":"wwnnnnnnw","V":"nwwnnnnnw","W":"wwwnnnnnn","X":"nwnnwnnnw","Y":"wwnnwnnnn","Z":"nwwnwnnnn","-":"nwnnnnwnw","*":"nwnnwnwnn"};
function barcode(t){var s="*"+t.toUpperCase()+"*",x=10,o="";for(var i=0;i<s.length;i++){var p=C39[s[i]];if(!p)continue;for(var j=0;j<9;j++){var w=p[j]=="w"?5:2;if(j%2==0)o+='<rect x="'+x+'" y="0" width="'+w+'" height="60" fill="#000"/>';x+=w}x+=2}
  return'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(x+10)+' 80" width="'+(x+10)+'" height="80"><rect width="100%" height="100%" fill="#fff"/>'+o+'<text x="'+(x+10)/2+'" y="76" font-family="monospace" font-size="12" text-anchor="middle" fill="#000">'+esc(t)+'</text></svg>'}
function renderDash(){
  var src=scope=="all"?data:scope=="me"?data.filter(function(l){return l.admin==me()}):data.filter(function(l){return l.section==scope});
  var n=Date.now(),tot=src.length,open=src.filter(isOpen),done=src.filter(function(l){return!isOpen(l)});
  var avg=done.length?done.reduce(function(a,l){return a+(l.end-l.start)},0)/done.length:0;
  var late=open.filter(function(l){return n>dueOf(l)}).length;
  $("kpis").innerHTML=
   '<div class="kpi"><span>Total letters</span><b>'+tot+'</b><em style="color:var(--mute)">across 3 sections</em></div>'+
   '<div class="kpi"><span>Open letters</span><b>'+open.length+'</b><em style="color:'+(late?'var(--bad)':'var(--ok)')+'">'+late+' overdue</em></div>'+
   '<div class="kpi"><span>Completed</span><b>'+done.length+'</b><em style="color:var(--ok)">'+(tot?Math.round(done.length/tot*100):0)+'% completion rate</em></div>'+
   '<div class="kpi"><span>Average time to complete</span><b>'+(done.length?(avg/D).toFixed(1)+' d':'—')+'</b><em style="color:var(--mute)">start to end</em></div>';
  $("heroTxt").textContent=open.length+(open.length==1?" letter is":" letters are")+" open"+(late?", and "+late+" "+(late==1?"has":"have")+" gone past their due date.":".")+" "+done.length+" completed so far.";
  // activity
  var ev=[];src.forEach(function(l){ev.push({at:l.start,by:l.admin,x:"Started "+l.ref,s:l.section});
    l.steps.forEach(function(s){ev.push({at:s.at,by:s.by,x:s.t+" · "+l.ref,s:l.section})});
    if(l.end)ev.push({at:l.end,by:l.admin,x:"Completed "+l.ref,s:l.section})});
  var days=[],t0=new Date();t0.setHours(0,0,0,0);
  for(var i=13;i>=0;i--){var a=t0.getTime()-i*D;days.push({a:a,c:ev.filter(function(e){return e.at>=a&&e.at<a+D}).length})}
  var mx=Math.max.apply(null,days.map(function(d){return d.c}).concat([1]));
  $("cols").innerHTML=days.map(function(d,i){var dt=new Date(d.a);
    return '<div class="col'+(d.c?'':' z')+(i==13?' t':'')+'" title="'+d.c+' updates on '+dt.toLocaleDateString("en-GB",{day:"numeric",month:"short"})+'"><i style="height:'+Math.round(d.c/mx*125)+'px"></i><span>'+dt.getDate()+'</span></div>'}).join("");
  // donut
  var C=2*Math.PI*54,off=0,seg="";
  SECS.forEach(function(s){var c=src.filter(function(l){return l.section==s}).length,len=tot?c/tot*C:0;
    seg+='<circle class="c-'+s+'" cx="70" cy="70" r="54" fill="none" stroke-width="16" stroke-dasharray="'+len+' '+(C-len)+'" stroke-dashoffset="'+(-off)+'"/>';off+=len});
  $("donut").innerHTML='<svg width="140" height="140" viewBox="0 0 140 140"><circle cx="70" cy="70" r="54" fill="none" stroke="var(--line)" stroke-width="16"/>'+seg+'</svg><div><b>'+tot+'</b><small>letters</small></div>';
  $("leg").innerHTML=SECS.map(function(s){var a=src.filter(function(l){return l.section==s}),d=a.filter(function(l){return!isOpen(l)}).length;
    return '<div class="'+s+'"><p><span><span class="dot"></span>'+s+'</span><span>'+a.length+'</span></p><div class="meter"><i style="width:'+(a.length?d/a.length*100:0)+'%"></i></div><small>'+d+' completed, '+(a.length-d)+' open</small></div>'}).join("");
  // attention
  var w=open.slice().sort(function(a,b){return a.start-b.start}).slice(0,5);
  $("att").innerHTML=w.length?w.map(function(l){var d=Math.floor((n-l.start)/D);
    return '<div class="item '+l.section+'" data-id="'+l.id+'"><div><b>'+esc(l.subject)+'</b><small><span class="dot"></span>'+l.ref+' · '+esc(l.admin)+'</small></div><span class="'+(n>dueOf(l)?'late':'wait')+'">'+(n>dueOf(l)?'Overdue · ':'')+d+' d</span></div>'}).join(""):'<div class="empty">All letters are completed.</div>';
  // feed
  var f=ev.sort(function(a,b){return b.at-a.at}).slice(0,6);
  $("feed").innerHTML=f.length?f.map(function(e){return '<div class="'+e.s+'"><span class="dot"></span><div><b style="font-weight:600">'+esc(e.x)+'</b><small>'+esc(e.by)+' · '+ago(e.at)+'</small></div></div>'}).join(""):'<div class="empty">No activity yet.</div>';
  // load
  var lc=ADMINS.map(function(a){return{a:a,c:open.filter(function(l){return l.admin==a}).length}}),lm=Math.max.apply(null,lc.map(function(x){return x.c}).concat([1]));
  $("load").innerHTML=lc.map(function(x){return '<div><p><span>'+x.a+'</span><span>'+x.c+'</span></p><div class="meter"><i style="width:'+x.c/lm*100+'%"></i></div></div>'}).join("");
  var al=[];src.forEach(function(l){var od=Math.floor((n-dueOf(l))/D);
    if(l.appr=="Pending"&&l.approver==me())al.push({l:l,k:0,t:"Approval requested from you",c:"wait"});
    if(l.returned)al.push({l:l,k:0,t:"Returned: "+l.returned.reason,c:"late"});
    if(isOpen(l)){if(n>dueOf(l)){if(od>=ESC)al.push({l:l,k:1,t:"Escalate to all admins · "+od+" d overdue",c:"late"});else al.push({l:l,k:2,t:"Reminder: overdue, assigned to "+l.admin,c:"late"})}
      else if(dueOf(l)-n<D)al.push({l:l,k:3,t:"Due within 24 hours",c:"wait"})}});
  al.sort(function(x,y){return x.k-y.k});
  $("esc").innerHTML=al.length?al.slice(0,6).map(function(x){return '<div class="item '+x.l.section+'" data-id="'+x.l.id+'"><div><b>'+esc(x.l.subject)+'</b><small><span class="dot"></span>'+esc(x.l.ref)+' · '+esc(x.l.admin)+'</small></div><span class="'+x.c+'">'+esc(x.t)+'</span></div>'}).join(""):'<div class="empty">No overdue, due-soon or returned letters.</div>';
}
function renderList(){
  var q=$("q").value.toLowerCase(),fs=$("fs").value,ft=$("ft").value;
  var l=listSort(data.filter(function(x){return(!fs||x.section==fs)&&(!ft||x.status==ft)&&hay(x,q.trim())}));
  var pg=listPage(l);
  $("rows").innerHTML=pg.rows.map(function(x){return '<tr class="row'+(FLASH[String(x.id)]?" flash":"")+'" data-id="'+x.id+'"><td><b>'+esc(x.refNo||x.ref)+'</b></td><td>'+esc(x.subject)+(x.returned?' <span class="late">Returned</span>':'')+(x.appr=='Pending'?' <span class="wait">Awaiting approval</span>':'')+'</td><td>'+x.type+'</td><td>'+tag(x.section)+'</td><td>'+tag(x.status)+'</td><td>'+fd(dueOf(x))+'</td><td>'+fd(x.start)+'</td><td>'+esc(x.admin)+'</td><td><button class="btn ghost" data-pdf="'+x.id+'" type="button">PDF</button></td></tr>'}).join("");
  $("empty").hidden=l.length>0;
  drawPager("listPager",l.length,pg,LS,"letter")}
function renderAudit(){$("sRows").innerHTML=SYS.slice().reverse().slice(0,100).map(function(a){return'<tr><td>'+fmt(a.at)+'</td><td>'+esc(a.by)+'</td><td>'+esc(a.t)+'</td></tr>'}).join("")||'<tr><td colspan="3" class="empty">No system activity yet.</td></tr>';
  $("aRows").innerHTML=audit.slice().reverse().slice(0,150).map(function(a){return '<tr><td>'+fmt(a.at)+'</td><td>'+esc(a.by)+'</td><td><b>'+esc(a.ref)+'</b></td><td>'+esc(a.t)+'</td></tr>'}).join("")||'<tr><td colspan="4" class="empty">No actions logged yet.</td></tr>'}
function renderNotes(){$("nCnt").textContent=outbox.filter(function(o){return o.to==me()&&!o.read}).length||"";
  $("nRows").innerHTML=outbox.slice().reverse().map(function(o){return'<tr'+(o.lid?' data-open="'+o.id+'" style="cursor:pointer" title="Open letter"':'')+'><td>'+fmt(o.at)+'</td><td>'+esc(o.to)+(o.to==me()?' (you)':'')+'</td><td><b>'+esc(o.sub)+'</b><br><span style="color:var(--mute)">'+esc(o.body)+'</span></td><td style="white-space:nowrap">'+(MAILEN?(o.sent?'<span style="color:var(--ok)">Emailed ✓</span>':(o.attempts>=5?'<span style="color:var(--bad)" title="'+esc(o.sentErr||'')+'">Email failed</span>':'<span style="color:var(--mute)">Email queued…</span>')):'<button class="btn ghost" data-mail="'+o.id+'" type="button">'+(o.sent?'Email again':'Send email')+'</button>')+' '+(o.to==me()&&!o.read?'<button class="btn ghost" data-read="'+o.id+'" type="button">Mark read</button>':'')+'</td></tr>'}).join("")||'<tr><td colspan="4" class="empty">No notifications yet.</td></tr>'}
function renderStats(){
  // Local shadow: every panel on this page is computed from the filtered set,
  // so the range and section controls drive the whole analytics view.
  var data=SFILT();
  var n=Date.now(),cl=data.filter(function(l){return!isOpen(l)}),f1=function(v){return v.toFixed(1)+" d"},pc=function(v){return Math.round(v)+"%"};
  function avg(a){return a.length?a.reduce(function(x,l){return x+(l.end-l.start)},0)/a.length/D:0}
  function onT(a){var c=a.filter(function(l){return!isOpen(l)});return c.length?c.filter(function(l){return l.end<=dueOf(l)}).length/c.length*100:0}
  function bars(r,f,mx){var m=mx||Math.max.apply(null,r.map(function(x){return x[1]}).concat([.1]));return'<div class="bar2">'+r.map(function(x){return'<div><p><span>'+x[0]+'</span><span>'+f(x[1])+'</span></p><div class="meter"><i style="width:'+x[1]/m*100+'%"></i></div></div>'}).join("")+'</div>'}
  var mo=[];for(var i=5;i>=0;i--){var d=new Date();d.setDate(1);d.setHours(0,0,0,0);d.setMonth(d.getMonth()-i);var a=d.getTime(),b=new Date(d.getFullYear(),d.getMonth()+1,1).getTime();
    mo.push({m:d.toLocaleDateString([],{month:"short"}),c:data.filter(function(l){return l.start>=a&&l.start<b}).length,x:cl.filter(function(l){return l.end>=a&&l.end<b}).length})}
  var mx=Math.max.apply(null,mo.map(function(x){return Math.max(x.c,x.x)}).concat([1]));
  $("stats").innerHTML='<div class="panel kpis"><div class="kpi"><span>On-time closing rate</span><b>'+(cl.length?pc(onT(data)):"—")+'</b><em style="color:var(--mute)">closed on or before due date</em></div><div class="kpi"><span>Average days to close</span><b>'+(cl.length?f1(avg(cl)):"—")+'</b><em style="color:var(--mute)">start to end</em></div><div class="kpi"><span>Overdue now</span><b>'+data.filter(function(l){return isOpen(l)&&n>dueOf(l)}).length+'</b><em style="color:var(--mute)">open past due date</em></div><div class="kpi"><span>Awaiting approval</span><b>'+data.filter(function(l){return l.appr=="Pending"}).length+'</b><em style="color:var(--mute)">pending decisions</em></div></div>'+
   '<div class="g22"><div class="panel"><h2>Average days to close, by section</h2>'+bars(SECS.map(function(x){return[x,avg(cl.filter(function(l){return l.section==x}))]}),f1)+'</div><div class="panel"><h2>Average days to close, by admin</h2>'+bars(ADMINS.map(function(x){return[x,avg(cl.filter(function(l){return l.admin==x}))]}),f1)+'</div></div>'+
   '<div class="g22"><div class="panel"><h2>On-time closing rate, by admin</h2>'+bars(ADMINS.map(function(x){return[x,onT(data.filter(function(l){return l.admin==x}))]}),pc,100)+'</div><div class="panel"><h2>Opened (blue) and closed (green), last 6 months</h2><div class="cols">'+mo.map(function(x){return'<div class="col"><div style="display:flex;gap:3px;align-items:flex-end"><i title="'+x.c+' opened" style="width:14px;height:'+Math.round(x.c/mx*115)+'px"></i><i title="'+x.x+' closed" style="width:14px;background:var(--ok);height:'+Math.round(x.x/mx*115)+'px"></i></div><span>'+x.m+'</span></div>'}).join("")+'</div></div></div>'}
function render(){sweep();renderDash();renderList();renderAudit();renderNotes();renderStats();renderProf();renderMem();if(!$("vProf").hidden)drawAcct()}
function show(v){view=v;$("vDash").hidden=v!="Dash";$("vList").hidden=v!="List";$("vAudit").hidden=v!="Audit";$("vStats").hidden=v!="Stats";$("vNotes").hidden=v!="Notes";$("vTeam").hidden=v!="Team";$("vMem").hidden=v!="Mem";$("vProf").hidden=v!="Prof";if(v=="Prof"){fillProf();drawAcct()}if(v=="Mem")renderMem();$("ttl").textContent=(T9[LANG]||T9.en)[v];
  document.querySelectorAll(".nav").forEach(function(b){b.classList.toggle("on",b.dataset.v==v)})}

function openView(id){
  cur=data.filter(function(l){return l.id==id})[0];if(!cur)return;
  cur.sigs=cur.sigs||[];cur.apprs=cur.apprs||[];cur.ev=cur.ev||[];
  if(!$("dView").open)aud(cur,"Viewed");
  $("vTitle").textContent=(cur.refNo||cur.ref)+" — "+cur.subject;
  $("vMeta").innerHTML=tag(cur.section)+" "+tag(cur.status)+' <span style="color:var(--mute)">Assigned to '+esc(cur.admin)+'</span>'+(cur.serial||cur.refNo?'<div style="margin-top:6px;color:var(--mute);font-size:13px">'+(cur.serial?'අනු අංකය: <b style="color:var(--ink)">'+esc(cur.serial)+'</b>':'')+(cur.serial&&cur.refNo?' &nbsp;·&nbsp; ':'')+(cur.refNo?'යොමු අංකය: <b style="color:var(--ink)">'+esc(cur.refNo)+'</b>':'')+'</div>':'')+(cur.institution?'<div style="margin-top:4px;color:var(--mute);font-size:13px">ලැබුණු ආයතනය: <b style="color:var(--ink)">'+esc(cur.institution)+'</b></div>':'');
  var h='<li class="s"><b>ලැබුණු දිනය</b><small>'+fmt(cur.start)+'</small></li>';
  cur.steps.slice().sort(function(a,b){return a.at-b.at}).forEach(function(s){h+='<li><b>'+esc(s.t)+'</b><small>'+fmt(s.at)+' · '+esc(s.by)+'</small></li>'});
  h+=cur.end?'<li class="e"><b>Completed</b><small>'+fmt(cur.end)+' · took '+dur(cur.start,cur.end)+'</small></li>':'<li style="color:var(--mute)">Not completed yet</li>';
  $("vTl").innerHTML=h;$("stepBox").hidden=!!cur.end;$("sTxt").value="";$("sDt").value=loc(Date.now());
  $("vLog").innerHTML=cur.emails.map(function(e){return '<li>Sent to '+esc(e.to)+' on '+fmt(e.at)+' by '+esc(e.by)+'</li>'}).join("");
  $("stSel").innerHTML=STAGES.map(function(x){return"<option"+(x==cur.status?" selected":"")+">"+x+"</option>"}).join("");
  $("rSel").innerHTML=ADMINS.filter(function(x){return !NORECV[x]||x==cur.admin}).map(function(x){return"<option"+(x==cur.admin?" selected":"")+">"+x+"</option>"}).join("");
  $("vRet").innerHTML=cur.returned?'<p class="err">Returned / undeliverable on '+fmt(cur.returned.at)+': '+esc(cur.returned.reason)+'</p>':"";
  $("recAppr").value=cur.apprDate?loc(cur.apprDate).slice(0,10):"";$("recCom").value=cur.comDate?loc(cur.comDate).slice(0,10):"";$("recNoFinal").value=cur.noFinal||"";
  $("recMailStat").innerHTML=cur.mailSig?'<b style="color:var(--ok)">✓ '+esc(cur.mailSig.by)+'</b> <span style="color:var(--mute)">· '+fmt(cur.mailSig.at)+'</span>':'<span style="color:var(--mute)">Not signed yet</span>';
  $("recSmsStat").innerHTML=cur.smsSent?'<b style="color:var(--ok)">✓ '+esc(cur.smsSent.by)+'</b> <span style="color:var(--mute)">· '+fmt(cur.smsSent.at)+'</span>':'<span style="color:var(--mute)">Not recorded</span>';
  $("delLetter").hidden=!can("delete");
  $("retBtn").textContent=cur.returned?"Clear returned flag":"Mark returned";
  var kids=data.filter(function(x){return x.link==cur.id}),par=data.filter(function(x){return x.id==cur.link})[0];
  $("vLinks").innerHTML=(par?'<li>In reply to <a href="#" class="lk" data-id="'+par.id+'">'+esc(par.ref)+'</a></li>':'')+kids.map(function(k){return'<li>Reply or follow-up <a href="#" class="lk" data-id="'+k.id+'">'+esc(k.ref)+'</a> ('+k.type+')</li>'}).join("")||'<li>No linked letters</li>';
  $("vFiles").innerHTML=cur.files.map(function(f,i){var inner=f.idb?'<a class="lk" href="#" data-idb="'+f.idb+'">'+esc(f.name)+'</a>':f.doc?'<a class="lk" target="_blank" rel="noopener" href="'+f.url+'">'+esc(f.name)+'</a>':'<img src="'+f.url+'" alt="'+esc(f.name)+'" title="'+esc(f.name)+' · '+fmt(f.at)+'" style="height:84px;border-radius:6px;border:1px solid var(--line)">';return'<span style="display:inline-flex;align-items:flex-start;gap:2px">'+inner+'<button class="btn ghost" data-rmf="'+i+'" type="button" title="Remove" style="padding:0 7px;line-height:1.4">×</button></span>'}).join("");
  $("vAud").innerHTML=audit.filter(function(a){return a.id==cur.id}).slice(-12).reverse().map(function(a){return'<li>'+fmt(a.at)+' · '+esc(a.by)+' · '+esc(a.t)+'</li>'}).join("");
  var ap=cur.appr;$("apStat").textContent=ap=="Pending"?"Waiting for approval from "+cur.approver+".":ap=="Approved"?"Approved by "+cur.approver+(cur.apprNote?": "+cur.apprNote:""):ap=="Rejected"?"Rejected by "+cur.approver+(cur.apprNote?": "+cur.apprNote:""):"No approval requested yet.";
  $("apSel").innerHTML=ADMINS.filter(function(x){return x!=cur.admin&&!NORECV[x]}).map(function(x){return"<option>"+x+"</option>"}).join("");
  $("apReq").hidden=ap=="Pending"||ap=="Approved";$("apAct").hidden=!(ap=="Pending"&&cur.approver==me()&&can("sign"));$("apNote").value="";
  $("bc").innerHTML=barcode(cur.ref);$("bcSave").hidden=!DL;
  drawFile();dtSyncAll();if(!$("dView").open){switchTab("ov");$("dView").showModal()}}
function report(l,msg){var t=(msg?msg+"\n\n":"")+"Letter: "+l.ref+" — "+l.subject+"\nSection: "+l.section+"\nStatus: "+l.status+"\nAssigned admin: "+l.admin+"\n\nProgress:\n- Started: "+fmt(l.start);
  l.steps.slice().sort(function(a,b){return a.at-b.at}).forEach(function(s){t+="\n- "+s.t+": "+fmt(s.at)+" ("+s.by+")"});
  return t+(l.end?"\n- Completed: "+fmt(l.end)+" (took "+dur(l.start,l.end)+")":"\n- Not completed yet")}

document.addEventListener("click",function(e){var t=e.target;
  if(t.matches("[data-close]"))t.closest("dialog").close();
  var nv=t.closest(".nav");if(nv)navTo(nv.dataset.v);
  if(t.matches(".lk[data-id]")){e.preventDefault();openView(t.dataset.id);return}
  if(t.closest("[data-pdf]"))return;var r=t.closest("tr.row,.item");if(r)openView(r.dataset.id)});
["q","fs","ft"].forEach(function(i){$(i).addEventListener("input",renderList)});
function route(){var x=$("nSec").value;$("nAdm").value=ROUTE[x];$("nHint").style.color="";$("nHint").textContent="Auto-routed to "+ROUTE[x]+" ("+x+" department). You can change it."}
$("nSub").addEventListener("input",function(){for(var x in KW)if(KW[x].test(this.value)){$("nSec").value=x;route();break}});
$("nSec").addEventListener("change",route);
$("scope").onchange=function(){scope=this.value;renderDash()};
var INSTS=[];try{INSTS=JSON.parse(localStorage.getItem("lt_insts")||"[]")}catch(e){}
function saveInsts(){try{localStorage.setItem("lt_insts",JSON.stringify(INSTS))}catch(e){}if(API){Q.dc.insts=1;qSave();pushSoon()}}
var MEMB=[];try{MEMB=JSON.parse(localStorage.getItem("lt_mem")||"[]")}catch(e){}
function saveMem(){try{localStorage.setItem("lt_mem",JSON.stringify(MEMB))}catch(e){}if(API){Q.dc.mem=1;qSave();pushSoon()}}
function fillInst(sel){var cnt=INSTS.length;$("nInst").innerHTML='<option value="">- Select institution -</option>'+INSTS.slice().sort(function(a,b){return a.localeCompare(b)}).map(function(x){return'<option>'+esc(x)+'</option>'}).join("")+'<option value="__new">+ Add new institution…</option>';
  if(sel!=null)$("nInst").value=sel;$("nInstCnt").textContent=cnt;var cv=$("nInst").value;$("nInstDel").disabled=!(cv&&cv!="__new");
  $("nInstChips").innerHTML=INSTS.slice().sort(function(a,b){return a.localeCompare(b)}).map(function(x,i){return'<span class="pchip">'+esc(x)+'<button type="button" data-instdel="'+esc(x)+'" title="Remove">×</button></span>'}).join("")}
function addInst(n){n=String(n).replace(/\s+/g," ").trim();if(!n)return"";var ex=INSTS.filter(function(x){return x.toLowerCase()==n.toLowerCase()})[0];if(ex)return ex;INSTS.push(n);saveInsts();return n}
$("nInst").addEventListener("change",function(){var add=this.value=="__new";$("nInstAdd").hidden=!add;if(add)$("nInstNew").focus();$("nInstDel").disabled=!(this.value&&this.value!="__new")});
$("nInstDel").onclick=function(){var v=$("nInst").value;if(!v||v=="__new")return;if(!confirm('Remove "'+v+'" from the institution list? Letters that use it are not changed.'))return;INSTS=INSTS.filter(function(x){return x!=v});saveInsts();fillInst("")};
$("nInstOk").onclick=function(){var n=addInst($("nInstNew").value);if(!n)return;$("nInstNew").value="";$("nInstAdd").hidden=true;fillInst(n)};
$("nInstNew").addEventListener("keydown",function(e){if(e.key=="Enter"){e.preventDefault();$("nInstOk").click()}});
$("nInstBulkOk").onclick=function(){var cur=$("nInst").value;$("nInstBulk").value.split(/\r?\n/).forEach(addInst);$("nInstBulk").value="";fillInst(cur=="__new"?"":cur)};
document.addEventListener("click",function(e){var b=e.target.closest("[data-instdel]");if(b){INSTS=INSTS.filter(function(x){return x!=b.dataset.instdel});saveInsts();var cur=$("nInst").value;fillInst(cur==b.dataset.instdel||cur=="__new"?"":cur)}});
var SERPFX="PSC-2027-";
function nextSerial(){var m=0;data.forEach(function(l){var v=String(l.serial||"");if(v.indexOf(SERPFX)==0){var n=parseInt(v.slice(SERPFX.length),10);if(n>m)m=n}});return String(m+1)}
function serFull(){var n=$("nSer").value.replace(/\D/g,"");return n?SERPFX+n:""}
["nSer","nRefNo"].forEach(function(i){$(i).addEventListener("input",function(){var v=this.value.replace(/\D/g,"");if(v!=this.value)this.value=v})})
$("newBtn").onclick=function(){fillInst("");$("nInstAdd").hidden=true;$("nSer").value=nextSerial();$("nRefNo").value="";$("nSub").value="";$("nTy").innerHTML=TYPES.map(function(x){return"<option>"+x+"</option>"}).join("");
  $("nLk").innerHTML='<option value="">None</option>'+data.slice().reverse().map(function(l){return'<option value="'+l.id+'">'+esc(l.ref)+' · '+esc(l.subject)+'</option>'}).join("");
  $("nDt").value=loc(Date.now());$("nDue").value=loc(Date.now());$("nVia").value="";route();dtSyncAll();$("dNew").showModal()};
$("saveNew").onclick=function(){var sub=$("nSub").value.trim(),sn=serFull();if(sn){var dup=data.filter(function(l){return String(l.serial||"").trim()==sn})[0];if(dup){$("nHint").textContent="Serial number "+sn+" is already used by "+dup.ref+". Please enter a different one.";$("nHint").style.color="var(--bad)";$("nSer").focus();return}}$("nHint").style.color="";if(!sub){$("nSub").focus();return}
  var sec=$("nSec").value,ty=$("nTy").value,st=new Date($("nDt").value||Date.now()).getTime(),due=$("nDue").value?new Date($("nDue").value).getTime():st+LATE*D;
  var l={id:Date.now()+"-"+Math.floor(Math.random()*1679616).toString(36),type:ty,ref:PRE[sec]+"-"+TC[ty]+"-"+new Date().getFullYear()+"-"+String(data.length+1).padStart(4,"0"),institution:($("nInst").value=="__new"?"":$("nInst").value),serial:serFull(),refNo:$("nRefNo").value.replace(/\D/g,""),subject:sub,section:sec,admin:$("nAdm").value,via:$("nVia").value?[$("nVia").value]:[],status:"Created",start:st,due:due,end:null,link:$("nLk").value||null,returned:null,steps:[],emails:[],files:[],sigs:[],apprs:[],ev:[]};
  data.push(l);aud(l,"Letter created and routed to "+l.admin);notify(l.admin,"New letter assigned: "+l.ref,l.subject+" ("+l.section+") is assigned to you. Due "+fd(l.due)+".",l.id);save(l);render();$("dNew").close()};
$("addStep").onclick=function(){var t=$("sTxt").value.trim();if(!t){$("sTxt").focus();return}
  cur.steps.push({t:t,by:me(),at:new Date($("sDt").value||Date.now()).getTime()});if(cur.status=="Created"){cur.status="In Review";aud(cur,"Stage changed to In Review (first step added)")}aud(cur,"Step added: "+t);save(cur);render();openView(cur.id)};
$("finish").onclick=function(){var st=$("stSel").value;if(st==cur.status)return;
  if((st=="Approved"||st=="Closed")&&cur.appr!="Approved"){var fb=$("finish");fb.textContent="Approval needed first";setTimeout(function(){fb.textContent="Update stage"},2500);return}
  cur.status=st;cur.end=st=="Closed"?new Date($("sDt").value||Date.now()).getTime():null;aud(cur,"Stage changed to "+st);save(cur);render();openView(cur.id)};
$("rBtn").onclick=function(){var a=$("rSel").value;if(a==cur.admin)return;aud(cur,"Reassigned from "+cur.admin+" to "+a);cur.admin=a;notify(a,"Letter reassigned to you: "+cur.ref,cur.subject,cur.id);save(cur);render();openView(cur.id)};
$("retBtn").onclick=function(){if(cur.returned){aud(cur,"Returned flag cleared");cur.returned=null}
  else{var r=$("retWhy").value.trim()||"Not specified";cur.returned={at:Date.now(),reason:r};aud(cur,"Marked returned: "+r);$("retWhy").value=""}
  save(cur);render();openView(cur.id)};
$("recSave").onclick=function(){cur.apprDate=$("recAppr").value?new Date($("recAppr").value+"T23:59").getTime():null;cur.comDate=$("recCom").value?new Date($("recCom").value+"T23:59").getTime():null;cur.noFinal=$("recNoFinal").value.trim();aud(cur,"Completion record updated");save(cur);render();openView(cur.id)};
$("recMail").onclick=function(){cur.mailSig={by:me(),at:Date.now()};aud(cur,"Referred to mail - signed by "+me());save(cur);render();openView(cur.id)};
$("recSms").onclick=function(){cur.smsSent={by:me(),at:Date.now()};aud(cur,"Short message (SMS) sent recorded by "+me());save(cur);render();openView(cur.id)};
$("delLetter").onclick=function(){if(!can("delete"))return;var rf=cur.refNo||cur.ref,sj=cur.subject;if(!confirm("Delete "+rf+" — "+sj+"? This cannot be undone."))return;var i=data.indexOf(cur);aud(cur,"Letter deleted");if(i>-1)data.splice(i,1);if(API)qDel(cur.id);save();slog("Deleted letter "+rf+" ("+sj+")");cur=null;$("dView").close();render()};
$("fIn").onchange=function(){var f=this.files[0];if(!f)return;var rd=new FileReader();
  rd.onload=function(){var im=new Image();im.onload=function(){var k=Math.min(1,900/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=im.width*k;c.height=im.height*k;c.getContext("2d").drawImage(im,0,0,c.width,c.height);
    cur.files.push({name:f.name,url:c.toDataURL("image/jpeg",.6),at:Date.now(),by:me()});aud(cur,"Scanned copy added: "+f.name);save(cur);render();openView(cur.id)};im.src=rd.result};rd.readAsDataURL(f);this.value=""};
$("send").onclick=function(){var to=$("eTo").value.trim();if(!to||to.indexOf("@")<1){$("eTo").focus();return}
  window.location.href="mailto:"+encodeURIComponent(to)+"?subject="+encodeURIComponent("Letter progress: "+cur.ref)+"&body="+encodeURIComponent(report(cur,$("eMsg").value.trim()));
  cur.emails.push({to:to,by:me(),at:Date.now()});aud(cur,"Progress emailed to "+to);save(cur);openView(cur.id)};

var DTW=[];["nDt","nDue","sDt","recAppr","recCom"].forEach(function(id){var el=$(id);if(!el)return;
  var w=document.createElement("div");w.className="dtw";el.parentNode.insertBefore(w,el);w.appendChild(el);
  var s=document.createElement("input");s.className="dtshow";s.readOnly=true;s.tabIndex=-1;w.appendChild(s);
  el.style.cssText="position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer";
  function sync(){var v=el.value;if(!v){s.value="";return}var p=v.split("T"),d=p[0].split("-");
    if(p.length>1){var t=p[1].split(":"),h=+t[0],ap=h>=12?"pm":"am";h=h%12||12;s.value=d[0]+"/"+d[1]+"/"+d[2]+", "+String(h).padStart(2,"0")+":"+t[1]+" "+ap}
    else{s.value=d[0]+"/"+d[1]+"/"+d[2]}}
  el.addEventListener("input",sync);el.addEventListener("change",sync);
  el.addEventListener("click",function(){try{el.showPicker()}catch(e){}});
  DTW.push(sync);sync()});
function dtSyncAll(){DTW.forEach(function(f){f()})}

load();qLoad();
function fillAdmins(){$("nAdm").innerHTML=ADMINS.filter(function(a){return !NORECV[a]}).map(function(a){return"<option>"+a+"</option>"}).join("")}
fillAdmins();
$("sub").textContent=new Date().toLocaleDateString("en-GB",{weekday:"long"})+", "+fd(Date.now());
render();
var USERS=[{u:"admin1",name:"Admin 1",h:"993b69a644cc03c3a94125a9b345678c17824db27a157359d842f5d33519fd09"},{u:"admin2",name:"Admin 2",h:"47245e62eae6361f9aaab790f2913ada965cdc6517f405eff16082b2bf08ab4b"},{u:"admin3",name:"Admin 3",h:"539acf27de98082222e396d2caa5cb7bdec47e0bd08ae29e96c97a838d2c140e"},{u:"admin4",name:"Admin 4",h:"fb499cf58dce6d79e55e1776fb56e6f2034c716194165dec410a9ccb08fa3097"},{u:"admin5",name:"Admin 5",h:"fcae4296891e374cc174c3f015278591de781413a9c7199bc0948c02648d5475"},{u:"admin6",name:"Admin 6",h:"b965f569723527a7ed8fc434152b5cc9274590ff3fd0b8091c7aa1d0b0706ea0"},{u:"admin7",name:"Admin 7",h:"ed1acc634a2237e9236fa1aa090b83c6af3420c686393f983f585efede41db14"},{u:"admin8",name:"Admin 8",h:"c24e5690a927be71f1a3450df7205569358ff6f953e0ca3dcb5c2c4da9d72c7c"},{u:"admin9",name:"Admin 9",h:"3ef2a519862fdd6ba4e59bbe3f30b8797249e39f8ac34dc5cfc7b26dc9ea928e"}],fails=0,locked=false,LMODE="admin";
function sha(t){return crypto.subtle.digest("SHA-256",new TextEncoder().encode("lt:"+t)).then(function(b){return Array.from(new Uint8Array(b)).map(function(x){return x.toString(16).padStart(2,"0")}).join("")})}
function err(m){$("lerr").textContent=m;if(/incorrect|inactive|too many|not supported/i.test(m)){var c=$("loginForm");c.classList.remove("shake");void c.offsetWidth;c.classList.add("shake")}}
function enter(u){USER=u;try{sessionStorage.setItem("lt_user",u.u)}catch(e){}
  $("login").hidden=true;$("app").hidden=false;side();$("nAdm").value=u.name;show("Dash");err("");startSess();applyPrefs();applyPerms();side();render();stop3d()}
$("loginForm").addEventListener("submit",function(e){e.preventDefault();if(locked)return;
  var un=$("lu").value.trim().toLowerCase(),adm=/^admin[1-9]$/.test(un);
  if(LMODE=="admin"&&!adm){err("This is a member account. Use Member login.");$("lp").value="";return}
  if(LMODE=="member"&&adm){err("That is an administrator account. Use Admin login.");$("lp").value="";return}
  if(API){apiLogin(un,$("lp").value,$("lc").value.trim());return}
  if(!window.crypto||!crypto.subtle){err("Sign-in is not supported in this browser.");return}
  sha($("lp").value).then(function(h){
    var u=USERS.filter(function(x){return x.u==un&&(PW[x.u]||x.h)==h})[0];
    if(u){login2(u);return}
    fails++;failRec(un);
    if(fails>=5){locked=true;err("Too many attempts. Try again in 30 seconds.");setTimeout(function(){locked=false;fails=0;err("")},3e4)}
    else err("Username or password is incorrect.");
    $("lp").value="";$("lp").focus()})});
function apiLogin(un,pw,code){
  api("/functions/v1/app?action=login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"login",u:un,pw:pw,code:code,dev:dev()})}).then(function(r){return r.json().then(function(j){return{j:j,r:r}})}).then(function(o){
    if(!o.r.ok){var m=o.j.error;
      if(m=="invalid"){fails++;if(fails>=5){locked=true;err("Too many attempts. Try again in 30 seconds.");setTimeout(function(){locked=false;fails=0;err("")},3e4)}else err("Username or password is incorrect.");$("lp").value="";$("lp").focus();return}
      if(m=="code"){$("lcBox").hidden=false;$("lc").focus();err("Enter the 6-digit code from your authenticator app.");return}
      if(m=="inactive"){err("This account is inactive. Ask an administrator to activate it.");return}
      err(o.r.status>=500||!o.r.status?"Cannot reach the shared server. Check your connection and try again.":"Sign-in failed. Try again.");return}
    fails=0;TOK=o.j.token;try{sessionStorage.setItem("lt_tok",TOK)}catch(e){}
    ACC[o.j.u]=o.j.acc||{};setUsers(o.j.users);
    var u=USERS.filter(function(x){return x.u==o.j.u})[0]||{u:o.j.u,name:o.j.name,h:""};
    $("lp").value="";$("lc").value="";err("");
    if(o.j.mustChange){openGate(u,pw);return}
    enter(u);startPoll();fetchSnap().then(function(j){if(j&&j.ok)applySnap(j)});pushSoon()}).catch(function(){err("Cannot reach the shared server. Check your connection and try again.")})}
$("out").onclick=function(){endSess();USER=null;stopPoll();if(API&&TOK){api("/functions/v1/app?action=logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).catch(function(){})}TOK=null;try{sessionStorage.removeItem("lt_tok")}catch(e){}
  document.querySelectorAll("dialog").forEach(function(d){if(d.open)d.close()});
  $("app").hidden=true;$("login").hidden=false;$("lu").value="";$("lu").focus();start3d()};
if(!NET)localAutoLogin();
apiBoot();

var DL=null;
try{claude.use("downloads").then(function(d){DL=d;applyPerms()}).catch(function(){})}catch(e){}
function flash(t){var b=$("xlsBtn");b.textContent=t;setTimeout(function(){b.textContent="Download Excel report"},2500)}
function buildXlsx(){
  var X=window.XLSX;if(!X)return null;
  var n=Date.now(),open=data.filter(isOpen),done=data.filter(function(l){return!isOpen(l)}),od=function(l){return isOpen(l)&&n>dueOf(l)};
  var avg=done.length?done.reduce(function(a,l){return a+(l.end-l.start)},0)/done.length/D:0;
  var sum=[["Letter Progress Report"],["Generated",new Date(n)],["Generated by",me()],[],["Overall","Count"],
    ["Total letters",data.length],["Open letters",open.length],["Closed letters",done.length],["Overdue letters",data.filter(od).length],
    ["Returned / undeliverable",data.filter(function(l){return l.returned}).length],["Average days to close",+avg.toFixed(1)],[],
    ["By section","Total","Open","Closed","Overdue"]];
  SECS.forEach(function(sc){var a=data.filter(function(l){return l.section==sc});sum.push([sc,a.length,a.filter(isOpen).length,a.filter(function(l){return!isOpen(l)}).length,a.filter(od).length])});
  sum.push([],["By stage","Letters"]);STAGES.forEach(function(st){sum.push([st,data.filter(function(l){return l.status==st}).length])});
  sum.push([],["By admin","Total","Open"]);ADMINS.forEach(function(a){var x=data.filter(function(l){return l.admin==a});sum.push([a,x.length,x.filter(isOpen).length])});
  var byId={};data.forEach(function(l){byId[l.id]=l});
  var L=[["Reference","Subject","Type","Section","Stage","Assigned admin","Start","Due","End","Days (start to end or today)","Overdue","Returned reason","Linked to","Steps","Scans","අනු අංකය","යොමු අංකය","ලැබුණු ආයතනය"]];
  data.slice().sort(function(a,b){return a.start-b.start}).forEach(function(l){
    L.push([l.ref,l.subject,l.type,l.section,l.status,l.admin,new Date(l.start),new Date(dueOf(l)),l.end?new Date(l.end):"",+(((l.end||n)-l.start)/D).toFixed(1),od(l)?"Yes":"No",l.returned?l.returned.reason:"",byId[l.link]?byId[l.link].ref:"",l.steps.length,l.files.length,l.serial||"",l.refNo||"",l.institution||""])});
  var S=[["Reference","Subject","Step","Done by","Date and time"]];
  data.forEach(function(l){l.steps.slice().sort(function(a,b){return a.at-b.at}).forEach(function(st){S.push([l.ref,l.subject,st.t,st.by,new Date(st.at)])})});
  var A=[["Time","User","Letter","Action"]];audit.forEach(function(a){A.push([new Date(a.at),a.by,a.ref,a.t])});
  var SG=[["Reference","Role","Signed by","Username","Date and time","Signature ID","Remark"]],AP=[["Reference","Action","By","Approver","Date and time","Comment"]];
  data.forEach(function(l){(l.sigs||[]).forEach(function(g){SG.push([l.ref,g.role,g.by,g.u,new Date(g.at),g.id,g.note||""])});(l.apprs||[]).forEach(function(a){AP.push([l.ref,a.d,a.by,a.to||"",a.at?new Date(a.at):"",a.note||""])})});
  var opt={cellDates:true,dateNF:"dd-mmm-yyyy hh:mm"},wb=X.utils.book_new();
  [["Summary",sum,[30,16,12,12,12]],["Letters",L,[18,34,11,12,11,14,19,19,19,14,9,26,18,7,7,16,16,28]],["Progress steps",S,[18,34,28,12,19]],["Audit log",A,[19,12,18,60]],["Signatures",SG,[18,18,14,12,19,14,30]],["Approvals",AP,[18,12,14,14,19,34]]].forEach(function(x){
    var ws=X.utils.aoa_to_sheet(x[1],opt);ws["!cols"]=x[2].map(function(w){return{wch:w}});X.utils.book_append_sheet(wb,ws,x[0])});
  return X.write(wb,{bookType:"xlsx",type:"array",cellDates:true});
}
$("xlsBtn").onclick=function(){startDownload("xls",null,this)};
var AS=null;
try{claude.use("assets").then(function(a){if(a){AS=a;$("docBox").hidden=false}}).catch(function(){})}catch(e){}
$("docIn").onchange=function(){var f=this.files[0],el=this;if(!f||!AS)return;
  AS.upload(f).then(function(r){cur.files.push({name:f.name,url:r.url,doc:true,at:Date.now(),by:me()});aud(cur,"Document attached: "+f.name);save(cur);render();openView(cur.id)}).catch(function(){$("apStat").textContent="Upload failed."});el.value=""};
function decide(ok){if(!can("sign"))return;var note=$("apNote").value.trim();cur.appr=ok?"Approved":"Rejected";cur.apprNote=note;cur.apprs.push({at:Date.now(),by:me(),to:cur.approver,d:ok?"Approved":"Rejected",note:note});var was=cur.status;if(ok)cur.status="Approved";else cur.status="In Review";if(cur.status!=was)aud(cur,"Stage changed to "+cur.status+(ok?" (approved)":" (rejected)"));
  aud(cur,(ok?"Approved":"Rejected")+(note?": "+note:""));notify(cur.admin,(ok?"Approved: ":"Rejected: ")+cur.ref,cur.subject+" was "+(ok?"approved":"rejected")+" by "+me()+(note?". Comment: "+note:"."),cur.id);save(cur);render();openView(cur.id)}
$("apYes").onclick=function(){decide(true)};$("apNo").onclick=function(){decide(false)};
$("apAsk").onclick=function(){var a=$("apSel").value;if(!a)return;cur.approver=a;cur.appr="Pending";cur.apprNote="";cur.apprs.push({at:Date.now(),by:me(),to:a,d:"Requested",note:""});if(cur.status=="Created"){cur.status="In Review";aud(cur,"Stage changed to In Review (approval requested)")}
  aud(cur,"Approval requested from "+a);notify(a,"Approval needed: "+cur.ref,cur.subject+" needs your approval. Requested by "+me()+".",cur.id);save(cur);render();openView(cur.id)};
$("bcSave").onclick=function(){if(DL)DL.save({filename:cur.ref+"-label.svg",data:barcode(cur.ref)}).catch(function(){})};
$("bcPrint").onclick=function(){$("lbl").innerHTML='<div style="font:16px sans-serif"><b>'+esc(cur.subject)+'</b><div style="margin-bottom:8px">'+cur.section+' · '+cur.type+' · '+esc(cur.admin)+'</div>'+barcode(cur.ref)+'</div>';try{window.print()}catch(e){}};
$("q").addEventListener("keydown",function(e){if(e.key=="Enter"){var v=this.value.trim().toUpperCase(),m=data.filter(function(l){return l.ref.toUpperCase()==v})[0];if(m)openView(m.id)}});
function buildEmGrid(){$("emGrid").innerHTML=ADMINS.filter(function(a){return !NORECV[a]}).map(function(a){return'<div><label>'+a+' email</label><input data-em="'+a+'" type="email" value="'+esc(EM[a]||"")+'"></div>'}).join("")}
function setMailHint(){var e=$("emHint");if(e)e.textContent=MAILEN?"Notifications are emailed automatically to the addresses above, and also stay in this list.":"Each notification opens in your mail app. Sending automatically needs a server."}
buildEmGrid();
$("emGrid").addEventListener("input",function(e){EM[e.target.dataset.em]=e.target.value.trim();try{localStorage.setItem("lt_em",JSON.stringify(EM))}catch(x){}if(API){Q.dc.em=1;qSave();pushSoon()}});
document.addEventListener("click",function(e){var m=e.target.closest("[data-mail]"),r=e.target.closest("[data-read]");
  if(m){var o=outbox.filter(function(x){return x.id==m.dataset.mail})[0],to=o&&EM[o.to];if(!to){m.textContent="Add email above";return}
    o.sent=true;saveOb();renderNotes();window.location.href="mailto:"+encodeURIComponent(to)+"?subject="+encodeURIComponent(o.sub)+"&body="+encodeURIComponent(o.body)}
  if(r){var q=outbox.filter(function(x){return x.id==r.dataset.read})[0];if(q){q.read=true;saveOb();renderNotes()}}
  if(!m&&!r){var op=e.target.closest("[data-open]");if(op){var o=outbox.filter(function(x){return x.id==op.dataset.open})[0];if(o){var t=data.filter(function(l){return o.lid?String(l.id)==String(o.lid):(l.ref&&o.sub.indexOf(l.ref)>-1)})[0];if(t)openView(t.id)}}}});

function makePdf(l){
  var J=window.jspdf&&window.jspdf.jsPDF;if(!J)return null;
  var d=new J({unit:"mm",format:"a4"}),W=210,M=16,y=0,LH=5.6,n=Date.now();
  function T(x){return String(x).replace(/[\u202f\u00a0]/g," ")}
  function pf(ms){return ms?T(fmt(ms)):"-"}
  function chk(h){if(y+h>280){d.addPage();y=18}}
  function sinBlock(t,sz,b,col,x,w){var L=sinImg(T(t),sz,b,col,w,LH);chk(L.length*LH);L.forEach(function(g,j){d.addImage(g.u,"PNG",x,y+j*LH-0.74*g.h,g.w,g.h)});y+=L.length*LH}
  function txt(t,sz,b,col,x,w){if(SIN.test(t)){sinBlock(t,sz,b,col,x,w);return}d.setFont("helvetica",b?"bold":"normal");d.setFontSize(sz);d.setTextColor.apply(d,col);var a=d.splitTextToSize(T(t),w);chk(a.length*LH);d.text(a,x,y);y+=a.length*LH}
  function head(t){y+=4;chk(14);txt(t,12,true,[47,91,234],M,W-2*M);d.setDrawColor(210,216,230);d.line(M,y-3.5,W-M,y-3.5);y+=1}
  function kv(k,v){if(SIN.test(String(v))){d.setFont("helvetica","bold");d.setFontSize(10);d.setTextColor(102,112,138);var SL=sinImg(T(v),10,false,[20,33,61],W-2*M-46,LH);chk(SL.length*LH);d.text(k,M,y);SL.forEach(function(g,j){d.addImage(g.u,"PNG",M+46,y+j*LH-0.74*g.h,g.w,g.h)});y+=SL.length*LH;return}d.setFont("helvetica","normal");d.setFontSize(10);var a=d.splitTextToSize(T(v),W-2*M-46);chk(a.length*LH);d.setFont("helvetica","bold");d.setTextColor(102,112,138);d.text(k,M,y);d.setFont("helvetica","normal");d.setTextColor(20,33,61);d.text(a,M+46,y);y+=a.length*LH}
  d.setFillColor(11,27,58);d.rect(0,0,W,28,"F");
  d.setTextColor(255,255,255);d.setFont("helvetica","bold");d.setFontSize(17);d.text("Letter Progress Report",M,14);
  d.setFont("helvetica","normal");d.setFontSize(9);d.text("Generated "+pf(n)+" by "+T(me()),M,21);
  y=40;txt(l.ref,18,true,[20,33,61],M,W-2*M);txt(l.subject,12,false,[20,33,61],M,W-2*M);y+=3;
  var x=M,bh=14;chk(bh+10);d.setFillColor(0,0,0);var s2="*"+l.ref.toUpperCase()+"*";
  for(var i=0;i<s2.length;i++){var pt=C39[s2[i]];if(!pt)continue;for(var j=0;j<9;j++){var w=pt[j]=="w"?0.9:0.35;if(j%2==0)d.rect(x,y,w,bh,"F");x+=w}x+=0.35}
  y+=bh+4;d.setFont("courier","normal");d.setFontSize(9);d.setTextColor(20,33,61);d.text(l.ref,M,y);y+=4;
  head("Details");
  var byId={};data.forEach(function(z){byId[z.id]=z});
  kv("Serial no.",l.serial||"-");kv("Reference no.",l.refNo||"-");kv("Received institution",l.institution||"-");kv("Type",l.type);kv("Section",l.section);kv("Stage",l.status);kv("Assigned admin",l.admin);
  kv("Started",pf(l.start));kv("Due",pf(dueOf(l)));kv("Completed",l.end?pf(l.end):"Not completed yet");
  kv("Time taken",dur(l.start,l.end||n)+(l.end?"":" so far"));
  if(isOpen(l)&&n>dueOf(l))kv("Overdue","Yes, "+Math.floor((n-dueOf(l))/D)+" day(s)");
  kv("Approval",l.appr=="Pending"?"Waiting for "+l.approver:l.appr?l.appr+" by "+l.approver+(l.apprNote?" - "+l.apprNote:""):"Not requested");
  if(l.returned)kv("Returned",pf(l.returned.at)+" - "+l.returned.reason);
  var lk=[];if(byId[l.link])lk.push("In reply to "+byId[l.link].ref);data.filter(function(z){return z.link==l.id}).forEach(function(z){lk.push("Follow-up "+z.ref)});
  kv("Linked letters",lk.length?lk.join(", "):"None");
  head("Progress timeline");
  var tl=[{at:l.start,t:"Started"}].concat(l.steps.map(function(z){return{at:z.at,t:z.t+" ("+z.by+")"}}),l.end?[{at:l.end,t:"Completed"}]:[]).sort(function(a,b){return a.at-b.at});
  tl.forEach(function(z){kv(pf(z.at),z.t)});
  if(l.emails.length){head("Emails sent");l.emails.forEach(function(z){kv(pf(z.at),"To "+z.to+" by "+z.by)})}
  var sgs=l.sigs||[],aps=l.apprs||[],stg=stagesOf(l);
  head("Stage history");stg.forEach(function(x,i){kv(pf(x.at),x.s+" - by "+x.by+" ("+dur(x.at,stg[i+1]?stg[i+1].at:(l.end||n))+")")});
  head("Approvals");if(!aps.length)kv("-","No approval records");aps.forEach(function(a){kv(pf(a.at),a.d+" - by "+a.by+(a.d=="Requested"&&a.to?" (from "+a.to+")":"")+(a.note?" - "+a.note:""))});
  head("Signatures");if(!sgs.length)kv("-","No signatures yet");sgs.forEach(function(g){kv(pf(g.at),g.role+" - "+g.by+" (ID "+g.id+")"+(g.note?" - "+g.note:""));if(g.img){try{chk(20);d.addImage(g.img,"PNG",M+46,y-1,42,17);y+=19}catch(e){}}});
  head("Complete file history");(l.ev||[]).forEach(function(a){kv(pf(a.at),a.by+": "+a.t)})
  var docs=l.files.filter(function(f){return f.doc}),imgs=l.files.filter(function(f){return!f.doc});
  if(docs.length){head("Attached documents");docs.forEach(function(f){kv(pf(f.at),f.name)})}
  if(imgs.length){head("Scanned copies");imgs.forEach(function(f){try{var ip=d.getImageProperties(f.url),k=Math.min(90/ip.width,120/ip.height),w2=ip.width*k,h2=ip.height*k;chk(h2+6);d.addImage(f.url,"JPEG",M,y,w2,h2);y+=h2+3;txt(f.name,8,false,[102,112,138],M,W-2*M);y+=2}catch(e){}})}
  var np=d.getNumberOfPages();for(var p=1;p<=np;p++){d.setPage(p);d.setFont("helvetica","normal");d.setFontSize(8);d.setTextColor(120,128,150);d.text("Page "+p+" of "+np,W/2,291,{align:"center"})}
  return d.output("arraybuffer");
}
function pdfFor(id,btn){startDownload("pdf",id,btn)}
$("pdfBtn").onclick=function(){pdfFor(cur.id,this)};
document.addEventListener("click",function(e){var b=e.target.closest("[data-pdf]");if(b)pdfFor(b.dataset.pdf,b)});

function pr(n){return PROF[n]||{}}
function disp(n){return pr(n).full||n}
function avatar(n,z){var p=pr(n),ini=(disp(n).match(/\b\w/g)||["A"]).slice(0,2).join("").toUpperCase();
  return p.photo?'<img src="'+p.photo+'" alt="" style="width:'+z+'px;height:'+z+'px;border-radius:50%;object-fit:cover;display:block">':'<span style="display:inline-grid;place-content:center;width:'+z+'px;height:'+z+'px;border-radius:50%;background:var(--brand);color:#fff;font-weight:800;font-size:'+Math.round(z*.38)+'px">'+esc(ini)+'</span>'}
function side(){if(USER){$("whoName").innerHTML='<span style="display:flex;align-items:center;gap:8px;margin-top:4px">'+avatar(USER.name,30)+'<span>'+esc(disp(USER.name))+'</span></span>';$("whoName").style.cursor="pointer";$("whoName").title="Open my profile"}}
$("whoName").onclick=function(){if(USER)show("Prof")};
function saveProf(){try{localStorage.setItem("lt_prof",JSON.stringify(PROF))}catch(e){}if(API){Q.dc.prof=1;qSave();pushSoon()}}
function pmsg(id,t,ok){var e=$(id);e.textContent=t;e.style.color=ok?"var(--ok)":"var(--bad)"}
function fillProf(){var m=me(),p=pr(m);$("pFull").value=p.full||"";$("pDesI").value=p.desig||"";$("pPhone").value=p.phone||"";$("pMail").value=p.mail||EM[m]||"";$("pStaff").value=p.staff||"";$("pOffice").value=p.office||"";$("pBio").value=p.bio||"";$("pMsg").textContent="";$("pwMsg").textContent="";applyLock()}
function renderProf(){applyCover();var m=me(),p=pr(m),n=Date.now(),mine=data.filter(function(l){return l.admin==m}),cl=mine.filter(function(l){return!isOpen(l)}),
  od=mine.filter(function(l){return isOpen(l)&&n>dueOf(l)}).length,avg=cl.length?(cl.reduce(function(a,l){return a+(l.end-l.start)},0)/cl.length/D).toFixed(1)+" d":"-";
  $("pAv").innerHTML=avatar(m,96);$("pName").textContent=disp(m);$("pDes").textContent=p.desig||"Add your designation";$("pUser").textContent=USER?"Username: "+USER.u:m;
  $("pSec").textContent=SECS.filter(function(x){return ROUTE[x]==m}).join(", ")||(NORECV[m]?"the Letter Tracking System":"No default section");
  if(NORECV[m]){$("pStats").style.display="none";$("pStats").innerHTML=""}else{$("pStats").style.display="";$("pStats").innerHTML=[["Open letters",mine.length-cl.length],["Closed",cl.length],["Overdue",od],["Avg days to close",avg]].map(function(x){return'<div class="kpi"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>'}).join("")}
  $("pAct").innerHTML=audit.filter(function(a){return a.by==m&&a.t!="Viewed"}).slice(-8).reverse().map(function(a){return'<li>'+fmt(a.at)+' · '+esc(a.ref)+' · '+esc(a.t)+'</li>'}).join("")||"<li>No activity yet</li>";
  $("pDir").innerHTML=ADMINS.map(function(a){var o=data.filter(function(l){return l.admin==a&&isOpen(l)}).length;return'<div class="tm'+(a==m?' me':'')+'" data-who="'+esc(a)+'" style="cursor:pointer" title="View profile"><div style="line-height:0">'+avatar(a,46)+'</div><div><b>'+esc(disp(a))+'</b><small>'+esc(pr(a).desig||"Administrator")+'</small><small>'+(SECS.filter(function(x){return ROUTE[x]==a}).join(", ")||(NORECV[a]?"the Letter Tracking System":"No default section"))+'</small></div><div class="n">'+o+'<small>open</small></div></div>'}).join("")}
function openMem(a){var p=pr(a),u=(USERS.filter(function(x){return x.name==a})[0]||{}).u,ac=(u&&ACC[u])||{},op=data.filter(function(l){return l.admin==a&&isOpen(l)}).length;
  $("mAv").innerHTML=avatar(a,64);$("mName").textContent=disp(a);$("mDes").textContent=p.desig||"Administrator";
  $("mChips").innerHTML=tag(ac.status||"Active")+'<span class="pchip">Responsible for <b>'+esc(SECS.filter(function(x){return ROUTE[x]==a}).join(", ")||(NORECV[a]?"the Letter Tracking System":"No default section"))+'</b></span>';
  $("mGrid").innerHTML=[["Username",u||"-"],["Email address",p.mail||EM[a]||"-"],["Phone number",p.phone||"-"],["Office",p.office||"-"],["Staff ID",p.staff||"-"],["Open letters",op],["Member since",ac.created?fd(ac.created):"-"],["Last login",ac.last?fmt(ac.last):"Never"]].map(function(x){return'<div><label>'+x[0]+'</label><div>'+esc(String(x[1]))+'</div></div>'}).join("");
  $("mBio").textContent=p.bio||"";$("dMem").showModal()}
document.addEventListener("click",function(e){var w=e.target.closest("[data-who]");if(w)openMem(w.dataset.who)});
var mbEdit=null,mbPhoto=null;
function canMem(){return !!USER&&["admin1","admin2","admin3"].indexOf(USER.u)>-1}
function mavatar(m,z){var ini=(String(m.name||"").match(/\b\w/g)||["M"]).slice(0,2).join("").toUpperCase();
  return m.photo?'<img src="'+m.photo+'" alt="" style="width:'+z+'px;height:'+z+'px;border-radius:50%;object-fit:cover;display:inline-block;vertical-align:middle;margin-right:8px">':'<span style="display:inline-grid;place-content:center;width:'+z+'px;height:'+z+'px;border-radius:50%;background:var(--brand);color:#fff;font-weight:800;font-size:'+Math.round(z*.38)+'px;vertical-align:middle;margin-right:8px">'+esc(ini)+'</span>'}
function drawMbAv(){$("mbAv").innerHTML=mavatar({photo:mbPhoto,name:$("mbName").value.trim()},56)}
function renderMem(){var sel=$("mbDept").value;$("mbDept").innerHTML='<option value="">- Select section -</option>'+SECS.map(function(x){return'<option>'+esc(x)+'</option>'}).join("");$("mbDept").value=sel;drawMbAv();
  $("mbForm").style.display=canMem()?"":"none";
  var list=MEMB.slice().sort(function(a,b){return String(a.name).localeCompare(String(b.name))});
  $("mbRows").innerHTML=list.map(function(m){return'<tr><td>'+mavatar(m,34)+'<b>'+esc(m.name)+'</b></td><td>'+esc(m.staff||"-")+'</td><td>'+esc(m.desig||"-")+'</td><td>'+esc(m.dept||"-")+'</td><td>'+esc(m.phone||"-")+'</td><td>'+esc(m.mail||"-")+'</td><td style="white-space:nowrap">'+(canMem()?'<button class="btn ghost" data-medit="'+esc(m.id)+'" type="button">Edit</button> <button class="btn ghost" data-mdel="'+esc(m.id)+'" type="button">Delete</button>':"")+'</td></tr>'}).join("");
  $("mbEmpty").hidden=!!list.length}
function mbClear(){mbEdit=null;mbPhoto=null;$("mbH").textContent="Add member";$("mbCancel").hidden=true;$("mbSave").textContent="Save member";["mbName","mbStaff","mbDesig","mbPhone","mbMail","mbNote"].forEach(function(i){$(i).value=""});$("mbDept").value="";$("mbMsg").textContent="";drawMbAv()}
$("mbName").oninput=drawMbAv;
$("mbPic").onchange=function(){var f=this.files[0],el=this;if(!f)return;if(!canMem()){pmsg("mbMsg","Only Admin 1-3 can manage members.");el.value="";return}openCrop(f,function(url){mbPhoto=url;drawMbAv()});el.value=""};
$("mbSave").onclick=function(){if(!canMem()){pmsg("mbMsg","Only Admin 1-3 can manage members.");return}
  var name=$("mbName").value.trim(),mail=$("mbMail").value.trim();
  if(!name){pmsg("mbMsg","Enter the member name.");return}if(mail&&mail.indexOf("@")<1){pmsg("mbMsg","Enter a valid email address.");return}
  var rec={id:mbEdit||Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),name:name,staff:$("mbStaff").value.trim(),desig:$("mbDesig").value.trim(),dept:$("mbDept").value,phone:$("mbPhone").value.trim(),mail:mail,note:$("mbNote").value.trim()};
  if(mbPhoto)rec.photo=mbPhoto;
  if(mbEdit){var i=-1;MEMB.forEach(function(m,k){if(m.id==mbEdit)i=k});if(i>-1)MEMB[i]=rec;else MEMB.push(rec)}else MEMB.push(rec);
  saveMem();renderMem();mbClear();pmsg("mbMsg","Member saved.",1)};
$("mbCancel").onclick=mbClear;
document.addEventListener("click",function(e){var b=e.target.closest("[data-medit]");if(b){if(!canMem())return;var m=MEMB.filter(function(x){return x.id==b.dataset.medit})[0];if(!m)return;
  mbEdit=m.id;mbPhoto=m.photo||null;$("mbH").textContent="Edit member";$("mbCancel").hidden=false;$("mbSave").textContent="Update member";
  $("mbName").value=m.name||"";$("mbStaff").value=m.staff||"";$("mbDesig").value=m.desig||"";$("mbDept").value=m.dept||"";$("mbPhone").value=m.phone||"";$("mbMail").value=m.mail||"";$("mbNote").value=m.note||"";$("mbMsg").textContent="";drawMbAv();
  $("vMem").scrollIntoView({behavior:"smooth",block:"start"});return}
  var d=e.target.closest("[data-mdel]");if(d){if(!canMem())return;var x=MEMB.filter(function(k){return k.id==d.dataset.mdel})[0];if(!x)return;
    if(!confirm('Remove "'+x.name+'" from the members list?'))return;MEMB=MEMB.filter(function(k){return k.id!=x.id});if(mbEdit==x.id)mbClear();saveMem();renderMem()}});
$("pSave").onclick=function(){if(!needAuth("pMsg"))return;var m=me(),mail=$("pMail").value.trim();if(mail&&mail.indexOf("@")<1){pmsg("pMsg","Enter a valid email address.");return}
  var p=PROF[m]=PROF[m]||{};p.full=$("pFull").value.trim();p.desig=$("pDesI").value.trim();p.phone=$("pPhone").value.trim();p.mail=mail;p.staff=$("pStaff").value.trim();p.office=$("pOffice").value.trim();p.bio=$("pBio").value.trim();
  EM[m]=mail;try{localStorage.setItem("lt_em",JSON.stringify(EM))}catch(e){}var ei=document.querySelector('[data-em="'+m+'"]');if(ei)ei.value=mail;
  saveProf();side();renderProf();slog("Updated profile");drawAcct();pmsg("pMsg","Profile saved.",1)};
$("pRm").onclick=function(){if(!needAuth("pMsg"))return;var p=PROF[me()];if(p){delete p.photo;saveProf();side();renderProf()}};
$("pPhoto").onchange=function(){var f=this.files[0],el=this;if(!f)return;if(!needAuth("pMsg")){el.value="";return}openCrop(f);el.value=""};
$("pwSave").onclick=function(){var o=$("pwOld").value,a=$("pwNew").value,b=$("pwNew2").value;
  if(a.length<8){pmsg("pwMsg","New password must be at least 8 characters.");return}
  if(a!=b){pmsg("pwMsg","New passwords do not match.");return}
  if(a==o){pmsg("pwMsg","Choose a password different from the current one.");return}
  if(API){api("/functions/v1/app?action=setpw",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"setpw",o:o,n:a})}).then(function(r){return r.json()}).then(function(j){
    if(j.ok){$("pwOld").value=$("pwNew").value=$("pwNew2").value="";pmsg("pwMsg","Password updated. Use it next time you sign in.",1)}
    else pmsg("pwMsg",j.error=="wrong_password"?"Current password is incorrect.":"Could not update password.")}).catch(function(){pmsg("pwMsg","Could not reach the server.")});return}
  if(!window.crypto||!crypto.subtle){pmsg("pwMsg","Not supported in this browser.");return}
  sha(o).then(function(h){if(h!=(PW[USER.u]||USER.h)){pmsg("pwMsg","Current password is incorrect.");return}
    return sha(a).then(function(nh){PW[USER.u]=nh;try{localStorage.setItem("lt_pw",JSON.stringify(PW))}catch(e){}$("pwOld").value=$("pwNew").value=$("pwNew2").value="";slog("Changed password");secNote(USER,"Your password was changed");pmsg("pwMsg","Password updated. Use it next time you sign in.",1)})})};

function acc(u){var a=ACC[u];if(!a)a=ACC[u]={created:Date.now(),status:"Active",last:null,prev:null,tfa:null,sess:[],hist:[],sec:[],perms:{},prefs:{}};
  var full=u=="admin1";PL.forEach(function(p){if(a.perms[p[0]]===undefined)a.perms[p[0]]=full||["letters","analytics","alerts","reports","sign"].indexOf(p[0])>-1});
  var f=a.prefs;f.theme=f.theme||"auto";f.lang=f.lang||"en";f.tz=f.tz||"Asia/Colombo";f.scope=f.scope||"all";f.n=f.n||{};f.dash=f.dash||{};return a}
function sa(){try{localStorage.setItem("lt_acc",JSON.stringify(ACC))}catch(e){}if(API){Q.dc.acc=1;qSave();pushSoon()}}
function slog(t,by){var se={sid:Date.now()+"-"+Math.random().toString(36).slice(2,8),at:Date.now(),by:by||me(),t:t};SYS.push(se);if(SYS.length>500)SYS.shift();try{localStorage.setItem("lt_sys",JSON.stringify(SYS))}catch(e){}if(API){Q.sy.push(se);qSave();pushSoon()}}
function can(p){return USER?!!acc(USER.u).perms[p]:false}
function dev(){var u=navigator.userAgent,b=/Edg\//.test(u)?"Edge":/Firefox\//.test(u)?"Firefox":/Chrome\//.test(u)?"Chrome":/Safari\//.test(u)?"Safari":"Browser",o=/Windows/.test(u)?"Windows":/Android/.test(u)?"Android":/iPhone|iPad/.test(u)?"iOS":/Mac/.test(u)?"macOS":/Linux/.test(u)?"Linux":"unknown OS";return b+" on "+o}
function secNote(u,t){var a=acc(u.u);a.sec.push({at:Date.now(),t:t});if(a.sec.length>20)a.sec.shift();sa();notify(u.name,"Security alert: "+t,t)}
function failRec(un){var u=USERS.filter(function(x){return x.u==un})[0];if(!u)return;var a=acc(u.u);a.hist.push({at:Date.now(),ok:false,m:"Wrong password or code",d:dev()});if(a.hist.length>20)a.hist.shift();sa();slog("Failed sign-in attempt",u.name);if(fails==3)secNote(u,"3 failed sign-in attempts on your account")}
function startSess(){var a=acc(USER.u);try{SID=sessionStorage.getItem("lt_sid")}catch(e){}
  if(!SID||!a.sess.some(function(x){return x.id==SID})){SID=Math.random().toString(36).slice(2);a.sess.push({id:SID,dev:dev(),at:Date.now()});if(a.sess.length>8)a.sess.shift();try{sessionStorage.setItem("lt_sid",SID)}catch(e){}}sa()}
function endSess(){AUTHV=0;if(!USER)return;var a=acc(USER.u);a.sess=a.sess.filter(function(x){return x.id!=SID});sa();slog("Signed out");try{sessionStorage.removeItem("lt_sid")}catch(e){}SID=null}
function chkSess(){if(!USER||!SID)return;try{var a=JSON.parse(localStorage.getItem("lt_acc")||"{}")[USER.u];if(a&&!a.sess.some(function(x){return x.id==SID}))$("out").click()}catch(e){}}
setInterval(chkSess,4000);window.addEventListener("storage",function(e){if(e.key=="lt_acc"){try{ACC=JSON.parse(e.newValue||"{}")}catch(x){}chkSess()}});
// TOTP (RFC 6238)
var B32="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function newSecret(){var a=new Uint8Array(10),bits="",o="";crypto.getRandomValues(a);a.forEach(function(b){bits+=("00000000"+b.toString(2)).slice(-8)});for(var i=0;i<80;i+=5)o+=B32[parseInt(bits.substr(i,5),2)];return o}
function b32dec(t){var bits="",o=[];for(var i=0;i<t.length;i++)bits+=("00000"+B32.indexOf(t[i]).toString(2)).slice(-5);for(i=0;i+8<=bits.length;i+=8)o.push(parseInt(bits.substr(i,8),2));return new Uint8Array(o)}
function totp(sec,c){var m=new ArrayBuffer(8),v=new DataView(m);v.setUint32(0,Math.floor(c/4294967296));v.setUint32(4,c>>>0);
  return crypto.subtle.importKey("raw",b32dec(sec),{name:"HMAC",hash:"SHA-1"},false,["sign"]).then(function(k){return crypto.subtle.sign("HMAC",k,m)}).then(function(g){var h=new Uint8Array(g),o=h[19]&15,n=(((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])%1e6;return String(n).padStart(6,"0")})}
function tOk(sec,code){var c=Math.floor(Date.now()/3e4);return Promise.all([c-1,c,c+1].map(function(x){return totp(sec,x)})).then(function(a){return/^\d{6}$/.test(code)&&a.indexOf(code)>-1})}
function done(u,m){var a=acc(u.u),d=dev(),isNew=a.hist.some(function(h){return h.ok})&&!a.hist.some(function(h){return h.ok&&h.d==d});
  fails=0;$("lp").value="";$("lc").value="";$("lcBox").hidden=true;a.prev=a.last;a.last=Date.now();a.hist.push({at:Date.now(),ok:true,m:m,d:d});if(a.hist.length>20)a.hist.shift();sa();enter(u);slog("Logged in ("+m+")");if(isNew)secNote(u,"Sign-in from a new device: "+d)}
function login2(u){var a=acc(u.u);
  if(a.status!="Active"){err("This account is inactive. Ask an administrator to activate it.");slog("Blocked sign-in to inactive account",u.name);return}
  if(!a.tfa){done(u,"Password");return}
  if($("lcBox").hidden){$("lcBox").hidden=false;$("lc").focus();err("Enter the 6-digit code from your authenticator app.");return}
  tOk(a.tfa,$("lc").value.trim()).then(function(ok){if(ok)done(u,"Password + 2FA");else{fails++;failRec(u.u);err("Incorrect code.");$("lc").value=""}})}
// permissions and preferences
function applyPerms(){if(!USER)return;var B=document.body.classList;B.toggle("noRep",!can("reports"));B.toggle("noLet",!can("letters"));
  $("xlsBtn").hidden=!can("reports");$("rptPdfBtn").hidden=!can("reports");$("prtBtn").hidden=!can("reports");document.querySelector('.nav[data-v="Stats"]').hidden=!can("analytics");$("esc").parentNode.hidden=!can("alerts")}
function applyPrefs(){var p=acc(USER.u).prefs,r=document.documentElement,d=p.dash;
  if(p.theme=="auto")r.removeAttribute("data-theme");else r.setAttribute("data-theme",p.theme);if(p.accent)r.style.setProperty("--brand",p.accent);else r.style.removeProperty("--brand");TZ=p.tz;LANG=p.lang;scope=p.scope;$("scope").value=scope;
  var X={chart:$("cols").parentNode,donut:$("donut").parentNode.parentNode,esc:$("esc").parentNode,att:$("att").parentNode,feed:$("feed").parentNode,load:$("load").parentNode,banner:document.querySelector(".hero")};
  for(var k in X)X[k].style.display=d[k]===false?"none":"";
  var t=T9[LANG]||T9.en;document.querySelectorAll(".nav").forEach(function(b){b.firstChild.nodeValue=t[b.dataset.v]+(b.dataset.v=="Notes"?" ":"")});$("newBtn").textContent=t.New;$("out").textContent=t.Out;$("ttl").textContent=t[view]||$("ttl").textContent}
// account page
function drawAcct(){if(!USER)return;var a=acc(USER.u),m=USER.name,p=pr(m);
  var inf=[["Username",USER.u],["Role",/^admin[1-9]$/.test(USER.u)?"Administrator":"Member"],["Staff ID",mk("staff",p.staff)],["Office",p.office||"-"],["Account status",""],["Email address",mk("mail",p.mail||EM[m])],["Phone number",mk("phone",p.phone)],["Last login",a.prev?fmt(a.prev):"First sign-in"],["This session started",fmt(a.last)],["Account created",fmt(a.created)]];
  $("pInfo").innerHTML=inf.map(function(x){return'<div><label>'+x[0]+'</label><div>'+(x[0]=="Account status"?tag(a.status):esc(x[1]))+'</div></div>'}).join("");
  $("pStatus").innerHTML=tag(a.status);drawScore();drawExtras();drawAuth();drawHeat();drawQueue();drawAcc();drawTfa();drawSess();drawPerm();drawPref();drawAct();
  $("secNotes").innerHTML=a.sec.slice().reverse().map(function(x){return'<li>'+fmt(x.at)+' · '+esc(x.t)+'</li>'}).join("")||"<li>No security alerts</li>";
  $("hist").innerHTML=a.hist.slice().reverse().map(function(h){return'<tr><td>'+fmt(h.at)+'</td><td>'+(h.ok?'<span class="tag Closed">Success</span>':'<span class="tag" style="--c:var(--bad)">Failed</span>')+'</td><td>'+esc(h.m)+'</td><td>'+esc(h.d)+'</td></tr>'}).join("")||'<tr><td colspan="4" class="empty">No sign-ins recorded.</td></tr>'}
function drawTfa(){var a=acc(USER.u),b=$("tfaBox");
  if(a.tfa){b.innerHTML='<p style="margin:0 0 10px">Two-factor authentication is <b style="color:var(--ok)">on</b>. Sign-in asks for a code from your authenticator app.</p><div class="grid"><div><label for="tfaOff">Current code</label><input id="tfaOff" inputmode="numeric" maxlength="6"></div><div style="align-self:end"><button class="btn ghost" id="tfaDis" type="button">Turn off</button></div></div><p class="err" id="tfaMsg"></p>';return}
  if(TF){b.innerHTML='<p style="margin:0 0 10px">In your authenticator app (Google or Microsoft Authenticator) choose <b>Enter a setup key</b>. Account: <b>'+esc(USER.u)+'</b>. Key: <b style="font-family:monospace;letter-spacing:1px">'+TF.match(/.{4}/g).join(" ")+'</b>. Type: time-based. Then enter the 6-digit code it shows.</p><div class="grid"><div><label for="tfaIn">6-digit code</label><input id="tfaIn" inputmode="numeric" maxlength="6"></div><div style="align-self:end"><button class="btn" id="tfaOk" type="button">Verify and turn on</button></div></div><p class="err" id="tfaMsg"></p>';return}
  b.innerHTML='<p style="margin:0 0 10px">Add a second step at sign-in using an authenticator app.</p><button class="btn" id="tfaOn" type="button">Set up 2FA</button><p class="err" id="tfaMsg"></p>'}
function drawSess(){var a=acc(USER.u);$("sessList").innerHTML=a.sess.slice().reverse().map(function(x){return'<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)"><div><b>'+esc(x.dev)+'</b><div style="color:var(--mute);font-size:13px">Signed in '+fmt(x.at)+'</div></div>'+(x.id==SID?'<span class="tag Closed">This device</span>':'<button class="btn ghost" data-ss="'+x.id+'" type="button">Sign out</button>')+'</div>'}).join("")+(a.sess.length>1?'<div class="row2"><button class="btn ghost" id="ssAll" type="button">Sign out all other devices</button></div>':'')+'<p style="color:var(--mute);margin:10px 0 0;font-size:12.5px">Sessions are tracked in this browser only. Tracking across different computers needs a server.</p>'}
/* ---- member accounts ---- */
function genPw(){var A="ABCDEFGHJKLMNPQRSTUVWXYZ",a="abcdefghijkmnpqrstuvwxyz",d="23456789",r=function(s){return s[Math.floor(Math.random()*s.length)]};return "Pp"+r(d)+r(d)+r(d)+r(d)+"@"+r(A)+r(a)+r(a)+r(d)}
function umsg(t,ok){pmsg("umMsg",t,ok);$("umAdd").disabled=false}
function addMember(){var b=$("umAdd"),u=($("umId").value||"").trim(),nm=($("umName").value||"").trim(),pw=$("umPw").value||"",key=u.toLowerCase();
  if(!u||!nm){umsg("Enter a staff ID and a name.");return}
  if(pw.length<8){umsg("Use at least 8 characters for the initial password.");return}
  if(/^admin[1-9]$/.test(key)){umsg("That username is reserved for administrators.");return}
  if(!/^[a-z0-9][a-z0-9.\/_-]{1,39}$/.test(key)){umsg("Staff ID may use letters, numbers and . / _ - only.");return}
  if(USERS.filter(function(x){return x.u==key})[0]){umsg("An account with that staff ID already exists.");return}
  b.disabled=true;
  if(API){api("/functions/v1/app?action=newuser",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"newuser",u:key,name:nm,pw:pw})}).then(function(r){return r.json().then(function(j){return{j:j,r:r}})}).then(function(o){var j=o.j;
    if(!j||!j.ok){umsg(j&&j.error=="user_exists"?"That account already exists.":j&&j.error=="forbidden"?"You do not have user management access.":"Could not create the account. Try again.");return}
    setUsers(j.users||[]);acc(j.u);umsg("Account created for "+j.name+" — username "+j.u.toUpperCase()+". Hand over the password and ask them to change it.",1);
    $("umId").value="";$("umName").value="";$("umPw").value="";drawPerm();return}).catch(function(){umsg("Cannot reach the shared server.")});return}
  USERS.push({u:key,name:nm,h:""});ADMINS.push(nm);try{fillAdmins()}catch(e){}
  sha(pw).then(function(h){PW[key]=h;try{localStorage.setItem("lt_pw",JSON.stringify(PW))}catch(e){}});
  acc(key);sa();umsg("Account created for "+nm+" — username "+key.toUpperCase()+".",1);drawPerm()}
function drawPerm(){var a=acc(USER.u),cu=can("users");
  $("permMine").innerHTML=PL.map(function(x){var on=a.perms[x[0]];return'<span class="tag '+(on?'Closed':'Created')+'" style="margin:0 6px 6px 0">'+x[1]+(on?'':' (no access)')+'</span>'}).join("");
  $("permTbl").innerHTML='<thead><tr><th>Permission</th>'+USERS.map(function(u){return'<th>'+u.name+'</th>'}).join("")+'</tr></thead><tbody>'+PL.map(function(x){return'<tr><td>'+x[1]+'</td>'+USERS.map(function(u){return'<td><input type="checkbox" style="width:auto" data-pu="'+u.u+'" data-pp="'+x[0]+'"'+(acc(u.u).perms[x[0]]?' checked':'')+((!cu||(u.u==USER.u&&x[0]=="users"))?' disabled':'')+'></td>'}).join("")+'</tr>'}).join("")+'</tbody>';
  $("umBox").hidden=!cu;
  var mu=memFilter(),mpg=memPage(memSort(mu));
  $("umTbl").innerHTML='<thead><tr><th class="sk" data-mk="name">Account</th><th class="sk" data-mk="u">Username</th><th class="sk" data-mk="role">Role</th><th class="sk" data-mk="status">Status</th><th class="sk" data-mk="last">Last login</th><th></th></tr></thead><tbody>'+mpg.rows.map(function(u){var x=acc(u.u),me2=u.u==USER.u,ad=/^admin[1-9]$/.test(u.u);return'<tr><td>'+u.name+'</td><td>'+(ad?u.u:u.u.toUpperCase())+'</td><td>'+(ad?'<span class="tag Created">Admin</span>':'<span class="tag Closed">Member</span>')+(x.pw_tmp?' <span class="tag In Review">Needs new password</span>':'')+'</td><td>'+tag(x.status)+'</td><td>'+(x.last?fmt(x.last):"Never")+'</td><td style="white-space:nowrap">'+(me2?'':'<button class="btn ghost" data-ust="'+u.u+'" type="button">'+(x.status=="Active"?"Deactivate":"Activate")+'</button> ')+'<button class="btn ghost" data-urp="'+u.u+'" type="button">Reset password</button></td></tr>'}).join("")+'</tbody>';
  drawPager("umPager",mu.length,mpg,MS,"account");
  var uc=$("umCount");if(uc)uc.textContent=mu.length==USERS.length?USERS.length+" accounts":mu.length+" of "+USERS.length+" accounts";
  $("setBox").innerHTML=can("settings")?'<h2>System settings</h2><div class="grid"><div><label for="setLate">Default days until a letter is due</label><input id="setLate" type="number" min="1" max="30" value="'+LATE+'"></div><div><label for="setEsc">Escalate after days overdue</label><input id="setEsc" type="number" min="1" max="14" value="'+ESC+'"></div></div><div class="row2"><button class="btn" id="setSave" type="button">Save settings</button></div><p class="err" id="setMsg"></p>':'<h2>System settings</h2><p style="color:var(--mute)">You do not have permission to change system settings.</p>';
  $("bkBox").innerHTML=can("backup")?'<h2>Backup and restore</h2><div class="row2" style="margin:0 0 12px"><button class="btn" id="bkDl" type="button"'+(DL?'':' disabled')+'>Download backup</button></div><label for="bkIn">Restore from a backup file</label><input id="bkIn" type="file" accept=".json,application/json"><label class="chk"><input type="checkbox" id="bkOk">I understand this replaces current letters</label><p class="err" id="bkMsg"></p>':'<h2>Backup and restore</h2><p style="color:var(--mute)">You do not have permission to back up or restore data.</p>'}
function drawPref(){var p=acc(USER.u).prefs;$("prTheme").value=p.theme;$("prLang").value=p.lang;
  $("prTz").innerHTML=["Asia/Colombo","Asia/Kolkata","Asia/Dubai","Asia/Singapore","UTC","Europe/London","America/New_York"].map(function(z){return'<option'+(z==p.tz?' selected':'')+'>'+z+'</option>'}).join("");
  $("prScope").innerHTML=$("scope").innerHTML;$("prScope").value=p.scope;
  $("prNot").innerHTML=NP.map(function(x){return'<label class="chk"><input type="checkbox" data-pn="'+x[0]+'"'+(p.n[x[0]]===false?'':' checked')+'>'+x[1]+'</label>'}).join("");
  $("prDash").innerHTML=DP.map(function(x){return'<label class="chk"><input type="checkbox" data-pd="'+x[0]+'"'+(p.dash[x[0]]===false?'':' checked')+'>'+x[1]+'</label>'}).join("")}
function drawAct(){var all=can("users");$("actAllBox").hidden=!all;var sh=all&&$("actAll").checked;
  $("myLog").innerHTML=SYS.filter(function(x){return sh||x.by==USER.name}).slice().reverse().slice(0,60).map(function(x){return'<tr><td>'+fmt(x.at)+'</td><td>'+esc(x.by)+'</td><td>'+esc(x.t)+'</td></tr>'}).join("")||'<tr><td colspan="3" class="empty">No activity yet.</td></tr>'}
document.addEventListener("click",function(e){var t=e.target,b;
  if((b=t.closest("#pTabs button"))){document.querySelectorAll("#pTabs button").forEach(function(x){x.classList.toggle("on",x==b)});["profile","sec","perm","pref","act"].forEach(function(k){$("pt-"+k).hidden=k!=b.dataset.pt});return}
  if(!USER)return;var a=acc(USER.u);
  if(t.id=="tfaOn"){TF=newSecret();drawTfa();return}
  if(t.id=="tfaOk"){tOk(TF,$("tfaIn").value.trim()).then(function(ok){if(!ok){pmsg("tfaMsg","Incorrect code. Try again.");return}a.tfa=TF;TF=null;sa();slog("Turned on two-factor authentication");secNote(USER,"Two-factor authentication turned on");drawAcct()});return}
  if(t.id=="tfaDis"){tOk(a.tfa,$("tfaOff").value.trim()).then(function(ok){if(!ok){pmsg("tfaMsg","Incorrect code.");return}a.tfa=null;sa();slog("Turned off two-factor authentication");secNote(USER,"Two-factor authentication turned off");drawAcct()});return}
  if((b=t.closest("[data-ss]"))){a.sess=a.sess.filter(function(x){return x.id!=b.dataset.ss});sa();slog("Signed out another device");drawSess();return}
  if(t.id=="ssAll"){a.sess=a.sess.filter(function(x){return x.id==SID});sa();slog("Signed out all other devices");drawSess();return}
  if((b=t.closest("[data-ust]"))&&can("users")){var u=USERS.filter(function(x){return x.u==b.dataset.ust})[0],x=acc(u.u);var toSt=x.status=="Active"?"Inactive":"Active";
    if(API){api("/functions/v1/app?action=setstatus",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"setstatus",u:u.u,st:toSt})}).then(function(r){return r.json()}).then(function(j){
      if(j.ok){ACC=j.acc||ACC;try{localStorage.setItem("lt_acc",JSON.stringify(ACC))}catch(e){}drawPerm()}else pmsg("setMsg","Could not update the user.")}).catch(function(){});return}
    x.status=toSt;if(x.status=="Inactive")x.sess=[];sa();slog((x.status=="Active"?"Activated":"Deactivated")+" user "+u.u);secNote(u,"Your account was "+(x.status=="Active"?"activated":"deactivated")+" by "+USER.name);drawPerm();return}
  if(t.id=="umGen"){$("umPw").value=genPw();$("umPw").focus();return}
  if(t.id=="umAdd"){addMember();return}
  if((b=t.closest("[data-urp]"))&&can("users")){var u2=USERS.filter(function(x){return x.u==b.dataset.urp})[0];
    if(API){api("/functions/v1/app?action=resetpw",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"resetpw",u:u2.u})}).then(function(r){return r.json()}).then(function(j){if(j.ok){b.textContent="Reset done";if(j.pw)pmsg("setMsg","Temporary password for "+u2.u.toUpperCase()+": "+j.pw,1)}}).catch(function(){});return}
    if(/^admin[1-9]$/.test(u2.u)){delete PW[u2.u];try{localStorage.setItem("lt_pw",JSON.stringify(PW))}catch(x){}pmsg("setMsg","Password for "+u2.u+" is back to Admin"+u2.u.slice(5)+"@2026.",1)}
    else{var tp=genPw();sha(tp).then(function(h){PW[u2.u]=h;try{localStorage.setItem("lt_pw",JSON.stringify(PW))}catch(x){}});pmsg("setMsg","Temporary password for "+u2.u.toUpperCase()+": "+tp,1)}
    slog("Reset password of "+u2.u);secNote(u2,"Your password was reset by "+USER.name);b.textContent="Reset done";return}
  if(t.id=="setSave"&&can("settings")){LATE=Math.max(1,Math.min(30,+$("setLate").value||3));ESC=Math.max(1,Math.min(14,+$("setEsc").value||2));try{localStorage.setItem("lt_set",JSON.stringify({late:LATE,esc:ESC}))}catch(x){}if(API){Q.dc.set=1;qSave();pushSoon()}slog("Updated settings: due in "+LATE+" days, escalate after "+ESC+" days");render();pmsg("setMsg","Settings saved.",1);return}
  if(t.id=="bkDl"&&can("backup")&&DL){DL.save({filename:"letter-tracker-backup-"+new Date().toISOString().slice(0,10)+".json",data:JSON.stringify({v:1,at:Date.now(),by:USER.name,data:data,audit:audit,outbox:outbox,EM:EM,PROF:PROF,SYS:SYS,set:{late:LATE,esc:ESC}})}).then(function(){slog("Downloaded backup")}).catch(function(){});return}});
document.addEventListener("change",function(e){var t=e.target;if(!USER)return;
  if(t.dataset.pp&&can("users")){var u=USERS.filter(function(x){return x.u==t.dataset.pu})[0],lb=PL.filter(function(x){return x[0]==t.dataset.pp})[0][1];acc(u.u).perms[t.dataset.pp]=t.checked;sa();slog("Changed permission '"+lb+"' for "+u.u+": "+(t.checked?"granted":"revoked"));applyPerms();return}
  if(t.dataset.pn||t.dataset.pd||/^pr(Theme|Lang|Tz|Scope)$/.test(t.id)){var p=acc(USER.u).prefs;if(t.dataset.pn)p.n[t.dataset.pn]=t.checked;else if(t.dataset.pd)p.dash[t.dataset.pd]=t.checked;else{p.theme=$("prTheme").value;p.lang=$("prLang").value;p.tz=$("prTz").value;p.scope=$("prScope").value}
    sa();slog("Updated preferences");applyPrefs();render();return}
  if(t.id=="actAll"){drawAct();return}
  if(t.id=="bkIn"&&can("backup")){var f=t.files[0];t.value="";if(!f)return;if(!$("bkOk").checked){pmsg("bkMsg","Tick the box to confirm the restore.");return}
    var rd=new FileReader();rd.onload=function(){try{var o=JSON.parse(rd.result);if(!Array.isArray(o.data))throw 0;
      if(API){api("/functions/v1/app?action=restore",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"restore",data:o.data,audit:o.audit||[],outbox:o.outbox||[],em:o.EM||{},prof:o.PROF||{},set:o.set||null})}).then(function(r){return r.json()}).then(function(j){
        if(j.ok){pmsg("bkMsg","Restoring to the shared system…",1);fetchSnap().then(function(j2){if(j2){applySnap(j2);pmsg("bkMsg","Backup restored: "+data.length+" letters.",1)}})}
        else pmsg("bkMsg",j.error=="forbidden"?"You do not have permission to restore.":"Restore failed on the server.")}).catch(function(){pmsg("bkMsg","Could not reach the server to restore.")});return}
      data=o.data;data.forEach(migrate);audit=o.audit||[];outbox=o.outbox||[];EM=o.EM||{};PROF=o.PROF||{};
      if(o.set){LATE=o.set.late||LATE;ESC=o.set.esc||ESC}save();try{localStorage.setItem("lt_audit",JSON.stringify(audit));localStorage.setItem("lt_em",JSON.stringify(EM));localStorage.setItem("lt_set",JSON.stringify({late:LATE,esc:ESC}))}catch(x){}saveOb();saveProf();
      slog("Restored backup ("+data.length+" letters)");render();pmsg("bkMsg","Backup restored: "+data.length+" letters.",1)}catch(x){pmsg("bkMsg","That file is not a valid backup.")}};rd.readAsText(f)}});

function repData(){var n=Date.now(),op=data.filter(isOpen),cl=data.filter(function(l){return!isOpen(l)}),od=function(l){return isOpen(l)&&n>dueOf(l)};
  var avg=cl.length?(cl.reduce(function(a,l){return a+(l.end-l.start)},0)/cl.length/D).toFixed(1):"-";
  return{k:[["Total letters",data.length],["Open",op.length],["Closed",cl.length],["Overdue",data.filter(od).length],["Awaiting approval",data.filter(function(l){return l.appr=="Pending"}).length],["Returned",data.filter(function(l){return l.returned}).length],["Avg days to close",avg]],
   h:["Reference","Subject","Type","Section","Stage","Admin","Start","Due","End","Days","Overdue"],
   r:data.slice().sort(function(a,b){return a.start-b.start}).map(function(l){return[l.ref,l.subject,l.type,l.section,l.status,l.admin,fd(l.start),fd(dueOf(l)),l.end?fd(l.end):"-",(((l.end||n)-l.start)/D).toFixed(1),od(l)?"Yes":"No"]})}}
function printHtml(){var R=repData(),c='border:1px solid #999;padding:4px 6px',t=function(x){return'<td style="'+c+'">'+esc(String(x))+'</td>'},h=function(x){return'<th style="'+c+';background:#e8ecf4;text-align:left">'+esc(x)+'</th>'};
  return'<div class="rpt" style="background:#fff;color:#000;font:11px Arial,sans-serif"><h1 style="font-size:18px;margin:0 0 4px">Letter Progress Report</h1><div style="margin-bottom:10px">Generated '+esc(fmt(Date.now()))+' by '+esc(me())+'</div><table style="border-collapse:collapse;margin-bottom:12px"><tr>'+R.k.map(function(x){return h(x[0])}).join("")+'</tr><tr>'+R.k.map(function(x){return t(x[1])}).join("")+'</tr></table><table style="border-collapse:collapse;width:100%"><thead><tr>'+R.h.map(h).join("")+'</tr></thead><tbody>'+R.r.map(function(r){return'<tr>'+r.map(t).join("")+'</tr>'}).join("")+'</tbody></table></div>'}
function reportPdf(){var J=window.jspdf&&window.jspdf.jsPDF;if(!J)return null;
  var R=repData(),d=new J({unit:"mm",format:"a4",orientation:"landscape"}),W=297,M=10,y=30,cw=[34,62,18,22,20,20,24,24,24,12,17],x=M;
  function T(v){return String(v).replace(/[\u202f\u00a0]/g," ")}
  d.setFillColor(11,27,58);d.rect(0,0,W,22,"F");d.setTextColor(255,255,255);d.setFont("helvetica","bold");d.setFontSize(16);d.text("Letter Progress Report",M,13);
  d.setFont("helvetica","normal");d.setFontSize(9);d.text("Generated "+T(fmt(Date.now()))+" by "+T(me()),W-M,13,{align:"right"});
  R.k.forEach(function(k){d.setFont("helvetica","normal");d.setFontSize(8);d.setTextColor(102,112,138);d.text(k[0],x,y);d.setFont("helvetica","bold");d.setFontSize(14);d.setTextColor(20,33,61);d.text(String(k[1]),x,y+7);x+=39});
  y+=18;
  function hdr(){d.setFillColor(232,236,244);d.rect(M,y-4.5,W-2*M,6.5,"F");d.setFont("helvetica","bold");d.setFontSize(8);d.setTextColor(20,33,61);var q=M;R.h.forEach(function(h,i){d.text(h,q+1,y);q+=cw[i]});y+=5;d.setFont("helvetica","normal")}
  hdr();
  R.r.forEach(function(r,ri){var si=SIN.test(r[1]),ls=si?sinImg(T(r[1]),8,false,[20,33,61],cw[1]-2,4).slice(0,2):d.splitTextToSize(T(r[1]),cw[1]-2).slice(0,2),h=Math.max(ls.length,1)*4+2;if(y+h>200){d.addPage();y=14;hdr()}
    if(ri%2){d.setFillColor(246,248,252);d.rect(M,y-3.5,W-2*M,h,"F")}d.setFontSize(8);d.setTextColor(20,33,61);var q=M;
    r.forEach(function(c,i){if(i==1){if(si)ls.forEach(function(g,j){d.addImage(g.u,"PNG",q+1,y+j*4-0.74*g.h,g.w,g.h)});else d.text(ls,q+1,y)}else d.text(T(c),q+1,y,{maxWidth:cw[i]-2});q+=cw[i]});y+=h});
  var np=d.getNumberOfPages();for(var p=1;p<=np;p++){d.setPage(p);d.setFontSize(8);d.setTextColor(120,128,150);d.text("Page "+p+" of "+np,W/2,205,{align:"center"})}
  return d.output("arraybuffer")}
function bf(b,t){var o=b.textContent;b.textContent=t;setTimeout(function(){b.textContent=o},3000)}
function savePdfReport(b){if(!can("reports")||!DL)return;var out=null;try{out=reportPdf()}catch(e){}if(!out){bf(b,"PDF failed");return}
  DL.save({filename:"letter-progress-report-"+new Date().toISOString().slice(0,10)+".pdf",data:out}).then(function(){slog("Exported report (PDF)")}).catch(function(e){if(e&&e.code!="declined")bf(b,"Unavailable")})}
$("rptPdfBtn").onclick=function(){startDownload("rpt",null,this)};
$("prtBtn").onclick=function(){if(!can("reports"))return;var b=this,fired=false,bp=function(){fired=true;slog("Printed report")};
  $("lbl").innerHTML=printHtml();window.addEventListener("beforeprint",bp);try{window.print()}catch(e){}
  setTimeout(function(){window.removeEventListener("beforeprint",bp);if(fired)return;bf(b,"Printing blocked here");if(DL)savePdfReport(b)},700)};

(function(){var h=new Date().getHours();$("greet").textContent=h<12?"Good morning":h<17?"Good afternoon":"Good evening";
  var LDATE=new Date().toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long"});
  function lf(el){try{el.classList.remove("lfade");void el.offsetWidth;el.classList.add("lfade")}catch(e){}}
  function setLoginMode(m){LMODE=m;var mem=m=="member";
    $("lseg").classList.toggle("mem",mem);
    $("lseg").querySelectorAll("button").forEach(function(b){var on=b.dataset.lm==m;b.classList.toggle("on",on);b.setAttribute("aria-selected",on?"true":"false")});
    $("luLab").textContent=mem?"Staff ID":"Username";
    $("lu").placeholder=mem?"e.g. SP/PSC/001":"e.g. admin1";
    $("lDate").textContent=LDATE+(mem?" · Members":" · Administrators only");
    $("lfoot").textContent=mem?"Use the staff ID given to you by an administrator.":"Authorized administrators only. Activity is logged.";
    $("lcBox").hidden=true;err("");lf($("lu").closest(".fld"));lf($("lDate"));lf($("lfoot"))}
  $("lseg").addEventListener("click",function(e){var b=e.target.closest("[data-lm]");if(b&&b.dataset.lm!=LMODE)setLoginMode(b.dataset.lm)});
  $("lDate").textContent=LDATE+" · Administrators only";
  try{var r=localStorage.getItem("lt_rem");if(r){$("lu").value=r;$("rem").checked=true}}catch(e){}
  try{($("lu").value?$("lp"):$("lu")).focus()}catch(e){}
  $("pwTog").onclick=function(){var i=$("lp"),sh=i.type=="password";i.type=sh?"text":"password";this.textContent=sh?"Hide":"Show";this.setAttribute("aria-label",sh?"Hide password":"Show password")};
  function caps(e){$("caps").hidden=!(e.getModifierState&&e.getModifierState("CapsLock"))}
  $("lp").addEventListener("keydown",caps);$("lp").addEventListener("keyup",caps);$("lp").addEventListener("blur",function(){$("caps").hidden=true});
  $("loginForm").addEventListener("submit",function(){var b=$("lbtn");b.classList.add("busy");b.textContent="Signing in…";setTimeout(function(){b.classList.remove("busy");b.textContent="Sign in"},900);
    try{if($("rem").checked)localStorage.setItem("lt_rem",$("lu").value.trim());else localStorage.removeItem("lt_rem")}catch(e){}});
  $("loginForm").addEventListener("animationend",function(e){if(e.target==this)this.classList.remove("shake")})})();

try{$("loginBg").style.backgroundImage='url("'+$("loginImg").src+'")'}catch(e){}

/* ---- Three.js animated login background: drifting glowing envelopes + golden dust ---- */
function init3d(){
  if(B3.r)return true;if(typeof THREE=="undefined")return false;
  try{B3.r=new THREE.WebGLRenderer({canvas:$("bg3d"),alpha:true,antialias:true})}catch(e){B3.r=null;return false}
  B3.r.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
  var s=B3.s=new THREE.Scene(),c=B3.c=new THREE.PerspectiveCamera(55,1,.1,100);c.position.z=14;
  var geo=new THREE.PlaneGeometry(2.4,1.5),edge=new THREE.EdgesGeometry(geo),
    flap=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-1.2,.75,0),new THREE.Vector3(0,-.1,0),new THREE.Vector3(0,-.1,0),new THREE.Vector3(1.2,.75,0)]);
  for(var i=0;i<36;i++){
    var g=new THREE.Group(),lm=new THREE.LineBasicMaterial({color:0xffe08a,transparent:true,opacity:.75}),
      body=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0xfff1c1,transparent:true,opacity:.16,side:THREE.DoubleSide,depthWrite:false})),sc=.6+Math.random()*1.3;
    g.add(body,new THREE.LineSegments(edge,lm),new THREE.LineSegments(flap,lm));g.scale.set(sc,sc,sc);
    g.userData={sp:.3+Math.random()*.6,ph:Math.random()*6.28,rx:(Math.random()-.5)*.5,ry:(Math.random()-.5)*.6,rz:(Math.random()-.5)*.3,x:-19+Math.random()*26};
    g.position.set(g.userData.x,(Math.random()-.5)*24,-5+Math.random()*11);g.rotation.set(Math.random()*3,Math.random()*3,Math.random()*3);s.add(g);B3.items.push(g)}
  var n=170,pos=new Float32Array(n*3);for(i=0;i<n;i++){pos[i*3]=(Math.random()-.5)*40;pos[i*3+1]=(Math.random()-.5)*26;pos[i*3+2]=-8+Math.random()*16}
  var pg=new THREE.BufferGeometry();pg.setAttribute("position",new THREE.BufferAttribute(pos,3));
  B3.pts=new THREE.Points(pg,new THREE.PointsMaterial({color:0xffe9a8,size:.09,transparent:true,opacity:.8,depthWrite:false,blending:THREE.AdditiveBlending}));s.add(B3.pts);
  resize3d();return true}
function resize3d(){if(!B3.r)return;var l=$("login"),w=l.clientWidth,h=l.clientHeight;if(!w||!h)return;B3.r.setSize(w,h,false);B3.c.aspect=w/h;B3.c.updateProjectionMatrix()}
function tick3d(ms){if(!B3.on)return;B3.raf=requestAnimationFrame(tick3d);var t=ms*.001,dt=Math.min(.05,t-B3.last);B3.last=t;
  B3.items.forEach(function(g){var u=g.userData;g.position.y+=u.sp*dt;if(g.position.y>13)g.position.y=-13;g.position.x=u.x+Math.sin(t*.4+u.ph)*1.2;g.rotation.x+=u.rx*dt;g.rotation.y+=u.ry*dt;g.rotation.z+=u.rz*dt});
  B3.pts.rotation.y=t*.02;B3.pts.position.y=Math.sin(t*.2)*.4;
  B3.c.position.x+=(B3.mx*1.6-B3.c.position.x)*.03;B3.c.position.y+=(-B3.my*1.1-B3.c.position.y)*.03;B3.c.lookAt(0,0,0);B3.r.render(B3.s,B3.c)}
function start3d(){if(B3.on||!init3d())return;resize3d();
  if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches){B3.r.render(B3.s,B3.c);return}
  B3.on=true;B3.last=performance.now()*.001;B3.raf=requestAnimationFrame(tick3d)}
function stop3d(){B3.on=false;cancelAnimationFrame(B3.raf)}
window.addEventListener("resize",resize3d);
document.addEventListener("mousemove",function(e){B3.mx=e.clientX/window.innerWidth*2-1;B3.my=e.clientY/window.innerHeight*2-1});
document.addEventListener("visibilitychange",function(){if(document.hidden)stop3d();else if(!$("login").hidden)start3d()});
if(!$("login").hidden)start3d();

/* ---- scan paper letters: files, drag-drop and a printer scan folder ---- */
function idbOp(mode,fn){return new Promise(function(res,rej){var r=indexedDB.open("lt_scans",1);r.onupgradeneeded=function(){r.result.createObjectStore("f")};r.onerror=function(){rej(r.error)};
  r.onsuccess=function(){var d=r.result,t=d.transaction("f",mode),q=fn(t.objectStore("f"));t.oncomplete=function(){res(q&&q.result);d.close()};t.onerror=function(){rej(t.error)}}})}
function idbPut(k,v){return idbOp("readwrite",function(s){return s.put(v,k)})}
function idbGet(k){return idbOp("readonly",function(s){return s.get(k)})}
function idbDel(k){return idbOp("readwrite",function(s){return s.delete(k)})}
function shrink(f){return new Promise(function(res,rej){var rd=new FileReader();rd.onload=function(){var im=new Image();im.onload=function(){var k=Math.min(1,1100/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=im.width*k;c.height=im.height*k;c.getContext("2d").drawImage(im,0,0,c.width,c.height);res(c.toDataURL("image/jpeg",.65))};im.onerror=rej;im.src=rd.result};rd.onerror=rej;rd.readAsDataURL(f)})}
function scNote(t){$("scMsg").textContent=t}
function importScan(f){
  if(/^image\/(jpeg|png|webp|gif|bmp)$/.test(f.type))return shrink(f).then(function(u){cur.files.push({name:f.name,url:u,at:Date.now(),by:me()})});
  if(f.type=="application/pdf"||/\.pdf$/i.test(f.name)){var id="s"+Date.now()+Math.random().toString(36).slice(2,6);return idbPut(id,f).then(function(){cur.files.push({name:f.name,idb:id,doc:true,size:f.size,at:Date.now(),by:me()})})}
  return Promise.resolve(0)}
function importMany(list){var arr=Array.from(list),n0=cur.files.length,p=Promise.resolve();if(!cur||!arr.length)return p;
  arr.forEach(function(f){p=p.then(function(){return importScan(f)})});
  return p.then(function(){var n=cur.files.length-n0;if(!n){scNote("No PDF or image files found.");return}aud(cur,"Scanned "+n+" file(s) added");save(cur);render();openView(cur.id);scNote("Added "+n+" scanned file(s) to "+cur.ref+".")}).catch(function(){scNote("Could not save the scan. Try a smaller file.")})}
$("scIn").onchange=function(){importMany(this.files);this.value=""};
var dz=$("dz");["dragenter","dragover"].forEach(function(n){dz.addEventListener(n,function(e){e.preventDefault();dz.classList.add("over")})});
["dragleave","drop"].forEach(function(n){dz.addEventListener(n,function(e){e.preventDefault();dz.classList.remove("over")})});
dz.addEventListener("drop",function(e){importMany(e.dataTransfer.files)});
var SCDIR=null,SEEN={},SCT=null;
function okName(n){return/\.(pdf|jpe?g|png|webp|bmp|gif)$/i.test(n)}
function fkey(f){return f.name+"|"+f.lastModified+"|"+f.size}
async function dirList(){var o=[];for await(var e of SCDIR.entries()){if(e[1].kind=="file"&&okName(e[0]))o.push(await e[1].getFile())}return o}
async function scanLatest(){var l=await dirList();l.sort(function(a,b){return b.lastModified-a.lastModified});if(!l.length){scNote("No scans found in that folder yet.");return}SEEN[fkey(l[0])]=1;await importMany([l[0]])}
async function scanNew(){if(!SCDIR||!cur||!$("dView").open)return;var n=Date.now(),l=(await dirList()).filter(function(f){return!SEEN[fkey(f)]&&n-f.lastModified>2000});if(!l.length)return;l.forEach(function(f){SEEN[fkey(f)]=1});await importMany(l)}
$("scDir").onclick=function(){if(!window.showDirectoryPicker){scNote("This browser cannot read folders. Use Chrome or Edge on your PC, or choose files above.");return}
  window.showDirectoryPicker().then(async function(h){SCDIR=h;SEEN={};(await dirList()).forEach(function(f){SEEN[fkey(f)]=1});$("scLast").disabled=false;$("scAuto").disabled=false;
    scNote("Folder connected: "+h.name+". Scan a page on your printer, then click Get latest scan, or turn on auto-import.")}).catch(function(e){if(e&&e.name!="AbortError")scNote("Folder access is blocked in this view. Open the app in its own browser tab, or choose files above.")})};
$("scLast").onclick=function(){scanLatest().catch(function(){scNote("Could not read the folder. Choose it again.")})};
$("scAuto").onchange=function(){clearInterval(SCT);if(this.checked){SCT=setInterval(function(){scanNew().catch(function(){})},4000);scNote("Auto-import is on: new scans in the folder are added to the open letter.")}else scNote("Auto-import is off.")};
document.addEventListener("click",function(e){var a=e.target.closest("[data-idb]"),r=e.target.closest("[data-rmf]");
  if(a){e.preventDefault();idbGet(a.dataset.idb).then(function(b){if(!b)return;var u=URL.createObjectURL(b),k=document.createElement("a");k.href=u;k.target="_blank";k.rel="noopener";document.body.appendChild(k);k.click();k.remove();setTimeout(function(){URL.revokeObjectURL(u)},60000)})}
  if(r&&cur){var f=cur.files.splice(+r.dataset.rmf,1)[0];if(f&&f.idb)idbDel(f.idb);if(f)aud(cur,"Removed scanned file: "+f.name);save(cur);render();openView(cur.id)}});

try{var pim=$("loginImg"),ppc=$("pic");function setPw(){ppc.style.setProperty("--pw",(pim.clientWidth||820)+"px")}new ResizeObserver(setPw).observe(pim);pim.addEventListener("load",setPw);setPw()}catch(e){}

function drawScore(){var a=acc(USER.u),bad=a.hist.some(function(h){return!h.ok}),sc=(a.tfa?50:0)+(PW[USER.u]?30:0)+(bad?0:20),col=sc>=80?"var(--ok)":sc>=50?"var(--warn)":"var(--bad)",tips=[];
  if(!a.tfa)tips.push("turn on two-factor authentication");if(!PW[USER.u])tips.push("change the default password");if(bad)tips.push("review the failed sign-ins in your login history");
  $("secScore").innerHTML='<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap"><div style="position:relative;width:84px;height:84px"><svg width="84" height="84" viewBox="0 0 84 84" style="transform:rotate(-90deg)"><circle cx="42" cy="42" r="34" fill="none" stroke="var(--line)" stroke-width="9"/><circle cx="42" cy="42" r="34" fill="none" stroke="'+col+'" stroke-width="9" stroke-linecap="round" stroke-dasharray="'+(sc/100*213.6)+' 213.6"/></svg><div style="position:absolute;inset:0;display:grid;place-content:center;font-weight:800;font-size:20px">'+sc+'%</div></div><div style="flex:1;min-width:200px"><h2 style="margin:0 0 4px">Account security</h2><div style="color:var(--mute)">'+(tips.length?"To improve: "+tips.join(", ")+".":"Your account is well protected.")+'</div></div></div>'}
try{$("pCover").style.backgroundImage='url("'+document.querySelector(".hero img").src+'")'}catch(e){}

/* ---- personal file: stages, approvals, signatures with who and when ---- */
var KC={stage:["Stage","var(--brand)"],approval:["Approval","var(--warn)"],sign:["Signature","var(--ok)"],step:["Step","var(--mute)"],assign:["Assignment","var(--mute)"],scan:["Scan","var(--mute)"],email:["Email","var(--mute)"],return:["Return","var(--bad)"],export:["Export","var(--mute)"],other:["Other","var(--mute)"]};
function switchTab(t){document.querySelectorAll("#vTabs button").forEach(function(b){b.classList.toggle("on",b.dataset.vt==t)});$("vt-ov").hidden=t!="ov";$("vt-file").hidden=t!="file"}
function drawFile(){var l=cur,n=Date.now(),st=stagesOf(l),cr=l.ev.filter(function(e){return/^Letter created/.test(e.t)})[0]||{},
  T=function(a,b){return'<div class="ftile"><label>'+a+'</label><div>'+b+'</div></div>'};
  $("pfHead").innerHTML=T("Reference",esc(l.ref))+T("අනු අංකය",esc(l.serial||"-"))+T("යොමු අංකය",esc(l.refNo||"-"))+T("ලැබුණු ආයතනය",esc(l.institution||"-"))+T("ලිපිනය ලැබුණු ආකාරය",(l.via||[]).length?esc(l.via.join(", ")):"-")+T("Type",l.type)+T("Section",l.section)+T("Stage",tag(l.status))+T("File opened",fmt(l.start)+'<small style="display:block;color:var(--mute);font-weight:500">by '+esc(cr.by||l.admin)+'</small>')+T("Assigned to",esc(l.admin))+T("Approvals",l.apprs.filter(function(a){return a.d=="Approved"}).length+" approved")+T("Signatures",l.sigs.length+" signed");
  $("pfStages").innerHTML=st.map(function(x,i){return'<tr><td>'+tag(x.s)+'</td><td>'+esc(x.by)+'</td><td>'+fmt(x.at)+'</td><td>'+dur(x.at,st[i+1]?st[i+1].at:(l.end||n))+(st[i+1]||l.end?'':' so far')+'</td></tr>'}).join("");
  $("pfAppr").innerHTML=l.apprs.map(function(a){return'<tr><td>'+(a.at?fmt(a.at):"Not recorded")+'</td><td>'+(a.d=="Approved"?'<span class="tag Closed">Approved</span>':a.d=="Rejected"?'<span class="tag" style="--c:var(--bad)">Rejected</span>':'<span class="tag InReview">Requested</span>')+'</td><td>'+esc(a.by||"-")+(a.d=="Requested"&&a.to?' <small style="color:var(--mute)">to '+esc(a.to)+'</small>':'')+'</td><td>'+esc(a.note||"")+'</td></tr>'}).join("")||'<tr><td colspan="4" class="empty">No approval records yet.</td></tr>';
  $("pfSigs").innerHTML=l.sigs.map(function(g){return'<div class="sig">'+(g.img?'<img src="'+g.img+'" alt="Signature of '+esc(g.by)+'">':'<div style="width:90px;color:var(--mute);font-size:12px">verified sign-off</div>')+'<div><b>'+esc(g.role)+'</b> · '+esc(g.by)+'<small>'+fmt(g.at)+' · Signature ID '+esc(g.id)+'</small>'+(g.note?'<small>'+esc(g.note)+'</small>':'')+'</div></div>'}).join("")||'<div class="empty">No signatures yet.</div>';
  $("sgBox").hidden=!can("sign");$("sgUse").hidden=!pr(me()).sig;
  $("pfLog").innerHTML=l.ev.slice().sort(function(a,b){return a.at-b.at}).map(function(e){var k=KC[e.k]||KC.other;return'<tr><td style="white-space:nowrap">'+fmt(e.at)+'</td><td>'+esc(e.by)+'</td><td><span class="tag" style="--c:'+k[1]+'">'+k[0]+'</span></td><td>'+esc(e.t)+'</td></tr>'}).join("")}
var sgBlank=true;
function clearPad(){var c=$("sgPad"),x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);sgBlank=true}
(function(){var c=$("sgPad"),x=c.getContext("2d"),dr=false;clearPad();x.lineWidth=2.4;x.lineCap="round";x.lineJoin="round";x.strokeStyle="#14213d";
  function pt(e){var r=c.getBoundingClientRect();return[(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]}
  c.addEventListener("pointerdown",function(e){dr=true;var p=pt(e);x.beginPath();x.moveTo(p[0],p[1]);try{c.setPointerCapture(e.pointerId)}catch(z){}e.preventDefault()});
  c.addEventListener("pointermove",function(e){if(!dr)return;var p=pt(e);x.lineTo(p[0],p[1]);x.stroke();sgBlank=false});
  ["pointerup","pointercancel"].forEach(function(n){c.addEventListener(n,function(){dr=false})})})();
$("sgClr").onclick=clearPad;
$("sgBtn").onclick=function(){if(!can("sign")||!cur)return;var pw=$("sgPw").value;if(!pw){pmsg("sgMsg","Enter your password to sign.");return}
  sha(pw).then(function(h){if(h!=(PW[USER.u]||USER.h)){pmsg("sgMsg","Password is incorrect.");return}
    var role=$("sgRole").value,note=$("sgNote").value.trim(),at=Date.now(),prev=cur.sigs.length?cur.sigs[cur.sigs.length-1].hash:"",img=sgBlank?null:$("sgPad").toDataURL("image/png");
    return sha([cur.ref,USER.u,role,at,cur.subject,cur.steps.length,prev].join("|")).then(function(hh){
      cur.sigs.push({id:hh.slice(0,10).toUpperCase(),hash:hh,at:at,by:USER.name,u:USER.u,role:role,note:note,img:img});
      aud(cur,"Signed as "+role+(note?": "+note:""));slog("Signed "+cur.ref+" ("+role+")");$("sgPw").value="";$("sgNote").value="";clearPad();pmsg("sgMsg","");save(cur);render();openView(cur.id);switchTab("file")})})};
$("pfPdf").onclick=function(){pdfFor(cur.id,this)};
document.addEventListener("click",function(e){var b=e.target.closest("[data-vt]");if(b)switchTab(b.dataset.vt)});

/* ---- profile extras: completeness, achievements, performance, saved signature, ID card ---- */
function ring(pc,col,z){var r=z/2-9,C=2*Math.PI*r;return'<div style="position:relative;width:'+z+'px;height:'+z+'px;flex:none"><svg width="'+z+'" height="'+z+'" viewBox="0 0 '+z+' '+z+'" style="transform:rotate(-90deg)"><circle cx="'+z/2+'" cy="'+z/2+'" r="'+r+'" fill="none" stroke="var(--line)" stroke-width="9"/><circle cx="'+z/2+'" cy="'+z/2+'" r="'+r+'" fill="none" stroke="'+col+'" stroke-width="9" stroke-linecap="round" stroke-dasharray="'+(pc/100*C)+' '+C+'"/></svg><div style="position:absolute;inset:0;display:grid;place-content:center;font-weight:800;font-size:'+Math.round(z*.22)+'px">'+pc+'%</div></div>'}
function drawExtras(){var m=USER.name,p=pr(m),a=acc(USER.u),n=Date.now(),mail=p.mail||EM[m];
  $("pBio2").textContent=p.bio||"Add a short note about yourself in Edit profile.";$("pBio2").style.color=p.bio?"var(--ink)":"var(--mute)";
  $("pContact").innerHTML=(mail?'<a class="btn ghost" href="mailto:'+esc(mail)+'">Email</a>':'')+(p.phone?'<a class="btn ghost" href="tel:'+esc(p.phone)+'">Call '+esc(p.phone)+'</a>':'')+(p.office?'<span class="pchip">'+esc(p.office)+'</span>':'');
  $("pSince").textContent="Member since "+fd(a.created);
  if(!isVerified())$("pContact").innerHTML='<span class="pchip">Contact details are hidden until you verify</span>'+(p.office?'<span class="pchip">'+esc(p.office)+'</span>':"");
  var it=[["Profile photo",!!p.photo],["Full name",!!p.full],["Designation",!!p.desig],["Phone number",!!p.phone],["Email address",!!mail],["Staff ID",!!p.staff],["Office",!!p.office],["About me",!!p.bio],["Saved signature",!!p.sig],["Two-factor authentication",!!a.tfa]],
    dn=it.filter(function(x){return x[1]}).length,pc=Math.round(dn/it.length*100);
  $("pPct").textContent="Profile "+pc+"% complete";
  $("pComp").innerHTML='<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">'+ring(pc,pc>=80?"var(--ok)":pc>=50?"var(--warn)":"var(--bad)",100)+'<ul class="chkl">'+it.map(function(x){return'<li class="'+(x[1]?'ok':'')+'">'+(x[1]?'✓ ':'○ ')+x[0]+'</li>'}).join("")+'</ul></div>';
  var mine=data.filter(function(l){return l.admin==m}),cl=mine.filter(function(l){return!isOpen(l)}),od=mine.filter(function(l){return isOpen(l)&&n>dueOf(l)}).length,
    avg=cl.length?cl.reduce(function(x,l){return x+(l.end-l.start)},0)/cl.length/D:0,onT=cl.filter(function(l){return l.end<=dueOf(l)}).length,
    sg=data.reduce(function(x,l){return x+(l.sigs||[]).filter(function(g){return g.u==USER.u}).length},0),
    ap=data.reduce(function(x,l){return x+(l.apprs||[]).filter(function(g){return g.by==m&&(g.d=="Approved"||g.d=="Rejected")}).length},0);
  var B=[["Profile complete","All 10 profile items filled",pc==100],["Secure account","Two-factor authentication on",!!a.tfa],["Fast closer","Average 5 days or less to close",cl.length>0&&avg<=5],["On-time record","Every closed letter finished by its due date",cl.length>0&&onT==cl.length],["Zero overdue","Has open letters and none overdue",mine.length-cl.length>0&&od==0],["Signer","Signed at least one letter",sg>0],["Trusted signer","Signed 5 letters",sg>=5],["Decision maker","Approved or rejected a letter",ap>0]];
  $("pBadges").innerHTML=B.map(function(x){return'<div class="bdg'+(x[2]?' on':'')+'"><b>'+(x[2]?'★ ':'')+x[0]+'</b><small>'+x[1]+'</small></div>'}).join("");
  var t0=new Date();t0.setHours(0,0,0,0);var days=[];for(var i=13;i>=0;i--){var d0=t0.getTime()-i*D;days.push({d:new Date(d0).getDate(),c:audit.filter(function(e){return e.by==m&&e.t!="Viewed"&&e.at>=d0&&e.at<d0+D}).length})}
  var mx=Math.max.apply(null,days.map(function(x){return x.c}).concat([1])),T=function(k,v){return'<div class="ftile"><label>'+k+'</label><div style="font-size:18px">'+v+'</div></div>'};
  $("pPerf").innerHTML='<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr))">'+T("On-time rate",cl.length?Math.round(onT/cl.length*100)+"%":"-")+T("Avg days to close",cl.length?avg.toFixed(1)+" d":"-")+T("Signatures given",sg)+T("Decisions made",ap)+'</div><label style="margin-top:14px">My actions, last 14 days</label><div class="cols" style="height:96px">'+days.map(function(x){return'<div class="col'+(x.c?'':' z')+'" title="'+x.c+' actions"><i style="height:'+Math.round(x.c/mx*66)+'px"></i><span>'+x.d+'</span></div>'}).join("")+'</div>';
  $("mySaved").innerHTML=p.sig?'<div class="sig"><img src="'+p.sig+'" alt="Saved signature"><div><b>Saved signature</b><small>Used when you click "Use my saved signature" on a letter</small></div></div>':'<p style="color:var(--mute);margin:8px 0 0;font-size:13px">No saved signature yet.</p>';
  $("myDel").hidden=!p.sig;
  $("idPrev").innerHTML=isVerified()?idCard(m):'<p style="color:var(--mute);margin:0 0 4px">Verify your identity to view and print your ID card.</p>';$("idSave").hidden=!DL||!isVerified();$("idPrint").disabled=!isVerified();
  if(!isVerified()&&p.sig)$("mySaved").innerHTML='<p style="color:var(--mute);margin:8px 0 0;font-size:13px">Saved signature hidden until you verify.</p>'}
function idCard(m){var p=pr(m),u=USERS.filter(function(x){return x.name==m})[0]||{u:"admin"},code=String(p.staff||u.u).replace(/[^A-Za-z0-9-]/g,"").toUpperCase()||"ADMIN",
  secs=SECS.filter(function(x){return ROUTE[x]==m}).join(", ")||"Administration",ini=(disp(m).match(/\b\w/g)||["A"]).slice(0,2).join("").toUpperCase(),s2="*"+code+"*",x=0,bars="",nm=disp(m);
  for(var i=0;i<s2.length;i++){var pt=C39[s2[i]];if(!pt)continue;for(var j=0;j<9;j++){var w=pt[j]=="w"?3.2:1.2;if(j%2==0)bars+='<rect x="'+x.toFixed(1)+'" y="0" width="'+w+'" height="36" fill="#000"/>';x+=w}x+=1.2}
  var sc=Math.min(1,216/x);
  return'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 320" width="520" height="320" font-family="Arial,Helvetica,sans-serif"><defs><linearGradient id="idg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1b3a"/><stop offset="1" stop-color="#1f3f87"/></linearGradient><clipPath id="idc"><circle cx="86" cy="150" r="52"/></clipPath></defs><rect width="520" height="320" rx="22" fill="url(#idg)"/><rect width="520" height="64" rx="22" fill="#fff" fill-opacity=".09"/><text x="28" y="40" font-size="18" font-weight="700" fill="#fff">LetterTrack</text><text x="492" y="40" font-size="12" fill="#ffe08a" text-anchor="end">ADMINISTRATOR ID</text><circle cx="86" cy="150" r="57" fill="#fff"/>'+
  (p.photo?'<image href="'+p.photo+'" x="34" y="98" width="104" height="104" clip-path="url(#idc)" preserveAspectRatio="xMidYMid slice"/>':'<circle cx="86" cy="150" r="52" fill="#2f5bea"/><text x="86" y="164" text-anchor="middle" font-size="40" font-weight="800" fill="#fff">'+esc(ini)+'</text>')+
  '<text x="170" y="120" font-size="'+(nm.length>20?18:24)+'" font-weight="700" fill="#fff">'+esc(nm)+'</text><text x="170" y="146" font-size="15" fill="#ffe08a">'+esc(p.desig||"Administrator")+'</text><text x="170" y="178" font-size="13" fill="#cfe0ff">Username: '+esc(u.u)+'</text><text x="170" y="198" font-size="13" fill="#cfe0ff">Staff ID: '+esc(p.staff||"-")+'</text><text x="170" y="218" font-size="13" fill="#cfe0ff">Section: '+esc(secs)+'</text>'+
  '<rect x="28" y="246" width="248" height="52" rx="8" fill="#fff"/><g transform="translate('+(28+(248-x*sc)/2)+' 252) scale('+sc+' 1)">'+bars+'</g><text x="152" y="294" font-size="9" fill="#333" text-anchor="middle" font-family="monospace">'+esc(code)+'</text><text x="492" y="290" font-size="11" fill="#cfe0ff" text-anchor="end">Issued '+esc(fd(acc(u.u).created))+'</text></svg>'}
function saveIdCard(b){if(!DL)return;var u=USERS.filter(function(x){return x.name==me()})[0];DL.save({filename:u.u+"-id-card.svg",data:idCard(me())}).then(function(){slog("Downloaded ID card")}).catch(function(){})}
$("idSave").onclick=function(){saveIdCard(this)};
$("idPrint").onclick=function(){if(!isVerified())return;var b=this,fired=false,bp=function(){fired=true;slog("Printed ID card")};$("lbl").innerHTML='<div style="padding:24px;background:#fff">'+idCard(me()).replace('width="520" height="320"','width="520" height="320" style="max-width:100%;height:auto"')+'</div>';
  addEventListener("beforeprint",bp);try{print()}catch(e){}
  setTimeout(function(){removeEventListener("beforeprint",bp);if(fired)return;if(DL){bf(b,"Printing blocked, saving file");saveIdCard(b)}else bf(b,"Printing blocked here")},700)};
(function(){var c=$("mySig"),x=c.getContext("2d"),dr=false,blank=true;function cl(){x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);blank=true}cl();x.lineWidth=2.4;x.lineCap="round";x.lineJoin="round";x.strokeStyle="#14213d";
  function pt(e){var r=c.getBoundingClientRect();return[(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]}
  c.addEventListener("pointerdown",function(e){dr=true;var q=pt(e);x.beginPath();x.moveTo(q[0],q[1]);try{c.setPointerCapture(e.pointerId)}catch(z){}e.preventDefault()});
  c.addEventListener("pointermove",function(e){if(!dr)return;var q=pt(e);x.lineTo(q[0],q[1]);x.stroke();blank=false});
  ["pointerup","pointercancel"].forEach(function(n){c.addEventListener(n,function(){dr=false})});
  $("myClr").onclick=cl;
  $("mySave").onclick=function(){if(!needAuth("mySigMsg"))return;if(blank){pmsg("mySigMsg","Draw your signature first.");return}var p=PROF[me()]=PROF[me()]||{};p.sig=c.toDataURL("image/png");saveProf();slog("Saved signature to profile");cl();drawAcct();pmsg("mySigMsg","Signature saved.",1)};
  $("myDel").onclick=function(){if(!needAuth("mySigMsg"))return;var p=PROF[me()];if(p&&p.sig){delete p.sig;saveProf();slog("Removed saved signature");drawAcct()}}})();
$("sgUse").onclick=function(){var p=pr(me());if(!p.sig)return;var im=new Image();im.onload=function(){clearPad();var c=$("sgPad");c.getContext("2d").drawImage(im,0,0,c.width,c.height);sgBlank=false};im.src=p.sig};

/* ---- reliable downloads: progress bar, one prompt at a time, clear messages, optional View ---- */
var DLBUSY=false,LASTDL=null,LASTK="",LASTID=null,BT=null,PV={k:"",id:null,wb:null};
function isoDay(){return new Date().toISOString().slice(0,10)}
function fmtSize(n){return n>1048576?(n/1048576).toFixed(1)+" MB":Math.max(1,Math.round(n/1024))+" kB"}
function barRaise(){var b=$("dlBar");if(b.hidden)return;try{if(b.matches(":popover-open"))b.hidePopover();b.showPopover()}catch(e){}}
function barShow(){$("dlBar").hidden=false;barRaise()}
function barHide(){var b=$("dlBar");clearTimeout(BT);try{if(b.hidePopover&&b.matches(":popover-open"))b.hidePopover()}catch(e){}b.hidden=true}
function setBar(st,name,msg,again){var ic=$("dlIc"),run=st=="prep"||st=="ready";$("dlName").textContent=name;$("dlMsg").textContent=msg;ic.className=st=="saved"?"dlok":run?"spin":"dlbad";ic.textContent=st=="saved"?"✓":run?"":"!";$("dlAgain").hidden=!again;barShow();clearTimeout(BT);if(st=="saved")BT=setTimeout(barHide,10000)}
function anchorSave(f){var u=URL.createObjectURL(new Blob([f.data],{type:f.mime})),a=document.createElement("a");a.href=u;a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u)},5000);return Promise.resolve({status:"saved"})}
function buildFile(k,id){var d=isoDay();
  if(k=="xls"){var o=buildXlsx();return o&&{name:"letter-progress-report-"+d+".xlsx",data:o,mime:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}}
  if(k=="rpt"){var o2=reportPdf();return o2&&{name:"letter-progress-report-"+d+".pdf",data:o2,mime:"application/pdf"}}
  var l=data.filter(function(x){return x.id==id})[0];if(!l)return null;var o3=makePdf(l);return o3&&{name:l.ref+".pdf",data:o3,mime:"application/pdf",l:l}}
function startDownload(k,id,btn){
  if(!can("reports"))return;
  if(DLBUSY){setBar("ready",LASTDL?LASTDL.name:"Download","A download is already in progress. Answer the open prompt or wait a moment.",false);return}
  DLBUSY=true;LASTK=k;LASTID=id;var lab=btn?btn.textContent:"";
  if(btn){btn.disabled=true;btn.textContent="Preparing…"}
  setBar("prep",k=="xls"?"Preparing Excel report…":"Preparing PDF…","Building your file. You can view it while you wait.",false);
  function end(){DLBUSY=false;if(btn){btn.disabled=false;btn.textContent=lab}}
  setTimeout(function(){var f=null;try{f=buildFile(k,id)}catch(e){}
    if(!f){setBar("bad","Could not prepare the file",k=="xls"?"The Excel library did not load. Check your internet connection and try again.":"Something went wrong while building the PDF. Try again.",true);end();return}
    LASTDL=f;if(btn)btn.textContent="Waiting for you…";setBar("ready",f.name,fmtSize(f.data.byteLength)+" · Ready. Confirm the save prompt to download it.",false);
    var pr;try{pr=DL?DL.save({filename:f.name,data:f.data.slice(0)}):anchorSave(f)}catch(e){pr=Promise.reject(e)}
    pr.then(function(){setBar("saved",f.name,DL?"Saved. Look in your Downloads folder.":"Downloaded by your browser.",true);
      if(k=="xls")slog("Exported report (Excel)");else if(k=="rpt")slog("Exported report (PDF)");else{aud(f.l,"PDF downloaded");slog("Exported PDF of "+f.l.ref)}})
    .catch(function(e){var c=e&&e.code;
      if(c=="declined")setBar("bad","Download cancelled","You did not save "+f.name+". Click Download again when you are ready.",true);
      else if(c=="rate_limited")setBar("bad","Another download prompt is open","Answer the open prompt first, then click Download again.",true);
      else if(c=="too_large")setBar("bad","File too large","This file is too large to download here.",false);
      else setBar("bad","Downloads are not available in this view","Open the page in its own browser tab and try again.",true)}).then(end)},40)}
$("dlX").onclick=barHide;$("dlView").onclick=function(){openPrev(LASTK,LASTID)};$("dlAgain").onclick=function(){startDownload(LASTK,LASTID)};
/* ---- optional viewer (never required) ---- */
function showSheet(n){var rows=XLSX.utils.sheet_to_json(PV.wb.Sheets[n],{header:1,raw:false,defval:""}),mx=300,hd=n!="Summary"&&rows.length;
  $("pvBody").innerHTML='<table class="ftbl xt">'+(hd?'<thead><tr>'+rows[0].map(function(h){return'<th style="position:sticky;top:0">'+esc(h)+'</th>'}).join("")+'</tr></thead>':'')+'<tbody>'+rows.slice(hd?1:0,mx+1).map(function(r){return'<tr>'+r.map(function(c){return'<td>'+esc(c)+'</td>'}).join("")+'</tr>'}).join("")+'</tbody></table>'+(rows.length>mx+1?'<p style="padding:8px 12px;color:var(--mute)">Showing the first '+mx+' rows. The downloaded file has all of them.</p>':'')}
function letterHtml(l){var n=Date.now(),by={},st=stagesOf(l);data.forEach(function(z){by[z.id]=z});
  var R=function(a,b){return'<tr><th style="text-align:left;width:170px;color:#555;padding:5px 8px;vertical-align:top">'+a+'</th><td style="padding:5px 8px">'+b+'</td></tr>'},H=function(t){return'<h3 style="margin:18px 0 6px;color:#2f5bea;font-size:14px;border-bottom:1px solid #d6dce8;padding-bottom:4px">'+t+'</h3>'},
    T=function(rows){return'<table style="border-collapse:collapse;width:100%;min-width:0">'+rows.join("")+'</table>'},lk=[];
  if(by[l.link])lk.push("In reply to "+by[l.link].ref);data.filter(function(z){return z.link==l.id}).forEach(function(z){lk.push("Follow-up "+z.ref)});
  var aps=l.apprs||[],sg=l.sigs||[];
  return'<div style="background:#fff;color:#111;padding:22px;font:13px Arial,sans-serif"><div style="background:#0b1b3a;color:#fff;padding:12px 16px;border-radius:8px;margin-bottom:14px"><b style="font-size:16px">Letter Progress Report</b><div style="font-size:11px;opacity:.8">Generated '+esc(fmt(n))+' by '+esc(me())+'</div></div><div style="font-size:20px;font-weight:700">'+esc(l.ref)+'</div><div style="font-size:15px;margin-bottom:8px">'+esc(l.subject)+'</div><div style="line-height:0;margin-bottom:6px">'+barcode(l.ref)+'</div>'+
  H("Details")+T([R("Serial no.",esc(l.serial||"-")),R("Reference no.",esc(l.refNo||"-")),R("Received institution",esc(l.institution||"-")),R("Type",esc(l.type)),R("Section",esc(l.section)),R("Stage",esc(l.status)),R("Assigned admin",esc(l.admin)),R("Started",fmt(l.start)),R("Due",fmt(dueOf(l))),R("Completed",l.end?fmt(l.end):"Not completed yet"),R("Time taken",dur(l.start,l.end||n)+(l.end?"":" so far")),R("Approval",l.appr=="Pending"?"Waiting for "+esc(l.approver):l.appr?esc(l.appr)+" by "+esc(l.approver):"Not requested"),l.returned?R("Returned",fmt(l.returned.at)+" - "+esc(l.returned.reason)):"",R("Linked letters",lk.length?esc(lk.join(", ")):"None")])+
  H("Stage history")+T(st.map(function(x,i){return R(fmt(x.at),esc(x.s)+" - by "+esc(x.by)+" ("+dur(x.at,st[i+1]?st[i+1].at:(l.end||n))+")")}))+
  H("Approvals")+T(aps.length?aps.map(function(a){return R(a.at?fmt(a.at):"Not recorded",esc(a.d)+" - by "+esc(a.by||"-")+(a.d=="Requested"&&a.to?" (from "+esc(a.to)+")":"")+(a.note?" - "+esc(a.note):""))}):[R("-","No approval records")])+
  H("Signatures")+T(sg.length?sg.map(function(g){return R(fmt(g.at),'<b>'+esc(g.role)+'</b> - '+esc(g.by)+' (ID '+esc(g.id)+')'+(g.note?' - '+esc(g.note):'')+(g.img?'<br><img src="'+g.img+'" alt="" style="height:50px;margin-top:4px;border:1px solid #ddd">':''))}):[R("-","No signatures yet")])+
  (l.emails.length?H("Emails sent")+T(l.emails.map(function(z){return R(fmt(z.at),"To "+esc(z.to)+" by "+esc(z.by))})):"")+
  H("Complete file history")+T((l.ev||[]).map(function(e){return R(fmt(e.at),esc(e.by)+": "+esc(e.t))}))+
  (l.files.length?H("Attachments")+T(l.files.map(function(f){return R(fmt(f.at),f.doc?esc(f.name):'<img src="'+f.url+'" alt="" style="max-height:160px;border:1px solid #ddd">')})):"")+'</div>'}
function openPrev(k,id){if(!can("reports"))return;PV.k=k;PV.id=id;$("pvTabs").innerHTML="";$("pvDl").hidden=false;
  if(k=="xls"){var out=null;try{out=buildXlsx()}catch(e){}
    if(!out){$("pvTitle").textContent="Excel report";$("pvSub").textContent="";$("pvBody").innerHTML='<p style="padding:14px">The Excel viewer could not load. Check your internet connection and try again.</p>';$("pvDl").hidden=true}
    else{PV.wb=XLSX.read(out,{type:"array",cellDates:true});var nm=PV.wb.SheetNames;$("pvTitle").textContent="Excel report";$("pvSub").textContent="letter-progress-report-"+isoDay()+".xlsx · "+nm.length+" sheets";
      $("pvTabs").innerHTML=nm.map(function(x,i){return'<button type="button" data-pvs="'+esc(x)+'" class="'+(i?'':'on')+'">'+esc(x)+'</button>'}).join("");showSheet(nm[0])}}
  else if(k=="rpt"){$("pvTitle").textContent="PDF report";$("pvSub").textContent="letter-progress-report-"+isoDay()+".pdf · A4 landscape · all letters";$("pvBody").innerHTML=printHtml()}
  else{var l=data.filter(function(x){return x.id==id})[0];if(!l)return;$("pvTitle").textContent=l.ref+" - letter file";$("pvSub").textContent=l.ref+".pdf · personal file with stages, approvals and signatures";$("pvBody").innerHTML=letterHtml(l)}
  $("pvDl").textContent="Download "+(k=="xls"?"Excel":"PDF");if(!$("dPrev").open)$("dPrev").showModal();barRaise()}
$("pvDl").onclick=function(){startDownload(PV.k,PV.id,this)};
document.addEventListener("click",function(e){var b=e.target.closest("[data-pvs]");if(b){document.querySelectorAll("#pvTabs button").forEach(function(x){x.classList.toggle("on",x==b)});showSheet(b.dataset.pvs)}});

/* ---- profile details authentication: re-enter your password (and 2FA code) to view or change them ---- */
var AUTHV=0,AVF=0,AVL=0,AVT=null,AVMIN=10;
function isVerified(){return !!USER&&Date.now()<AUTHV}
function mask(t,v){v=String(v);if(t=="mail"){var i=v.indexOf("@");return i>1?v[0]+"•••"+v.slice(i):"••••••"}if(t=="phone")return"••••••"+v.slice(-3);if(t=="staff")return"••••"+v.slice(-2);return"••••"}
function mk(t,v){return v?(isVerified()?v:mask(t,v)):"-"}
function needAuth(msgId){if(isVerified())return true;pmsg(msgId,"Verify your identity first (see the box at the top).");try{$("authBox").scrollIntoView({behavior:"smooth",block:"center"})}catch(e){}return false}
function applyLock(){var v=isVerified();["pFull","pDesI","pPhone","pMail","pStaff","pOffice","pBio","pPhoto","pSave","pRm","mySave","myClr","myDel"].forEach(function(i){$(i).disabled=!v});
  $("mySig").style.pointerEvents=v?"":"none";$("mySig").style.opacity=v?"":".5";
  ["pPhone","pMail","pStaff"].forEach(function(i){var e=$(i);if(!v){e.value="";e.placeholder="Hidden - verify to view"}else e.placeholder=i=="pStaff"?"e.g. SP/1234":""})}
function refreshProfile(){drawAcct();fillProf()}
function startAVT(){clearInterval(AVT);AVT=setInterval(function(){var l=AUTHV-Date.now();if(l<=0){lockProfile(true);return}var e=$("avLeft");if(e)e.textContent=Math.floor(l/60000)+":"+("0"+Math.floor(l%60000/1000)).slice(-2)},1000)}
function lockProfile(auto){AUTHV=0;clearInterval(AVT);if(USER)slog(auto?"Profile details locked (time ran out)":"Locked profile details");refreshProfile()}
function drawAuth(){if(!USER)return;var a=acc(USER.u),b=$("authBox"),lock='<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',eye='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',eyeoff='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><path d="M3 3l18 18"/></svg>';
  if(isVerified()){var l=AUTHV-Date.now();b.style.borderLeft="4px solid var(--ok)";
    b.innerHTML='<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><div style="color:var(--ok)">'+lock+'</div><div style="flex:1;min-width:220px"><b>Identity verified</b><div style="color:var(--mute)">Profile details are unlocked for <b id="avLeft">'+Math.floor(l/60000)+":"+("0"+Math.floor(l%60000/1000)).slice(-2)+'</b>. They lock again automatically.</div></div><button class="btn ghost" id="avLock" type="button">Lock now</button></div>';return}
  b.style.borderLeft="4px solid var(--warn)";
  b.innerHTML='<div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap"><div style="color:var(--warn);padding-top:2px">'+lock+'</div><div style="flex:1;min-width:240px"><b>Profile details are protected</b><div style="color:var(--mute);margin-bottom:10px">Enter your password'+(a.tfa?' and the code from your authenticator app':'')+' to view or change your email, phone, Staff ID, signature, photo and ID card.</div>'+
    '<div class="row2" style="margin:0"><input id="avPw" type="password" placeholder="Password" autocomplete="current-password" style="max-width:240px"><button id="avTog" type="button" aria-label="Show password" title="Show password" style="background:none;border:0;color:var(--brand);cursor:pointer;padding:8px;border-radius:8px;display:inline-flex;align-items:center">'+eye+'</button>'+(a.tfa?'<input id="avCode" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="max-width:150px">':'')+'<button class="btn" id="avBtn" type="button">Verify</button></div><p class="err" id="avMsg"></p></div></div>';$("avTog").onclick=function(){var i=$("avPw"),sh=i.type=="password";i.type=sh?"text":"password";this.innerHTML=sh?eyeoff:eye;this.setAttribute("aria-label",sh?"Hide password":"Show password");this.setAttribute("title",sh?"Hide password":"Show password")}}
function doVerify(){if(!USER)return;var now=Date.now(),a=acc(USER.u);
  if(now<AVL){pmsg("avMsg","Too many attempts. Try again in "+Math.ceil((AVL-now)/1000)+" seconds.");return}
  var pw=$("avPw").value;if(!pw){pmsg("avMsg","Enter your password.");return}
  if(!window.crypto||!crypto.subtle){pmsg("avMsg","Verification is not supported in this browser.");return}
  var check=API?api("/functions/v1/app?action=verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pw:pw})}).then(function(r){return r.json().then(function(j){return!!(r.ok&&j.ok)})}).catch(function(){return false}):sha(pw).then(function(h){return h==(PW[USER.u]||USER.h)});
  check.then(function(okPw){var cp=a.tfa?tOk(a.tfa,($("avCode").value||"").trim()):Promise.resolve(true);
    return cp.then(function(okC){
      if(okPw&&okC){AVF=0;AUTHV=Date.now()+AVMIN*60000;slog("Verified identity to open profile details");startAVT();refreshProfile();return}
      AVF++;slog("Failed profile verification");a.hist.push({at:Date.now(),ok:false,m:"Profile verification failed",d:dev()});if(a.hist.length>20)a.hist.shift();sa();
      if(AVF>=5){AVL=Date.now()+30000;AVF=0;secNote(USER,"5 failed attempts to verify your identity for profile details")}
      pmsg("avMsg",a.tfa&&okPw&&!okC?"Incorrect authenticator code.":"Incorrect password"+(a.tfa?" or code":"")+".");$("avPw").value=""})})}
document.addEventListener("click",function(e){var t=e.target;if(t.id=="avBtn")doVerify();else if(t.id=="avLock")lockProfile(false)});
document.addEventListener("keydown",function(e){if(e.key!="Enter")return;var t=e.target;if(t.id=="avPw"){e.preventDefault();var c=$("avCode");if(c&&!c.value.trim())c.focus();else doVerify()}else if(t.id=="avCode"){e.preventDefault();doVerify()}});

/* ---- sign-in: Enter moves to the next step ---- */
(function(){var u=$("lu"),pw=$("lp"),f=$("loginForm");f.setAttribute("novalidate","");
  u.addEventListener("keydown",function(e){if(e.key!="Enter")return;e.preventDefault();if(!u.value.trim()){err("Enter your username.");u.focus();return}err("");pw.focus();try{pw.select()}catch(x){}});
  pw.addEventListener("keydown",function(e){if(e.key=="Enter"&&!u.value.trim()){e.preventDefault();err("Enter your username.");u.focus()}});
  f.addEventListener("submit",function(e){
    if(!u.value.trim()){e.stopImmediatePropagation();e.preventDefault();err("Enter your username.");u.focus();return}
    if(!pw.value){e.stopImmediatePropagation();e.preventDefault();err("Enter your password.");pw.focus()}},true)})();

/* ---- profile enhancements: cover, photo editor, work queue, activity heatmap, accent colour ---- */
var COV={ocean:"linear-gradient(135deg,#0b3d91,#1fa2c6)",sunset:"linear-gradient(135deg,#ff7e5f,#6a3093)",forest:"linear-gradient(135deg,#0f5132,#7bc67e)",navy:"linear-gradient(135deg,#0b1b3a,#2f5bea)"},
  COVN=[["stilt","Stilt fishermen"],["light","Galle lighthouse"],["ocean","Ocean"],["sunset","Sunset"],["forest","Forest"],["navy","Navy"]],
  ACCS=[["#2f5bea","Blue"],["#0d9488","Teal"],["#7c3aed","Purple"],["#ea580c","Orange"],["#e11d48","Rose"],["#16a34a","Green"]];
function coverBg(p){var k=p.cover||"stilt";if(k=="custom"&&p.coverImg)return'#0b1b3a url("'+p.coverImg+'") center/cover';
  if(k=="stilt"){var h=document.querySelector(".hero img");return'#0b1b3a url("'+(h?h.src:"")+'") center 62%/cover'}
  if(k=="light")return'#0b1b3a url("'+$("loginImg").src+'") center 45%/cover';return COV[k]||COV.navy}
function applyCover(){try{$("pCover").style.background=coverBg(pr(me()))}catch(e){}}
function drawCovPick(){var p=pr(me()),k=p.cover||"stilt";$("covG").innerHTML=COVN.map(function(c){var bg=coverBg({cover:c[0]});return'<button type="button" data-cov="'+c[0]+'" title="'+c[1]+'" class="'+(k==c[0]?'on':'')+'" style="background:'+bg.replace(/"/g,"'")+';background-size:cover;background-position:center"></button>'}).join("")}
$("covBtn").onclick=function(e){e.stopPropagation();var pk=$("covPick");pk.hidden=!pk.hidden;if(!pk.hidden)drawCovPick()};
document.addEventListener("click",function(e){var t=e.target,c=t.closest("[data-cov]");
  if(c){var p=PROF[me()]=PROF[me()]||{};p.cover=c.dataset.cov;saveProf();applyCover();drawCovPick();return}
  if(!t.closest("#covPick")&&!t.closest("#covBtn"))$("covPick").hidden=true;
  var a=t.closest("[data-acc]");if(a&&USER){var q=acc(USER.u).prefs;q.accent=a.dataset.acc=="#2f5bea"?"":a.dataset.acc;sa();slog("Updated preferences");applyPrefs();drawAcc();return}
  if(t.closest(".cam")&&!isVerified()){e.preventDefault();needAuth("pMsg");return}
  var qa=t.closest("[data-qa]");if(qa){var k=qa.dataset.qa;if(k=="sec"){document.querySelector('#pTabs [data-pt=sec]').click();return}
    document.querySelector('#pTabs [data-pt=profile]').click();var tg=k=="queue"?$("pQueue"):(isVerified()?$("pFull"):$("authBox"));
    try{tg.scrollIntoView({behavior:"smooth",block:"center"});if(k=="edit"){if(isVerified())$("pFull").focus();else if($("avPw"))$("avPw").focus()}}catch(x){}}});
$("covIn").onchange=function(){var f=this.files[0],el=this;if(!f)return;var rd=new FileReader();rd.onload=function(){var im=new Image();im.onload=function(){var W=1400,H=350,c=document.createElement("canvas");c.width=W;c.height=H;var k=Math.max(W/im.width,H/im.height),w=im.width*k,h=im.height*k;c.getContext("2d").drawImage(im,(W-w)/2,(H-h)/2,w,h);
  var p=PROF[me()]=PROF[me()]||{};p.cover="custom";p.coverImg=c.toDataURL("image/jpeg",.8);saveProf();applyCover();drawCovPick();$("covPick").hidden=true};im.src=rd.result};rd.readAsDataURL(f);el.value=""};
/* photo editor: drag and zoom before saving */
var CR={img:null,x:0,y:0,z:1,cb:null};
function openCrop(f,cb){var rd=new FileReader();rd.onload=function(){var im=new Image();im.onload=function(){CR.img=im;CR.x=0;CR.y=0;CR.z=1;CR.cb=cb||null;$("crZoom").value=1;drawCrop();$("dCrop").showModal()};im.src=rd.result};rd.readAsDataURL(f)}
function cropGeom(S){var im=CR.img,sc=Math.max(S/im.width,S/im.height)*CR.z,w=im.width*sc,h=im.height*sc,mx=Math.max(0,(w-S)/2),my=Math.max(0,(h-S)/2);CR.x=Math.max(-mx,Math.min(mx,CR.x));CR.y=Math.max(-my,Math.min(my,CR.y));return{w:w,h:h,ox:(S-w)/2+CR.x,oy:(S-h)/2+CR.y}}
function drawCrop(){var c=$("crCv"),x=c.getContext("2d"),S=c.width,g=cropGeom(S);x.fillStyle="#111";x.fillRect(0,0,S,S);x.drawImage(CR.img,g.ox,g.oy,g.w,g.h);
  x.save();x.fillStyle="rgba(0,0,0,.55)";x.beginPath();x.rect(0,0,S,S);x.arc(S/2,S/2,S/2-8,0,Math.PI*2,true);x.fill("evenodd");x.restore();x.strokeStyle="#fff";x.lineWidth=2;x.beginPath();x.arc(S/2,S/2,S/2-8,0,Math.PI*2);x.stroke()}
(function(){var c=$("crCv"),dr=null;
  c.addEventListener("pointerdown",function(e){dr=[e.clientX,e.clientY];try{c.setPointerCapture(e.pointerId)}catch(z){}c.style.cursor="grabbing";e.preventDefault()});
  c.addEventListener("pointermove",function(e){if(!dr)return;var r=c.getBoundingClientRect(),k=c.width/r.width;CR.x+=(e.clientX-dr[0])*k;CR.y+=(e.clientY-dr[1])*k;dr=[e.clientX,e.clientY];drawCrop()});
  ["pointerup","pointercancel"].forEach(function(n){c.addEventListener(n,function(){dr=null;c.style.cursor="grab"})});
  $("crZoom").oninput=function(){CR.z=+this.value;drawCrop()};
  $("crSave").onclick=function(){var S=320,g=cropGeom(S),o=document.createElement("canvas");o.width=o.height=256;var k=256/S;o.getContext("2d").drawImage(CR.img,g.ox*k,g.oy*k,g.w*k,g.h*k);
    var url=o.toDataURL("image/jpeg",.88);$("dCrop").close();
    if(CR.cb){var cb=CR.cb;CR.cb=null;cb(url);return}
    var p=PROF[me()]=PROF[me()]||{};p.photo=url;saveProf();slog("Updated profile photo");side();renderProf();drawAcct();pmsg("pMsg","Photo updated.",1)}})();
/* work queue */
function drawQueue(){var m=me(),n=Date.now(),mine=data.filter(function(l){return l.admin==m&&isOpen(l)}).sort(function(a,b){return dueOf(a)-dueOf(b)}),ap=data.filter(function(l){return l.appr=="Pending"&&l.approver==m});
  function due(l){var d=dueOf(l)-n,days=Math.floor(Math.abs(d)/D);return d<0?'<span class="late">Overdue '+(days||"<1")+' d</span>':d<D?'<span class="late" style="color:var(--warn)">Due today</span>':'<span class="wait">in '+days+' d</span>'}
  function row(l){return'<div class="item '+l.section+'" data-id="'+l.id+'"><div><b>'+esc(l.subject)+'</b><small><span class="dot"></span>'+esc(l.ref)+' · '+esc(l.status)+'</small></div>'+due(l)+'</div>'}
  $("pQueue").innerHTML=(ap.length?'<label>Waiting for my approval ('+ap.length+')</label>'+ap.map(row).join(""):"")+'<label style="margin-top:'+(ap.length?14:0)+'px">My open letters ('+mine.length+')</label>'+(mine.slice(0,6).map(row).join("")||'<div class="empty">Nothing open. Well done.</div>')+(mine.length>6?'<p style="color:var(--mute);margin:8px 0 0;font-size:13px">+ '+(mine.length-6)+' more in All letters</p>':'')}
/* 12-week activity heatmap */
function drawHeat(){var m=USER.name,t0=new Date();t0.setHours(0,0,0,0);var N=84,st=t0.getTime()-(N-1)*D,cnt=[];for(var i=0;i<N;i++)cnt.push(0);
  function add(at){var i=Math.floor((at-st)/D);if(i>=0&&i<N)cnt[i]++}
  audit.forEach(function(a){if(a.by==m&&a.t!="Viewed")add(a.at)});SYS.forEach(function(x){if(x.by==m)add(x.at)});
  var mx=Math.max.apply(null,cnt.concat([1])),tot=cnt.reduce(function(a,b){return a+b},0),act=cnt.filter(function(c){return c>0}).length,streak=0;for(i=N-1;i>=0&&cnt[i]>0;i--)streak++;
  var T=function(k,v){return'<div class="ftile"><label>'+k+'</label><div style="font-size:18px">'+v+'</div></div>'};
  $("heat").innerHTML='<div class="hmw">'+cnt.map(function(c,i){var d=new Date(st+i*D);return'<i class="hm'+(c?' l'+Math.max(1,Math.ceil(c/mx*4)):'')+'" title="'+d.toLocaleDateString("en-GB",{day:"numeric",month:"short"})+": "+c+" action"+(c==1?"":"s")+'"></i>'}).join("")+'</div><div style="display:flex;gap:5px;align-items:center;margin:8px 0 14px;color:var(--mute);font-size:12px">Less <i class="hm"></i><i class="hm l1"></i><i class="hm l2"></i><i class="hm l3"></i><i class="hm l4"></i> More</div>'+
    '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">'+T("Actions",tot)+T("Active days",act)+T("Current streak",streak+" day"+(streak==1?"":"s"))+'</div>'}
/* accent colour */
function drawAcc(){if(!USER)return;var cur=acc(USER.u).prefs.accent||"#2f5bea";$("prAcc").innerHTML=ACCS.map(function(c){return'<button type="button" class="sw'+(cur==c[0]?' on':'')+'" data-acc="'+c[0]+'" title="'+c[1]+'" aria-label="'+c[1]+'" style="background:'+c[0]+'"></button>'}).join("")}

/* ---- Sinhala in PDFs: the browser shapes the text, then it is placed in the PDF as an image ---- */
var SIN=/[\u0D80-\u0DFF]/;
function sinImg(t,pt,bold,col,maxMm,lh){var F=4,pxmm=72/25.4*F,font=(bold?"700 ":"400 ")+(pt*F)+'px "Noto Sans Sinhala","Iskoola Pota","Nirmala UI","Sinhala MN","Sinhala Sangam MN",sans-serif',
    m=document.createElement("canvas").getContext("2d");m.font=font;var words=String(t).split(/(\s+)/),lines=[],cur="";
  words.forEach(function(w){var tst=cur+w;if(cur.trim()&&m.measureText(tst).width/pxmm>maxMm){lines.push(cur.trim());cur=w.replace(/^\s+/,"")}else cur=tst});if(cur.trim())lines.push(cur.trim());
  var css="rgb("+col.join(",")+")",hpx=Math.ceil(lh*pxmm);
  return lines.map(function(l){var cv=document.createElement("canvas"),wpx=Math.ceil(m.measureText(l).width)+6;cv.width=wpx;cv.height=hpx;var g=cv.getContext("2d");g.font=font;g.fillStyle=css;g.textBaseline="alphabetic";g.fillText(l,3,hpx*.74);return{u:cv.toDataURL("image/png"),w:wpx/pxmm,h:lh}})}
/* ================= live sync, sortable tables, charts, password gate =================
   Additive layer. The helpers are top-level because render() already runs while the
   document is being parsed; the DOM, styles and wrappers are installed at the bottom. */
var SNAP1=0;
function trunc(s,n){s=String(s==null?"":s);return s.length>n?s.slice(0,n-1)+"…":s}
function runTween(ms,step){var t0=Date.now();(function f(){var p=Math.min(1,(Date.now()-t0)/ms);step(1-Math.pow(1-p,3));if(p<1)requestAnimationFrame(f)})()}

/* ---- toasts ---- */
function toastBox(){var e=$("toasts");if(!e){e=document.createElement("div");e.id="toasts";e.setAttribute("aria-live","polite");document.body.appendChild(e)}return e}
function toast(msg,kind){var box=toastBox(),b=document.createElement("div");
  b.className="toast "+(kind||"info");b.innerHTML='<i></i><span>'+esc(msg)+"</span>";
  box.appendChild(b);while(box.children.length>4)box.removeChild(box.firstChild);
  setTimeout(function(){b.classList.add("out");setTimeout(function(){if(b.parentNode)b.parentNode.removeChild(b)},340)},kind=="bad"?6500:4200)}

/* ---- sync indicator ---- */
function liveChip(){var e=$("live");if(e)return e;
  var row=document.querySelector(".top .row2");if(!row)return null;
  e=document.createElement("span");e.id="live";e.className="live idle";e.title="Shared server status";
  e.innerHTML='<i></i><b>Offline</b><small></small><button type="button" title="Check for updates now" aria-label="Check for updates now">&#8635;</button>';
  row.insertBefore(e,row.firstChild);
  e.querySelector("button").onclick=function(){if(!API||!USER){toast("This copy is not connected to the shared server.","bad");return}
    TSTATE="syncing";setLive();fetchSnap().then(function(j){if(j&&j.ok)applySnap(j)})};
  return e}
function setLive(){var e=liveChip();if(!e)return;
  e.className="live "+TSTATE;
  e.querySelector("b").textContent={idle:"Offline",syncing:"Syncing",live:"Live",error:"Retry"}[TSTATE]||"Offline";
  e.querySelector("small").textContent=TSYNC?" · "+new Date(TSYNC).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",second:"2-digit"}):""}

/* ---- sorting and pagination ---- */
function cmpVal(x,y,d){return x<y?-d:x>y?d:0}
function listSort(a){var f=LKEY[LS.k]||LKEY.start;return a.slice().sort(function(p,q){return cmpVal(f(p),f(q),LS.d)})}
function pageOf(a,st){var pages=Math.max(1,Math.ceil(a.length/st.n));if(st.p>pages)st.p=pages;if(st.p<1)st.p=1;
  var s=(st.p-1)*st.n;return{start:s,rows:a.slice(s,s+st.n),pages:pages}}
function listPage(a){return pageOf(a,LS)}
function memFilter(){var q=(MS.q||"").trim().toLowerCase();
  return USERS.filter(function(u){if(!q)return true;var p=PROF[u.name]||{};
    return (u.u+" "+u.name+" "+(p.staff||"")).toLowerCase().indexOf(q)>-1})}
function memSort(a){return a.slice().sort(function(p,q){var x,y,k=MS.k;
  if(k=="name"){x=p.name.toLowerCase();y=q.name.toLowerCase()}
  else if(k=="role"){x=/^admin[1-9]$/.test(p.u)?0:1;y=/^admin[1-9]$/.test(q.u)?0:1}
  else if(k=="status"){x=String(acc(p.u).status);y=String(acc(q.u).status)}
  else if(k=="last"){x=acc(p.u).last||0;y=acc(q.u).last||0}
  else{x=p.u;y=q.u}
  return cmpVal(x,y,MS.d)})}
function memPage(a){return pageOf(a,MS)}
function drawPager(id,total,pg,st,noun){var e=$(id);if(!e)return;
  var key=id=="listPager"?"L":"M";
  if(!total){e.innerHTML=st.q?'<span class="pinfo">No '+noun+"s match &ldquo;"+esc(st.q)+'&rdquo;.</span>':"";return}
  var h='<span class="pinfo">Showing '+(pg.start+1)+"–"+(pg.start+pg.rows.length)+" of "+total+" "+noun+(total==1?"":"s")+"</span>";
  h+='<button type="button" class="pbtn" data-pgk="'+key+'" data-pg="prev"'+(st.p<=1?" disabled":"")+">&lsaquo; Prev</button>";
  var lo=Math.max(1,Math.min(st.p-2,pg.pages-5)),hi=Math.min(pg.pages,lo+5);
  for(var i=lo;i<hi;i++)h+='<button type="button" class="pbtn'+(i==st.p?" on":"")+'" data-pgk="'+key+'" data-pg="'+i+'">'+i+"</button>";
  h+='<button type="button" class="pbtn" data-pgk="'+key+'" data-pg="next"'+(st.p>=pg.pages?" disabled":"")+">Next &rsaquo;</button>";
  h+='<label class="psel">Per page <select data-psk="'+key+'">'+[10,25,50,100,100000].map(function(n){
    return'<option value="'+n+'"'+(st.n==n?" selected":"")+'">'+(n>1000?"All":n)+"</option>"}).join("")+"</select></label>";
  e.innerHTML=h}
function syncSort(heads,attr,st){Array.prototype.forEach.call(heads,function(th){
  var k=th.getAttribute(attr);if(!k)return;var on=k==st.k;
  if(!th.getAttribute("data-label"))th.setAttribute("data-label",th.textContent);
  th.classList.toggle("sk-on",on);th.setAttribute("aria-sort",on?(st.d<0?"descending":"ascending"):"none");
  th.textContent=th.getAttribute("data-label")+(on?(st.d<0?" ▼":" ▲"):"")})}

/* ---- analytics filters and charts ---- */
function SFILT(){var now=Date.now(),from=SF.r?now-SF.r*D:0;
  return data.filter(function(l){return(!from||l.start>=from||l.end>=from)&&(!SF.s||l.section==SF.s)})}
function sfBar(){var e=$("sfBar");if(e)return e;
  var host=$("vStats");if(!host)return null;
  e=document.createElement("div");e.id="sfBar";e.className="sfbar";
  e.innerHTML='<label for="sfR">Period</label><select id="sfR">'+[[0,"All time"],[7,"Last 7 days"],[30,"Last 30 days"],[90,"This quarter"],[365,"Last 12 months"]]
    .map(function(o){return'<option value="'+o[0]+'">'+o[1]+"</option>"}).join("")
    +'</select><label for="sfS">Section</label><select id="sfS"><option value="">All sections</option>'+SECS.map(function(s){return"<option>"+s+"</option>"}).join("")
    +'</select><span id="sfCount"></span><button type="button" class="btn ghost" id="sfReset">Reset</button>';
  host.insertBefore(e,host.firstChild);
  e.querySelector("#sfR").onchange=function(){SF.r=+this.value;LS.p=1;render()};
  e.querySelector("#sfS").onchange=function(){SF.s=this.value;render()};
  e.querySelector("#sfReset").onclick=function(){SF={r:0,s:""};sfBar().querySelector("#sfR").value="0";sfBar().querySelector("#sfS").value="";render();toast("Filters reset")};
  return e}
function hb(rows,min){var mx=Math.max.apply(null,rows.map(function(r){return r[1]}).concat([min||1]));
  return'<div class="bar2">'+rows.map(function(r){return"<div><p><span>"+esc(r[0])+'</span><span style="color:'+(r[2]||"var(--ink)")+'">'+esc(r[1])+"</span></p>"
    +'<div class="meter"><i style="width:'+(r[1]/mx*100).toFixed(1)+'%"></i></div></div>'}).join("")+"</div>"}
function svgBars(cats,sets){var W=560,H=176,pl=34,pr=8,pt=10,pb=28,iw=W-pl-pr,ih=H-pt-pb,mx=1;
  cats.forEach(function(c){sets.forEach(function(s){mx=Math.max(mx,s.v[c.i]||0)})});mx=Math.max(4,Math.ceil(mx/4)*4);
  var g='<svg viewBox="0 0 '+W+" "+H+'" class="ch" preserveAspectRatio="none"><title>'+esc(sets.map(function(s){return s.n}).join(" and "))+"</title>";
  for(var t=0;t<=4;t++){var y=pt+ih-ih*t/4;g+='<line x1="'+pl+'" y1="'+y+'" x2="'+(W-pr)+'" y2="'+y+'" stroke="var(--line)" stroke-width="1"/>'
    +'<text x="'+(pl-6)+'" y="'+(y+3)+'" text-anchor="end" class="ax">'+Math.round(mx*t/4)+"</text>"}
  var bw=iw/cats.length,sw=Math.max(3,Math.min(16,(bw-6)/sets.length));
  cats.forEach(function(c,i){sets.forEach(function(s,j){var v=s.v[i]||0,h=ih*v/mx,x=pl+i*bw+(bw-sw*sets.length)/2+j*sw,y=pt+ih-h;
    g+='<rect x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+(sw-2).toFixed(1)+'" height="'+Math.max(v?1.5:0,h).toFixed(1)+'" rx="2" fill="'+s.c+'"><title>'
      +esc(c.t+": "+s.n+" "+v)+"</title></rect>"})});
  cats.forEach(function(c,i){if(c.show)g+='<text x="'+(pl+i*bw+bw/2).toFixed(1)+'" y="'+(H-9)+'" text-anchor="middle" class="ax">'+esc(c.t)+"</text>"});
  return g+"</svg>"}
function drawDynStats(){var host=$("stats");if(!host||!USER)return;
  var src=SFILT(),n=Date.now(),bar=$("sfBar");
  if(bar){var c=bar.querySelector("#sfCount");if(c)c.textContent=src.length+" of "+data.length+" letters in view"}
  var old=$("dynPanel");if(old&&old.parentNode)old.parentNode.removeChild(old);
  if(!src.length){return}
  var days=SF.r?Math.min(SF.r,370):Math.max(1,Math.round((n-Math.min.apply(null,src.map(function(l){return l.start})))/D));
  var mode=days<=45?"day":days<=180?"week":"month",buckets=[];
  var end=new Date();end.setHours(23,59,59,999);
  var span=mode=="day"?Math.min(days,45):mode=="week"?Math.min(Math.ceil(days/7),26):Math.min(Math.ceil(days/30),12);
  for(var i=span-1;i>=0;i--){var a,b,lab;
    if(mode=="day"){b=+end-i*D;a=b-D;lab=new Date(a).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}
    else if(mode=="week"){b=+end-i*7*D;a=b-7*D;lab=new Date(a).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}
    else{var d=new Date();d.setDate(1);d.setHours(0,0,0,0);d.setMonth(d.getMonth()-i);a=+d;b=new Date(d.getFullYear(),d.getMonth()+1,1).getTime();lab=d.toLocaleDateString("en-GB",{month:"short"})}
    buckets.push({a:a,b:b,t:lab,show:mode=="day"?i%Math.ceil(span/10)==0:i%Math.ceil(span/6)==0,i:span-1-i})}
  var rec=[],cls=[];
  buckets.forEach(function(k){rec.push(src.filter(function(l){return l.start>=k.a&&l.start<k.b}).length);
    cls.push(src.filter(function(l){return l.end&&l.end>=k.a&&l.end<k.b}).length)});
  var cats=buckets.map(function(k){return{t:k.t,show:k.show}});
  var open=src.filter(isOpen),ageB=[[0,0],[0,0],[0,0],[0,0]];
  open.forEach(function(l){var d=Math.floor((n-l.start)/D);ageB[d<=3?0:d<=7?1:d<=14?2:3][0]++});
  var closed=src.filter(function(l){return!isOpen(l)}),bySec=SECS.map(function(s){
    var a=closed.filter(function(l){return l.section==s});
    return[s+" · "+a.length+" closed",a.length?+(a.reduce(function(x,l){return x+(l.end-l.start)},0)/a.length/D).toFixed(1):0]});
  var mix=STAGES.map(function(st){return[st,src.filter(function(l){return l.status==st}).length]});
  var mxt=src.length||1,mx2=0;
  var p=document.createElement("div");p.id="dynPanel";p.className="panel";p.style.marginBottom="16px";
  var html='<h2>Trends'+(SF.r||SF.s?" <small>"+esc((SF.r?SF.r+" days":"")+(SF.r&&SF.s?" · ":"")+(SF.s||""))+"</small>":"")+"</h2>";
  html+='<div class="g22"><div><h3 style="margin:0 0 8px;font-size:14px">Received against closed, by '+(mode=="day"?"day":mode=="week"?"week":"month")+"</h3>"
    +svgBars(cats,[{n:"Received",v:rec,c:"#2f5bea"},{n:"Closed",v:cls,c:"#16a34a"}])
    +'<p class="lg"><span><i style="background:#2f5bea"></i>Received</span><span><i style="background:#16a34a"></i>Closed</span></p></div>';
  html+='<div><h3 style="margin:0 0 8px;font-size:14px">Open letters by age</h3>'+hb(ageB.map(function(x,i){
      return[["Up to 3 days","4 to 7 days","8 to 14 days","Over 14 days"][i],x[0],i>1?"var(--bad)":i?"var(--warn)":"var(--ink)"]}),1)
    +'<h3 style="margin:16px 0 8px;font-size:14px">Average days to close, by section</h3>'+hb(bySec,1)+"</div></div>";
  html+='<h3 style="margin:16px 0 8px;font-size:14px">Where every letter in view stands</h3><div class="stack">'
    +STAGES.map(function(st,i){var v=mix[i][1];if(!v)return"";mx2+=v;
      return'<i style="width:'+(v/mxt*100).toFixed(2)+'%;background:'+["#94a3b8","#2f5bea","#7c3aed","#16a34a"][i]+'"><b>'+v+"</b></i>"}).join("")+"</div>"
    +'<p class="lg">'+STAGES.map(function(st,i){return'<span><i style="background:'+(mix[i][1]?["#94a3b8","#2f5bea","#7c3aed","#16a34a"][i]:"var(--line)")+'"></i>'+st+" ("+mix[i][1]+")</span>"}).join("")+"</p>";
  p.innerHTML=html;host.insertBefore(p,host.firstChild)}

/* ---- dashboard counters and change detection ---- */
function animKpis(){var box=$("kpis");if(!box)return;
  Array.prototype.forEach.call(box.querySelectorAll(".kpi"),function(k){var b=k.querySelector("b"),s=k.querySelector("span");if(!b||!s)return;
    var txt=b.textContent.trim(),m=/^([\d.,]+)(.*)$/.exec(txt);if(!m)return;
    var to=parseFloat(m[1].replace(/,/g,""));if(!isFinite(to))return;
    var dec=(m[1].split(".")[1]||"").length,key=s.textContent;var from=KPV[key];KPV[key]=to;
    if(from===undefined||from===to||Math.abs(to-from)<1e-9)return;
    b.textContent=fmtK(from,dec)+m[2];
    runTween(650,function(p){b.textContent=fmtK(from+(to-from)*p,dec)+m[2]})})}
function fmtK(v,dec){return dec?v.toFixed(dec):String(Math.round(v))}
function indexLetters(){var m={};data.forEach(function(l){m[String(l.id)]=l.status+"|"+l.admin+"|"+(l.end||0)});return m}
function flash(id){FLASH[id]=Date.now();setTimeout(function(){delete FLASH[id];if(view=="List")renderList()},9000)}
function diffLetters(prev){var now=Date.now();
  data.forEach(function(l){var id=String(l.id),was=prev[id],sig=l.status+"|"+l.admin+"|"+(l.end||0);
    if(!was){if(l.start>now-2*D){toast("New letter "+(l.refNo||l.ref)+" · "+trunc(l.subject,44),"info");flash(id)}}
    else if(was!==sig){toast((l.refNo||l.ref)+" moved to "+l.status,"info");flash(id)}})}

/* ---- sidebar routing ---- */
function navTo(v){
  if(v=="Mem"&&USER&&can("users")){show("Prof");var t=document.querySelector('#pTabs [data-pt="perm"]');if(t)t.click();
    var box=$("umBox");if(box&&box.scrollIntoView)setTimeout(function(){box.scrollIntoView({behavior:"smooth",block:"start"})},60);return}
  show(v)}

/* ---- first-login password gate ---- */
function gateEl(){var d=$("dGate");if(d)return d;
  d=document.createElement("dialog");d.id="dGate";d.setAttribute("aria-label","Set a new password");
  d.innerHTML='<form id="gateForm" novalidate><h2>Set your own password</h2>'
   +'<p class="gs">The password on your card is shared with the administrator who issued it. Choose one only you know before LetterTrack opens.</p>'
   +'<div id="gateOldWrap"><label for="gateOld">Current password</label><input id="gateOld" type="password" autocomplete="current-password" maxlength="200"></div>'
   +'<label for="gateNew">New password</label><input id="gateNew" type="password" autocomplete="new-password" maxlength="200" placeholder="at least 8 characters">'
   +'<label for="gateNew2">Repeat it</label><input id="gateNew2" type="password" autocomplete="new-password" maxlength="200">'
   +'<p class="hint">Use 8 characters or more, with a number or symbol. Do not reuse a password you use elsewhere.</p>'
   +'<p class="err" id="gateMsg" role="status"></p><div class="row2" style="margin:14px 0 0">'
   +'<button class="btn" type="submit">Save and continue</button><button class="btn ghost" type="button" id="gateOut">Sign out</button></div></form>';
  document.body.appendChild(d);
  d.addEventListener("cancel",function(e){e.preventDefault()});
  d.addEventListener("click",function(e){if(e.target===d)e.preventDefault()});
  d.querySelector("#gateOut").onclick=function(){PWGATE=null;d.close();try{$("out").click()}catch(e){}};
  d.querySelector("#gateForm").addEventListener("submit",function(e){e.preventDefault();gateSubmit()});
  return d}
function openGate(u,oldPw){var d=gateEl();PWGATE={u:u,old:oldPw||null};
  d.querySelector("#gateOldWrap").hidden=!!oldPw;
  d.querySelector("#gateOld").value="";d.querySelector("#gateNew").value="";d.querySelector("#gateNew2").value="";
  d.querySelector("#gateMsg").textContent="";
  try{d.showModal()}catch(e){return}
  setTimeout(function(){(oldPw?d.querySelector("#gateNew"):d.querySelector("#gateOld")).focus()},60)}
function gateSubmit(){var g=PWGATE;if(!g)return;var d=$("dGate");
  var o=g.old||d.querySelector("#gateOld").value,n=d.querySelector("#gateNew").value,n2=d.querySelector("#gateNew2").value;
  function bad(m){d.querySelector("#gateMsg").textContent=m;d.querySelector("#gateNew").focus()}
  if(n.length<8)return bad("Use at least 8 characters.");
  if(n!==n2)return bad("The two passwords do not match.");
  if(n===o)return bad("Choose a password you have not used here before.");
  if(n.toLowerCase()==g.u.name.toLowerCase()||g.u.u.split("/").pop()&&n.toLowerCase().indexOf(g.u.u.split("/").pop().toLowerCase())>-1)
    return bad("Do not use your own staff ID as your password.");
  var btn=d.querySelector("#gateForm button[type=submit]");btn.disabled=true;btn.textContent="Saving…";
  api("/functions/v1/app?action=setpw",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"setpw",o:o,n:n})})
   .then(function(r){return r.json().then(function(j){return{r:r,j:j}})})
   .then(function(o2){btn.disabled=false;btn.textContent="Save and continue";
     if(!o2.r.ok||!o2.j.ok){var m=o2.j.error;
       return bad(m=="wrong_password"?"That current password is not right.":m=="same_password"?"Choose a different password.":"Could not save. Try again.")}
     acc(g.u.u).pw_tmp=false;d.close();PWGATE=null;
     enter(g.u);startPoll();fetchSnap().then(function(j){if(j&&j.ok)applySnap(j)});
     toast("Password updated. Welcome to LetterTrack, "+g.u.name+".","ok")})
   .catch(function(){btn.disabled=false;btn.textContent="Save and continue";bad("Cannot reach the server. Check your connection.")})}

/* ---- install: styles, wrappers, listeners ---- */
(function(){
  var st=document.createElement("style");st.textContent=
   '#toasts{position:fixed;right:18px;bottom:18px;z-index:90;display:flex;flex-direction:column;gap:8px;max-width:min(360px,calc(100vw - 36px));pointer-events:none}'
  +'.toast{display:flex;gap:9px;align-items:flex-start;background:var(--card);color:var(--ink);border:1px solid var(--line);border-left:3px solid #2f5bea;'
  +'border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.4;box-shadow:0 10px 30px rgba(8,13,28,.22);animation:tin .26s ease both}'
  +'.toast.ok{border-left-color:#16a34a}.toast.bad{border-left-color:#dc2626}.toast.out{animation:tout .3s ease both}'
  +'.toast i{width:7px;height:7px;border-radius:50%;background:#2f5bea;margin-top:5px;flex:none}.toast.ok i{background:#16a34a}.toast.bad i{background:#dc2626}'
  +'@keyframes tin{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}'
  +'@keyframes tout{to{opacity:0;transform:translateY(6px)}}'
  +'.live{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--mute);border:1px solid var(--line);border-radius:999px;padding:4px 6px 4px 10px;background:var(--card);margin-right:6px}'
  +'.live i{width:7px;height:7px;border-radius:50%;background:#94a3b8;flex:none}'
  +'.live b{font-weight:600;color:var(--ink)}.live small{color:var(--mute)}'
  +'.live.live i{background:#16a34a;box-shadow:0 0 0 0 rgba(22,163,74,.6);animation:pulse 2.4s ease-out infinite}'
  +'.live.syncing i{background:#f59e0b;animation:spin 1.1s linear infinite}'
  +'.live.error i,.live.idle i{background:#dc2626}'
  +'.live button{border:0;background:none;color:var(--mute);cursor:pointer;font-size:14px;line-height:1;padding:2px 4px;border-radius:6px}'
  +'.live button:hover{color:var(--ink);background:rgba(127,127,127,.16)}'
  +'@keyframes pulse{70%{box-shadow:0 0 0 7px rgba(22,163,74,0)}100%{box-shadow:0 0 0 0 rgba(22,163,74,0)}}'
  +'@keyframes spin{to{transform:rotate(360deg)}}'
  +'th.sk{cursor:pointer;user-select:none;white-space:nowrap}th.sk:hover{color:var(--ink)}th.sk-on{color:var(--ink);font-weight:700}'
  +'.pager{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:10px 18px;border-top:1px solid var(--line);font-size:12.5px;color:var(--mute)}'
  +'.pbtn{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:7px;padding:4px 9px;font:inherit;font-size:12.5px;cursor:pointer}'
  +'.pbtn:hover:not(:disabled){border-color:#2f5bea}.pbtn.on{background:#2f5bea;border-color:#2f5bea;color:#fff;font-weight:600}.pbtn:disabled{opacity:.4;cursor:default}'
  +'.pinfo{margin-right:6px}.psel{margin-left:auto;color:var(--mute)}.psel select{width:auto;margin:0 0 0 4px}'
  +'tr.flash{animation:rowflash 1.6s ease-out}tr.flash td{background:rgba(47,91,234,.10)}'
  +'@keyframes rowflash{0%{background:rgba(47,91,234,.30)}100%{background:rgba(47,91,234,0)}}'
  +'.umtools{display:flex;align-items:center;gap:10px;padding:10px 18px 0}.umtools input{max-width:280px}'
  +'.umtools span{font-size:12px;color:var(--mute)}'
  +'.sfbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 14px;padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card)}'
  +'.sfbar label{font-size:12px;color:var(--mute)}.sfbar select{width:auto;margin:0}.sfbar span{margin-left:auto;font-size:12px;color:var(--mute)}'
  +'.sfbar .btn{margin-left:8px;padding:6px 12px;font-size:12.5px}'
  +'#dynPanel h2 small{font-weight:500;color:var(--mute);font-size:12px;margin-left:6px}'
  +'.ch{width:100%;height:176px;display:block}.ch .ax{font-size:9px;fill:var(--mute)}'
  +'.lg{display:flex;gap:14px;flex-wrap:wrap;margin:8px 0 0;font-size:12px;color:var(--mute)}'
  +'.lg span{display:inline-flex;align-items:center;gap:5px}.lg i{width:9px;height:9px;border-radius:2px;display:inline-block}'
  +'.stack{display:flex;height:26px;border-radius:7px;overflow:hidden;background:var(--line)}'
  +'.stack i{display:flex;align-items:center;justify-content:center;min-width:26px;color:#fff;font-size:11px;font-style:normal}'
  +'.stack b{font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.35)}'
  +'#dGate{width:min(430px,calc(100% - 24px))}#dGate form{padding:22px 22px 20px}#dGate h2{margin:0 0 6px;font-size:19px}'
  +'#dGate .gs{margin:0 0 14px;color:var(--mute);font-size:13px;line-height:1.5}#dGate .hint{margin:6px 0 0;font-size:11.5px;color:var(--mute)}'
  +'#dGate input{width:100%}#dGate label{margin-top:10px}'
  +'@media(prefers-reduced-motion:reduce){.toast,.live i,.live b{animation:none!important}tr.flash td{background:none}#toasts{transition:none}}';
  document.head.appendChild(st);

  var _rl=renderList;renderList=function(){_rl();syncSort(document.querySelectorAll("#vList th.sk"),"data-sk",LS)};
  var _rd=renderDash;renderDash=function(){_rd();animKpis()};
  var _rs=renderStats;renderStats=function(){_rs();drawDynStats()};
  var _as=applySnap;applySnap=function(j){var prev=j&&j.ok&&USER?indexLetters():null;_as(j);
    if(prev){diffLetters(prev);SNAP1++}};
  var _fs=fetchSnap;fetchSnap=function(){if(!API||!TOK)return _fs();TSTATE="syncing";setLive();
    return _fs().then(function(j){TSYNC=Date.now();TSTATE=j&&j.ok?"live":"error";setLive();return j},
      function(){TSTATE="error";setLive();return null})};

  document.addEventListener("click",function(e){
    var th=e.target.closest&&e.target.closest("th.sk[data-sk]");
    if(th){var k=th.getAttribute("data-sk");LS.d=LS.k==k?-LS.d:-1;LS.k=k;LS.p=1;renderList();return}
    var mh=e.target.closest&&e.target.closest("th.sk[data-mk]");
    if(mh){var mk=mh.getAttribute("data-mk");MS.d=MS.k==mk?-MS.d:1;MS.k=mk;MS.p=1;drawPerm();return}
    var pb=e.target.closest&&e.target.closest("[data-pgk]");
    if(pb&&!pb.disabled){var st=pb.getAttribute("data-pgk")=="L"?LS:MS,act=pb.getAttribute("data-pg");
      if(act=="prev")st.p--;else if(act=="next")st.p++;else st.p=+act;
      (pb.getAttribute("data-pgk")=="L"?renderList:drawPerm)();return}},true);
  document.addEventListener("change",function(e){var s=e.target.closest&&e.target.closest("[data-psk]");
    if(s){var st=s.getAttribute("data-psk")=="L"?LS:MS;st.n=+s.value;st.p=1;(st==LS?renderList:drawPerm)()}},true);

  var uq=$("umQ");
  if(uq)uq.addEventListener("input",function(){MS.q=this.value;MS.p=1;drawPerm()});

  liveChip();setLive();
  window.addEventListener("online",function(){if(API&&USER){TSTATE="syncing";setLive();fetchSnap().then(function(j){if(j&&j.ok)applySnap(j)})}});
  window.addEventListener("offline",function(){TSTATE="idle";setLive()});
})();
try{["400","700"].forEach(function(w){document.fonts.load(w+' 16px "Noto Sans Sinhala"',"\u0d85")})}catch(e){}
