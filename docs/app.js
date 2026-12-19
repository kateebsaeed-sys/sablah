'use strict';
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paras=t=>String(t||'').split(/\n\s*\n/).map(p=>`<p>${esc(p.trim()).replace(/\n/g,'<br>')}</p>`).join('');
const ICON={home:'<path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z"/>',tree:'<path d="M12 5v4M12 9c0 5-7 3-7 8M12 9c0 5 7 3 7 8M12 9v8"/><circle cx="12" cy="3.6" r="1.6"/><circle cx="5" cy="19.4" r="1.6"/><circle cx="12" cy="19.4" r="1.6"/><circle cx="19" cy="19.4" r="1.6"/>',mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',pic:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 8"/>',map:'<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',pen:'<path d="M4 20l4-1L20 7l-3-3L5 16z"/>',vid:'<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 11l6-3v8l-6-3"/>',per:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-8 8-8s8 3 8 8"/>',ask:'<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M9 9h6M9 12h4"/>',pin:'<path d="M12 21c5-6 7-9 7-12a7 7 0 0 0-14 0c0 3 2 6 7 12z"/><circle cx="12" cy="9" r="2.4"/>',stop:'<rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor"/>'};
const ic=n=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const store={get:k=>{try{return localStorage.getItem(k)}catch{return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}};
const day=t=>new Date(t).toLocaleDateString('ar-OM-u-nu-latn',{year:'numeric',month:'long',day:'numeric'});
const code3=c=>c.slice(0,3)+' '+c.slice(3),key4=k=>k.match(/.{4}/g).join('-');
const KNOW={lived:'شهادة مباشرة',heard:'رواية منقولة',doc:'معها وثيقة',book:'من الكتاب'},VIS={pub:'عام للناس',fam:'للسبلة فقط',sup:'للمشرفين فقط'},ROLE={own:'الأدمن',sup:'مشرف',fam:'عضو'};

/* ---------- connection ---------- */
// No request may hang: weak mobile signal gives up after 8 seconds (uploads may take longer).
const limited=(u,o={})=>{const up=/\/storage\/v1\/object\/media\//.test(u.url||u)&&o.method!=='DELETE',c=new AbortController,t=setTimeout(()=>c.abort(),up?3e5:8e3);o.signal?.addEventListener('abort',()=>c.abort());return fetch(u,{...o,signal:c.signal}).finally(()=>clearTimeout(t))};
const sb=supabase.createClient(CFG.url,CFG.key,{global:{fetch:limited},auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'sablah'}});
const S={list:[],asked:[],cur:null,d:null,url:new Map,signed:0};
class Say extends Error{}
async function rpc(n,a={}){
  let r;try{r=await sb.rpc(n,a)}catch{throw new Say('لا يوجد اتصال بالشبكة. جرّب بعد قليل.')}
  if(!r.error)return r.data;const m=r.error.message||'';
  throw new Say(/denied/.test(m)?'هذا الأمر ليس من صلاحياتك في هذه السبلة.':/slow/.test(m)?'محاولات كثيرة. انتظر ساعة ثم جرّب.':/fetch|network|load failed|abort/i.test(m)?'لا يوجد اتصال بالشبكة. جرّب بعد قليل.':/check constraint/.test(m)?'أحد الحقول ناقص أو أطول من المسموح.':'لم يكتمل الطلب. جرّب مرة أخرى.');
}
const session=async()=>(await sb.auth.getSession()).data.session;
async function enter(){if(await session())return;const{error}=await sb.auth.signInAnonymously();if(error)throw new Say('تعذّر فتح الباب الآن. تأكد من الشبكة وجرّب بعد قليل.')}
const again2=async f=>{try{return await f()}catch(e){if(!/اتصال/.test(e.message))throw e;return f()}};
async function refresh(){
  if(!await session()){S.list=[];S.asked=[];S.cur=S.d=null;return}
  const m=await again2(()=>rpc('my_sablas'));S.list=m.in;S.asked=m.asked;
  const want=store.get('cur'),c=S.list.find(x=>x.id===want)||S.list[0];
  if(!c){S.cur=S.d=null;return}
  S.cur=c.id;store.set('cur',c.id);S.d=await again2(()=>rpc('load_sabla',{p_sabla:c.id}));await sign();
}
async function sign(force){
  const f=[...S.d.entries.flatMap(e=>[e.file,...(e.meta?.files||[])]),...S.d.people.map(p=>p.photo)].filter(Boolean);
  if(force||Date.now()-S.signed>30*60e3){S.url.clear();S.signed=Date.now()}
  const n=[...new Set(f)].filter(x=>!S.url.has(x));
  for(let i=0;i<n.length;i+=100){const{data}=await sb.storage.from('media').createSignedUrls(n.slice(i,i+100),3600);for(const x of data||[])if(x.signedUrl)S.url.set(x.path,x.signedUrl)}
}
const src=f=>S.url.get(f)||'';
const lv=()=>S.d?.lv||0,mayAdd=()=>lv()>1||(lv()===1&&S.d.sabla.add_policy==='fam');
const E=id=>S.d.entries.find(e=>e.id===id),P=id=>S.d.people.find(p=>p.id===id);
const ok=(...t)=>S.d.entries.filter(e=>e.status==='ok'&&t.includes(e.type));
const waiting=()=>[...S.d.entries.filter(e=>e.status==='wait'),...S.d.people.filter(p=>p.status==='wait').map(p=>({...p,person:1}))];
const mainP=()=>P(S.d.sabla.main_person)||null;

/* ---------- people ---------- */
const KIN={child:['ابن','ابنة'],spouse:['زوج','زوجة'],parent:['والد','والدة']};
const COL={white:'أبيض',green:'أخضر',blue:'أزرق',wine:'عنابي',brown:'بني',purple:'بنفسجي',gold:'ذهبي',sky:'سماوي',rose:'وردي'},colr=p=>p.color||(p.id===S.d.sabla.main_person?'green':'white');
const swatches=(v,act)=>`<div class="sw" role="radiogroup" aria-label="لون البطاقة">${Object.entries(COL).map(([k,n])=>`<label class="c-${k}"><input type="radio" name="color" value="${k}"${k===v?' checked':''}${act?` data-color="${act}"`:''} aria-label="${n}"><i></i></label>`).join('')}</div>`;
const GAP=[0,['حفيد','حفيدة'],['ابن حفيد','ابنة حفيد'],['ابن حفيدة','ابنة حفيدة']],kinw=p=>(p.gap?GAP[p.gap]:KIN[p.kin])[p.sex==='f'?1:0];
const relOf=p=>{if(!p.kin)return'';const o=P(p.of);return`${kinw(p)} ${o?o.name||'أحد أفراد العائلة':''}`.trim()};
const nm=p=>p.name||relOf(p)||'اسم محفوظ';

// generation of everyone joined to the main person; the oldest known name is 1
function gens(){
  if(S.gfor===S.d)return S.g;const A=S.d.people.filter(p=>p.status!=='back'),g=new Map,up=p=>p.kin==='spouse'?0:p.kin==='parent'?-1:[1,2,3,3][p.gap||0];
  const start=mainP()||A.find(p=>!p.kin);if(start){g.set(start.id,0);for(let ch=1;ch;){ch=0;for(const p of A)if(p.of&&p.kin){const a=g.has(p.id),b=g.has(p.of);if(a&&!b&&P(p.of)){g.set(p.of,g.get(p.id)-up(p));ch=1}else if(b&&!a){g.set(p.id,g.get(p.of)+up(p));ch=1}}}}
  const m=Math.min(...g.values());for(const[k,v]of g)g.set(k,v-m+1);S.gfor=S.d;return S.g=g;
}
const gen=p=>gens().get(p.id)||0,ORD=['','الأول','الثاني','الثالث','الرابع','الخامس','السادس','السابع','الثامن','التاسع','العاشر'],genw=n=>`الجيل ${ORD[n]||n}`;
const num=p=>(gen(p)?gen(p)+'. ':'')+nm(p); // the generation, then the name
// names in a list, grouped by generation, so that no one mistakes a name for another like it
const opts=(L,sel)=>{const G=new Map;[...L].sort((a,b)=>(gen(a)||99)-(gen(b)||99)).forEach(p=>{const k=gen(p);G.has(k)||G.set(k,[]);G.get(k).push(p)});return[...G].map(([k,v])=>`<optgroup label="${k?genw(k):'غير موصولين بالشجرة'}">${v.map(p=>`<option value="${p.id}"${p.id===sel?' selected':''}>${esc(num(p))}${p.name&&relOf(p)?'، '+esc(relOf(p)):''}</option>`).join('')}</optgroup>`).join('')};

/* ---------- small pieces ---------- */
const count=(n,one,two,few,many)=>n===1?one:n===2?two:`${n} ${n<11?few:many}`;
const mem=e=>`<article class="mem" id="e-${e.id}">${e.title?`<h3>${esc(e.title)}</h3>`:''}${e.file?e.type==='voice'?`<audio controls preload="none" src="${src(e.file)}"></audio>`:e.type==='video'?`<video controls playsinline preload="metadata" src="${src(e.file)}"></video>`:`<button class="im" data-act="photo" data-id="${e.id}"><img loading="lazy" src="${src(e.file)}" alt="${esc(e.title||e.body||'صورة')}"></button>`:''}${e.body?`<div class="tx">${paras(e.body)}</div>`:''}<p class="by">${[e.by,e.relation].filter(Boolean).map(esc).join('، ')}${e.by?'. ':''}${KNOW[e.know]}${e.source?'، '+esc(e.source):''}${e.status==='wait'?' <b class="tag">ينتظر المشرف</b>':e.status==='back'?' <b class="tag">أعاده المشرف إليك</b>':''}</p>${tools(e,'entry')}</article>`;
const tools=(o,k)=>lv()>1||o.mine?`<div class="tools">${lv()>1?`<button class="lnk" data-act="edit" data-k="${k}" data-id="${o.id}">عدّل</button>`:''}${o.type==='chapter'?'':`<button class="lnk" data-act="del" data-k="${k}" data-id="${o.id}">احذف</button>`}</div>`:'';
const door=(open='')=>`<div class="door ${open}"><i class="lf ll"></i><i class="lf lr"></i></div>`;
const back=(h,t='رجوع')=>`<a class="back" href="${h}">${t}</a>`;
const page=(h,b,c='')=>`<section class="sec ${c}"><div class="w"><h1 class="hd">${h}</h1>${b}</div></section>`;
const radio=(n,o,v)=>`<div class="pk" role="radiogroup">${o.map(([k,t])=>`<label><input type="radio" name="${n}" value="${k}"${k===v?' checked':''}><span>${t}</span></label>`).join('')}</div>`;
const field=(n,l,x='')=>`<label class="l" for="f-${n}">${l}</label><input id="f-${n}" name="${n}" ${x}>`;
const credit=`<footer class="cr"><p>الخرائط من صور الأقمار: ناسا، لاندسات، وASTER GDEM (METI وناسا). صورة الفلج في مسفاة العبريين: Sebastian S، من Unsplash.</p></footer>`;

/* ---------- screens ---------- */
const V={};
const iOS=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),standalone=matchMedia('(display-mode:standalone)').matches||navigator.standalone;
let installer=null;addEventListener('beforeinstallprompt',e=>{e.preventDefault();installer=e;$('#inst')?.removeAttribute('hidden')});
const install=()=>standalone?'':iOS?`<div class="note"><b>على الآيفون، ابدأ بهذه الخطوة</b><p>اضغط زر المشاركة في أسفل سفاري، ثم «إضافة إلى الشاشة الرئيسية». افتح التطبيق من أيقونته، ثم اكتب الرمز هناك.</p></div>`:`<button class="btn o wide" id="inst" data-act="install"${installer?'':' hidden'}>ثبّت التطبيق على جوالك</button>`;

V.landing=()=>`<section class="hero"><img src="img/falaj.jpg" alt="فلج يجري بين النخيل في قرية عُمانية"><div class="w"><h1>ذاكرة القبائل</h1><p>سِيَر أهلك وصورهم وأصواتهم، في سبلة لا يدخلها إلا من يعرفونه.</p><div class="stack"><a class="btn g wide" href="#/join">عندي رمز العائلة</a><a class="btn o wide" href="#/new">أنشئ سبلة لعائلتي</a></div></div></section>
<section class="sec"><div class="w">${install()}<h2 class="hd">كيف تدخل</h2><ol class="steps"><li><b>اكتب الرمز</b><span>ستة أرقام يرسلها لك أحد أهلك.</span></li><li><b>عرّف بنفسك</b><span>اسمك، وصلتك بالعائلة، ومن يعرفك فيها.</span></li><li><b>ينتظرك المشرف</b><span>لا يُفتح الباب إلا بموافقته، حتى لو كان الرمز صحيحاً.</span></li></ol><p><a class="lnk" href="#/how">من يرى ماذا؟</a></p><p><a class="lnk" href="#/key">أنا الأدمن، ومعي مفتاحي</a></p><div id="pub"></div></div></section>${credit}`;

V.join=()=>JC?page('عرّف بنفسك',`<p class="lead">يقرأ هذه السطور من يفتح لك الباب.</p><form data-form="ask">${field('name','اسمك الكامل','required minlength="2" maxlength="80" autocomplete="name"')}${field('rel','صلتك بالعائلة','required maxlength="120" placeholder="مثال: حفيد، ابن أخت، جار"')}${field('ref','من يعرفك في العائلة؟','required maxlength="120"')}<div class="l">كيف تدخل؟</div>${radio('as',[['','باسمي'],['1','بسرية']],'')}<p class="hint" id="ah">يرى الأعضاء اسمك وصلتك.</p><button class="btn wide">أرسل الطلب</button></form><button class="lnk" data-act="recode">غيّر الرمز</button>`):`<section class="sec"><div class="w dr">${door()}<form data-form="code"><h1 class="hd">اطرق الباب</h1><label class="l" for="f-code">رمز العائلة، ستة أرقام</label><input id="f-code" name="code" class="codei" dir="ltr" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="000 000"><button class="btn wide">تابع</button>${back('#/')}</form></div></section>`;
let JC=null;
V.pending=()=>{const a=S.asked[0];if(a.status==='no')return page('لم يُقبل الطلب',`<p class="lead">راجع من أرسل لك الرمز، ثم أرسل طلباً جديداً.</p><a class="btn wide" href="#/join">أرسل طلباً جديداً</a>`);return`<section class="sec"><div class="w dr">${door()}<div><h1 class="hd">وصل طلبك</h1><p class="lead">وصل الطلب باسم ${esc(a.name)}. يُفتح الباب هنا وحده بعد الموافقة. يمكنك إغلاق التطبيق والعودة لاحقاً.</p><button class="btn o wide" data-act="again">انظر الآن</button></div></div></section>`};
V.key=()=>page('دخول الأدمن بمفتاحه',`<p class="lead">المفتاح ستة عشر حرفاً ورقماً، ويعمل مرة واحدة. حين تدخل به نعطيك مفتاحاً جديداً، ويخرج جهازك القديم.</p><form data-form="key">${field('key','المفتاح','required dir="ltr" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="24" class="keyi"')}${field('name','اسمك','required minlength="2" maxlength="80" autocomplete="name"')}<button class="btn wide">ادخل</button></form>${back('#/')}`);
V.new=()=>page('أنشئ سبلة',`<p class="lead">السبلة مجلس عائلتك هنا. تصير أنت الأدمن، وتختار المشرفين ومن يدخل.</p><form data-form="new">${field('name','اسم السبلة','required minlength="2" maxlength="80" placeholder="مثال: عائلة فلان بن فلان"')}<div class="l">هي سبلة</div>${radio('kind',[['عائلة','عائلة'],['فرع','فرع'],['قبيلة','قبيلة']],'عائلة')}${field('me','اسمك','required minlength="2" maxlength="80" autocomplete="name"')}<div class="l">من يضيف الذكريات؟</div>${radio('add',[['fam','كل الأعضاء'],['sup','المشرفون فقط']],'fam')}${field('setup','رمز الإنشاء','required autocomplete="off" dir="ltr"')}<p class="hint">المنصة في بدايتها، فإنشاء السبلات برمز يعطيه صاحبها.</p><button class="btn wide">أنشئ السبلة</button></form>${back('#/')}`);
V.how=()=>page('من يرى ماذا',`<dl class="who"><dt>من معه الرمز فقط</dt><dd>لا يرى شيئاً حتى يوافق المشرف.</dd><dt>العضو</dt><dd>يرى الشجرة والصور والذكريات المنشورة، ويضيف. ما يضيفه يراجعه المشرف قبل أن يراه غيره.</dd><dt>المشرف</dt><dd>يقبل الداخلين، ويراجع المشاركات، ويصحّح النصوص.</dd><dt>الأدمن</dt><dd>يعيّن المشرفين، ويخرج الأعضاء، ويغيّر الرمز والقواعد.</dd><dt>من يتابع بسرية</dt><dd>يستطيع أي عضو أن يتابع دون أن يظهر. لا يعرف به إلا الأدمن، فاعلم أن من يقرأ قد يكون أكثر ممن تراهم في القائمة.</dd><dt>عامة الناس</dt><dd>لا يرون إلا ما اختاره أصحابه عاماً، وبعد أن يفعّل الأدمن الصفحة العامة.</dd></dl><h2 class="hd">أين تُحفظ المواد؟</h2><p>في قاعدة بيانات خاصة خارج عُمان، في فرانكفورت بألمانيا. ومن يدير المنصة تقنياً يستطيع الوصول إلى المحفوظ فيها. لا نطلب رقم البطاقة ولا صورتها.</p>${back('#/')}`);

/* home */
V.home=()=>{
  const d=S.d,m=mainP(),ch=ok('chapter'),st=ok('story'),le=ok('letter'),du=ok('dua'),say=ok('voice','text','video').sort((a,b)=>b.at<a.at?-1:1),w=lv()>1?waiting().length+d.requests.length:0,sent=lv()>1?[]:d.entries.filter(e=>e.mine&&e.status!=='ok');
  const alert=w?`<a class="alert" href="#/sabla">${[d.requests.length&&count(d.requests.length,'طلب دخول واحد','طلبا دخول','طلبات دخول','طلب دخول'),waiting().length&&count(waiting().length,'مشاركة واحدة','مشاركتان','مشاركات','مشاركة')].filter(Boolean).join('، و')} بانتظارك</a>`:'';
  const add=mayAdd()?`<a class="btn g wide" href="#/add/voice${m?`?person=${m.id}`:''}">${ic('mic')} احكِ لنا ذكرى</a>`:'';
  const head=m?`<section class="open ${m.photo?'':'np'}">${m.photo?`<div class="ph"><img src="${src(m.photo)}" alt="صورة ${esc(nm(m))}"></div>`:''}<div class="w"><h1>${esc(nm(m))}</h1>${m.title?`<p class="r">${esc(m.title)}</p>`:''}${m.years?`<p class="y">${esc(m.years)}</p>`:''}${m.intro?`<p class="in">${esc(m.intro)}</p>`:''}<div class="stack">${add}${ch.length?`<a class="btn o wide" href="#/" data-act="to" data-id="jr">اقرأ رحلة حياته</a>`:''}</div></div></section>`
    :`<section class="open np"><div class="w"><h1>${esc(d.sabla.name)}</h1><p class="in">${d.people.length||d.entries.length?'كل ما يضيفه أهلك يظهر هنا.':'السبلة جديدة وفارغة. ابدأ بأقدم جدّ تعرف اسمه، أو بذكرى واحدة بصوتك.'}</p><div class="stack">${add}${mayAdd()&&!d.people.length?`<a class="btn o wide" href="#/add/person">أضف أول اسم في الشجرة</a>`:''}</div></div></section>`;
  return alert+head
  +(ch.length?`<section class="jw" id="jr"><div class="mapt"><canvas id="jm" role="img" aria-label="خريطة تتبع الفصل الذي تقرؤه"></canvas><p id="jc" aria-live="off"></p></div><div class="w">${ch.map(chapter).join('')}</div></section>`:'')
  +(st.length?`<section class="sec night"><div class="w"><h2 class="hd">حكايات عنه</h2>${st.map(story).join('')}</div></section>`:'')
  +(sent.length?`<section class="sec sand"><div class="w"><h2 class="hd">ما أرسلته أنت</h2>${sent.map(mem).join('')}</div></section>`:'')
  +(say.length||m?`<section class="sec"><div class="w"><h2 class="hd">ما قاله أهله</h2>${say.length?say.slice(0,20).map(mem).join(''):`<p class="lead">لم يُضف أحد ذكرى بعد. كن أول من يحكي.</p>`}${mayAdd()?`<a class="btn wide" href="#/add">أضف ذكرى</a>`:''}</div></section>`:'')
  +(le.length?`<section class="sec sand"><div class="w">${le.map(e=>`<details class="let"><summary><h2 class="hd">${esc(e.title)}</h2><span class="lnk">اقرأ الرسالة</span></summary><div class="tx">${paras(e.body)}</div><p class="by">${esc(e.source)}</p>${tools(e,'entry')}</details>`).join('')}</div></section>`:'')
  +du.map(e=>`<section class="sec night dua"><div class="w"><h2 class="hd">${esc(e.title)}</h2>${paras(e.body)}</div></section>`).join('')+credit};
const chapter=e=>{const c=e.meta||{};return`<article class="stn" id="e-${e.id}" data-cam='${esc(JSON.stringify(c.cam||null))}'>${c.when?`<p class="when">${esc(c.when)}</p>`:''}<h2>${esc(e.title)}</h2>${c.short?`<p class="s">${esc(c.short)}</p>`:''}${e.file?`<button class="im" data-act="pic" data-f="${esc(e.file)}" data-t="${esc(c.cap||e.title)}"><img loading="lazy" src="${src(e.file)}" alt="${esc(c.cap||e.title)}"></button>${c.cap?`<p class="cap">${esc(c.cap)}</p>`:''}`:''}${e.body?`<details><summary><span class="lnk">اقرأ الفصل كاملاً</span></summary><div class="bk">${paras(e.body)}</div></details>`:''}${c.notes?`<div class="nt">${c.notes.map(n=>`<p><b>${esc(n[0])}</b> ${esc(n[1])}</p>`).join('')}</div>`:''}<p class="by">${esc(e.source)}${e.vis==='sup'?' <b class="tag">للمشرفين فقط</b>':''}</p>${c.ask&&mayAdd()?`<a class="askb" href="#/add/voice?title=${encodeURIComponent(c.ask)}${S.d.sabla.main_person?'&person='+S.d.sabla.main_person:''}">${ic('mic')}<span><b>هل تعرف؟</b>${esc(c.ask)}</span></a>`:''}${lv()>1?tools(e,'entry'):''}</article>`};
const story=e=>`<details class="story" id="e-${e.id}"><summary><h3>${esc(e.title)}</h3>${e.meta?.short?`<p>${esc(e.meta.short)}</p>`:''}<span class="lnk">اقرأ</span></summary>${e.file?`<button class="im" data-act="pic" data-f="${esc(e.file)}" data-t="${esc(e.title)}"><img loading="lazy" src="${src(e.file)}" alt="${esc(e.title)}"></button>`:''}<div class="tx">${paras(e.body)}</div>${e.meta?.notes?`<div class="nt">${e.meta.notes.map(n=>`<p><b>${esc(n[0])}</b> ${esc(n[1])}</p>`).join('')}</div>`:''}<p class="by">${esc(e.source)}</p>${tools(e,'entry')}</details>`;

/* tree */
let links=[];
V.tree=()=>{
  const A=S.d.people.filter(p=>p.status!=='back'),has=id=>A.find(x=>x.id===id);
  const parent=o=>{const k=o.kin==='child'?has(o.of):null;if(k)return k.kin==='spouse'&&has(k.of)?has(k.of):k;const up=A.filter(x=>x.kin==='parent'&&x.of===o.id);return up.find(x=>x.sex==='m')||up[0]||null};
  const mate=o=>o.kin==='spouse'&&has(o.of)?has(o.of):o.kin==='parent'&&has(o.of)&&parent(has(o.of))!==o?parent(has(o.of)):null;
  const seen=new Set;links=[];
  const node=o=>`<a class="nd c-${colr(o)} ${o.status==='wait'?'q':''} ${o.id===S.d.sabla.main_person?'me':''}" id="n-${o.id}" href="#/person/${o.id}">${gen(o)?`<i class="gn" aria-label="${genw(gen(o))}">${gen(o)}</i>`:''}${o.photo&&src(o.photo)?`<img src="${src(o.photo)}" alt="">`:''}<b>${esc(nm(o))}</b><span>${o.status==='wait'?'ينتظر المشرف':o.secret?'لا يظهر لغيرك':esc(o.title||(o.name&&o.kin?`${kinw(o)} ${(P(o.of)?.name||'').split(' ')[0]}`:'')||'أقدم اسم نعرفه')}</span></a>`;
  const br=(o,d)=>{if(seen.has(o.id)||d>20)return'';seen.add(o.id);const m=A.filter(x=>mate(x)===o&&!seen.has(x.id));m.forEach(x=>{seen.add(x.id);links.push([o.id,x.id,1,x.status!=='wait'&&!x.gap])});const k=A.filter(x=>!mate(x)&&parent(x)===o);const lone=x=>!A.some(y=>y!==x&&(mate(y)===x||parent(y)===x)),lv0=k.filter(lone),two=lv0.length>2,row=two?k.filter(x=>!lone(x)):k;row.forEach(x=>links.push([o.id,x.id,0,x.status!=='wait'&&!x.gap]));if(two)lv0.forEach(x=>{seen.add(x.id);links.push([o.id,x.id,2,x.status!=='wait'&&!x.gap])});return`<div class="br2"><div class="cp">${node(o)}${m.map(node).join('')}</div>${k.length?`<div class="ks">${row.map(x=>br(x,d+1)).join('')}${two?`<div class="lvs">${lv0.map(node).join('')}</div>`:''}</div>`:''}</div>`};
  const H=A.filter(o=>!mate(o)&&!parent(o)).map(r=>br(r,0)).join('')+A.filter(o=>!seen.has(o.id)).map(r=>br(r,0)).join('');
  return page('شجرة العائلة',A.length?'':'<p class="lead">الشجرة فارغة. ابدأ بأقدم جدّ تعرف اسمه، ثم انزل إلى من بعده.</p>','tight th')+(A.length?`<div class="tf"><div class="tz"><button data-act="tz" data-v="1.3" aria-label="كبّر الشجرة">+</button><button data-act="tz" data-v="0">كاملة</button><button data-act="tfull">ملء الشاشة</button><button data-act="tz" data-v=".77" aria-label="صغّر الشجرة">−</button></div><div class="tw" tabindex="0" aria-label="الشجرة، اسحب لترى بقيتها"><div class="tree"><svg aria-hidden="true"></svg><div class="ks">${H}</div></div></div></div><p class="w hint">الرقم هو الجيل، ويبدأ من أقدم اسم نعرفه. اضغط على أي اسم لتقرأ عنه أو تضيف إليه.</p>`:'')+(mayAdd()?`<section class="sec tight"><div class="w"><a class="btn wide" href="#/add/person">أضف اسماً إلى الشجرة</a></div></section>`:'')};
let TK=0; // tree scale; 0 means fit the whole tree to the screen
function drawTree(still){
  const T=$('.tree'),w=$('.tw');if(!T)return;const set=k=>T.style.fontSize=k+'rem';
  const root=parseFloat(getComputedStyle(document.documentElement).fontSize),full=$('.tf').classList.contains('full'),room=full?w.clientHeight:Math.max(300,innerHeight-(w.getBoundingClientRect().top+scrollY)-($('#tabs').offsetHeight||0)-8);
  let k=TK;if(!k){k=1.15;for(let i=0;i<4;i++){set(k);const pad=parseFloat(getComputedStyle(T).paddingLeft)*2,kw=w.clientWidth/($('.tree>.ks').scrollWidth+pad),kh=room/($('.tree>.ks').offsetHeight+pad*1.8),f=Math.min(kw,Math.max(kh,11.5/root/k));if(f>=1&&i)break;k=Math.min(1.15,Math.max(5/root,k*f*.995))}}
  set(k);T.dataset.k=k;const q=k*root/18,u=n=>Math.max(1.5,n*q);
  const R=T.getBoundingClientRect(),c=id=>{const r=$('#n-'+id).getBoundingClientRect();return{x:r.left-R.left+r.width/2,t:r.top-R.top,b:r.bottom-R.top,l:r.left-R.left,r:r.right-R.left,m:r.top-R.top+r.height/2}};
  const pipe=(d,sure)=>sure?[`<path d="${d}" stroke="#CDBE98" stroke-width="${u(13)}"/>`,`<path d="${d}" stroke="#3F8577" stroke-width="${u(7)}"/>`]:['',`<path d="${d}" stroke="#A89669" stroke-width="${u(3)}" stroke-dasharray="1 ${u(10)}"/>`];
  const P2=links.map(([p,n,s,sure])=>{const a=c(p),b=c(n);
    if(s===1){const[l,r]=a.x>b.x?[b.r,a.l]:[a.r,b.l];return['',`<path d="M${l} ${a.t+u(40)}H${r}" stroke="#BF9B57" stroke-width="${u(3)}" ${sure?'':`stroke-dasharray="1 ${u(8)}"`}/>`]}
    if(s===2){const g=$('#n-'+n).parentElement.getBoundingClientRect(),x=g.left-R.left+g.width/2,y=g.top-R.top,e=u(14),side=b.x>x?b.l:b.r,h=b.x>x?1:-1,m=(a.b+y)/2,top=`M${a.x} ${a.b}C${a.x} ${m+u(8)} ${x} ${m-u(8)} ${x} ${y}`;return pipe(`${top}V${b.m-e}Q${x} ${b.m} ${x+h*e} ${b.m}H${side}`,sure)}
    const y=a.b,z=b.t,m=(y+z)/2;return pipe(`M${a.x} ${y}C${a.x} ${m+u(12)} ${b.x} ${m-u(12)} ${b.x} ${z}`,sure)});
  $('svg',T).innerHTML=`<g fill="none" stroke-linecap="round" stroke-linejoin="round">${P2.map(x=>x[0]).join('')}${P2.map(x=>x[1]).join('')}</g>`;
  const s=$('.nd.me',T)||$('.nd',T);if(s&&!still)w.scrollLeft+=s.getBoundingClientRect().left+s.offsetWidth/2-innerWidth/2;
}
V.person=id=>{
  const p=P(id);if(!p)return V.gone();const ms=S.d.entries.filter(e=>e.person===id&&e.status==='ok'&&['voice','text','photo','video'].includes(e.type)),kids=S.d.people.filter(x=>x.of===id);
  return`<section class="sec"><div class="w">${back('#/tree','الشجرة')}${p.photo&&src(p.photo)?`<button class="avb" data-act="pic" data-f="${esc(p.photo)}" data-t="${esc(nm(p))}"><img class="ava big" src="${src(p.photo)}" alt="صورة ${esc(nm(p))}"></button>`:''}${lv()>1?`<p class="cf"><button class="btn o" data-act="face" data-id="${id}">${ic('pic')} ${p.photo?'غيّر الصورة':'أضف صورته'}</button></p>`:''}<h1 class="hd">${esc(nm(p))}</h1>${gen(p)?`<p class="by">${genw(gen(p))}</p>`:''}${p.title?`<p class="r">${esc(p.title)}</p>`:relOf(p)&&p.name?`<p class="r">${esc(relOf(p))}</p>`:''}${p.years?`<p>${esc(p.years)}</p>`:''}${p.intro?`<div class="tx">${paras(p.intro)}</div>`:''}${p.id===S.d.sabla.main_person&&ok('chapter').length?'<p><a class="lnk" href="#/">اقرأ سيرته كاملة</a></p>':''}${ok('place').filter(e=>e.person===id).length?`<h2 class="hd pls">أماكن في قصته</h2>${ok('place').filter(e=>e.person===id).map(e=>`<a class="pl" href="#/places/${e.id}">${ic('pin')}<span><b>${esc(e.title)}</b>${esc(e.meta?.short||'')}</span></a>`).join('')}`:''}${kids.length?`<p class="by">مرتبط به: ${kids.map(k=>`<a class="lnk" href="#/person/${k.id}">${esc(num(k))}</a>`).join('، ')}</p>`:''}
  ${mayAdd()?`<div class="stack"><a class="btn wide" href="#/add/voice?person=${id}">${ic('mic')} احكِ عنه بصوتك</a><a class="btn o wide" href="#/add/person?of=${id}">أضف قريباً له</a></div>`:''}${lv()>1||p.mine||(p.alive&&p.status==='ok')?`<div class="l">لون بطاقته في الشجرة (اختياري)</div><p class="hint swh">الأبيض هو المعتاد. اختر لوناً إن أحببت، وارجع إلى الأبيض متى شئت.</p>${swatches(colr(p),id)}`:''}${tools(p,'person')}${lv()>2&&id!==S.d.sabla.main_person?`<button class="lnk" data-act="front" data-id="${id}">اجعله صاحب الصفحة الأولى</button>`:''}${ms.map(mem).join('')}</div></section>`};
V.gone=()=>page('لم نجد هذه الصفحة',`<p class="lead">ربما حُذفت، أو ليست متاحة لك.</p><a class="btn wide" href="#/">الرئيسية</a>`);

/* photos */
V.photos=()=>{const A=S.d.entries.filter(e=>['photo','video'].includes(e.type)&&e.status==='ok');
  return page('الصور',`${A.length?'<p class="lead">اضغط على الصورة لتعرف ما نعلمه عنها.</p>':'<p class="lead">لا توجد صور بعد. ابدأ بصورة واحدة قديمة.</p>'}<div class="alb">${A.map(e=>e.type==='video'?`<button data-act="photo" data-id="${e.id}" class="v"><video preload="metadata" muted playsinline src="${src(e.file)}#t=0.5"></video><span>${ic('vid')}${esc(e.title||'فيديو')}</span></button>`:`<button data-act="photo" data-id="${e.id}"><img loading="lazy" src="${src(e.file)}" alt="${esc(e.title||e.body||'صورة')}"></button>`).join('')}</div>${mayAdd()?`<div class="stack"><a class="btn wide" href="#/add/photo">${ic('pic')} أضف صورة</a><a class="btn o wide" href="#/add/video">${ic('vid')} أضف فيديو</a></div>`:''}`)};
function photoBox(e){const m=e.meta||{};openBox(`${e.type==='video'?`<video controls playsinline src="${src(e.file)}"></video>`:`<img src="${src(e.file)}" alt="${esc(e.title||'صورة')}">`}<div class="in">${e.title?`<h2>${esc(e.title)}</h2>`:''}${paras(e.body)}${m.seen?`<p><b>ما نراه:</b> ${esc(m.seen)}</p>`:''}${m.unknown?`<p><b>ما لا نعرفه:</b> ${esc(m.unknown)}</p>`:''}<p class="by">${[e.by,KNOW[e.know],e.source].filter(Boolean).map(esc).join('، ')}</p>${mayAdd()?`<a class="askb" href="#/add/voice?title=${encodeURIComponent('عن صورة: '+(e.title||'بلا عنوان'))}">${ic('mic')}<span><b>تعرف من فيها؟</b>قل لنا من هم، وأين، ومتى.</span></a>`:''}${tools(e,'entry')}</div>`)}

/* places */
let putting=false;
V.places=()=>{const A=ok('place');return`<section class="xm"><canvas id="xm" role="img" aria-label="خريطة أماكن العائلة"></canvas><div id="xo"></div><div class="zm"><button data-act="z" data-v="1.7" aria-label="قرّب">+</button><button data-act="z" data-v=".58" aria-label="بعّد">−</button></div>${putting?'<i class="cross" aria-hidden="true"></i>':''}</section>${putting?page('أين المكان؟',`<p class="lead">حرّك الخريطة حتى تصير العلامة فوق المكان.</p><button class="btn o wide" data-act="here">أنا في المكان الآن</button><form data-form="place">${field('title','اسم المكان','required maxlength="120"')}<label class="l" for="f-body">ما قصته مع العائلة؟</label><textarea id="f-body" name="body" rows="4" maxlength="5000"></textarea><button class="btn wide">احفظ المكان</button></form><button class="lnk" data-act="noput">إلغاء</button>`,'tight'):page('الأماكن',`${A.length?A.map(e=>`<button class="pl" data-act="plc" data-id="${e.id}">${ic('pin')}<span><b>${esc(e.title)}</b>${esc(e.meta?.short||'')}</span></button>`).join(''):'<p class="lead">لم تُضف أماكن بعد.</p>'}${mayAdd()?'<button class="btn wide" data-act="put">أضف مكاناً</button>':''}`,'tight')}`};
function placeBox(e){const m=e.meta||{},ph=S.d.entries.filter(x=>x.place===e.id&&x.status==='ok');fly(m.lon,m.lat,m.z||(m.wide?70:620));
  sheet(`<h2>${esc(e.title)}</h2>${m.wide?'<p class="by">الموضع تقريبي.</p>':''}${paras(e.body)}<p class="by">${[e.by,e.source].filter(Boolean).map(esc).join('، ')}</p>${ph.map(mem).join('')}<div class="stack">${m.wide?'':`<a class="btn o wide" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lon}">افتحه في خرائط قوقل</a>`}${mayAdd()?`<a class="btn wide" href="#/add/photo?place=${e.id}">أضف صورة لهذا المكان</a>`:''}</div>${tools(e,'entry')}`)}

/* adding */
const ADD=[['voice','mic','احكِ بصوتك','الأسهل. اضغط وتكلّم.'],['interview','ask','سجّل مع كبير السن','نعرض له سؤالاً سؤالاً.'],['photo','pic','صورة','من الهاتف أو بالكاميرا.'],['video','vid','فيديو','حتى 50 ميغابايت.'],['text','pen','اكتب','ذكرى أو تصحيح.'],['person','per','اسم في الشجرة','ابن، ابنة، زوجة، والد.']];
V.add=(t,_,q)=>{
  if(!mayAdd())return page('الإضافة للمشرفين',`<p class="lead">اختار الأدمن أن يضيف المشرفون فقط. أرسل ما عندك لأحدهم.</p><a class="btn wide" href="#/">الرئيسية</a>`);
  if(!t)return page('ماذا تضيف؟',`<div class="pick">${ADD.map(([k,i,h,s])=>`<a href="#/add/${k}">${ic(i)}<span><b>${h}</b>${s}</span></a>`).join('')}</div><button class="lnk" data-act="put">أضف مكاناً على الخريطة</button>${lv()<2?'<p class="hint">يراجع المشرف كل إضافة قبل أن يراها غيره.</p>':''}`);
  if(t==='person')return addPerson(q);if(t==='interview')return interview();if(!['voice','photo','video','text'].includes(t))return V.gone();
  const pe=q.get('person')||'',pl=q.get('place')||'',ti=q.get('title')||'';
  const cap={voice:'<div class="rec" id="rec"></div>',text:'<label class="l" for="f-body">ماذا حدث؟</label><textarea id="f-body" name="body" rows="8" required maxlength="20000"></textarea>',photo:`<label class="pickf">${ic('pic')}<span>اختر صورة</span><input type="file" accept="image/*" data-file="photo"></label><div id="pv"></div>`,video:`<label class="pickf">${ic('vid')}<span>اختر فيديو</span><input type="file" accept="video/*" data-file="video"></label><div id="pv"></div>`}[t];
  return page(ADD.find(a=>a[0]===t)[2],`<form data-form="entry" data-type="${t}">${ti&&t==='voice'?`<p class="qq">${esc(ti)}</p>`:''}${cap}${t!=='voice'||!ti?field('title',t==='photo'?'من في الصورة؟ وأين؟':'عنوان قصير، إن أحببت',`maxlength="200" value="${esc(ti)}"`):`<input type="hidden" name="title" value="${esc(ti)}">`}<input type="hidden" name="place" value="${esc(pl)}">${about(pe)}<details class="more"><summary><span class="lnk">تفاصيل أخرى</span></summary><div class="l">كيف عرفت هذا؟</div>${radio('know',[['lived','عشته أو رأيته'],['heard','سمعته من غيري'],['doc','عندي وثيقة']],'lived')}<div class="l">من يراه بعد الموافقة؟</div>${radio('vis',[['fam','السبلة'],['sup','المشرفون فقط'],...(S.d.sabla.public_on?[['pub','عامة الناس']]:[])],'fam')}</details><p class="hint">${S.d.me.hidden?`تظهر باسم «أحد أفراد العائلة».${t==='voice'||t==='video'?' لكن صوتك قد يُعرف.':''}`:`باسم ${esc(S.d.me.name)}.`}</p><button class="btn wide" data-send>${lv()>1?'احفظ':'أرسل للمشرف'}</button></form>${back('#/add')}`)};
const about=pe=>S.d.people.length?`<label class="l" for="f-person">عن مَن؟</label><select id="f-person" name="person"><option value="">العائلة كلها</option>${opts(S.d.people.filter(p=>p.status!=='back'),pe)}</select>`:'<input type="hidden" name="person" value="">';
const kidsOf=id=>S.d.people.filter(p=>p.status!=='back'&&((p.kin==='child'&&!p.gap&&(p.of===id||(P(p.of)?.kin==='spouse'&&P(p.of).of===id)))||(P(id)?.kin==='parent'&&P(id).of===p.id)));
const mids=(id,gap)=>gap===1?kidsOf(id):[...kidsOf(id).flatMap(k=>kidsOf(k.id)),...S.d.people.filter(p=>p.of===id&&p.gap===1)].filter(p=>p.sex===(gap===3?'f':'m'));
const RGAP={'حفيد':1,'حفيدة':1,'ابن حفيد':2,'ابنة حفيد':2,'ابن حفيدة':3,'ابنة حفيدة':3};
const viaBox=(id,gap,girl)=>{const m=mids(id,gap),w=girl?'ابنة':'ابن';return m.length?`<label class="l" for="f-via">${w} مَن؟</label><select id="f-via" name="via" required><option value="?" selected disabled>اختر الاسم</option>${opts(m)}<option value="">لا أعرف، أو ليس في الشجرة بعد</option></select>`:`<p class="hint">لم يُضف بعد من يصل بينهما، فيظهر بخط منقّط. حين تضيفه افتح صفحة ${girl?'الحفيدة':'الحفيد'} واضغط «عدّل» لتصلهما.</p>`};
function via(){const f=$('form[data-form=person]'),b=$('#via');if(!f||!b)return;const d=new FormData(f),r=d.get('rel'),g=RGAP[r];b.innerHTML=g?viaBox(d.get('of'),g,/^(ابنة|حفيدة)/.test(r)):'';where()}
function where(){const f=$('form[data-form=person]'),w=$('#wh');if(!f||!w)return;const d=new FormData(f),r=d.get('rel'),o=P(d.get('of')),v=d.get('via'),g=o&&gen(o);if(!o)return;const n=g+({زوجة:0,زوج:0,أخ:0,أخت:0,والد:-1,والدة:-1,حفيد:2,حفيدة:2}[r]??(RGAP[r]?3:1));w.innerHTML=`<b>مكانه في الشجرة:</b> ${esc(r)} ${esc(num(o))}${v?`، من ${esc(num(P(v)))}`:''}${g&&n>0?`. <b>${genw(n)}</b>`:''}`}
function addPerson(q){const A=S.d.people.filter(p=>p.status!=='back'),of=q.get('of')||S.d.sabla.main_person||A[0]?.id;return page('أضف اسماً إلى الشجرة',`<form data-form="person">${A.length?`<label class="l" for="f-of">قريب مَن؟</label><select id="f-of" name="of">${opts(A,of)}</select><div class="l">ما صلته به؟</div>${radio('rel',['ابن','ابنة','زوجة','زوج','والد','والدة','أخ','أخت',...Object.keys(RGAP)].map(x=>[x,x]),'ابن')}<div id="via"></div><p class="wh" id="wh"></p>`:`<p class="lead">ابدأ بأقدم اسم تعرفه.</p>${radio('rel',[['رجل','رجل'],['امرأة','امرأة']],'رجل')}`}${field('name','الاسم','required maxlength="80" autocomplete="off" placeholder="مثال: سالم بن علي بن سالم"')}<p class="hint">اكتب اسمه واسم أبيه وجده، فالأسماء تتكرر في العائلة.</p><div class="l">لون بطاقته في الشجرة (اختياري)</div><p class="hint swh">الأبيض هو المعتاد. اختر لوناً إن أحببت، وارجع إلى الأبيض متى شئت.</p>${swatches('white')}<div class="l">هل هو على قيد الحياة؟</div>${radio('alive',[['1','نعم'],['','متوفى']],'1')}<div class="l">كيف يظهر للأعضاء؟</div>${radio('display',SHOW,'full')}<p class="hint" id="dh">يظهر الاسم، والصورة إن أضفتها.</p><label class="pickf">${ic('pic')}<span>صورته، إن رغب</span><input type="file" accept="image/*" data-file="face"></label><div class="face"></div><label class="ck" id="cons"><input type="checkbox" name="consent" required><span>صاحب الاسم يعلم بهذه الإضافة ويوافق على طريقة ظهوره. وإن كان طفلاً، فوليّ أمره.</span></label><button class="btn wide" data-send>${lv()>1?'احفظ':'أرسل للمشرف'}</button></form>${back('#/add')}`)}
const SHOW=[['full','الاسم والصورة'],['name','الاسم فقط'],['rel','الصلة فقط'],['hid','لا يظهر']];
const GENERAL=['من أقدم جدّ تعرف اسمه؟ ومن حدّثك عنه؟','أين كانت تعيش العائلة قديماً؟ وكيف كان البيت؟','ماذا كان يعمل أبوك وجدّك؟','كيف كان العيد في أيامكم؟','احكِ لنا موقفاً لا تنساه من طفولتك.','ما أصعب سنة مرّت على العائلة؟ وكيف تجاوزتموها؟','ما الكلمة أو النصيحة التي تريد أن يسمعها أحفادك؟'];
let IV=null;
const interview=()=>{const Q=S.d.sabla.questions?.length?S.d.sabla.questions:GENERAL;
  if(!IV)return page('سجّل مع كبير السن',`<p class="lead">اجلس بجانبه، وضع الهاتف بينكما. نعرض سؤالاً واحداً في كل مرة، ويُحفظ كل جواب وحده. تجاوز ما شئت.</p><form data-form="iv">${field('who','من يتكلم؟','required maxlength="80"')}${field('rel','صلته بالعائلة','required maxlength="120"')}<label class="ck"><input type="checkbox" required><span>أخبرته أننا نسجّل، ووافق.</span></label><button class="btn wide">ابدأ</button></form>${back('#/add')}`);
  if(IV.n>=Q.length)return page('شكراً له',`<p class="lead">${IV.saved?`حُفظ ${count(IV.saved,'جواب واحد','جوابان','أجوبة','جواباً')}`:'لم يُحفظ جواب'}${lv()<2?'، وهي الآن عند المشرف':''}.</p><button class="btn wide" data-act="ivend">انتهينا</button>`);
  return page(`السؤال ${IV.n+1} من ${Q.length}`,`<p class="qq">${esc(Q[IV.n])}</p><div class="rec" id="rec"></div><div class="stack"><button class="btn wide" data-act="ivsave" data-send>احفظ والسؤال التالي</button><button class="btn o wide" data-act="ivnext">تجاوز السؤال</button></div><button class="lnk" data-act="ivend">أنهِ التسجيل</button>`)};

/* the sabla */
V.sabla=()=>{const d=S.d,a=lv()>1,o=lv()>2,w=a?waiting():[];return page(esc(d.sabla.name),`${S.list.length>1?`<label class="l" for="sw">السبلة المفتوحة</label><select id="sw">${S.list.map(x=>`<option value="${x.id}"${x.id===S.cur?' selected':''}>${esc(x.name)}</option>`).join('')}</select>`:''}
${o?'':`<div class="priv">${d.me.hidden?'<b>أنت تتابع بسرية</b><p>لا يرى اسمك ولا وجودك إلا الأدمن. وما تضيفه يظهر باسم «أحد أفراد العائلة».</p><button class="btn o wide" data-act="unhide">أظهر اسمي للأعضاء</button>':'<b>يراك الأعضاء بالاسم</b><p>تستطيع أن تتابع دون أن يعرف أحد بوجودك إلا الأدمن.</p><button class="btn wide" data-act="hide">تابع بسرية</button>'}</div>`}
${d.requests.length?`<h2 class="hd">عند الباب</h2>${d.requests.map(r=>{const same=d.members.filter(m=>m.role!=='own'&&(m.role==='fam'||o)&&m.name.split(' ')[0]===r.name.split(' ')[0]);return`<div class="rq"><b>${esc(r.name)}</b>${r.hidden?' <span class="tag">طلب سري، لا يراه غيرك</span>':''}<p>${esc(r.relation)}. يعرفه: ${esc(r.reference)}</p>${same.length?`<p class="hint">عندنا عضو باسم قريب. إن كان هو نفسه من جوال جديد:</p>${same.map(m=>`<button class="btn o wide" data-act="same" data-id="${r.id}" data-m="${m.id}">هو ${esc(m.name)} نفسه</button>`).join('')}`:''}<div class="row"><button class="btn" data-act="yes" data-id="${r.id}">افتح له</button><button class="btn o" data-act="no" data-id="${r.id}">ارفض</button></div></div>`}).join('')}`:''}
${w.length?`<h2 class="hd">تنتظر مراجعتك</h2>${w.map(review).join('')}`:''}
${a?`<div class="code"><span>رمز الدعوة</span><b dir="ltr">${code3(d.code)}</b><button class="btn g wide" data-act="invite">أرسل الدعوة في واتساب</button><p>من معه الرمز يطرق الباب فقط. أنت من يفتح.</p></div>`:''}
<h2 class="hd">الأعضاء</h2><ul class="mb">${d.members.map(m=>`<li><span><b>${esc(m.name)}</b>${esc(m.role==='fam'?m.relation:ROLE[m.role])}${o&&m.hidden?' <i class="tag">بسرية، لا يراه غيرك</i>':m.id===d.me.id&&!o?' <i class="tag">أنت</i>':''}</span>${o&&m.role!=='own'?`<button class="lnk" data-act="member" data-id="${m.id}">إدارة أو طرد</button>`:''}</li>`).join('')}</ul>
${o?`<h2 class="hd">القواعد</h2><form data-form="rules"><div class="l">من يضيف؟</div>${radio('add',[['fam','كل الأعضاء'],['sup','المشرفون فقط']],d.sabla.add_policy)}<div class="l">باب الطلبات</div>${radio('open',[['1','مفتوح'],['','مغلق']],d.sabla.open?'1':'')}<div class="l">صفحة عامة للناس</div>${radio('pub',[['','مغلقة'],['1','تعرض ما اخترناه عاماً']],d.sabla.public_on?'1':'')}<button class="btn wide">احفظ القواعد</button></form><div class="links"><button class="lnk" data-act="newcode">غيّر رمز الدعوة</button><button class="lnk" data-act="newkey">أعطني مفتاح أدمن جديداً</button></div>`:''}
${a?`<h2 class="hd">نسخة احتياطية</h2><p class="lead">ملف واحد فيه كل النصوص والأسماء والصور والأصوات. احفظه في مكان آمن، ولا ترسله لأحد.</p><button class="btn o wide" data-act="backup">نزّل نسخة</button>${o&&d.log.length?`<details class="more"><summary><span class="lnk">سجل السبلة</span></summary><ul class="lg">${d.log.map(l=>`<li>${esc(l.body)}<span>${day(l.at)}</span></li>`).join('')}</ul></details>`:''}`:''}
<div class="links"><a class="lnk" href="#/how">من يرى ماذا؟</a>${o?'':'<button class="lnk" data-act="leave">اخرج من السبلة</button>'}<a class="lnk" href="#/join">ادخل سبلة أخرى</a><a class="lnk" href="#/new">أنشئ سبلة</a></div>`)};
const review=x=>x.person?`<div class="rq"><b>${esc(x.name)}</b><p>${esc(relOf(x)||'أول الشجرة')}، ${x.alive?'على قيد الحياة':'متوفى'}. أضافه ${esc(x.by)}.</p>${x.photo?`<img class="ava" src="${src(x.photo)}" alt="">`:''}<div class="row"><button class="btn" data-act="pub" data-k="person" data-id="${x.id}">أضفه للشجرة</button><button class="btn o" data-act="ret" data-k="person" data-id="${x.id}">أعده لصاحبه</button></div></div>`:`<div class="rq">${mem(x).replace('<b class="tag">ينتظر المشرف</b>','')}${x.vis==='pub'?'<p class="hint"><b>صاحبها يريدها عامة للناس.</b></p>':''}<div class="row"><button class="btn" data-act="pub" data-k="entry" data-id="${x.id}">انشرها ${x.vis==='pub'?'للناس':x.vis==='sup'?'للمشرفين':'للسبلة'}</button><button class="btn o" data-act="ret" data-k="entry" data-id="${x.id}">أعدها لصاحبها</button></div></div>`;

/* ---------- dialogs ---------- */
const sheet=h=>{const s=$('#sheet');s.innerHTML=`<button class="x" data-act="shut" aria-label="إغلاق">إغلاق</button>${h}`;if(!s.open)s.showModal();s.scrollTop=0};
const openBox=h=>{const b=$('#box');b.innerHTML=`<button class="x" data-act="shut">إغلاق</button>${h}`;if(!b.open)b.showModal();b.scrollTop=0};
const shut=()=>$$('dialog').forEach(d=>{if(d.open)d.close();d.innerHTML=''});
const toast=t=>{const e=$('#toast');e.textContent=t;try{if(e.matches(':popover-open'))e.hidePopover();e.showPopover()}catch{}e.className='on';clearTimeout(toast.t);toast.t=setTimeout(()=>{e.className='';try{e.hidePopover()}catch{}},4200)};
const sure=(t,b,y)=>new Promise(r=>{sheet(`<h2>${t}</h2><p>${b}</p><div class="stack"><button class="btn wide" data-y>${y}</button><button class="btn o wide" data-n>لا</button></div>`);const s=$('#sheet');$('[data-y]',s).onclick=()=>{r(true);shut()};$('[data-n]',s).onclick=()=>{r(false);shut()};const h=()=>{if(s.open)return;s.removeEventListener('close',h);r(false)};s.addEventListener('close',h)});
const showKey=(k,first)=>new Promise(r=>{sheet(`<h2>${first?'احفظ مفتاحك الآن':'مفتاحك الجديد'}</h2><p>هذا المفتاح يعيدك أدمن لو ضاع جوالك. لا يظهر مرة ثانية، ومن يأخذه يأخذ السبلة.</p><p class="key" dir="ltr">${key4(k)}</p><div class="stack"><button class="btn o wide" data-act="copy" data-t="${key4(k)}">انسخه</button><button class="btn wide" data-y>حفظته</button></div>`);$('#sheet [data-y]').onclick=()=>{shut();r()}});
$('#sheet').addEventListener('cancel',e=>{if($('.key',e.target))e.preventDefault()});

/* ---------- recorder and files ---------- */
let REC=null,FILE=null;
function stopRec(){if(!REC)return;REC.dead=1;try{REC.stream.getTracks().forEach(t=>t.stop())}catch{}clearInterval(REC.iv);REC=null}
function recorder(el){
  let url='';FILE=null;
  const draw=(st,msg='')=>{
    el.innerHTML=st==='has'?`<audio controls src="${url}"></audio><button type="button" class="lnk" data-re>سجّل من جديد</button>`:`<button type="button" class="rb ${st}" data-rb aria-label="${st?'أوقف التسجيل':'ابدأ التسجيل'}">${ic(st?'stop':'mic')}</button><p class="tm" ${st?'':'hidden'}>00:00</p><p>${st?'نسمعك. اضغط حين تنتهي.':'اضغط وتكلّم'}</p>${msg?`<p class="err">${msg}</p><label class="pickf"><span>اختر تسجيلاً من الهاتف</span><input type="file" accept="audio/*" data-af></label>`:''}`;
    const b=$('[data-rb]',el),re=$('[data-re]',el),af=$('[data-af]',el);
    if(b)b.onclick=()=>st?REC?.mr.stop():start();if(re)re.onclick=()=>{FILE=null;draw('')};if(af)af.onchange=()=>{const f=af.files[0];if(f){FILE=f;url=URL.createObjectURL(f);draw('has')}}};
  const start=async()=>{try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true}),mr=new MediaRecorder(stream),ch=[],t0=Date.now(),me=REC={mr,stream};
    mr.ondataavailable=e=>e.data.size&&ch.push(e.data);
    mr.onstop=()=>{clearInterval(me.iv);stream.getTracks().forEach(t=>t.stop());if(me.dead)return;REC=null;FILE=new Blob(ch,{type:(mr.mimeType||'audio/webm').split(';')[0]});url=URL.createObjectURL(FILE);draw('has')};
    mr.start(1000);draw('on');me.iv=setInterval(()=>{const s=(Date.now()-t0)/1000|0,e=$('.tm',el);if(e)e.textContent=`${String(s/60|0).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;if(s>3600)mr.stop()},250);
  }catch{draw('','الميكروفون غير متاح. اسمح به من إعدادات المتصفح، أو سجّل بمسجّل الهاتف ثم اختر الملف.')}};
  draw('');
}
async function shrink(f){ // smaller photo, and the hidden location data inside it is dropped
  const u=URL.createObjectURL(f);try{const im=new Image;im.src=u;await im.decode();const k=Math.min(1,2000/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');c.width=im.naturalWidth*k;c.height=im.naturalHeight*k;c.getContext('2d').drawImage(im,0,0,c.width,c.height);return await new Promise(r=>c.toBlob(r,'image/jpeg',.86))}catch{throw new Say('لم نستطع فتح هذه الصورة. جرّب صورة أخرى.')}finally{URL.revokeObjectURL(u)}
}
// choose the face inside a circle, as in WhatsApp: drag to move, pinch or slide to zoom
let CROP=null;
async function cropper(box,file){
  const u=URL.createObjectURL(file),im=new Image;im.src=u;try{await im.decode()}catch{URL.revokeObjectURL(u);throw new Say('لم نستطع فتح هذه الصورة. جرّب صورة أخرى.')}
  box.innerHTML='<div class="crop" role="img" aria-label="الصورة داخل الدائرة"></div><input type="range" class="zoomr" min="0" max="100" value="0" aria-label="قرّب الصورة"><p class="hint">حرّك الصورة حتى يظهر الوجه داخل الدائرة، وقرّبها بالشريط.</p>';
  const c=$('.crop',box),W=im.naturalWidth,H=im.naturalHeight,D=c.clientWidth||260,min=D/Math.min(W,H),max=min*5;im.alt='';im.draggable=false;c.append(im);
  let s=min,x=W/2,y=H>W?Math.max(D/2/min,H*.36):H/2; // x,y: the point of the photo at the centre of the circle
  const put=()=>{const h=D/2/s;x=Math.max(h,Math.min(W-h,x));y=Math.max(h,Math.min(H-h,y));im.style.width=W*s+'px';im.style.transform=`translate(${D/2-x*s}px,${D/2-y*s}px)`},rg=$('.zoomr',box);
  rg.oninput=()=>{s=min*Math.pow(max/min,rg.value/100);put()};
  const P=new Map;let last=null;c.onpointerdown=e=>{c.setPointerCapture(e.pointerId);P.set(e.pointerId,[e.clientX,e.clientY]);last=null};c.onpointerup=c.onpointercancel=e=>{P.delete(e.pointerId);last=null};
  c.onpointermove=e=>{if(!P.has(e.pointerId))return;P.set(e.pointerId,[e.clientX,e.clientY]);const v=[...P.values()],a=v.reduce((q,p)=>q+p[0],0)/v.length,b=v.reduce((q,p)=>q+p[1],0)/v.length,d=v.length>1?Math.hypot(v[0][0]-v[1][0],v[0][1]-v[1][1]):0;
    if(last&&last.n===v.length){if(d&&last.d){s=Math.max(min,Math.min(max,s*d/last.d));rg.value=100*Math.log(s/min)/Math.log(max/min)}x-=(a-last.a)/s;y-=(b-last.b)/s;put()}last={a,b,d,n:v.length}};
  put();CROP={blob:()=>new Promise(k=>{const q=document.createElement('canvas'),h=D/2/s;q.width=q.height=720;q.getContext('2d').drawImage(im,x-h,y-h,2*h,2*h,0,0,720,720);q.toBlob(k,'image/jpeg',.88)})};
}
// a file may serve both the album and the tree: remove it only when nothing else shows it
const drop=async f=>{if(f&&!S.d.people.some(p=>p.photo===f)&&!S.d.entries.some(e=>e.file===f||e.meta?.files?.includes(f)))await sb.storage.from('media').remove([f])};
async function upload(f){
  if(f.size>50*1048576)throw new Say('الملف أكبر من 50 ميغابايت. قصّه أو صغّره ثم جرّب.');
  const x={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','audio/webm':'webm','audio/mp4':'m4a','audio/mpeg':'mp3','audio/ogg':'ogg','video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm'}[f.type]||'bin',n=`${S.cur}/${crypto.randomUUID()}.${x}`;
  const{error}=await sb.storage.from('media').upload(n,f,{contentType:f.type});if(error)throw new Say('لم يُرفع الملف. تأكد من الشبكة وجرّب مرة أخرى.');return n;
}
async function addEntry(p){let file=null;if(FILE)file=await upload(FILE);try{return await rpc('add_entry',{p_sabla:S.cur,p:{by:S.d.me.name,relation:S.d.me.relation,know:'lived',vis:'fam',...p,file}})}catch(e){if(file)sb.storage.from('media').remove([file]);throw e}}
const thanks=()=>toast(lv()>1?'حُفظت، وهي ظاهرة الآن.':'وصلت للمشرف. تظهر للجميع بعد موافقته.');

const disp=v=>({display:v==='hid'?'rel':v,secret:v==='hid'});

/* ---------- forms ---------- */
const F={
  async face(d,f){if(!CROP)throw new Say('اختر الصورة أولاً.');const n=await upload(await CROP.blob());let old;try{old=await rpc('set_person_photo',{p_id:f.dataset.id,p_file:n})}catch(e){sb.storage.from('media').remove([n]);throw e}CROP=null;shut();await refresh();await drop(old);draw(1);toast('تغيّرت الصورة.')},
  async code(d){await enter();const c=d.get('code').replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/\D/g,'');if(c.length!==6)throw new Say('الرمز ستة أرقام.');const r=await rpc('request_join',{p_code:c,p_name:null,p_relation:null,p_reference:null});if(r.error)throw new Say('الرمز غير صحيح، أو الباب مغلق الآن. راجع من أرسله لك.');JC=c;draw()},
  async ask(d){const r=await rpc('ask_join',{p_code:JC,p_name:d.get('name').trim(),p_relation:d.get('rel').trim(),p_reference:d.get('ref').trim(),p_hidden:!!d.get('as')});if(r.error)throw new Say(r.error==='full'?'الطلبات كثيرة الآن. جرّب لاحقاً.':'تغيّر الرمز. اطلب الجديد ممن أرسله لك.');JC=null;if(r.member)toast('أنت عضو في هذه السبلة.');await refresh();go(S.d&&!r.member?'#/pending':'#/')},
  async key(d){await enter();const r=await rpc('claim_owner',{p_key:d.get('key'),p_name:d.get('name').trim()});if(r.error)throw new Say('المفتاح غير صحيح، أو استُعمل من قبل.');store.set('cur',r.id);await showKey(r.key);await refresh();go('#/')},
  async new(d){await enter();const r=await rpc('create_sabla',{p_setup:d.get('setup'),p_name:d.get('name').trim(),p_kind:d.get('kind'),p_me:d.get('me').trim(),p_add:d.get('add')});if(r.error)throw new Say('رمز الإنشاء غير صحيح.');store.set('cur',r.id);await showKey(r.key,1);await refresh();go('#/')},
  async entry(d,f){const t=f.dataset.type;if(REC)throw new Say('أوقف التسجيل أولاً.');if(t!=='text'&&!FILE)throw new Say({voice:'سجّل صوتك أولاً.',photo:'اختر الصورة أولاً.',video:'اختر الفيديو أولاً.'}[t]);await addEntry({type:t,title:d.get('title').trim(),body:(d.get('body')||'').trim(),person:d.get('person'),place:d.get('place'),know:d.get('know'),vis:d.get('vis')});await refresh();thanks();go(t==='photo'||t==='video'?'#/photos':'#/')},
  async person(d){const r=d.get('rel'),f=['ابنة','زوجة','والدة','أخت','امرأة','حفيدة','ابنة حفيد','ابنة حفيدة'].includes(r);let gap=RGAP[r]||0,of=d.get('of')||'',kin={ابن:'child',ابنة:'child',زوجة:'spouse',زوج:'spouse',والد:'parent',والدة:'parent'}[r]||'child';
    if(gap&&$('#f-via')&&d.get('via')===null)throw new Say('اختر الاسم الذي يصل بينهما، أو «لا أعرف».');if(gap&&d.get('via')){of=d.get('via');gap=0}
    if(!gap&&P(of)?.gap&&['أخ','أخت','والد','والدة'].includes(r))throw new Say(`أبو ${nm(P(of))} ليس في الشجرة بعد. أضفه ابناً لـ${nm(P(P(of).of))}، ثم افتح صفحة ${nm(P(of))} واضغط «عدّل» لتصلهما.`);
    if(r==='أخ'||r==='أخت'){const o=P(of),up=o.kin==='child'?o.of:S.d.people.find(x=>x.kin==='parent'&&x.of===of)?.id;if(!up)throw new Say(`أضف والد ${nm(o)} أولاً، ثم أضف إخوته.`);of=up}
    if((r==='والد'||r==='والدة')&&P(of)?.kin==='child')throw new Say(`${r==='والد'?'والد':'والدة'} ${nm(P(of))}: أضفها من اسم والده في الشجرة، زوجاً أو زوجة.`);
    const photo=CROP&&d.get('display')==='full'?await upload(await CROP.blob()):null;await rpc('add_person',{p_sabla:S.cur,p:{name:d.get('name').trim(),sex:f?'f':'m',alive:!!d.get('alive'),of,kin,gap,color:d.get('color')==='white'?'':d.get('color'),...disp(d.get('display')),photo,by:S.d.me.name}});await refresh();thanks();go('#/tree')},
  async iv(d){IV={who:d.get('who').trim(),rel:d.get('rel').trim(),n:0,saved:0};draw()},
  async place(d){const c=X.m.c;FILE=null;await addEntry({type:'place',title:d.get('title').trim(),body:d.get('body').trim(),meta:{lon:c.x,lat:c.y}});putting=false;await refresh();thanks();draw()},
  async rules(d){if(d.get('pub')&&!S.d.sabla.public_on&&!await sure('تفتح صفحة عامة؟','يرى أي شخص ما اختير «عاماً للناس» ونشره المشرف. بقية المواد تبقى داخل السبلة.','افتحها'))return;await rpc('set_rules',{p_sabla:S.cur,p_add:d.get('add'),p_open:!!d.get('open'),p_public:!!d.get('pub')});await refresh();toast('حُفظت القواعد.');draw()},
  async edit(d,f){const{k,id}=f.dataset,p=Object.fromEntries(d);if(k==='person'){p.alive=!!p.alive;Object.assign(p,disp(p.display))}const nop=p.nophoto,to=p.via;delete p.nophoto;delete p.via;await rpc('edit_item',{p_kind:k,p_id:id,p});let old=null;if(k==='person'&&(CROP||nop))old=await rpc('set_person_photo',{p_id:id,p_file:nop?null:await upload(await CROP.blob())});if(to)await rpc('link_person',{p_id:id,p_of:to});CROP=null;shut();await refresh();await drop(old);toast('حُفظ التعديل.');draw(1)}
};

/* ---------- actions ---------- */
const again=async t=>{await refresh();if(t)toast(t);draw(1)};
const A={
  shut,to:e=>$('#'+e.dataset.id)?.scrollIntoView({behavior:RM?'auto':'smooth'}),recode(){JC=null;draw()},
  async again(){const b=S.asked[0]?.status;await refresh();if(S.d)go('#/');else if(S.asked[0]?.status===b)toast('ما زال الطلب ينتظر الموافقة.');else draw()},
  async install(){if(!installer)return;installer.prompt();await installer.userChoice;installer=null;$('#inst')?.remove()},
  photo:e=>photoBox(E(e.dataset.id)),pic:e=>openBox(`<img src="${src(e.dataset.f)}" alt="${esc(e.dataset.t)}"><div class="in"><p>${esc(e.dataset.t)}</p></div>`),plc:e=>{scrollTo({top:0,behavior:RM?'auto':'smooth'});placeBox(E(e.dataset.id))},
  tz(e){const v=+e.dataset.v,w=$('.tw'),T=$('.tree');if(!v){TK=0;return drawTree()}const a=T.getBoundingClientRect(),c=(innerWidth/2-a.left)/a.width;TK=Math.max(.3,Math.min(1.8,+T.dataset.k*v));drawTree(1);const b=T.getBoundingClientRect();w.scrollLeft+=b.left+c*b.width-innerWidth/2},
  tfull(e){const f=$('.tf').classList.toggle('full');document.body.classList.toggle('lock',f);e.textContent=f?'إغلاق':'ملء الشاشة';TK=0;if(!f)scrollTo(0,0);drawTree()},
  z:e=>{zoomAt(X.m.w/2,X.m.h/2,+e.dataset.v);explorerDraw()},put(){putting=true;if(location.hash==='#/places')draw();else go('#/places')},noput(){putting=false;draw()},
  here(){navigator.geolocation?.getCurrentPosition(p=>{const{longitude:x,latitude:y}=p.coords;if(x<46||x>62||y<19||y>27)return toast('موقعك خارج حدود هذه الخريطة.');fly(x,y,1400)},()=>toast('لم نصل إلى موقعك. حرّك الخريطة بيدك.'),{enableHighAccuracy:true,timeout:12e3})},
  async ivsave(){if(REC)throw new Say('أوقف التسجيل أولاً.');if(!FILE)throw new Say('سجّل الجواب أولاً، أو تجاوز السؤال.');const Q=S.d.sabla.questions?.length?S.d.sabla.questions:GENERAL;await addEntry({type:'voice',title:Q[IV.n],by:IV.who,relation:IV.rel,person:S.d.sabla.main_person||''});IV.saved++;IV.n++;draw()},
  ivnext(){IV.n++;draw()},async ivend(){const n=IV?.saved;IV=null;if(n){await refresh();thanks()}go('#/')},
  async yes(e){await rpc('decide_request',{p_id:e.dataset.id,p_ok:true});await again('فُتح له الباب.')},
  async no(e){if(await sure('ترفض الطلب؟','يمكنه أن يطلب مرة أخرى.','ارفض')){await rpc('decide_request',{p_id:e.dataset.id,p_ok:false});await again('رُفض الطلب.')}},
  async same(e){if(await sure('متأكد أنه هو؟','ينتقل حسابه وما أضافه إلى الجوال الجديد، ويخرج الجوال القديم. اتصل به إن شككت.','نعم، هو')){await rpc('decide_request',{p_id:e.dataset.id,p_ok:true,p_same:e.dataset.m});await again('عاد إلى السبلة.')}},
  async pub(e){await rpc('decide',{p_kind:e.dataset.k,p_id:e.dataset.id,p_status:'ok'});await again('نُشرت.')},
  async ret(e){await rpc('decide',{p_kind:e.dataset.k,p_id:e.dataset.id,p_status:'back'});await again('أُعيدت لصاحبها.')},
  async del(e){const{k,id}=e.dataset;shut();if(!await sure('تحذفها نهائياً؟','لا يمكن استرجاعها بعد الحذف.','احذف'))return;const f=await rpc('remove_item',{p_kind:k,p_id:id});await refresh();await drop(f);if(k==='person')go('#/tree');else draw(1);toast('حُذفت.')},
  edit(e){const{k,id}=e.dataset;shut();CROP=null;if(k==='person'){const p=P(id);sheet(`<h2>عدّل البيانات</h2><form data-form="edit" data-k="person" data-id="${id}">${field('name','الاسم',`required maxlength="80" value="${esc(p.name)}"`)}${field('years','السنوات',`maxlength="120" value="${esc(p.years)}"`)}${p.gap?viaBox(p.of,p.gap,p.sex==='f').replace(' required',''):''}<label class="l" for="f-intro">تعريف قصير</label><textarea id="f-intro" name="intro" rows="4" maxlength="2000">${esc(p.intro)}</textarea><div class="l">على قيد الحياة؟</div>${radio('alive',[['1','نعم'],['','متوفى']],p.alive?'1':'')}<div class="l">كيف يظهر للأعضاء؟</div>${radio('display',SHOW,p.secret?'hid':p.display)}<label class="pickf">${ic('pic')}<span>${p.photo?'غيّر الصورة':'أضف صورته'}</span><input type="file" accept="image/*" data-file="face"></label><div class="face">${p.photo&&src(p.photo)?`<img class="ava" src="${src(p.photo)}" alt="الصورة الحالية">`:''}</div>${p.photo?'<label class="ck"><input type="checkbox" name="nophoto"><span>أزل الصورة</span></label>':''}<button class="btn wide">احفظ</button></form>`)}
    else{const x=E(id);sheet(`<h2>عدّل النص</h2><form data-form="edit" data-k="entry" data-id="${id}">${field('title','العنوان',`maxlength="300" value="${esc(x.title)}"`)}<label class="l" for="f-body">النص</label><textarea id="f-body" name="body" rows="10" maxlength="20000">${esc(x.body)}</textarea><div class="l">من يراه؟</div>${radio('vis',[['fam','السبلة'],['sup','المشرفون فقط'],['pub','عامة الناس']],x.vis)}<button class="btn wide">احفظ</button></form>`)}},
  face(e){CROP=null;const p=P(e.dataset.id);sheet(`<h2>${p.photo?'غيّر الصورة':'أضف صورته'}</h2><p>${esc(num(p))}</p>${p.display==='full'&&!p.secret?'':'<p class="hint">يظهر اسمه للأعضاء بلا صورة الآن. لتظهر لهم الصورة، اضغط «عدّل» واختر «الاسم والصورة».</p>'}<form data-form="face" data-id="${p.id}"><label class="pickf">${ic('pic')}<span>اختر صورة من الجوال</span><input type="file" accept="image/*" data-file="face"></label><div class="face"></div><button class="btn wide">احفظ الصورة</button></form>${p.photo?`<button class="lnk" data-act="noface" data-id="${p.id}">أزل الصورة الحالية</button>`:''}`)},
  async noface(e){const id=e.dataset.id;shut();if(await sure('تزيل الصورة؟','يبقى الاسم في الشجرة بلا صورة.','أزلها')){const old=await rpc('set_person_photo',{p_id:id,p_file:null});await refresh();await drop(old);draw(1);toast('أُزيلت الصورة.')}},
  update(){location.reload()},
  member(e){const m=S.d.members.find(x=>x.id===e.dataset.id);sheet(`<h2>${esc(m.name)}</h2><p>${esc(m.relation)}، ${ROLE[m.role]}</p><div class="stack"><button class="btn wide" data-act="role" data-id="${m.id}" data-r="${m.role==='sup'?'fam':'sup'}">${m.role==='sup'?'أعده عضواً':'اجعله مشرفاً'}</button>${m.hidden?'':`<button class="btn o wide" data-act="cover" data-id="${m.id}">أخفه عن الأعضاء</button>`}<button class="btn o wide red" data-act="kick" data-id="${m.id}">اطرده من السبلة</button></div>`)},
  async role(e){await rpc('set_role',{p_member:e.dataset.id,p_role:e.dataset.r});shut();await again('تغيّرت صلاحيته.')},
  async kick(e){const id=e.dataset.id;shut();if(await sure('تطرده من السبلة؟','يُغلق الباب أمامه فوراً، ويبقى ما أضافه. إن عرف الرمز يستطيع أن يطلب الدخول مرة أخرى، ولك أن ترفض أو تغيّر الرمز.','اطرده')){await rpc('remove_member',{p_member:id});await again('خرج من السبلة.')}},
  async hide(){await rpc('set_hidden',{p_member:S.d.me.id,p_hidden:true});await again('أنت الآن تتابع بسرية.')},
  async unhide(){if(await sure('تظهر للأعضاء؟','يرى كل الأعضاء اسمك وصلتك في القائمة.','أظهرني')){await rpc('set_hidden',{p_member:S.d.me.id,p_hidden:false});await again('صار اسمك ظاهراً.')}},
  async cover(e){const id=e.dataset.id;shut();if(await sure('تخفيه عن الأعضاء؟','يختفي اسمه من القائمة ومما أضافه. ولا يستطيع أن يظهر نفسه من جديد إلا هو.','أخفه')){await rpc('set_hidden',{p_member:id,p_hidden:true});await again('صار يتابع بسرية.')}},
  async leave(){if(await sure('تخرج من السبلة؟','تحتاج إلى الرمز وموافقة المشرف لتعود.','اخرج')){await rpc('remove_member',{p_member:S.d.me.id});await refresh();go('#/')}},
  async front(e){await rpc('set_main',{p_person:e.dataset.id});await refresh();go('#/')},
  async newcode(){if(await sure('تغيّر الرمز؟','الرمز القديم يتوقف فوراً. الأعضاء الحاليون لا يتأثرون.','غيّره')){await rpc('new_code',{p_sabla:S.cur});await again('تغيّر الرمز.')}},
  async newkey(){if(await sure('مفتاح جديد؟','المفتاح القديم يتوقف فوراً.','أعطني الجديد'))await showKey(await rpc('new_key',{p_sabla:S.cur}))},
  async invite(){const t=`السلام عليكم. هذه سبلة ${S.d.sabla.name} على «ذاكرة القبائل».\nافتح الرابط: ${location.origin+location.pathname}\nثم اضغط «عندي رمز العائلة» واكتب: ${S.d.code}\nوأفتح لك الباب بعد أن يصلني طلبك.`;try{if(navigator.share)await navigator.share({text:t});else open('https://wa.me/?text='+encodeURIComponent(t),'_blank','noopener')}catch{}},
  async copy(e){try{await navigator.clipboard.writeText(e.dataset.t);toast('نُسخ.')}catch{toast('انسخه بيدك من الشاشة.')}},
  size(){TK=0;const n=((+store.get('fs')||0)+1)%3;store.set('fs',n);font();toast(['الخط العادي','خط أكبر','أكبر خط'][n]);if(location.hash.startsWith('#/tree'))drawTree()},
  async backup(){toast('نجهّز النسخة. لا تغلق الصفحة.');await sign(1);const files={};let n=0,miss=0;for(const[f,u]of S.url){try{const b=await(await fetch(u)).blob();n+=b.size;if(n>180e6){miss++;continue}files[f]=await new Promise((r,j)=>{const x=new FileReader;x.onload=()=>r(x.result);x.onerror=j;x.readAsDataURL(b)})}catch{miss++}}
    const{code,...d}=S.d,b=new Blob([JSON.stringify({made:new Date().toISOString(),...d,files})],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=`sabla-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);toast(miss?`النسخة جاهزة، لكن ${miss} من الملفات لم تدخل فيها.`:'النسخة كاملة.')}
};
let busy=false;
async function run(f,btn){if(busy)return;busy=true;btn?.classList.add('busy');$$('.err.now').forEach(x=>x.remove());try{await f()}catch(e){const t=e instanceof Say?e.message:'حدث خطأ. جرّب مرة أخرى.',fm=btn?.closest('form');if(fm){btn.insertAdjacentHTML('beforebegin',`<p class="err now" role="alert">${esc(t)}</p>`);$('.err.now',fm).scrollIntoView({block:'center'})}else toast(t);if(!(e instanceof Say))console.error(e)}finally{busy=false;btn?.classList.remove('busy')}}
addEventListener('click',e=>{const a=e.target.closest('[data-act]');if(a){if(a.tagName==='A')e.preventDefault();const f=A[a.dataset.act];if(f.constructor.name==='AsyncFunction')run(()=>f(a),a);else f(a);return}if(e.target.closest('dialog a'))shut();if(e.target.matches('dialog')&&!$('.key',e.target))shut()});
addEventListener('submit',e=>{const f=e.target.closest('[data-form]');if(!f)return;e.preventDefault();run(()=>F[f.dataset.form](new FormData(f),f),$('button.btn:not([type=button])',f))});
addEventListener('change',e=>{const t=e.target;
  if(t.dataset.file)run(async()=>{const f=t.files[0];if(!f)return;if(t.dataset.file==='face'){await cropper($('.face',t.closest('form')),f);return}FILE=t.dataset.file==='photo'?await shrink(f):f;const u=URL.createObjectURL(FILE);$('#pv').innerHTML=t.dataset.file==='photo'?`<img src="${u}" alt="الصورة التي اخترتها">`:`<video controls playsinline src="${u}"></video>`});
  if(t.id==='sw'){store.set('cur',t.value);run(async()=>{await refresh();go('#/')})}
  if(t.name==='display'&&$('#dh'))$('#dh').textContent={full:'يظهر الاسم، والصورة إن أضفتها.',name:'يظهر الاسم وحده. لا تُرفع الصورة.',rel:'يظهر للأعضاء «ابنة فلان» مثلاً، ولا يرى الاسم إلا المشرفون.',hid:'لا يظهر في الشجرة أبداً. يراه الأدمن ومن أضافه فقط.'}[t.value];
  if(t.dataset.color)run(async()=>{await rpc('set_color',{p_id:t.dataset.color,p_color:t.value});P(t.dataset.color).color=t.value;toast(`صار لون البطاقة ${COL[t.value]}.`)});
  if(t.name==='rel'||t.name==='of')via();if(t.name==='via')where();
  if(t.name==='as')$('#ah').textContent=t.value?'لا يرى اسمك ولا وجودك إلا الأدمن. لا يعرف بك المشرفون ولا الأعضاء. ومتى شئت أظهرت نفسك.':'يرى الأعضاء اسمك وصلتك.';
  if(t.name==='alive'&&$('#cons')){$('#cons').hidden=!t.value;$('#cons input').required=!!t.value}
});
addEventListener('input',e=>{if(e.target.name==='code'){const v=e.target.value.replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/\D/g,'').slice(0,6);e.target.value=v.length>3?v.slice(0,3)+' '+v.slice(3):v}});

