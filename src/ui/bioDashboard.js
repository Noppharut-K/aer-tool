import { LANG } from '../utils/lang.js';
import { compareBooks } from '../core/verify.js';

const tr=(th,en)=>LANG==='en'?en:th;
const fmt=(v,places=2)=>Number.isFinite(v)?v.toLocaleString('en-US',{maximumFractionDigits:places,minimumFractionDigits:places}):'—';
function add(parent,tag,cls,text){
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text!=null)el.textContent=text;
  parent.append(el);
  return el;
}

function bars(root,title,items,color) {
  const card=add(root,'section','bd-card');
  add(card,'h3','',title);
  const chart=add(card,'div','bd-bars');
  const max=items.reduce((v,[,n])=>Math.max(v,n),0);
  if(!max) add(chart,'p','',tr('ไม่มีค่ามากกว่าศูนย์','No positive values'));
  for (const [key,n,suffix] of items) {
    const row=add(chart,'div','bd-line');
    add(row,'span','',key).title=key;
    const meter=add(row,'div','bd-meter');
    const bar=add(meter,'i',color);
    bar.style.width=(max?n/max*100:0)+'%';
    add(row,'b','',suffix||fmt(n,0));
  }
}

function drawChart(host, data, unit) {
  const {stations,density,total,count,h,dominant,indices}=data;
  const metrics=add(host,'div','bd-metrics');
  for(const [name,value] of [[tr('สถานี','Stations'),stations.length],[unit,count],
    [tr('ความหนาแน่นพื้นที่','Location density'),fmt(total,0)],["Shannon H′",fmt(h)]]) {
    const cell=add(metrics,'div');
    add(cell,'small','',name);
    add(cell,'strong','',value);
  }
  const pair=add(host,'div','bd-pair');
  bars(pair,tr('ความหนาแน่นรายสถานี','Density by station'),stations.map((st,i)=>[st,density[i]]),'bd-ocean');
  const sum=dominant.reduce((n,[,v])=>n+v,0);
  const top=dominant.filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,5);
  bars(pair,tr('ชนิดเด่น · 5 อันดับแรก','Dominant taxa · Top 5'),top.map(([name,v])=>[name,v,fmt(v/sum*100,1)+'%']),'bd-reef');
  add(host,'p','bd-note',tr('ความหนาแน่นใช้หน่วยตามไฟล์ต้นทาง สัดส่วนชนิดเด่นคิดจากผลรวมค่าเฉลี่ยรายสถานีก่อนปัดเศษทุกชนิด','Density uses input units. Shares use unrounded station means summed across all taxa.'));
  const heat=add(host,'section','bd-card');
  add(heat,'h3','',tr('ดัชนีรายสถานี','Station indices'));
  const scroll=add(heat,'div','bd-scroll');
  const grid=add(scroll,'table','bd-grid');
  const head=add(grid,'tr');
  add(head,'th','',tr('ดัชนี','Index'));
  stations.forEach(st=>add(head,'th','',st));
  for (const [k,name] of [['H','Shannon H′'],['R','Margalef d'],['E','Pielou J′']]){
    const row=add(grid,'tr');
    add(row,'th','',name);
    const values=indices.map(s=>s[k]).filter(Number.isFinite);
    const min=Math.min(...values), max=Math.max(...values);
    indices.forEach((s,i)=>{
      const td=add(row,'td','',fmt(s[k]));
      td.title=stations[i]+' · '+name+' '+td.textContent;
      if(Number.isFinite(s[k])){
        const ratio=max === min ? 0.45 : (s[k]-min)/(max-min);
        td.style.backgroundColor='rgba(15, 168, 149,'+(.06+.32*ratio)+')';
      }
    });
  }
  add(heat,'small','bd-note',tr('สีเข้มแสดงค่าสูงในแถวเดียวกัน · — ไม่มีค่าที่คำนวณได้','Darker cells are higher within each row · — undefined'));
}

export function dashboard(model, unit) {
  const host=document.createElement('section');
  host.className='bd-overview';
  const entries=Object.entries(model.calc);
  if(!entries.length)return host;
  const header=add(host,'div','bd-header');
  add(header,'h3','',tr('ภาพรวมรายพื้นที่','Location overview'));
  const select=add(header,'select','bs-jump');
  select.setAttribute('aria-label',tr('พื้นที่สำหรับกราฟ','Chart group'));
  for(const [k] of entries)select.add(new Option(k.split('||').join(' · '),k));
  const content=add(host,'div');
  select.onchange=()=>{
    content.replaceChildren();
    drawChart(content,model.calc[select.value].chart,unit);
  };
  select.onchange();
  return host;
}

export function verification(workbook,brief=false) {
  const panel=document.createElement('details');
  panel.className='bd-verify';
  add(panel,'summary','',tr('ตรวจผลกับ Excel','Compare with Excel'));
  add(panel,'p','bd-note',brief?
    tr('เลือกไฟล์ Excel รูปแบบเดียวกับรายงานสรุปที่นี่ ระบบเทียบชีต Summary และ Parameters ตามตัวกรองและภาษาปัจจุบัน รวมข้อความที่แก้ไขแล้ว','Choose a summary report exported here. Compares Summary and Parameters with the current filters, language and edited text.'):
    tr('เลือกไฟล์ผลวิเคราะห์ที่มีชื่อชีตและตำแหน่งเซลล์ตรงกับไฟล์ผลวิเคราะห์ AER ระบบเทียบค่าที่บันทึกไว้ทั้งไฟล์ รวมทุกพื้นที่และปี โดยไม่ประมวลผลสูตรในไฟล์อ้างอิง','Use the AER overview export layout. Compares stored cell values on all sheets for all years and locations. Formulas are not recalculated.'));
  const file=add(panel,'input');
  file.type='file';
  file.accept='.xlsx,.xls';
  const status=add(panel,'p');
  status.role='status';
  const out=add(panel,'div','bd-scroll');
  file.onchange=async()=>{
    const ref=file.files[0];
    if(!ref)return;
    file.disabled=true;
    status.textContent=tr('กำลังตรวจ…','Comparing…');
    out.replaceChildren();
    try {
      const book=window.XLSX.read(await ref.arrayBuffer(),{type:'array',sheetStubs:true});
      const {checked,mismatches,differences}=compareBooks(workbook(),book);
      status.textContent=tr('ตรวจแล้ว ','Compared ')+checked+tr(' เซลล์ · ต่างกัน ',' cells · Differences ')+mismatches;
      if(mismatches){
        const table=add(out,'table','bd-grid');
        const head=add(table,'tr');
        for(const text of [tr('ชีต','Sheet'),tr('เซลล์','Cell'),'AER','Excel'])add(head,'th','',text);
        for(const line of differences){
          const r=add(table,'tr');
          line.forEach(v=>add(r,'td','',v||'—'));
        }
        if(mismatches>50)status.textContent+=tr(' · แสดง 50 จุดแรก',' · First 50 shown');
      }
    }catch(err){status.textContent=tr('ตรวจไม่ได้ · ','Comparison failed · ')+err.message;}
    finally {file.disabled=false;file.value='';}
  };
  return panel;
}
