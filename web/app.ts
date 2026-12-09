export {};
type Data = Record<string,any>;
const content=document.querySelector<HTMLElement>('#content')!;
const editor=document.querySelector<HTMLDialogElement>('#editor')!;
const connection=document.querySelector<HTMLElement>('#connection')!;
const titles:Record<string,string>={overview:'Database overview',users:'Users',articles:'Articles',reads:'Reading history',rankings:'Popular articles',operations:'Operations'};
const fields:Record<string,string[]>={users:['id','timestamp','uid','name','gender','email','phone','dept','grade','language','region','role','preferTags','obtainedCredits'],articles:['id','timestamp','aid','title','category','abstract','articleTags','authors','language','text','image','video'],reads:['id','timestamp','uid','aid','readTimeLength','agreeOrNot','commentOrNot','commentDetail','shareOrNot']};
const labels:Record<string,string>={uid:'User ID',aid:'Article ID',readTimeLength:'Reading time',agreeOrNot:'Agreed',commentOrNot:'Commented',shareOrNot:'Shared',commentDetail:'Comment',articleTags:'Article tags',preferTags:'Preferred tags',obtainedCredits:'Credits'};
const escape=(v:unknown)=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]!));
const number=(n:unknown)=>n===undefined||n===null?'—':Number(n).toLocaleString();
let page='overview',offset=0,lastStatus:Data|null=null,requestId=0,navigation=0;
async function api(path:string,method='GET',body?:unknown):Promise<Data>{
  const response=await fetch('/api/'+path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json();if(!response.ok)throw new Error(data.error||'Request failed');return data;
}
function head(title:string,description:string,action=''){return `<div class="page-head"><div><h1>${escape(title)}</h1><p>${escape(description)}</p></div>${action}</div>`;}
function notice(message:string,error=false){return `<div class="notice${error?' error':''}" role="${error?'alert':'status'}">${escape(message)}</div>`;}
function jsonDetails(data:unknown){return `<details><summary>Inspect result</summary><pre>${escape(JSON.stringify(data,null,2))}</pre></details>`;}
function badge(online:boolean){return `<span class="badge${online?'':' offline'}">${online?'Online':'Unavailable'}</span>`;}
async function status(){
  const s=await api('status');lastStatus=s;
  const online=s.sites.every((x:Data)=>x.online);connection.className=online?'online':'';
  connection.textContent=online?'Both database sites online':'Database connection needs attention';return s;
}
function overview(s:Data){
  const counts=s.sites.map((x:Data)=>x.counts||{});
  const state=s.analytics;
  let html=head(titles.overview,'Inspect how the dataset is distributed and what each site is doing.');
  html+=`<p class="muted">Logical dataset: ${number(s.logicalTotals?.users)} users, ${number(s.logicalTotals?.articles)} articles, ${number(s.logicalTotals?.reads)} reads. Physical article copies: ${number(s.logicalTotals?.articleCopies)}. Counts refresh every minute or after changes.</p>`;
  if(state?.repairRequired)html+=notice('An interrupted write needs repair. Open Operations before querying or changing data.',true);
  if(state?.dirty)html+=notice('Article statistics and popularity rankings need refreshing. Base records remain available.');
  html+=`<section class="panel" aria-label="Data placement"><div class="panel-head"><h2>Data placement</h2><span class="muted">Two independent MySQL instances</span></div><div class="site-grid">`;
  s.sites.forEach((site:Data,i:number)=>{
    html+=`<div class="site"><div class="site-title"><h2>Site ${i+1} / ${i===0?'Beijing':'Hong Kong'}</h2>${badge(site.online)}</div><p class="muted">${escape(site.host||'')}${site.port?':'+site.port:''}</p><div class="placement"><span>Users and their reads</span><strong>${i===0?'Beijing':'Hong Kong'}</strong><span>Articles and statistics</span><strong>${i===0?'Science':'Science + technology'}</strong><span>Popularity rankings</span><strong>${i===0?'Daily':'Weekly + monthly'}</strong></div><div class="metrics"><div><strong>${number(counts[i].users)}</strong><span>users</span></div><div><strong>${number(counts[i].articles)}</strong><span>article copies</span></div><div><strong>${number(counts[i].reads)}</strong><span>read events</span></div></div></div>`;
  });
  html+=`</div><div class="replica-bar">Science articles and their statistics are stored at both sites. Read events are stored once.</div></section>`;
  html+=`<section class="panel"><div class="panel-head"><h2>Database activity</h2><span class="muted">Updated ${new Date().toLocaleTimeString()}</span></div><div class="table-wrap"><table><thead><tr><th>Site</th><th>Connected clients</th><th>Running threads</th><th>Queries / second</th><th>Table + index storage</th></tr></thead><tbody>`;
  for(const site of s.sites)html+=`<tr><td>Site ${site.site}</td><td>${number(site.counters?.Threads_connected)}</td><td>${number(site.counters?.Threads_running)}</td><td>${number(site.queriesPerSecond===null?null:Math.round(site.queriesPerSecond))}</td><td>${site.online?number(Math.round((site.tables||[]).reduce((n:number,t:Data)=>n+Number(t.bytes),0)/1024))+' KiB':'—'}</td></tr>`;
  html+=`</tbody></table></div></section><section class="panel"><div class="panel-head"><h2>Article media / HDFS</h2>${badge(s.hdfs.online)}</div><div class="panel-body"><p>Text, images and video are retrieved from the distributed filesystem.</p><div class="metrics"><div><strong>${s.hdfs.online?Object.keys(s.hdfs.liveNodes||{}).length:'—'}</strong><span>live DataNodes</span></div><div><strong>${number(s.hdfs.content?.fileCount)}</strong><span>media files</span></div><div><strong>${s.hdfs.content?number(Math.round(Number(s.hdfs.content.length)/1024/1024))+' MiB':'—'}</strong><span>logical media size</span></div></div></div>${jsonDetails({sites:s.sites,hdfs:s.hdfs,analytics:s.analytics,requests:s.requests})}</section>`;
  content.innerHTML=html;
}
function filterForm(kind:string){
  const filterFields=kind==='users'?['uid','name','region']:kind==='articles'?['aid','title','category']:['uid','aid'];
  return `<form class="toolbar" id="filters">${filterFields.map(k=>`<label>${escape(labels[k]||k[0].toUpperCase()+k.slice(1))}${k==='region'?'<select name="region"><option value="">All regions</option><option>Beijing</option><option>Hong Kong</option></select>':k==='category'?'<select name="category"><option value="">All categories</option><option>science</option><option>technology</option></select>':`<input name="${k}" autocomplete="off">`}</label>`).join('')}${kind==='reads'?'<label>From (UTC)<input type="datetime-local" name="from"></label><label>Before (UTC)<input type="datetime-local" name="to"></label>':''}<button class="primary">Apply filters</button><button type="reset">Reset</button></form>`;
}
async function tablePage(kind:string){
  const nav=++navigation;
  content.innerHTML=head(titles[kind],'Browse the logical dataset. Filters route queries to the relevant sites.',`<button class="primary" id="create-record">Add ${kind==='users'?'user':kind==='articles'?'article':'read'}</button>`)+`<section class="panel">${filterForm(kind)}<div id="results"><p class="empty">Loading records…</p></div></section>`;
  document.querySelector('#create-record')!.addEventListener('click',()=>edit(kind));
  const form=document.querySelector<HTMLFormElement>('#filters')!;
  const load=async()=>{
    const id=++requestId;
    const search=new URLSearchParams({limit:'25',offset:String(offset)});
    for(const [k,v]of new FormData(form))if(v)search.set(k,['from','to'].includes(k)?String(Date.parse(String(v)+'Z')):String(v));
    try{
      const data=await api(`tables/${kind}?${search}`);if(id!==requestId||nav!==navigation)return;
      const columns=kind==='users'?['uid','name','region','dept','language']:kind==='articles'?['aid','title','category','language']:['uid','userName','aid','articleTitle','readTimeLength','agreeOrNot'];
      document.querySelector('#results')!.innerHTML=data.rows.length?`<div class="table-wrap"><table><thead><tr>${columns.map(k=>`<th>${escape(labels[k]||({userName:'User',articleTitle:'Article'} as Data)[k]||k[0].toUpperCase()+k.slice(1))}</th>`).join('')}<th>Actions</th></tr></thead><tbody>${data.rows.map((r:Data,i:number)=>`<tr>${columns.map(k=>`<td${['uid','aid'].includes(k)?' class="id"':''}>${escape(r[k])}</td>`).join('')}<td>${kind==='articles'?`<button data-article="${escape(r.aid)}">View</button> `:''}<button data-edit="${i}">Edit</button></td></tr>`).join('')}</tbody></table></div><div class="pagination"><span>${number(offset+1)}–${number(offset+data.rows.length)} of ${number(data.total)} records / data source${data.sites.length>1?'s':''} ${data.sites.join(', ')}</span><div><button id="previous" ${offset===0?'disabled':''}>Previous</button><button id="next" ${offset+25>=data.total||offset+25>10000?'disabled':''}>Next</button></div></div>`:'<p class="empty">No matching records. Adjust the filters or import a dataset.</p>';
      document.querySelector('#previous')?.addEventListener('click',()=>{offset=Math.max(0,offset-25);void load();});
      document.querySelector('#next')?.addEventListener('click',()=>{offset+=25;void load();});
      document.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach(button=>button.onclick=()=>edit(kind,data.rows[Number(button.dataset.edit)]));
      attachArticles();
    }catch(e){if(nav!==navigation||id!==requestId)return;document.querySelector('#results')!.innerHTML=notice((e as Error).message,true);}
  };
  form.onsubmit=e=>{e.preventDefault();offset=0;void load();};form.onreset=()=>{offset=0;setTimeout(()=>void load(),0);};await load();
}
function attachArticles(){document.querySelectorAll<HTMLButtonElement>('[data-article]').forEach(b=>b.onclick=()=>void articlePage(b.dataset.article!));}
async function articlePage(aid:string){
  const nav=++navigation;
  try{
    const data=await api('articles/'+encodeURIComponent(aid));if(nav!==navigation)return;const a=data.article;
    const url=(file:string)=>`/media/${encodeURIComponent(aid)}/${encodeURIComponent(file)}`;
    content.innerHTML=head(a.title,`${a.category} / ${a.language}`, '<button id="back-articles">Back to articles</button>')+`<section class="panel"><div class="panel-body"><p>${escape(a.abstract)}</p>${data.refreshRequired?notice('Statistics need refreshing.'): `<p>${number(data.statistics?.readNum)} reads / ${number(data.statistics?.agreeNum)} agreements / ${number(data.statistics?.commentNum)} comments / ${number(data.statistics?.shareNum)} shares</p>`}<div id="media-location"></div><div id="article-text" class="article-text">Loading article text…</div><div class="article-media">${a.image.map((file:string)=>`<img src="${url(file)}" alt="Illustration for ${escape(a.title)}" loading="lazy">`).join('')}${a.video?`<video controls preload="metadata"><source src="${url(a.video.replace(/\.flv$/i,'.mp4'))}" type="video/mp4">Your browser does not support video playback.</video><p class="muted" id="video-status">Converted video must be imported into HDFS.</p>`:''}</div></div>${jsonDetails({article:a,statistics:data.statistics})}</section>`;
    document.querySelector('#back-articles')!.addEventListener('click',()=>void tablePage('articles'));
    if(a.text){const response=await fetch(url(a.text));if(!response.ok)throw new Error('Article text unavailable. Check HDFS and the media import.');const text=await response.text();if(nav!==navigation)return;document.querySelector('#article-text')!.textContent=text;
      void api('media-location/'+encodeURIComponent(aid)+'/'+encodeURIComponent(a.text)).then(location=>{if(nav===navigation)document.querySelector('#media-location')!.innerHTML=jsonDetails(location);}).catch(()=>{});}else document.querySelector('#article-text')!.textContent='No text attached.';
    const video=document.querySelector('video');video?.addEventListener('loadeddata',()=>{document.querySelector('#video-status')!.textContent='Video loaded from HDFS.';});video?.addEventListener('error',()=>{document.querySelector('#video-status')!.textContent='Video unavailable. Run conversion and media upload.';});
    document.querySelectorAll('img').forEach(img=>img.onerror=()=>{const p=document.createElement('p');p.textContent='Image unavailable. Check HDFS and media import.';img.replaceWith(p);});
  }catch(e){if(nav!==navigation)return;const target=document.querySelector('#article-text');if(target)target.textContent=(e as Error).message;else content.innerHTML=notice((e as Error).message,true);}
}
async function rankingPage(){
  const nav=++navigation;
  content.innerHTML=head(titles.rankings,'Top five articles by reads within each UTC calendar period.')+`<section class="panel"><form class="toolbar" id="ranking-filters"><label>Period<select name="granularity"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label><label>Date within period<input type="date" name="date"></label><button class="primary">Show ranking</button></form><div id="ranking-results"></div></section>`;
  const form=document.querySelector<HTMLFormElement>('#ranking-filters')!;
  const load=async()=>{const values=new FormData(form),search=new URLSearchParams({granularity:String(values.get('granularity'))});if(values.get('date'))search.set('period',String(Date.parse(String(values.get('date'))+'T00:00:00Z')));
    try{const result=await api('rankings?'+search);if(nav!==navigation)return;document.querySelector('#ranking-results')!.innerHTML=result.articles.length?`<div class="panel-head"><h2>Period starting ${new Date(Number(result.ranking.timestamp)).toISOString().slice(0,10)}</h2><span class="muted">Ranking stored at site ${result.site}</span></div><div class="table-wrap"><table><thead><tr><th>Rank</th><th>Article</th><th>Category</th><th>Total reads</th><th>Details</th></tr></thead><tbody>${result.articles.map((a:Data,i:number)=>`<tr><td class="rank-number">${i+1}</td><td>${escape(a.title)}</td><td>${escape(a.category)}</td><td>${number(a.readNum)}</td><td><button data-article="${escape(a.aid)}">View article</button></td></tr>`).join('')}</tbody></table></div><div class="panel-body muted">Order uses reads in this period. The counts shown are all-time Be-Read statistics.</div>`:'<p class="empty">No reads in this period. Leave the date blank for the latest populated period.</p>';attachArticles();}catch(e){if(nav!==navigation)return;document.querySelector('#ranking-results')!.innerHTML=notice((e as Error).message,true);}
  };form.onsubmit=e=>{e.preventDefault();void load();};await load();
}
async function operationsPage(){
  const nav=++navigation,s=await status();if(nav!==navigation)return;
  content.innerHTML=head(titles.operations,'Refresh derived data or repair an interrupted write. Imports run through the command-line tools.')+`<section class="panel"><div class="operation"><div><h2>Refresh article statistics and rankings</h2><p>Combines reads from both sites and publishes a consistent generation. Writes pause while the refresh runs.</p></div><button class="primary" data-operation="rebuild">Refresh statistics</button></div><div class="operation"><div><h2>Repair database copies</h2><p>Completes an interrupted write and reconciles science article replicas.</p></div><button data-operation="repair">Run repair</button></div></section><section class="panel"><div class="panel-head"><h2>Operation status</h2><button id="refresh-operation">Refresh status</button></div><div class="panel-body" id="operation-status">${escape(s.operation?.status||s.analytics?.job?.status||'No operation running')}</div>${jsonDetails({operation:s.operation,analytics:s.analytics})}</section>`;
  document.querySelector('#refresh-operation')!.addEventListener('click',()=>void operationsPage());
  document.querySelectorAll<HTMLButtonElement>('[data-operation]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{const result=await api('operations/'+button.dataset.operation,'POST',{});if(nav!==navigation)return;document.querySelector('#operation-status')!.textContent=`${result.action}: ${result.status}. Refresh status to check progress.`;}catch(e){if(nav!==navigation)return;document.querySelector('#operation-status')!.textContent=(e as Error).message;}finally{button.disabled=false;}});
}
function edit(kind:string,row?:Data){
  document.querySelector('#editor-title')!.textContent=(row?'Edit ':'Add ')+(kind==='reads'?'read event':kind==='users'?'user':'article');
  const defaults:Data={timestamp:Date.now(),region:'Beijing',category:'science',language:'en',readTimeLength:0,obtainedCredits:0,agreeOrNot:0,commentOrNot:0,shareOrNot:0};
  document.querySelector('#editor-fields')!.innerHTML=fields[kind].map(key=>{
    const value=row?.[key]??defaults[key]??'',readonly=Boolean(row&&(key==='id'||kind==='users'&&key==='uid'||kind==='articles'&&key==='aid'));
    const options=key==='region'?['Beijing','Hong Kong']:key==='category'?['science','technology']:key.endsWith('OrNot')?['0','1']:null;
    return `<label>${escape(labels[key]||key[0].toUpperCase()+key.slice(1))}${options?`<select name="${key}">${options.map(v=>`<option${String(value)===v?' selected':''}>${v}</option>`).join('')}</select>`:`<input name="${key}" value="${escape(Array.isArray(value)?value.join(','):value)}" ${readonly?'readonly':''}>`}</label>`;
  }).join('');
  document.querySelector('#editor-error')!.textContent='';editor.showModal();
  document.querySelector<HTMLFormElement>('#editor-form')!.onsubmit=async e=>{e.preventDefault();const form=e.currentTarget as HTMLFormElement,button=form.querySelector<HTMLButtonElement>('button[type=submit]')!;button.disabled=true;
    try{const body=Object.fromEntries(new FormData(form));await api(`tables/${kind}${row?'/'+encodeURIComponent(row.id):''}`,row?'PATCH':'POST',body);editor.close();await tablePage(kind);}catch(error){document.querySelector('#editor-error')!.textContent=(error as Error).message;}finally{button.disabled=false;}
  };
}
document.querySelector('#close-editor')!.addEventListener('click',()=>editor.close());document.querySelector('#cancel-editor')!.addEventListener('click',()=>editor.close());
async function navigate(){page=location.hash.slice(1)||'overview';if(!titles[page])page='overview';offset=0;requestId++;document.querySelectorAll('nav a').forEach(a=>{if(a.getAttribute('href')==='#'+page)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});try{if(page==='overview'){const nav=++navigation,s=await status();if(nav===navigation)overview(s);}else if(page==='rankings')await rankingPage();else if(page==='operations')await operationsPage();else await tablePage(page);}catch(e){content.innerHTML=head(titles[page],'')+notice((e as Error).message,true);}}
window.addEventListener('hashchange',()=>void navigate());void navigate();
setInterval(()=>{if(page==='overview'){const nav=navigation;void status().then(s=>{if(nav===navigation&&page==='overview')overview(s);}).catch(()=>{connection.textContent='Connection lost. Check the application and databases.';connection.className='';});}},5000);
