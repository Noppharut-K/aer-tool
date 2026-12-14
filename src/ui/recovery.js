import { LANG } from '../utils/lang.js';

const tr=(th,en)=>LANG==='en'?en:th;
const sessions=new Map();
const waiting=new Map();
const labels={sea:'Seawater',sed:'Sediment',benthos:'Benthos',phyto:'Phytoplankton',zoo:'Zooplankton',larvae:'Fish Larvae',larvae2:'Larvae'};
let connection;
function database(){
  if (!connection) connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open('aer-workspace-v5',1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('data');
      request.result.createObjectStore('history',{keyPath:'id'});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return connection;
}
async function access(write,operation){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['data','history'],write?'readwrite':'readonly');
    tx.onabort=()=>reject(tx.error);
    const result=operation(tx.objectStore('data'),tx.objectStore('history'));
    tx.oncomplete=()=>resolve(result?.result);
  });
}

function display(mod,text,failed=false){
  const session=sessions.get(mod);
  if(session){
    session.status.textContent=text;
    session.status.toggleAttribute('data-failed',failed);
  }
}

async function save(mod,copyName){
  const session=sessions.get(mod);
  if(!session)return;
  clearTimeout(waiting.get(mod));
  waiting.delete(mod);
  try {
    const data=session.capture();
    if(!data?.raw?.length)return;
    const time=Date.now();
    const name=copyName||data.sourceName||labels[mod];
    const id=copyName?'copy:'+crypto.randomUUID():session.id;
    const row={id,name,time,mod,copy:!!copyName};
    await access(true,(values,index)=>{
      values.put(data,id);
      index.put(row);
    });
    if (!waiting.has(mod) && (copyName || sessions.get(mod)?.id === id))
      display(mod,tr('บันทึกแล้ว','Saved')+' · '+new Date(time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}));
    window.dispatchEvent(new Event('aer-saved'));
    return true;
  } catch(e){
    display(mod,tr('บันทึกไม่สำเร็จ','Save failed'),true);
    return false;
  }
}

export function scheduleSave(mod){
  const entry=sessions.get(mod);
  if(!entry || entry.restoring || !entry.source())return;
  // New imports create new recovery points. Editing a restored copy never overwrites it.
  const raw=entry.source();
  if(entry.raw!==raw){
    entry.raw=raw;
    entry.id='auto:'+crypto.randomUUID();
  }
  clearTimeout(waiting.get(mod));
  display(mod,tr('กำลังบันทึก…','Saving…'));
  waiting.set(mod,setTimeout(()=>save(mod),450));
}

// save() captures the current source synchronously, before it is replaced.
export function flushPending(mod) {
  if (waiting.has(mod)) return save(mod);
}

