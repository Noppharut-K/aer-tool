import { dashboard, verification } from './bioDashboard.js';
import { registerWork, scheduleSave } from './recovery.js';
import { LANG } from '../utils/lang.js';

const tr = (th,en) => LANG==='en' ? en : th;
const groups = {benthos:'สัตว์หน้าดิน',phyto:'แพลงก์ตอนพืช',zoo:'แพลงก์ตอนสัตว์',larvae:'ลูกปลาวัยอ่อน',larvae2:'ตัวอ่อนสัตว์น้ำ'};
const node = (tag,cls) => Object.assign(document.createElement(tag),{className:cls});
const byId = id=>document.getElementById(id);

export function bioNavigation(root, config) {
  const original=byId('bio-tabs-bar');
  original.hidden=true;
  const head=node('div','bs-head');
  const picker=node('select','bs-picker');
  picker.id='bs-group';
  const label=node('label','');
  label.htmlFor=picker.id;
  const method=node('button','bio-btn-outline');
  head.append(label,picker,method);
  original.before(head);
  let selected='benthos';
  function choose(k) {
    byId('bio-btn-'+k).click();
    root.querySelector('.bio-content').scrollTop=0;
    refresh();
  }
  picker.onchange=()=>{ selected=picker.value; choose(selected); };
  method.onclick=()=>choose(byId('bio-btn-method').classList.contains('active')?selected:'method');
  function refresh(){
    label.textContent=tr('กลุ่มสิ่งมีชีวิต','Organism group');
    picker.replaceChildren(...Object.entries(config).map(([k,c])=>new Option(tr(groups[k]+' · ','')+c.title,k)));
    picker.value=selected;
    const help=byId('bio-btn-method').classList.contains('active');
    method.textContent=help?tr('กลับไปวิเคราะห์','Back to analysis'):tr('วิธีคำนวณ','Methods');
    method.setAttribute('aria-pressed',help);
    root.querySelectorAll('.bio-pane').forEach(p=>p.refreshBio?.());
  }
  document.querySelectorAll('.lang-btn').forEach(b=>b.addEventListener('click',refresh));
  refresh();
}

function resultPicker(container) {
  const titles=[...container.querySelectorAll('.bio-result-title')];
  container.querySelector('.bs-jump')?.remove();
  if(titles.length<2)return;
  const pick=node('select','bs-jump');
  function translate(){
    pick.setAttribute('aria-label',tr('เลือกตารางผล','Select result table'));
    pick.options[0].textContent=tr('ทุกตาราง','All tables')+' ('+titles.length+')';
  }
  pick.add(new Option('',''));
  titles.forEach((title,i)=>pick.add(new Option(title.textContent,String(i))));
  pick.onchange=()=>titles.forEach((title,i)=>{
    title.hidden=title.nextElementSibling.hidden=pick.value!=='' && Number(pick.value)!==i;
  });
  pick.translateLabel=translate;
  translate();
  pick.value='0';
  pick.onchange();
  container.prepend(pick);
}