/* ---------- router ---------- */
const font=()=>document.documentElement.className='f'+(+store.get('fs')||0);
const go=h=>{if(location.hash===h||(h==='#/'&&!location.hash))draw();else location.hash=h};
const TABS=[['#/','home','الرئيسية',['','e']],['#/tree','tree','الشجرة',['tree','person']],['#/add','mic','أضف',['add']],['#/photos','pic','الصور',['photos']],['#/places','map','الأماكن',['places']]];
function draw(keep){
  const[path,qs='']=location.hash.slice(2).split('?'),[a='',b='',c='']=path.split('/').map(decodeURIComponent),q=new URLSearchParams(qs),y=scrollY,inn=!!S.d;
  stopRec();FILE=null;CROP=null;mapsOff();document.body.classList.remove('lock');if(a!=='places')putting=false;if(a!=='join')JC=null;if(!(a==='add'&&b==='interview'))IV=null;if(!keep)shut();
  const pend=!inn&&S.asked[0]&&(S.asked[0].status==='wait'||S.asked[0].status==='no');
  const open=['join','new','key','how'];
  const h=open.includes(a)?V[a]():a==='pending'&&S.asked[0]?V.pending():!inn?(pend?V.pending():V.landing()):a===''?V.home():a==='tree'?V.tree():a==='person'?V.person(b):a==='photos'?V.photos():a==='places'?V.places():a==='add'?V.add(b,c,q):a==='sabla'?V.sabla():V.gone();
  const M=$('#main');M.innerHTML=h;M.className='p-'+(a||(inn?'home':'landing'));
  const tb=inn&&!['key','new','join'].includes(a);$('#tabs').hidden=!tb;document.body.classList.toggle('tb',tb);
  if(tb)$('#tabs').innerHTML=TABS.map(([u,i,t,k])=>`<a href="${u}"${k.includes(a)?' aria-current="page"':''}${i==='mic'?' class="mic"':''}><i>${ic(i)}</i><span>${t}</span></a>`).join('');
  const land=!inn&&!pend&&a==='';$('#top').hidden=land;const n=inn&&lv()>1?S.d.requests.length+waiting().length:0;
  $('#top').innerHTML=`<div class="w"><a class="brand" href="#/">ذاكرة القبائل</a><button class="hb" data-act="size" aria-label="غيّر حجم الخط">الخط</button>${inn?`<a class="hb" href="#/sabla">السبلة${n?`<b>${n}</b>`:''}</a>`:''}</div>`;
  $('#rec')&&recorder($('#rec'));via();
  if(a==='tree'){if(!keep)TK=0;requestAnimationFrame(()=>drawTree())}
  if(a==='places'&&inn){explorer($('#xm'),$('#xo'),ok('place'),p=>placeBox(p));const e=b&&E(b);if(e?.type==='place')mapReady().then(()=>placeBox(e))}
  if(a===''&&inn&&$('#jm'))journey($('#jm'),$('#jc'),$$('.stn').map(el=>({el,cam:JSON.parse(el.dataset.cam)})).filter(s=>s.cam));
  if(land)feed();
  if(keep)scrollTo(0,y);else{scrollTo(0,0);M.focus({preventScroll:true})}
  clearInterval(draw.poll);if(pend&&S.asked[0].status==='wait')draw.poll=setInterval(()=>{if(!document.hidden)refresh().then(()=>{if(S.d||S.asked[0]?.status!=='wait'){if(S.d){entered();}else draw()}}).catch(()=>{})},12e3);
}
function entered(){clearInterval(draw.poll);const d=$('.door');if(d&&!RM){d.classList.add('op');$('.hd').textContent='تفضّل، الباب مفتوح';setTimeout(()=>go('#/'),2400)}else go('#/')}
async function feed(){try{const f=await rpc('public_feed');if(!f.length||!$('#pub'))return;const p=f.map(x=>x.file).filter(Boolean);if(p.length){const{data}=await sb.storage.from('media').createSignedUrls(p,3600);for(const x of data||[])if(x.signedUrl)S.url.set(x.path,x.signedUrl)}const box=$('#pub');if(box)box.innerHTML=`<h2 class="hd">اختار أصحابها نشرها</h2>${f.map(e=>`<article class="mem">${e.title?`<h3>${esc(e.title)}</h3>`:''}${e.file&&src(e.file)?e.type==='voice'?`<audio controls preload="none" src="${src(e.file)}"></audio>`:e.type==='video'?`<video controls playsinline src="${src(e.file)}"></video>`:`<img loading="lazy" src="${src(e.file)}" alt="${esc(e.title)}">`:''}<div class="tx">${paras(e.body)}</div><p class="by">${esc(e.by||e.sabla)}</p></article>`).join('')}`}catch{}}
addEventListener('hashchange',()=>draw());
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.d&&!busy&&Date.now()-S.signed>45*60e3)refresh().then(()=>{if(!$('form'))draw(1)}).catch(()=>{})});
setInterval(async()=>{if(document.hidden||!S.d||busy)return;try{const m=await rpc('my_sablas');if(S.d&&!busy&&!m.in.some(x=>x.id===S.cur)){await refresh();location.hash='#/';draw();toast('لم تعد عضواً في هذه السبلة.')}}catch{}},2e4);
document.fonts?.ready.then(()=>drawTree(1));document.fonts?.addEventListener('loadingdone',()=>drawTree(1));addEventListener('resize',()=>drawTree(1));
(async()=>{font();try{await Promise.race([refresh(),new Promise((_,j)=>setTimeout(()=>j(new Say('الشبكة بطيئة أو مقطوعة الآن. لم يضع شيء من السبلة.')),25e3))]);draw()}catch(e){$('#main').innerHTML=page('لا يوجد اتصال',`<p class="lead">${esc(e.message||'')}</p><button class="btn wide" id="rt">جرّب مرة أخرى</button>`);$('#rt').onclick=()=>location.reload()}
if('serviceWorker'in navigator){
  const had=navigator.serviceWorker.controller;let fresh=false;
  // a new release is ready: switch to it, but never while someone is writing or recording
  const swap=()=>{if(fresh&&!busy&&!REC&&!FILE&&!$('#main form')&&!$('dialog[open]'))location.reload()};
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had){fresh=true;swap();setTimeout(()=>{const b=document.createElement('button');b.className='upd';b.dataset.act='update';b.textContent='وصل تحديث. اضغط هنا لتشغيله';($('dialog[open]')||document.body).prepend(b)},400)}});addEventListener('hashchange',()=>setTimeout(swap,50));$('#sheet').addEventListener('close',()=>setTimeout(swap,300));
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>document.addEventListener('visibilitychange',()=>{if(!document.hidden)r.update().catch(()=>{})})).catch(()=>{});
}})();
