import {setNavigator,recent,openLibrary,scheduleSave} from './recovery.js';
import { LANG } from '../utils/lang.js';
import { getState } from '../core/state.js';
import { filteredRows } from './overviewFilter.js';
import { progressLabel } from '../core/importData.js';
import './v5.css';
import './sectionBanners.css';

const tr = (th,en) => LANG === 'en' ? en : th;
const $ = id => document.getElementById(id);
let last = 'sea', current = 'home', advanced = false;
const paths = {
 readings:'M3 12h4l3-8 4 16 3-8h4',
 levels:'M4 18h16M4 12h16M4 6h16M9 4v4m6 2v4m-6 2v4',
 alert:'M12 3 2 21h20L12 3Zm0 6v5m0 3v.5',
 home:'M3 10l9-7 9 7v11h-6v-7H9v7H3Z',
 projects:'M2 6V4h7l3 3h10v13H2Z',
 sea:'M2 6q2-3 5 0t5 0t5 0t5 0M2 12q2-3 5 0t5 0t5 0t5 0M2 18q2-3 5 0t5 0t5 0t5 0',
 sed:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 bio:'M4 19C-1 6 16 8 20 2c2 15-6 20-16 17ZM2 22l12-11',
 draft:'M14 2H4v20h16V8ZM14 2v6h6M8 13h8M8 17h5',
 rpt:'M14 2H4v20h16V8ZM14 2v6h6M8 14l3 3 5-6',
 ai:'M10 4Q10 13 2 13Q10 13 10 22Q10 13 18 13Q10 13 10 4ZM19 1v6m-3-3h6',
 aq:'M12 22S4 14 4 9a8 8 0 1116 0c0 5-8 13-8 13ZM15 9a3 3 0 11-6 0 3 3 0 016 0',
 settings:'M3 6h5m4 0h9M3 18h10m4 0h4M12 6a2 2 0 11-4 0 2 2 0 014 0M17 18a2 2 0 11-4 0 2 2 0 014 0',
 arrow:'M4 12h16m-6-6 6 6-6 6', menu:'M3 6h18M3 12h18M3 18h18'
};
const moduleMarks = {
  sea: {
    light:'#7fdce9', dark:'#103d70',
    artwork:'<path fill="#144e7e" d="M0 12c5-1 7-5 12-5s7 4 12 3v14H0z"/><path fill="#1898bd" d="M0 13c6 0 7-5 12-5s7 4 12 3v4c-5 1-8-3-12-3s-7 5-12 5z"/><path fill="#7ce5eb" d="M0 13c6 0 7-5 12-5s7 4 12 3v1c-5 1-8-3-12-3s-7 5-12 5z"/><path fill="#59cddd" opacity=".7" d="M0 18c5 .5 8-3 12-3 5 0 8 3 12 2v2c-5 1-8-2-12-2-4 0-7 3-12 3z"/><circle cx="18" cy="5" r="2" fill="#fff1c2" opacity=".9"/>',
  },
  sed: {
    light:'#f6c389', dark:'#724830',
    artwork:'<path fill="#674035" d="m4 15 8-5 8 4v4l-8 4-8-4z"/><path fill="#b27960" d="m4 12 8-5 8 4v4l-8 4-8-4z"/><path fill="#e2a873" d="m4 9 8-5 8 4v4l-8 4-8-4z"/><path fill="#ffe2ae" d="m4 9 8-5 8 4-8 5z"/><path fill="#cf9069" d="m4 9 8 4v3l-8-4z"/><path fill="#f7c493" d="m12 16 8-4v1l-8 4-8-4v-1z"/><path fill="#e1a788" d="m12 19 8-4v1l-8 4-8-4v-1z"/>',
  },
  bio: {
    light:'#7aceaf', dark:'#123e48',
    artwork:'<path fill="#246f69" d="M13 22c0-4-2-6-3-9-1-2 0-4 1-5 0 3 4 4 4 8 0 2-1 3-1 6z"/><path fill="#8ce0a7" d="M10 21C7 17 5 16 5 12c4 1 6 4 6 9z"/><path fill="#b6f2b5" d="M7 14c1 2 3 3 4 7h-1c-1-3-3-5-3-7z"/><path fill="#bcebad" d="M13 9c2-4 5-4 7-3l2-1v5l-2-1c-2 2-5 2-7 0z"/><circle cx="16.5" cy="7.8" r=".65" fill="#17484a"/><circle cx="7" cy="6" r="1.4" fill="#dcfff3" opacity=".85"/><circle cx="4" cy="9" r=".8" fill="#dcfff3" opacity=".65"/>',
  },
};
let nextModuleMarkId = 0;
function moduleMark(key) {
  const mark = moduleMarks[key];
  if (!mark) return icon(key);
  const id = 'aer-mark-'+(++nextModuleMarkId);
  return '<svg class="aer-module-mark" aria-hidden="true" viewBox="0 0 24 24">'
    +'<defs><linearGradient id="'+id+'-light" x2=".6" y2="1"><stop stop-color="'+mark.light+'"/><stop offset="1" stop-color="'+mark.dark+'"/></linearGradient>'
    +'<clipPath id="'+id+'-frame"><rect width="24" height="24" rx="6"/></clipPath></defs>'
    +'<g clip-path="url(#'+id+'-frame)"><rect width="24" height="24" fill="url(#'+id+'-light)"/>'
    +mark.artwork+'</g><rect x=".5" y=".5" width="23" height="23" rx="5.5" fill="none" stroke="#fff" stroke-width="1" opacity=".22"/></svg>';
}
const icon = k => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>';
const names = () => ({home:tr('หน้าหลัก','Home'),projects:tr('โครงการของฉัน','My projects'), sea:'Seawater',sed:'Sediment',bio:'Biology',draft:tr('สร้างรายงาน','Create report'),rpt:tr('ตรวจรายงาน','Report check'),ai:'AI Assistant',aq:'Aqueon',settings:tr('ตั้งค่า','Settings')});
const button = k => '<button data-route="'+k+'">'+moduleMark(k)+names()[k]+'</button>';
function chrome() {
  const group = (title, keys) => '<h3>'+title+'</h3>'+keys.map(button).join('');
  $('v-side').innerHTML = '<strong><img src="'+import.meta.env.BASE_URL+'aer-logo.svg" alt="">AER <small>5.0</small></strong>'+button('home')+button('projects')+
    group(tr('วิเคราะห์ข้อมูล','Analysis'),['sea','sed','bio'])+
    group(tr('รายงาน','Reporting'),['draft','rpt','ai'])+
    group(tr('เครื่องมือ','Tools'),['aq','settings'])+
    '<a href="./?v=4" target="_blank" rel="noopener">'+tr('เปิดเวอร์ชันเดิม','Open classic')+' ↗</a>';
  $('v-mode').textContent = advanced ? tr('ขั้นสูง','Advanced') : tr('พื้นฐาน','Basic');
  $('v-mode').setAttribute('aria-pressed',advanced);
  $('v-mode').title = tr('สลับโหมดพื้นฐาน / ขั้นสูง','Toggle Basic / Advanced');
  active(current);
}
function active(k) {
  current = k;
  if (['sea','sed'].includes(k)) last=k;
  $('v-title').innerHTML = moduleMark(k)+names()[k];
  $('v-side').querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b.dataset.route===k));
  document.body.classList.remove('v-menu');
}
function panel(title, content) {
  const dlg = document.createElement('dialog');
  dlg.className='v-drawer';
  dlg.innerHTML='<header><b></b><button aria-label="'+tr('ปิด','Close')+'">×</button></header>';
  dlg.querySelector('b').textContent=title;
  dlg.querySelector('button').onclick=()=>dlg.close();
  const marker=document.createComment('panel');
  content.before(marker);
  dlg.append(content);
  dlg.onclose=()=>{ marker.replaceWith(content); dlg.remove(); };
  dlg.onclick=e=>{ if(e.target===dlg && e.clientX<dlg.getBoundingClientRect().left) dlg.close(); };
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
function mode() {
  advanced=!advanced;
  document.body.classList.toggle('v-advanced',advanced);
  if(!advanced) document.querySelectorAll('.view-nav-btn[data-view-btn="dashboard"]').forEach(b=>b.click());
  chrome();
}
function route(k, type) {
  if(k==='projects')return openLibrary(current==='bio'?$('bs-group')?.value:current);
  if(k==='home') {
    document.querySelector('.apage.show [data-back]')?.click();
    active('home');
    return;
  }
  if(k==='aq') return window.open($('tc-aqueon').href+'?v=5','_blank','noopener');
  if(['sea','sed','bio','rpt'].includes(k)) {
    document.querySelector('.tc[data-tab="'+k+'"]').click();
    $('page-'+k).querySelector('[data-view-btn="dashboard"]')?.click();
    active(k);
    return;
  }
  if(!type && !['sea','sed'].includes(current)) {
    document.body.classList.remove('v-menu');
    const choice=document.createElement('div');
    choice.className='v-choice';
    choice.innerHTML='<p>'+tr('เลือกชุดข้อมูล','Select a dataset')+'</p>'+button('sea')+button('sed');
    const dlg=panel(names()[k],choice);
    choice.onclick=e=>{
      const selected=e.target.closest('button')?.dataset.route;
      if(selected){e.stopPropagation();dlg.close();route(k,selected);}
    };
    return;
  }
  const t=type||last;
  route(t);
  const page=$('page-'+t);
  page.querySelector('[data-view-btn="dashboard"]').click();
  page.querySelector('.module-shell').scrollTop=0;
  if(k==='settings') {
    if(!advanced) mode();
    $(t+'-options').open=true;
    return;
  }
  const details=$(t+'-brief').querySelector('details');
  if(!details) {
    $(t+'-hint').textContent=tr('กรุณานำเข้าและวิเคราะห์ข้อมูลก่อนสร้างรายงาน หรือตรวจสอบตัวกรอง','Import and analyze data first, or check your filters.');
    return;
  }
  details.open=true;
  const dlg=panel(names()[k]+' · '+names()[t],details);
  dlg.classList.add('aer-panel');
  dlg.addEventListener('close',()=>{details.open=false;});
}
function home() {
  const cards=['sea','sed','bio','rpt','aq'];
  const desc=LANG==='en'?['Water quality and trends','Sediment quality and trends','Marine organism data','Check text and numbering','Field surveys and logs']:['คุณภาพน้ำทะเลและแนวโน้ม','คุณภาพตะกอนและแนวโน้ม','ข้อมูลสิ่งมีชีวิตในทะเล','ตรวจคำและลำดับตาราง','สำรวจและบันทึกภาคสนาม'];
  $('v-home').innerHTML='<section class="v-hero"><small>ENVIRONMENTAL ANALYSIS</small><h1>'+tr('วิเคราะห์ข้อมูลสิ่งแวดล้อม','Environmental analysis')+'</h1><p>'+tr('เริ่มจากชุดข้อมูลใหม่ หรือเปิดโครงการที่บันทึกไว้','Start with a dataset or continue a saved project')+'</p>'+button('projects')+'</section><h2>'+tr('เลือกประเภทข้อมูล','Select a dataset')+'</h2><div class="v-cards"></div><h2>'+tr('เครื่องมือเพิ่มเติม','More tools')+'</h2><div class="v-cards v-more"></div>';
  const history=document.createElement('section');
  history.id='v-history';
  $('v-home').querySelector('.v-cards').after(history);
  recent(history);
  cards.forEach((k,i)=>{
    const b=document.createElement('button');
    b.dataset.route=k;
    const nBio=Object.values(window.BIO||{}).filter(b=>b.raw?.length).length;
    const status=i<2?progressLabel(getState(k),LANG==='en'):k==='bio'&&nBio?nBio+tr(' กลุ่มที่โหลด',' groups loaded'):'';
    b.innerHTML=(i<3?'<div class="v-scene" aria-hidden="true"></div>':'')+'<span>'+moduleMark(k)+'</span><div><b>'+names()[k]+'</b><p>'+desc[i]+'</p>'+(status?'<small>'+status+'</small>':'')+'</div>'+icon('arrow');
    $('v-home').querySelector(i<3?'.v-cards':'.v-more').append(b);
  });
}
function moduleUI(t) {
  const page=$('page-'+t), bar=page.querySelector('.command-bar');
  if(!bar || bar.dataset.ready) return;
  bar.dataset.ready='1';
  const id=k=>$(t+'-'+k);
  const trigger=(label,items)=>{
    const box=document.createElement('details');
    box.className='v-dropdown';
    box.innerHTML='<summary>'+label+' ⌄</summary><div></div>';
    box.lastChild.append(...items);
    box.lastChild.addEventListener('click',()=>box.open=false);
    return box;
  };
  const action=(label,fn)=>{
    const b=document.createElement('button'); b.textContent=label; b.onclick=fn; return b;
  };
  const upload=trigger('＋ '+tr('นำเข้า','Import'),[id('btn-upload'),bar.querySelector('[data-demo]'),bar.querySelector('[data-template]')]);
  const exp=trigger('↓ '+tr('ส่งออก','Export'),[action(tr('รายงาน Word / Excel','Word / Excel report'),()=>route('draft',t)),id('btn-export')]);
  exp.classList.add('v-export');
  upload.querySelector('[data-template]').removeAttribute('role');
  const settings=bar.querySelector('.cmd-menu');
  const legacy=action(tr('โครงการเวอร์ชันเดิม','Classic projects'),()=>{
    const projects=id('projects');
    projects.querySelector('details').open=true;
    panel(names().projects,projects);
  });
  legacy.className='cmd-menu-item';
  id('cmdmenu').append(legacy);
  const options=document.createElement('details');
  options.id=t+'-options';options.className='v-options';
  options.innerHTML='<summary>'+tr('ตั้งค่าการวิเคราะห์และเทมเพลต','Analysis settings & templates')+'</summary><div></div>';
  options.lastChild.append(settings,...[id('bdl-method'),id('expected-reps')].map(n=>n.parentElement));
  bar.after(options);
  bar.querySelector('.cmd-actions').replaceChildren(upload,id('btn-run'),exp);
  const flow=document.createElement('div');
  flow.className='v-flow';
  flow.innerHTML=(LANG==='en'?['Import','Validation','Analysis','Report']:['นำเข้า','ตรวจข้อมูล','วิเคราะห์','รายงาน']).map((v,i)=>'<button><i>'+(i+1)+'</i>'+v+'</button>').join('');
  bar.before(flow);
  const hint=document.createElement('p');hint.id=t+'-hint';hint.className='v-hint';hint.role='status';bar.after(hint);
  id('table-card').addEventListener('click', e=>{
    if(e.target.closest('.empty-state') && !getState(t).raw.length)id('btn-upload').click();
  });
  const dq=id('dq-wrap'), check=document.createElement('details');
  check.className='v-quality sx-quality';check.innerHTML='<summary class="sx-section-heading"><b>'+tr('ดูผลตรวจคุณภาพข้อมูล','Review data quality')+'</b><span class="sx-toggle sx-show">'+tr('แสดง ＋','Show ＋')+'</span><span class="sx-toggle sx-close">'+tr('พับ −','Collapse −')+'</span></summary>';
  dq.before(check);check.append(dq);
  const steps=flow.querySelectorAll('button');
  steps[0].onclick=()=>upload.open=!upload.open;
  steps[1].onclick=()=>id('cmd-map').querySelector('a').click();
  steps[2].onclick=()=>id('btn-run').click();
  steps[3].onclick=()=>route('draft',t);
  const kpi=document.createElement('div');kpi.className='v-kpis';
  check.append(id('ovf'),kpi,id('brief'),dq);
  const more=document.createElement('details');
  more.className='v-quality sx-statistics';
  more.innerHTML='<summary class="sx-section-heading"><b>'+tr('สถิติรายพารามิเตอร์และค่าผิดปกติ','Parameter statistics & outliers')+'</b><span class="sx-toggle sx-show">'+tr('แสดง ＋','Show ＋')+'</span><span class="sx-toggle sx-close">'+tr('พับ −','Collapse −')+'</span></summary>';
  id('kpi-strip').before(more);
  const threshold=id('outlier');
  threshold.previousElementSibling.htmlFor=threshold.id;
  threshold.previousElementSibling.textContent=tr('เกณฑ์ Z-score (0 = ปิด)','Z-score threshold (0 = off)');
  const outliers=document.createElement('div');
  outliers.id=t+'-outlier-details';
  outliers.className='sx-outliers';
  more.append(threshold.parentElement,id('kpi-strip'),outliers);
  const summaries=document.createElement('details');
  summaries.className='v-quality sx-reports';
  summaries.innerHTML='<summary class="sx-section-heading"><b>'+tr('สรุปรายงาน','Report summaries')+'</b><span class="sx-toggle sx-show">'+tr('แสดง ＋','Show ＋')+'</span><span class="sx-toggle sx-close">'+tr('พับ −','Collapse −')+'</span></summary>';
  id('projsum').before(summaries);
  summaries.append(id('projsum'),id('fieldsum'),id('locsum'));
  const update=()=>{
    const s=getState(t), has=!!s.raw.length;
    bar.classList.toggle('v-first',!has);
    const stage=!has?0:!s.colMap?1:!s.analyzed?2:3;
    steps.forEach((b,i)=>{b.disabled=i>stage;b.classList.toggle('done',i<stage);b.classList.toggle('now',i===stage);});
    check.hidden=!s.analyzed && !dq.textContent.trim();
    steps.forEach((b,i)=>b.querySelector('i').textContent=i<stage?'✓':String(i+1));
    exp.querySelector('summary').setAttribute('aria-disabled',!s.analyzed);
    if(s.analyzed)hint.textContent='';
    const rows=filteredRows(t);
    more.hidden=!rows.length;
    summaries.hidden=!s.analyzed || !s.rows.length;
    kpi.replaceChildren();
    if(!rows.length)return;
    const count=k=>new Set(rows.map(r=>r[k]).filter(v=>v && v!=='—')).size;
    const labels=LANG==='en'?['Readings','Stations','Parameters','Outside limits']:['ค่าวัด','สถานี','พารามิเตอร์','นอกเกณฑ์'];
    kpi.innerHTML=[rows.length,count('st'),count('pk'),rows.filter(r=>r.sc_status==='exceed').length].map((n,i)=>'<div>'+icon(['readings','aq','levels','alert'][i])+labels[i]+'<b>'+n.toLocaleString()+'</b></div>').join('');
  };
  exp.querySelector('summary').onclick=e=>{if(!getState(t).analyzed)e.preventDefault();};
  const settingsObserver=new MutationObserver(()=>{if(page.contains(bar))scheduleSave(t);});
  for(const section of ['standards','comparison','refmap','report']){
    const target=id('view-'+section);
    settingsObserver.observe(target,{childList:true,subtree:true});
    target.addEventListener('change',()=>scheduleSave(t));
  }
  const observer=new MutationObserver(()=>{
    update();
    if(page.contains(bar))scheduleSave(t);
  });
  for(const node of [id('brief'),dq,id('file-name')])observer.observe(node,{childList:true,subtree:true});
  update();
}
export function initV5() {
  document.title='AER 5.0 · Environmental Analysis';
  document.body.classList.add('v5');
  document.body.insertAdjacentHTML('afterbegin','<aside id="v-side"></aside><button id="v-mask" aria-label="Close"></button><header id="v-top"><button id="v-toggle" aria-label="Menu">'+icon('menu')+'</button><b id="v-title"></b><button id="v-mode"></button></header>');
  $('v-top').append($('theme-toggle-home'),document.querySelector('.lang-toggle'));
  $('page-home').insertAdjacentHTML('beforeend','<main id="v-home"></main>');
  $('v-toggle').onclick=()=>document.body.classList.toggle('v-menu');
  $('v-mask').onclick=()=>document.body.classList.remove('v-menu');
  $('v-mode').onclick=mode;
  const close=target=>document.querySelectorAll('.v-dropdown[open]').forEach(d=>{if(!d.contains(target))d.open=false;});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){close(null);document.body.classList.remove('v-menu');}});
  document.addEventListener('click',e=>{
    if(!e.target.closest('.v-flow'))close(e.target);
    const key=e.target.closest('[data-route]')?.dataset.route;
    if(key)route(key);
    if(e.target.closest('[data-back]')){active('home');home();}
    if(e.target.closest('.lang-btn')){
      chrome();home();['sea','sed'].forEach(moduleUI);
    }
    const t=e.target.closest('.tc[data-tab]')?.dataset.tab;
    if(t && ['sea','sed'].includes(t))moduleUI(t);
  });
  setNavigator(mod=>{
    if(['sea','sed'].includes(mod))return route(mod);
    route('bio');
    const select=$('bs-group');
    select.value=mod;
    select.dispatchEvent(new Event('change'));
  });
  window.addEventListener('aer-saved',()=>{if($('v-history'))recent($('v-history'));});
  chrome();home();
}
