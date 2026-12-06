const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cardIdentity,sectionLines}=require('../src/pdf-metadata.cjs');
const {withEpicFallback}=require('../src/metadata-core.cjs');

test('EPIC fallback preserves a positioned reading and uses the wider crop only when needed',async()=>{
  const card={left:10,top:20,width:200,height:100,column:1};
  const embedded={rollSerial:'7',epic:'TST0000007'};
  assert.deepEqual(await withEpicFallback(embedded,card,()=>assert.fail('Embedded EPIC should skip OCR')),
    {...embedded,epicEvidence:'Positioned PDF text'});

  const missing={rollSerial:'7',epic:''};
  const calls=[];
  const result=await withEpicFallback(missing,card,(bounds,mode)=>{
    calls.push([bounds.height,mode]);
    return mode==='7' ? '7' : '7    tst 0000007';
  });
  assert.deepEqual(calls,[[18,'7'],[27,'11']]);
  assert.deepEqual(result,{...embedded,epicEvidence:'English OCR of card header'});
  assert.deepEqual(await withEpicFallback(missing,card,()=> 'TST0000007 QZX0000008'),missing);
});

test('printed roll serial and EPIC are read from their own card header, not page-local positions or neighbouring cards',()=>{
  const items=[{text:'211',x:10,y:12},{text:'TST0000211',x:45,y:12},{text:'34',x:30,y:80},{text:'212',x:220,y:12},{text:'TST0000212',x:250,y:12}];
  assert.deepEqual(cardIdentity(items,{left:0,top:0,width:200,height:100}),{rollSerial:'211',epic:'TST0000211'});
  assert.deepEqual(cardIdentity(items,{left:600,top:0,width:600,height:300},3),{rollSerial:'212',epic:'TST0000212'});
  assert.deepEqual(cardIdentity([],{left:0,top:0,width:200,height:100}),{rollSerial:'',epic:''});
  assert.equal(cardIdentity([...items,{text:'999',x:30,y:12}],{left:0,top:0,width:200,height:100}).rollSerial,'');
});

test('mohalla section boundaries exclude card-body text and metadata labels',()=>{
  const items=[{text:'Example mohalla, Village',x:35,y:150},{text:'A voter, surname',x:35,y:190},{text:'District: Example, State',x:35,y:125}];
  const lines=sectionLines(items,600,840,[{left:30,top:160,width:175,height:75}],1);
  assert.equal(lines.length,1);assert.equal(lines[0].text,'Example mohalla, Village');assert.equal(lines[0].y,150);
});
