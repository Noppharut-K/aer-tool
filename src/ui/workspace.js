import { verification } from './bioDashboard.js';
import {registerWork,scheduleSave,flushPending} from './recovery.js';
import { getState, setRaw } from '../core/state.js';
import { snapshot, summary } from '../core/workspace.js';
import { aiDraft, wordBytes, workbook } from '../core/brief.js';
import { TYPE_CFG } from '../core/standards.js';
import { LANG } from '../utils/lang.js';
import { filteredRows, filteredBdl, filterText, savedPicks, restorePicks } from './overviewFilter.js';

async function projects(store, op, ...args) {
  const db = await new Promise((resolve,reject) => {
    const req = indexedDB.open('aer-projects',1);
    req.onupgradeneeded = () => {
      for (const type of ['sea','sed']) req.result.createObjectStore(type);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction(store,op === 'add' ? 'readwrite' : 'readonly');
      const request = tx.objectStore(store)[op](...args);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export function wireProjects(t, restore) {
  const root = document.getElementById(t+'-projects');
  const en = LANG === 'en';
  root.innerHTML = `<details><summary>${en?'Projects on this browser':'โครงการในเบราว์เซอร์นี้'}</summary>
    <div class="aer-tools"><input maxlength="90" placeholder="${en?'Project name':'ชื่อโครงการ'}">
    <button class="btn" data-save>${en?'Save a copy':'บันทึกสำเนา'}</button>
    <select aria-label="${en?'Saved projects':'โครงการที่บันทึก'}"></select>
    <button class="btn" data-open>${en?'Open':'เปิด'}</button>
    <small role="status"></small></div>
    <small>${en?'Includes raw data, settings and drafts. Clearing site data removes saved copies.':'เก็บข้อมูลดิบ การตั้งค่า และร่างรายงานในเครื่อง การล้างข้อมูลเว็บไซต์จะลบสำเนาเหล่านี้'}</small></details>`;
  function apply(data) {
    flushPending(t);
    setRaw(t,data.raw,data.sourceName);
    const { picks, ...inputState } = data;
    Object.assign(getState(t),inputState);
    restorePicks(t,picks);
    restore();
  }
  if(document.body.classList.contains('v5')){
    const head=document.querySelector('#page-'+t+' .page-head');
    registerWork(t,head,()=>getState(t).raw.length?getState(t).raw:null,
      ()=>({...snapshot(getState(t)),picks:savedPicks(t)}),apply);
  }
  const select = root.querySelector('select'), status = root.querySelector('small'), input = root.querySelector('input');
  const fail = e => { status.textContent = (en?'Project error · ':'จัดการโครงการไม่ได้ · ') + e.message; };
  async function list() {
    const keys = await projects(t,'getAllKeys');
    select.replaceChildren(...keys.reverse().map(k => new Option(k.slice(25)+' · '+new Date(k.slice(0,24)).toLocaleString(),k)));
    root.querySelector('[data-open]').disabled = !keys.length;
  }
  root.querySelector('details').ontoggle = e => { if (e.target.open) list().catch(fail); };
  root.querySelector('[data-save]').onclick = async () => {
    try {
      const state = getState(t);
      if (!state.raw.length) { status.textContent = en?'Load data first':'กรุณาโหลดข้อมูลก่อน'; return; }
      const key = new Date().toISOString()+' '+(input.value.trim() || state.sourceName);
      await projects(t,'add',{...snapshot(state), picks:savedPicks(t)},key);
      await list();
      status.textContent = en?'Copy saved':'บันทึกแล้ว';
    } catch(e) { fail(e); }
  };
  root.querySelector('[data-open]').onclick = async () => {
    try {
      if (!select.value) return;
      const key = select.value;
      const data = await projects(t,'get',key);
      if (!data) { await list(); return; }
      const state = getState(t);
      if (state.raw.length && !confirm(en?'Replace current data? Unsaved edits will be lost.':'เปิดแทนข้อมูลปัจจุบันหรือไม่ การแก้ไขที่ยังไม่บันทึกจะหายไป')) return;
      apply(data);
      input.value=key.slice(25);
      status.textContent = en?'Opened':'เปิดแล้ว';
    } catch(e) { fail(e); }
  };
}

export function renderBrief(t) {
  const el = document.getElementById(t+'-brief');
  const state = getState(t), en = LANG === 'en';
  const open = el.querySelector('details')?.open;
  el.replaceChildren();
  if (!state.analyzed) return;
  const rows = filteredRows(t), skipped = filteredBdl(t).length;
  if (!rows.length && !skipped) return;
  const report = summary(rows,skipped,en);
  const labels = en ? ['Within limits','Outside limits','Unassessed'] : ['อยู่ในเกณฑ์','นอกเกณฑ์','ไม่ได้ประเมิน'];
  const values = [report.pass,report.exceed,report.unknown];
  const title = 'AER · '+TYPE_CFG[t].name+(en?' · Results':' · สรุปผลการวิเคราะห์');
  const scope = [state.sourceName,filterText(t,en) || (en?'All data':'ข้อมูลทั้งหมด'),'BDL: '+state.bdlMethod].join(' · ');
  const key = JSON.stringify([LANG,scope,report.table,skipped]);
  const saved = state.briefDrafts[LANG];
  el.innerHTML = `<section class="aer-panel">
    <div class="aer-tools"><strong>${en?'Readings by status':'ค่าวัดแยกตามผลเทียบเกณฑ์'}</strong>
      ${values.map((v,i)=>`<span class="aer-stat s${i}">${labels[i]} <b>${v.toLocaleString()}</b></span>`).join('')}
      <small>${en?'Excluded BDL':'ต่ำกว่าขีดตรวจวัดที่ตัดออก'} · ${skipped}</small></div>
    <div class="aer-track" aria-hidden="true">${values.map((n,i)=>`<i class="s${i}" style="flex:${n}"></i>`).join('')}</div>
    <details ${open?'open':''}><summary>${en?'Draft report · AI · Word / Excel':'ร่างรายงาน · AI · Word / Excel'}</summary>
    <small data-scope></small>
    <textarea rows="5" aria-label="${en?'Report text':'เนื้อหารายงาน'}"></textarea>
    <div class="aer-tools"><button class="btn" data-ai>${en?'Suggest with local AI':'ให้ AI ในเครื่องช่วยร่าง'}</button>
    <button class="btn" data-reset>${en?'Restore summary':'คืนข้อความสรุป'}</button>
    <button class="btn btn-primary" data-word>Word (.docx)</button><button class="btn" data-excel>Excel (.xlsx)</button></div>
    <small>${en?'AI sends counts and up to 8 parameter summaries to local Ollama (llama3.1:8b). Verify before use. Save a project copy before changing filters.':'AI ส่งจำนวนค่าวัดและสรุปไม่เกิน 8 กลุ่มพารามิเตอร์ให้ Ollama ในเครื่อง (llama3.1:8b) กรุณาตรวจทานก่อนใช้ และบันทึกสำเนาก่อนเปลี่ยนตัวกรอง'}</small>
    <div role="status"></div><div data-suggestion hidden><p></p><button class="btn" data-use>${en?'Use suggestion':'ใช้ข้อความนี้'}</button></div>
    </details></section>`;
  const find = q => el.querySelector(q);
  find('[data-scope]').textContent = scope;
  const area = find('textarea'), ai = find('[data-ai]'), status = find('[role=status]'), suggestion = find('[data-suggestion]');
  area.value = saved?.key === key ? saved.text : report.draft;
  area.oninput = () => { state.briefDrafts[en?'en':'th'] = {key,text:area.value}; scheduleSave(t); };
  find('[data-reset]').onclick = () => { area.value = report.draft; area.oninput(); };
  find('[data-use]').onclick = () => { area.value = suggestion.querySelector('p').textContent; area.oninput(); suggestion.hidden = true; };
  ai.onclick = async () => {
    ai.disabled = true;
    status.textContent = en?'Writing…':'กำลังร่าง…';
    suggestion.hidden = true;
    try {
      suggestion.querySelector('p').textContent = await aiDraft(report,en,AbortSignal.timeout(120000));
      suggestion.hidden = false;
      status.textContent = en?'AI suggestion':'ข้อเสนอจาก AI';
    } catch {
      status.textContent = en?'Check local Ollama and llama3.1:8b. The original summary is available.':'ตรวจสอบ Ollama และโมเดล llama3.1:8b ในเครื่อง ยังใช้ข้อความสรุปเดิมได้';
    } finally { ai.disabled = false; }
  };
  function download(word) {
    try {
      const doc = {...report,title,scope,text:area.value};
      const name = 'AER_'+TYPE_CFG[t].name+'_'+LANG;
      if (!word) return window.XLSX.writeFile(workbook(window.XLSX,doc),name+'.xlsx');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([wordBytes(window.XLSX,doc)], {type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
      link.download = name+'.docx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),30000);
    } catch(e) { status.textContent = (en?'Export failed · ':'ส่งออกไม่ได้ · ')+e.message; }
  }
  if(document.body.classList.contains('v5')){
    find('details').append(verification(()=>workbook(window.XLSX,{...report,title,scope,text:area.value}),true));
  }
  find('[data-word]').onclick = () => download(true);
  find('[data-excel]').onclick = () => download(false);
}