function flush(){
  for(const mod of [...waiting.keys()]) save(mod);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
window.addEventListener('pagehide',flush);

export function registerWork(mod,host,source,capture,apply){
  const status=document.createElement('button');
  status.type='button';
  status.className='work-status';
  status.textContent=tr('งานในเครื่อง','Local projects');
  status.onclick=()=>openLibrary(mod);
  host.append(status);
  const previous=sessions.get(mod);
  sessions.set(mod,{...previous,status,source,capture,apply});
}

async function history(){
  const list=await access(false,(_,index)=>index.getAll());
  return list.sort((a,b)=>b.time-a.time);
}
let openModule;
export function setNavigator(fn){openModule=fn;}

async function load(entry){
  openModule(entry.mod);
  const target=sessions.get(entry.mod);
  if(!target)throw new Error(tr('เปิดโมดูลไม่ได้','Module unavailable'));
  if(target.source() && !confirm(tr('แทนที่ข้อมูลบนหน้าจอด้วยงานที่เลือกหรือไม่','Replace the current workspace with this project?')))return false;
  if(waiting.has(entry.mod) && !await save(entry.mod))throw new Error(tr('บันทึกงานเดิมไม่สำเร็จ','Current project could not be saved'));
  const data=await access(false,values=>values.get(entry.id));
  if(!data)throw new Error(tr('ไม่พบงาน','Project missing'));
  target.restoring=true;
  try{
    target.apply(data);
    target.raw=target.source();
    target.id=entry.copy?'auto:'+crypto.randomUUID():entry.id;
    display(entry.mod,tr('เปิดแล้ว','Opened'));
  } finally {target.restoring=false;}
  return true;
}

function rowButton(entry,onclick){
  const button=document.createElement('button');
  button.className='work-item';
  const label=document.createElement('b'), detail=document.createElement('small');
  label.textContent=entry.name;
  label.title=entry.name;
  detail.textContent=labels[entry.mod]+' · '+(entry.copy?tr('สำเนา','Copy'):tr('อัตโนมัติ','Auto'))+' · '+new Date(entry.time).toLocaleString(LANG==='en'?'en-GB':'th-TH',{dateStyle:'short',timeStyle:'short'});
  button.append(label,detail);
  button.onclick=onclick;
  return button;
}

export async function recent(host){
  try{
    const list=(await history()).slice(0,3);
    if(!list.length){host.replaceChildren();return;}
    const title=document.createElement('h2');
    title.textContent=tr('เปิดงานล่าสุด','Recent projects');
    const cards=document.createElement('div');
    cards.className='work-cards';
    for(const row of list)cards.append(rowButton(row,async()=>{
      try{await load(row);}catch(e){alert(e.message);}
    }));
    host.replaceChildren(title,cards);
  }catch{host.textContent=tr('ไม่สามารถอ่านงานในเครื่อง','Local storage unavailable');}
}

export async function openLibrary(mod){
  document.body.classList.remove('v-menu');
  const dlg=document.createElement('dialog');
  dlg.className='v-drawer work-dialog';
  dlg.innerHTML='<header><b></b><button>×</button></header><p></p><form><input maxlength="90" required><button class="btn btn-primary"></button></form><small role="status"></small><section></section>';
  const q=s=>dlg.querySelector(s);
  q('b').textContent=tr('โครงการของฉัน','My projects');
  q('header button').ariaLabel=tr('ปิด','Close');
  q('header button').onclick=()=>dlg.close();
  q('p').textContent=tr('บันทึกอัตโนมัติในเบราว์เซอร์นี้หลังนำเข้าและแก้ไข การล้างข้อมูลเว็บไซต์จะลบงานที่เก็บไว้','Autosaved in this browser after imports and edits. Clearing site data removes saved work.');
  q('input').placeholder=tr('ตั้งชื่อสำเนา','Copy name');
  q('form button').textContent=tr('บันทึกสำเนา','Save copy');
  q('form').hidden=!sessions.get(mod)?.source();
  const error=e=>{q('small').textContent=e.message;};
  dlg.onclose=()=>dlg.remove();
  document.body.append(dlg);
  dlg.showModal();
  async function list(){
    const records=await history();
    const box=q('section');
    box.replaceChildren();
    if(!records.length)box.textContent=tr('ยังไม่มีงานที่บันทึก','No saved projects yet');
    for(const entry of records){
      const item=document.createElement('div');
      const remove=document.createElement('button');
      remove.textContent=tr('ลบ','Delete');
      remove.onclick=async()=>{
        if(!confirm(tr('ลบงานนี้จากเบราว์เซอร์หรือไม่ · ','Delete this saved project? · ')+entry.name))return;
        try{
          await access(true,(values,index)=>{values.delete(entry.id);index.delete(entry.id);});
          await list();
          window.dispatchEvent(new Event('aer-saved'));
        }catch(e){error(e);}
      };
      item.append(rowButton(entry,async()=>{
        try{if(await load(entry))dlg.close();}catch(e){error(e);}
      }),remove);
      box.append(item);
    }
  }
  q('form').onsubmit=async e=>{
    e.preventDefault();
    const name=q('input').value.trim();
    if(!name)return;
    if(await save(mod,name)){q('input').value='';await list();}
    else error(new Error(tr('บันทึกไม่สำเร็จ','Save failed')));
  };
  try{
    await Promise.all([...waiting.keys()].map(key=>save(key)));
    await list();
  }catch(e){error(e);}
}