export function simplifyBio(pane,mod,model,filtered,reset,api) {
  const get=k=>byId('bio-'+k+'-'+mod);
  const mapping=get('mapping'), info=get('fi'), err=get('err');
  const uploads=[...pane.querySelectorAll('.bio-upload')];
  const row=uploads[0].parentElement;
  const [demo,template]=row.querySelectorAll('button');
  const source=node('details','bs-source');
  const prompt=node('summary','');
  const hint=node('p','');
  row.previousElementSibling.replaceWith(source);
  source.append(prompt,hint,row);
  source.open=true;
  row.className='bs-upload-row';
  const first=uploads[0];
  first.tabIndex=0;
  first.setAttribute('role','button');
  first.querySelector('input').onclick=e=>e.stopPropagation();
  first.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();first.click();}};
  const [meta,metaFields,tax,taxFields,filter,filterFields,rep,repFields,actions]=mapping.children;
  const fold=(cls,...parts)=>{
    const box=node('details',cls);
    box.append(node('summary',''),...parts);
    return box;
  };
  const columns=fold('bs-fold',meta,metaFields,tax,taxFields);
  const filters=fold('bs-fold',filter,filterFields,rep,repFields);
  const stats=node('div','bs-stats');
  stats.role='status';
  const setup=fold('bs-setup',columns,filters);
  setup.open=true;
  mapping.prepend(stats,setup);
  actions.className='bs-actions';
  const run=actions.querySelector('.bio-btn');
  const separate=actions.querySelector(':scope > .bio-btn-outline');
  const exportBtn=actions.querySelector('.bio-export-wrap button');
  const tabs=get('sub-calc').parentElement;
  tabs.className='bs-tabs';
  const results=get('results'), reps=get('byrep'), summary=get('taxsummary');
  const overview=node('div','bd-wrap');
  const chartTab=node('button','bio-sub-btn');
  tabs.prepend(chartTab);
  tabs.after(overview);
  overview.hidden=true;
  chartTab.onclick=()=>{
    tabs.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b===chartTab));
    for(const box of [results,reps,summary])box.style.display='none';
    overview.hidden=false;
  };
  tabs.addEventListener('click',e=>{if(e.target!==chartTab)overview.hidden=true;});
  let rendered;
  const fields=[...columns.querySelectorAll('select')];
  fields.forEach(s=>{s.previousElementSibling.htmlFor=s.id;});
  // Zone groups phytoplankton when available, but the calculator accepts unzoned files.
  if(get('zone'))get('zone').previousElementSibling.textContent='Zone';
  for(const key of ['st','rep','den'])get(key).add(new Option('—',''));
  const required=fields.filter(s=>s.previousElementSibling.textContent.includes('*'));
  const status=node('p','bs-notice');
  mapping.before(status);

  function refresh(){
    const loaded=!!model.raw;
    setup.querySelector('summary').textContent=tr('ปรับคอลัมน์และตัวกรอง','Edit columns and filters');
    repFields.querySelectorAll('.bio-radio-group label').forEach((label,i)=>{
      label.lastChild.textContent=' '+(LANG==='en'?['All','First n','Pick']:['ทั้งหมด','เลือกจำนวน','เจาะจง'])[i];
    });
    prompt.textContent=loaded ? tr('เปลี่ยนไฟล์ข้อมูล','Change dataset') : tr('นำเข้าข้อมูลชีววิทยา','Import biological data');
    hint.textContent=tr('เลือกตามรูปแบบไฟล์ Excel ของคุณ','Choose the layout used in your Excel file');
    const labels=[
      [tr('ตารางข้อมูล','Data table'),'Long · '+tr('หนึ่งรายการต่อแถว','One record per row')],
      [tr('รายงานจากแล็บ','Lab report'),'Wide · '+tr('สถานีแยกตามคอลัมน์','Stations in separate columns')]
    ];
    uploads.forEach((u,i)=>{
      u.querySelector('.bio-upload-lbl').textContent=labels[i][0];
      u.querySelector('.bio-upload-sub').textContent=labels[i][1];
    });
    demo.textContent=tr('ลองข้อมูลตัวอย่าง','Try demo');
    template.textContent=tr('ดาวน์โหลดเทมเพลต','Download template');
    meta.textContent=tr('ข้อมูลการเก็บตัวอย่าง','Sampling information');
    tax.textContent=tr('อนุกรมวิธาน','Taxonomy');
    filter.textContent=tr('ขอบเขตข้อมูล','Data selection');
    rep.textContent=tr('ตัวอย่างซ้ำ','Replicates');
    run.textContent=tr('คำนวณผล','Calculate');
    if(separate) separate.textContent=tr('คำนวณแยกซ้ำ','Calculate by replicate');
    exportBtn.textContent=tr('ส่งออก Excel ⌄','Export Excel ⌄');
    get('sub-calc').textContent=tr('ตารางผล','Results');
    chartTab.textContent=tr('ภาพรวม','Dashboard');
    get('sub-tax').textContent=tr('สรุปอนุกรมวิธาน','Taxonomy');
    if(get('sub-rep'))get('sub-rep').textContent=tr('แยกตามซ้ำ','Replicates');
    const main=!!results.querySelector('table'), byRep=!!reps.querySelector('table');
    chartTab.hidden=!main;
    if(!main){
      overview.hidden=true;
      overview.replaceChildren();
      rendered=null;
    }else if(rendered!==model.calc || overview.lang!==LANG){
      const selected=overview.querySelector('select')?.value;
      overview.replaceChildren(dashboard(model,api.unit),verification(api.workbook));
      overview.lang=LANG;
      if(rendered===model.calc && selected){
        const pick=overview.querySelector('select');
        pick.value=selected;
        pick.onchange();
      }
      rendered=model.calc;
    }
    stats.hidden=main&&!overview.hidden;
    tabs.hidden=!main&&!byRep;
    get('sub-calc').hidden=!main;
    get('sub-tax').hidden=!summary.querySelector('table');
    if(get('sub-rep'))get('sub-rep').hidden=!byRep;
    exportBtn.disabled=!main&&!byRep;
    const choices=[...get('export-menu').children];
    const available=separate?[main,byRep,!!summary.querySelector('table'),byRep]:[main,!!summary.querySelector('table'),main];
    const descriptions=[tr('ผลวิเคราะห์','Overview'),...(separate?[tr('แยกตามซ้ำ','Replicates')]:[]),tr('สรุปอนุกรมวิธาน','Taxonomy'),tr('ตารางแบบยาว','Long format')];
    choices.forEach((el,i)=>{el.hidden=!available[i];el.textContent=descriptions[i];});
    pane.querySelectorAll('.bs-jump').forEach(s=>s.translateLabel?.());
    if(!loaded)return;

    const rows=filtered();
    const chosen=new Set(), missing=[];
    for(const s of required){
      const bad=!s.value||chosen.has(s.value);
      chosen.add(s.value);
      s.setAttribute('aria-invalid',bad);
      if(bad)missing.push(s.previousElementSibling.textContent.replace('*','').trim());
    }
    const count=k=>get(k).value ? new Set(rows.map(r=>String(r[get(k).value]??'').trim()).filter(Boolean)).size : '—';
    stats.replaceChildren();
    const metrics=[[tr('แถวที่เลือก','Selected rows'),rows.length.toLocaleString()+' / '+model.raw.length.toLocaleString()],[tr('สถานี','Stations'),count('st')],[get('lvl2').previousElementSibling.textContent.replace('*',''),count('lvl2')]];
    for(const [name,value] of metrics){
      const cell=node('div',''), num=node('b','');
      num.textContent=value;
      cell.append(name,num);stats.append(cell);
    }
    columns.querySelector('summary').textContent=tr('จับคู่คอลัมน์','Column mapping')+' · '+(missing.length?tr('ตรวจสอบ ','Review ')+missing.join(', '):tr('ระบุช่องจำเป็นครบแล้ว','Required fields mapped'));
    filters.querySelector('summary').textContent=tr('ตัวกรองและตัวอย่างซ้ำ','Filters and replicates')+' · '+(rows.length===model.raw.length?tr('ทั้งหมด','All'):rows.length.toLocaleString()+tr(' แถว',' rows'));
    setup.classList.toggle('bs-ready',main||byRep);
    if(!main&&!byRep)setup.open=true;
    if(missing.length)columns.open=true;
    status.textContent=!rows.length?tr('ไม่พบข้อมูลที่เลือก กรุณาตรวจตัวกรอง','No rows selected. Review filters.'):missing.length?tr('เลือกคอลัมน์ที่ขาดหรือซ้ำกันก่อนคำนวณ','Check missing or duplicate column selections.'):'';
    run.disabled=!!missing.length||!rows.length;
    if(separate)separate.disabled=run.disabled;
  }
  pane.refreshBio=refresh;
  const onLoad=()=>{
    if(!model.raw)return;
    source.open=columns.open=filters.open=false;
    if(LANG!=='en' && (info.textContent.includes('Demo data loaded') || info.textContent.endsWith(' rows'))){
      info.textContent=info.textContent.includes('Demo data loaded') ? '✓ '+model.filename+' · '+model.raw.length.toLocaleString()+' แถว' : info.textContent.slice(0,-5)+' แถว';
    }
    get('sheet-sel')?.remove();
    refresh();
    scheduleSave(mod);
  };
  new MutationObserver(onLoad).observe(info,{childList:true});
  function changed(){
    reset();
    err.style.display='none';
    get('export-menu').style.display='none';
    refresh();
    scheduleSave(mod);
  }
  mapping.addEventListener('change',changed);
  filters.addEventListener('click',e=>{if(e.target.closest('.bio-flt-acts button'))changed();});
  for(const [btn,box,key] of [[run,results,'calc'],[separate,reps,'rep']]){
    if(!btn)continue;
    btn.addEventListener('click',()=>{err.style.display='none';},true);
    btn.addEventListener('click',()=>{
      if(box.querySelector('table')){
        resultPicker(box);
        get('sub-'+key).click();
        setup.open=columns.open=filters.open=false;
        pane.closest('.bio-content').scrollTop=0;
      }
      refresh();
      if(key==='calc' && !chartTab.hidden)chartTab.click();
      scheduleSave(mod);
    });
  }
  tabs.addEventListener('click',()=>{stats.hidden=!overview.hidden;});
  const work=node('div','bs-work');
  pane.prepend(work);
  const lists=()=>[...filters.querySelectorAll('.bio-flt-list')];
  const mode=()=>filters.querySelector('input[type=radio]:checked').value;
  function capture(){
    return {
      sourceName:model.filename,raw:model.src,
      fields:Object.fromEntries(fields.map(el=>[el.id.slice(4,-mod.length-1),el.value])),
      mode:mode(),n:filters.querySelector('[type=range]')?.value,
      selections:lists().map(box=>[box.id,[...box.querySelectorAll('input:checked')].map(c=>c.value)]),
      calc:!!results.querySelector('table'),rep:!!reps.querySelector('table'),
      group:overview.querySelector('select')?.value
    };
  }
  function restore(data){
    get('wide').style.display='none';
    api.load(data);
    filters.querySelector('input[type=radio][value="'+data.mode+'"]').checked=true;
    api.updateFilters();
    const range=filters.querySelector('[type=range]');
    if(range && data.n){range.value=data.n;range.dispatchEvent(new Event('input'));}
    for(const [id,values] of data.selections){
      const list=byId(id);
      if(!list)continue;
      const selected=new Set(values);
      list.querySelectorAll('input').forEach(c=>c.checked=selected.has(c.value));
      list.dispatchEvent(new Event('change'));
    }
    refresh();
    if(data.rep)separate?.click();
    if(data.calc)run.click();
    const pick=overview.querySelector('select');
    if(pick && data.group && data.group in model.calc){pick.value=data.group;pick.onchange();syncTable();}
  }
  function syncTable(){
    const table=results.querySelector('.bs-jump');
    const chart=overview.querySelector('select');
    if(!table || !chart)return;
    table.value=String(chart.selectedIndex);
    table.onchange();
  }
  overview.addEventListener('change',e=>{
    if(e.target.matches('select')){syncTable();scheduleSave(mod);}
  });
  results.addEventListener('change',e=>{
    if(!e.target.matches('.bs-jump') || !e.target.value)return;
    const chart=overview.querySelector('select');
    chart.selectedIndex=Number(e.target.value);
    chart.onchange();
    scheduleSave(mod);
  });
  registerWork(mod,work,()=>model.src,capture,restore);
  refresh();
}
