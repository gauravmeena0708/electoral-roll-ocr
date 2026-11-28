const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cardIdentity,sectionLines}=require('../src/pdf-metadata.cjs');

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
