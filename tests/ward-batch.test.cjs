const { test } = require('node:test');
const assert = require('node:assert/strict');
const { convertMany, validateSources } = require('../src/batch.cjs');
const { createApp } = require('../src/server.cjs');
const { exportResult } = require('../src/exports.cjs');
const XLSX = require('xlsx');
const source = name => ({ name,data:Buffer.from('%PDF-1.7\nsynthetic') });
const processor = async () => ({ sourceSha256:'synthetic-hash',totalPdfPages:1,
  records:[{ name:'महेश',relative:'राम',relation:'पिता',house:'42',age:30,page:1,column:1,review:'Draft',raw:'Synthetic',method:'text' }],
  pages:[{ page:1,method:'text',records:1,text:'Synthetic',warning:'' }] });

test('combined outputs retain filenames, pages and unique IDs without cross-PDF household links', async () => {
  const progress = [];
  let fileIndex = 0;
  const combined = await convertMany([source('ward-1.pdf'),source('ward-2.pdf')],{ title:'Combined wards' },p=>progress.push(p),async (...args)=>{
    const result = await processor(...args);
    if (fileIndex++ === 0) { result.records[0].name='राम'; result.records[0].age=60; }
    return result;
  });
  assert.equal(combined.records.length,2); assert.equal(combined.sources.length,2); assert.equal(combined.totalPdfPages,2);
  assert.deepEqual(combined.records.map(r=>r.sourceFile),['ward-1.pdf','ward-2.pdf']);
  assert.deepEqual(combined.records.map(r=>r.page),[1,1]);
  assert.equal(new Set(combined.records.map(r=>r.recordId)).size,2);
  assert.equal(combined.households.length,2);
  assert.notEqual(combined.records[0].householdId,combined.records[1].householdId);
  assert.equal(combined.records[1].links.length,0,'A matching father in a different PDF must not become a family link');
  assert.deepEqual(progress.map(p=>p.fileIndex),[1,2]);
  for (const format of ['html','csv','json','txt']) {
    const data = exportResult(combined,format).data;
    assert.ok(data.includes('ward-1.pdf'));assert.ok(data.includes('ward-2.pdf'));
  }
  const wb = XLSX.read(exportResult(combined,'xlsx').data,{type:'buffer'});
  assert.equal(XLSX.utils.sheet_to_json(wb.Sheets['Source PDFs']).length,2);
  assert.equal(XLSX.utils.sheet_to_json(wb.Sheets.Voters).length,2);
});

test('bad uploads and per-file failures do not silently produce partial combined results', async () => {
  assert.throws(()=>validateSources([]));
  assert.throws(()=>validateSources(Array.from({length:21},()=>source('x.pdf'))));
  assert.throws(()=>validateSources([{name:'bad.pdf',data:Buffer.from('not a PDF')}]),/bad.pdf/);
  let calls = 0;
  await assert.rejects(convertMany([source('good.pdf'),source('broken.pdf')],{},()=>{},async (...args)=>{
    if (calls++ === 1) throw Error('Cannot read PDF');
    return processor(...args);
  }),/broken.pdf: Cannot read PDF/);
});

test('multipart upload produces one downloadable combined workbook', async t => {
  const app=createApp(processor);
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  t.after(()=>{app.closeAllConnections();app.close();});
  const base=`http://127.0.0.1:${app.address().port}`;
  const form=new FormData();
  for(const name of ['ward-a.pdf','ward-b.pdf'])form.append('pdfs',new Blob([source(name).data],{type:'application/pdf'}),name);
  const response=await fetch(`${base}/api/jobs`,{method:'POST',body:form});assert.equal(response.status,202);
  const {id}=await response.json();let job;
  for(let i=0;i<30;i++){job=await(await fetch(`${base}/api/jobs/${id}`)).json();if(job.status!=='processing')break;await new Promise(resolve=>setTimeout(resolve,10));}
  assert.equal(job.status,'complete');assert.equal(job.summary.files,2);assert.equal(job.summary.records,2);
  const workbook=await fetch(`${base}/api/jobs/${id}/xlsx`);assert.equal(workbook.status,200);
  const wb=XLSX.read(Buffer.from(await workbook.arrayBuffer()),{type:'buffer'});
  assert.equal(XLSX.utils.sheet_to_json(wb.Sheets.Voters).length,2);
});

test('a saved completed result can be restored without reprocessing PDFs',async t=>{
  const result=await convertMany([source('saved.pdf')],{},()=>{},processor);
  const id='11111111-2222-3333-4444-555555555555';
  const app=createApp(async()=>{throw Error('Should not reprocess');},[{id,result}]);
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>{app.closeAllConnections();app.close();});
  const base=`http://127.0.0.1:${app.address().port}/api/jobs/${id}`;
  const job=await(await fetch(base)).json();assert.equal(job.status,'complete');assert.equal(job.summary.records,1);
  const html=await(await fetch(`${base}/html`)).text();assert.match(html,/List results/);assert.match(html,/saved.pdf/);
});
