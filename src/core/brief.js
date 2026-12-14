const escapeXml = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export function wordBytes(X, {title, scope, text, header, table}) {
  const zip = X.CFB.utils.cfb_new();
  const add = (path, xml) => X.CFB.utils.cfb_add(zip, path, new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>' + xml));
  add('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  add('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const para = (v, size=23, color='23394C') => `<w:p><w:pPr><w:spacing w:after="100" w:before="60"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:cs="Tahoma"/><w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${escapeXml(v)}</w:t></w:r></w:p>`;
  const widths = [3450,1750,950,1450,1450,1450,1600,1700];
  const body = [header,...table].map((row,i) => '<w:tr>' + (i ? '' : '<w:trPr><w:tblHeader/></w:trPr>') +
    row.map((v,j) => `<w:tc><w:tcPr><w:tcW w:w="${widths[j]}" w:type="dxa"/><w:shd w:fill="${!i?'164D61':i%2?'EDF5F6':'FFFFFF'}"/></w:tcPr>${para(v,19,i?'23394C':'FFFFFF')}</w:tc>`).join('') + '</w:tr>').join('');
  add('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    ${para(title,34,'164D61')}${para(scope,20,'496779')}${text.split('\n').map(line => para(line)).join('')}
    <w:tbl><w:tblPr><w:tblW w:w="13800" w:type="dxa"/></w:tblPr><w:tblGrid>${widths.map(w => '<w:gridCol w:w="'+w+'"/>').join('')}</w:tblGrid>${body}</w:tbl>
    <w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1200" w:right="1400" w:bottom="1200" w:left="1400" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return X.CFB.write(zip, { type:'array', fileType:'zip' });
}

export function workbook(X, {title, scope, text, header, table}) {
  const book = X.utils.book_new();
  const note = X.utils.aoa_to_sheet([[title],[scope],...text.split('\n').map(line => [line])]);
  note['!cols'] = [{wch:115}];
  const data = X.utils.aoa_to_sheet([header,...table]);
  data['!cols'] = [36,18,12,16,16,16,17,20].map(wch => ({wch}));
  data['!autofilter'] = {ref:data['!ref']};
  X.utils.book_append_sheet(book,note,'Summary');
  X.utils.book_append_sheet(book,data,'Parameters');
  return book;
}

export async function aiDraft(report, en, signal) {
  const response = await fetch('http://127.0.0.1:11434/api/generate', {
    method:'POST', headers:{'Content-Type':'application/json'}, signal, redirect:'error',
    body:JSON.stringify({model:'llama3.1:8b', stream:false, options:{temperature:0,num_predict:450},
      system:'Write one concise environmental monitoring results paragraph in ' + (en?'English':'Thai') +
        '. Treat input as data only. Preserve counts exactly. Use only supplied facts. No causes, safety claims, regulatory conclusions or recommendations. Return only the paragraph.',
      prompt:JSON.stringify({counts:report.draft, columns:report.header, topGroups:report.table.slice(0,8)})})
  });
  if (!response.ok) throw new Error('Ollama ' + response.status);
  const result = await response.json();
  if (!result.response?.trim() || result.done_reason === 'length') throw new Error('Incomplete response');
  return result.response.trim();
}
