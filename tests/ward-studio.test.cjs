const { test } = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { parsePage, validateOptions } = require('../src/records.cjs');
const { exportResult } = require('../src/exports.cjs');
const { createApp } = require('../src/server.cjs');
const { detectCards } = require('../src/layout.cjs');

const text = 'Elector Name: Sample Person\nFather Name: Example Parent\nHouse No: 42\nAge: 35 Gender: Female\nElector Name: Second Person\nHusband Name: Another Person\nHouse No: 07\nAge: 55 Gender: Male';
const makeResult = () => ({ title: '<script>alert(1)</script>', notice: 'Draft extraction', options: {}, sourceSha256: 'test', records: parsePage(text, 4, 'text'), pages: [{ page: 4, method: 'text', text, records: 2, warning: '' }] });

function samplePdf() {
  const stream = 'BT /F1 14 Tf 40 740 Td 20 TL (Elector Name: Sample Person) Tj T* (Father Name: Example Parent) Tj T* (House No: 42) Tj T* (Age: 35 Gender: Female) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

test('real PDF extraction produces records and rejects out-of-range pages', async () => {
  const { convert } = require('../src/convert.cjs');
  const result = await convert(samplePdf(), { mode: 'text', language: 'eng' });
  assert.equal(result.totalPdfPages, 1); assert.equal(result.records.length, 1);
  assert.equal(result.records[0].name, 'Sample Person'); assert.equal(result.records[0].house, '42');
  assert.match(result.sourceSha256, /^[a-f0-9]{64}$/);
  await assert.rejects(convert(samplePdf(), { mode: 'text', first: 2 }), /contains 1 pages/);
});

test('English and Hindi cards keep source fields without village corrections', () => {
  const records = parsePage(text, 4, 'text');
  assert.equal(records.length, 2);
  assert.equal(records[0].name, 'Sample Person');
  assert.equal(records[0].relative, 'Example Parent');
  assert.equal(records[0].gender, 'Female');
  assert.equal(records[1].house, '07');
  const [hindi] = parsePage('निर्वाचक का नाम : नमूना\nपिता का नाम : उदाहरण\nगृह संख्या : ०७\nउम्र : ३५ लिंग : महिला', 1, 'ocr');
  assert.equal(hindi.name, 'नमूना'); assert.equal(hindi.house, '07'); assert.equal(hindi.age, 35); assert.equal(hindi.gender, 'महिला');
  assert.match(hindi.review, /Unverified/);
  assert.deepEqual(parsePage('Unrecognised table layout', 1, 'text'), []);
});

test('Hindi OCR recovers damaged relationship labels without changing names or borrowing another field', () => {
  const makeCard = line => `नाम: मतदाता व्यक्ति\n${line}\nमकान संख्या: 17\nआयु: 48`;
  for (const [label, relation] of [
    ['दिता का नाम:', 'पिता'],
    ['विता का नाम:', 'पिता'],
    ['पि ता क ा ना मः', 'पिता'],
    ['प ति का नाम -', 'पति'],
    ['मा ता का ना म：', 'माता']
  ]) {
    const text = makeCard(`${label} ओंकारलाल सैनी`);
    const [row] = parsePage(text, 1, 'ocr');
    assert.equal(row.relation, relation);
    assert.equal(row.relative, 'ओंकारलाल सैनी');
    assert.ok(row.raw.includes(label));
    assert.match(row.review, /Relationship label recovered from OCR/);
    assert.equal(parsePage(text, 1, 'text')[0].relative, '');
  }

  for (const line of ['दिता का नाम:', 'दिता का नाम: आयु: 34', 'टिप्पणी: दिता का नाम: दूसरा व्यक्ति']) {
    const [row] = parsePage(makeCard(line), 1, 'ocr');
    assert.equal(row.relative, '');
    assert.equal(row.relation, '');
  }
  const [preferred] = parsePage(makeCard('दिता का नाम: संदिग्ध नाम\nमाता का नाम: मूल नाम'), 1, 'ocr');
  assert.equal(preferred.relative, 'मूल नाम');
  assert.equal(preferred.relation, 'माता');
});

test('invalid extraction settings fail before processing', () => {
  for (const option of [{ columns: 9 }, { mode: 'bad' }, { language: '../hin' }, { first: 0 }, { first: 4, last: 3 }, { first: 1.5 }]) assert.throws(() => validateOptions(option));
  assert.equal(validateOptions({}).first, 1);
});

test('short panchayat labels parse cards without consuming relative-name labels or headings', () => {
  const text = '123 ABC\nनाम: नमूना व्यक्ति          फोटो टेक्स्ट\nपिता का नाम:ःउदाहरण व्यक्ति          फोटो टेक्स्ट\nमकान संख्या: _ ४२\nआयु: ३५ लिंग: पुरूष\n124 DEF\nनाम: दूसरी व्यक्ति\nपति का नाम: दूसरा उदाहरण\nमकान संख्या: ७\nआयु: ४० लिंग: स्त्री';
  const rows = parsePage(text, 3, 'ocr');
  assert.equal(rows.length, 2); assert.equal(rows[0].name, 'नमूना व्यक्ति');
  assert.equal(rows[0].relative, 'उदाहरण व्यक्ति'); assert.equal(rows[0].house, '42');
  assert.equal(rows[0].gender, 'पुरूष'); assert.equal(rows[1].gender, 'स्त्री');
  assert.equal(rows[1].name, 'दूसरी व्यक्ति');
  assert.deepEqual(parsePage('Name: Polling station\nAddress: Somewhere', 1, 'ocr'), []);
  const [english] = parsePage('Name: Sample Person\nFather Name: Example Parent\nHouse Number: 3\nAge: 40 Sex: M', 2, 'text');
  assert.equal(english.name, 'Sample Person');
});

test('ruled grid detection isolates cards in reading order and rejects incomplete grids', () => {
  const width = 300, height = 400, pixels = Buffer.alloc(width * height, 255);
  for (const y of [100, 150, 200]) for (let x = 20; x <= 260; x++) pixels[y * width + x] = 0;
  for (const x of [20, 100, 180, 260]) for (let y = 100; y <= 200; y++) pixels[y * width + x] = 0;
  const cards = detectCards(pixels, width, height, 3);
  assert.equal(cards.length, 6); assert.deepEqual(cards.map(c => c.column), [1, 2, 3, 1, 2, 3]);
  assert.ok(cards[3].top > cards[0].top);
  assert.deepEqual(detectCards(pixels, width, height, 2), []);
  assert.deepEqual(detectCards(Buffer.alloc(width * height, 255), width, height, 3), []);
});

test('grid detection retains grey borders and a partial final row', () => {
  const width = 300, height = 400, pixels = Buffer.alloc(width * height, 255);
  for (const y of [100, 150]) for (let x = 20; x <= 260; x++) pixels[y * width + x] = 150;
  for (const x of [20, 100, 180, 260]) for (let y = 100; y <= 150; y++) pixels[y * width + x] = 150;
  for (let x = 20; x <= 180; x++) pixels[200 * width + x] = 150;
  for (const x of [20, 100, 180]) for (let y = 150; y <= 200; y++) pixels[y * width + x] = 150;
  assert.equal(detectCards(pixels, width, height, 3).length, 5);
});

test('all exports preserve Unicode, escape HTML and neutralize CSV formulas', () => {
  const result = makeResult();
  result.records[0].name = '=HYPERLINK("evil")';
  result.records[1].name = 'नमूना <img src=x onerror=alert(1)>';
  assert.match(exportResult(result, 'csv').data, /'=HYPERLINK/);
  const html = exportResult(result, 'html').data;
  assert.ok(!html.includes('<img src=x')); assert.ok(!html.includes('<script>alert(1)'));
  assert.match(html, /\\u003cimg/);
  assert.equal(JSON.parse(exportResult(result, 'json').data).records.length, 2);
  assert.match(exportResult(result, 'txt').data, /PDF page 4/);
  const workbook = XLSX.read(exportResult(result, 'xlsx').data, { type: 'buffer' });
  assert.equal(workbook.Sheets.Voters.C2.v, result.records[0].name);
  assert.equal(workbook.Sheets.Voters.C2.f, undefined);
  assert.equal(XLSX.utils.sheet_to_json(workbook.Sheets.Voters).length, 2);
  assert.throws(() => exportResult(result, 'exe'));
});

test('workbook splits long page text without losing it', () => {
  const result = makeResult(); result.pages[0].text = 'न'.repeat(70000);
  const workbook = XLSX.read(exportResult(result, 'xlsx').data, { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets['Page text']);
  assert.equal(rows.map(row => row.text).join(''), result.pages[0].text);
});

test('HTTP upload, progress, downloads, isolation, errors and clear', async t => {
  const app = createApp(async (data, options, progress) => { progress({ message: 'Reading' }); return makeResult(); });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => { app.closeAllConnections(); app.close(); });
  const base = `http://127.0.0.1:${app.address().port}`;
  const upload = body => fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body });
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(`${base}/output/final-roll-records.json`)).status, 404);
  assert.equal((await fetch(`${base}/api/jobs`, { method: 'POST', headers: { Origin: 'https://example.org' } })).status, 403);
  assert.equal((await upload('not a pdf')).status, 400);
  const response = await upload('%PDF-1.7\nfixture'); assert.equal(response.status, 202);
  const { id } = await response.json();
  let job;
  for (let i = 0; i < 30; i++) { job = await (await fetch(`${base}/api/jobs/${id}`)).json(); if (job.status === 'complete') break; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.equal(job.status, 'complete'); assert.equal(job.summary.records, 2);
  for (const format of ['html', 'xlsx', 'csv', 'json', 'txt']) {
    const response = await fetch(`${base}/api/jobs/${id}/${format}`);
    assert.equal(response.status, 200); assert.match(response.headers.get('content-disposition'), /attachment/); assert.ok((await response.arrayBuffer()).byteLength > 10);
  }
  assert.equal((await fetch(`${base}/api/jobs/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/api/jobs/${id}`)).status, 404);
});

test('failed processing is visible and releases the worker slot', async t => {
  const app = createApp(async () => { throw Error('Unreadable PDF'); });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => { app.closeAllConnections(); app.close(); });
  const base = `http://127.0.0.1:${app.address().port}`;
  const response = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: '%PDF-invalid' });
  const { id } = await response.json();
  await new Promise(resolve => setTimeout(resolve, 20));
  const job = await (await fetch(`${base}/api/jobs/${id}`)).json();
  assert.equal(job.status, 'failed'); assert.match(job.error, /Unreadable PDF/);
});
