const { test } = require('node:test');
const assert = require('node:assert/strict');
const { toEnglish, alternatives } = require('../src/names.cjs');
const { enrichResult } = require('../src/households.cjs');
const { exportResult } = require('../src/exports.cjs');
const XLSX = require('xlsx');
const result = records => ({ title:'Synthetic household', sourceSha256:'test', notice:'Draft', options:{}, records,
  pages:[{ page:3, text:'Synthetic test data', method:'ocr', records:records.length, warning:'' }] });
const row = (name, relative, relation, age, house='42', page=3) => ({ name, relative, relation, age, house, page, column:1, gender:'', raw:'test', review:'Unverified', method:'ocr' });

test('English spellings include readable compounds and bounded spelling alternatives', () => {
  assert.equal(toEnglish('महेशचन्द मीना'),'Mahesh Chand Meena');
  assert.equal(toEnglish('राम दयाल'),'Ram Dayal');
  assert.ok(alternatives('महेशचन्द').includes('MaheshChand'));
  assert.ok(alternatives('मीना').includes('Mina'));
  assert.ok(alternatives('पूजा').includes('Puja'));
  assert.ok(alternatives('कमला').includes('Kamala'));
  assert.ok(alternatives('विमला').includes('Wimla'));
  assert.ok(alternatives('लक्ष्मी').includes('Laxmi'));
  assert.equal(toEnglish('Alice Smith'),'Alice Smith');
  assert.deepEqual(alternatives(''),[]);
});

test('household context adds auditable aliases and reciprocal links without changing source names', () => {
  const source = result([row('रामजीलाल','गोपाल','पिता',70),row('महेश','रामजी लाल','पिता',40),row('कमला','महेश','पति',38)]);
  const before = JSON.stringify(source);
  const enriched = enrichResult(source);
  assert.equal(JSON.stringify(source),before);
  assert.equal(enriched.households.length,1);
  assert.equal(enriched.records[1].links.find(l => l.role==='Father').target,'R1');
  assert.ok(enriched.records[0].links.some(l => l.role==='Child' && l.target==='R2'));
  assert.ok(enriched.records[1].links.some(l => l.role==='Spouse' && l.target==='R3'));
  assert.ok(enriched.records[0].contextAliases.some(a => a.sourceRecordId==='R2' && a.status==='Provisional'));
  assert.ok(enriched.records[0].nameAliases.includes('Ramji Lal'));
  assert.equal(enriched.records[0].name,'रामजीलाल');
  assert.equal(enrichResult(enriched),enriched);
  assert.ok(enriched.records.every(r => r.links.every(l => l.confirmed === false)));
});

test('ambiguous names, conflicting ages, unknown houses and distant house repeats stay separate', () => {
  const ambiguous = enrichResult(result([row('राम','गोपाल','पिता',60),row('राम','मोहन','पिता',62),row('महेश','राम','पिता',30)]));
  assert.equal(ambiguous.records[2].links.length,2);
  assert.ok(ambiguous.records[2].links.every(l=>l.status==='Ambiguous'));
  assert.ok(ambiguous.records.every(r=>r.contextAliases.length===0));
  const conflict = enrichResult(result([row('राम','गोपाल','पिता',28),row('महेश','राम','पिता',30)]));
  assert.equal(conflict.records[1].links.length,0);
  assert.match(conflict.records[1].linkReview[0],/ages conflict/);
  const unknown = enrichResult(result([row('राम','गोपाल','पिता',60,'0'),row('महेश','राम','पिता',30,'0')]));
  assert.equal(unknown.households.length,0);
  const distant = enrichResult(result([row('राम','गोपाल','पिता',60,'42',3),row('महेश','राम','पिता',30,'42',8)]));
  assert.equal(distant.households.length,2);
  assert.equal(distant.records[1].links.length,0);
});

test('shared names across printed sections and parent cycles never create contextual aliases', () => {
  const scoped = enrichResult(result([{...row('राम','गोपाल','पिता',60),section:'A'},{...row('महेश','राम','पिता',30),section:'B'}]));
  assert.equal(scoped.households.length,2);
  const cycle = enrichResult(result([row('राम','मोहन','पिता',null),row('मोहन','राम','पिता',null)]));
  assert.ok(cycle.records.every(r=>r.links[0].status==='Conflict'));
  assert.ok(cycle.records.every(r=>r.contextAliases.length===0));
});

test('omitted suffixes propose unique household links but competing expanded names stay ambiguous', () => {
  const single = enrichResult(result([row('महेश चन्द','राम','पिता',52),row('ममता','महेश','पति',50)]));
  assert.equal(single.records[1].links[0].target,'R1');
  assert.match(single.records[1].links[0].reason,/weaker match/);
  assert.ok(single.records[0].nameAliases.includes('Mahesh'));
  const multiple = enrichResult(result([row('महेश चन्द','राम','पिता',52),row('महेश कुमार','गोपाल','पिता',49),row('ममता','महेश','पति',50)]));
  assert.equal(multiple.records[2].links.length,2);
  assert.ok(multiple.records[2].links.every(l => l.status==='Ambiguous'));
  assert.ok(multiple.records[0].contextAliases.length===0);
});

test('exact printed relatives can connect different mohallas without merging addresses or spreading aliases',()=>{
  const source=result([
    {...row('मोहन लाल','मोहन','पिता',50,'42',11),sourceId:'S1',ward:'9',section:'B',mohalla:'Second mohalla'},
    {...row('गीता देवी','मोहनलाल','पति',48,'42',3),sourceId:'S1',ward:'9',section:'A',mohalla:'First mohalla'}
  ]);
  const linked=enrichResult(source);
  assert.equal(linked.households.length,2);
  assert.notEqual(linked.records[0].householdId,linked.records[1].householdId);
  assert.equal(linked.records[1].links[0].target,'R1');assert.equal(linked.records[1].links[0].crossSection,true);
  assert.equal(linked.records[1].links[0].confirmed,false);
  assert.ok(linked.records[0].links.some(l=>l.target==='R2' && l.role==='Spouse' && l.crossSection));
  assert.equal(linked.records[0].contextAliases.length,0);
  const ambiguous=enrichResult({...source,records:[...source.records,{...source.records[0],page:12,section:'C'}]});
  assert.ok(ambiguous.records[1].links.every(l=>l.status==='Ambiguous'));
  const differentWard=enrichResult({...source,records:[source.records[0],{...source.records[1],ward:'10'}]});
  assert.equal(differentWard.records[1].links.length,0);
});

test('HTML, JSON, CSV and Excel expose English names, households and evidence', () => {
  const input = result([row('राम','गोपाल','पिता',60),row('महेश','राम','पिता',30)]);
  const html = exportResult(input,'html').data;
  assert.match(html,/Ram/); assert.match(html,/Mahesh/); assert.match(html,/Group by house/);
  assert.match(html,/"target":"R1"/); assert.match(html,/English spellings are generated/);
  assert.match(html,/id="page-size"/); assert.match(html,/id="include-relatives"/);
  assert.match(exportResult(input,'csv').data,/nameEnglish/);
  assert.equal(JSON.parse(exportResult(input,'json').data).households.length,1);
  const wb = XLSX.read(exportResult(input,'xlsx').data,{type:'buffer'});
  assert.ok(wb.SheetNames.includes('Suggested links')); assert.ok(wb.SheetNames.includes('Alias evidence'));
  const voters = XLSX.utils.sheet_to_json(wb.Sheets.Voters);
  assert.equal(voters[0].nameEnglish,'Ram');
  assert.ok(!wb.SheetNames.includes('private research'));
});
