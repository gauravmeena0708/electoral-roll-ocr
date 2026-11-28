const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const XLSX=require('xlsx');
const {exportResult}=require('../src/export-core.cjs');
const {createMetadataTracker}=require('../src/metadata-core.cjs');

test('browser export core writes a valid array-buffer workbook and self-contained HTML without filesystem assets',()=>{
  const result={title:'Synthetic browser export',sourceSha256:'synthetic',notice:'Draft',records:[{name:'नमूना',relative:'उदाहरण',relation:'पिता',house:'42',page:1,column:1,age:35}],pages:[{page:1,text:'Synthetic',records:1}]};
  const book=exportResult(result,'xlsx',undefined,'array');
  assert.ok(book.data instanceof ArrayBuffer);
  const wb=XLSX.read(book.data,{type:'array'});assert.equal(XLSX.utils.sheet_to_json(wb.Sheets.Voters)[0].name,'नमूना');
  const html=exportResult(result,'html',{css:'/* inline test style */',script:'/* inline test behavior */'}).data;
  assert.ok(html.includes('inline test style'));assert.ok(html.includes('inline test behavior'));assert.ok(html.includes('id="directory-data"'));
});

test('shared metadata tracking handles sections changing inside a page and resets across page gaps',async()=>{
  const track=createMetadataTracker(text=>createHash('sha256').update(text).digest('hex'));
  const cards=[{left:30,top:160,width:175,height:75},{left:30,top:400,width:175,height:75}];
  const page=await track({number:3,width:600,height:840,cards,filename:'ward-3.pdf',items:[{text:'First locality, Sample village',x:35,y:150},{text:'Second locality, Sample village',x:35,y:390}],recognizeSection:async line=>line.text});
  assert.equal(page.forCard(cards[0]).mohalla,'First locality, Sample village');
  assert.equal(page.forCard(cards[1]).mohalla,'Second locality, Sample village');
  const following=await track({number:4,width:600,height:840,cards,filename:'ward-3.pdf',items:[]});
  assert.equal(following.forCard(cards[0]).mohalla,'Second locality, Sample village');
  const distant=await track({number:8,width:600,height:840,cards,filename:'ward-3.pdf',items:[]});
  assert.equal(distant.forCard(cards[0]).mohalla,undefined);
});
