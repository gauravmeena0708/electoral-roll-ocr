const XLSX = require('xlsx');
const fs = require('node:fs');
const path = require('node:path');
const { enrichResult } = require('./households.cjs');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fields = ['page', 'column', 'name', 'relation', 'relative', 'house', 'age', 'gender', 'method', 'review', 'raw',
  'recordId', 'nameEnglish', 'nameAliases', 'relativeEnglish', 'relativeAliases', 'householdId', 'suggestedLinks', 'contextAliasEvidence', 'sourceFile', 'sourceId', 'ward', 'rollSerial', 'epic', 'mohalla', 'mohallaEnglish', 'section', 'wardEvidence'];
const exportRows = records => records.map(r => ({ ...r, nameAliases:(r.nameAliases || []).join(' | '), relativeAliases:(r.relativeAliases || []).join(' | '),
  suggestedLinks:(r.links || []).map(l => `${l.role}: ${l.target} (${l.status})`).join(' | '), contextAliasEvidence:JSON.stringify(r.contextAliases || []) }));
const safeCell = value => typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
const csv = rows => '\uFEFF' + [fields, ...exportRows(rows).map(row => fields.map(field => safeCell(row[field] ?? '')))]
  .map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');

function html(result) {
  result = enrichResult(result);
  const json = JSON.stringify(result).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(result.title)}</title><style>${fs.readFileSync(path.join(__dirname,'directory.css'),'utf8')}</style></head><body>
<header><div class="header-inner"><div class="eyebrow">WARD STUDIO ／ OFFLINE VOTER SEARCH</div><div class="headline"><h1>${escape(result.title)}</h1><div class="totals">${result.records.length} draft records · ${result.sources?.length || 1} PDFs · ${result.pages.length} pages</div></div><details class="about"><summary>About these draft records &amp; source files</summary><p>${escape(result.notice)} ${escape(result.enrichmentNotice)}</p><ul class="source-list">${(result.sources || []).map(source=>`<li>${escape(source.name)} · ${source.records} extracted records</li>`).join('')}</ul><p>Printed roll serial, voter ID/EPIC and internal record ID are separate fields. Missing readings are shown as Not read. English spellings are generated search aids.</p></details></div></header>
<main><section class="toolbar" aria-label="Search and filters"><div class="search-row"><label class="lookup">Voter name, roll serial or EPIC<input id="search" type="search" placeholder="e.g. Sample Voter / नमूना मतदाता"></label><label class="relative-lookup">Father / husband / mother name (optional)<input id="relative-search" type="search" placeholder="Parent or spouse name"></label><button id="clear-search" class="secondary" type="button">Clear</button></div><div class="filters"><label>Ward<select id="ward"><option value="">All wards</option></select></label><label>Source PDF<select id="source"><option value="">All PDFs</option></select></label><label>Display<select id="view"><option value="records">List results</option><option value="house">Group by house</option></select></label><label class="check"><input id="include-relatives" type="checkbox">Include matches in printed relative names</label></div><p class="hint">Name searches match the voter first. Use the separate relative field to combine a voter and parent/spouse search. Expand house members only when needed.</p></section>
<div class="result-bar"><span id="count" role="status" aria-live="polite"></span><label>Per page<select id="page-size"><option>25</option><option selected>50</option><option>100</option><option>250</option><option value="all">Show all</option></select></label></div><div id="result-head" class="result-head"><span>Voter &amp; printed relative</span><span>Ward / electoral roll</span><span>House / mohalla</span><span></span></div><div id="results"></div><p id="empty" hidden>No matching voters. Try another spelling or enable matches in printed relative names.</p><nav class="pager" aria-label="Result pages"><span id="page-label"></span><div><button id="previous" class="secondary" type="button">← Previous</button><button id="next" class="secondary" type="button">Next →</button></div></nav>
<details class="source-pages"><summary>Original page text &amp; extraction warnings</summary><label>Source page<select id="source-page"></select></label><pre id="page-text"></pre></details></main>
<dialog id="profile" aria-label="Voter details and household"><div class="dialog-actions"><strong>Record details</strong><button id="close-profile" class="secondary" type="button">Close</button></div><div id="profile-content"></div></dialog><footer>Source / collection SHA256: ${escape(result.sourceSha256)}</footer><script type="application/json" id="directory-data">${json}</script><script>${fs.readFileSync(path.join(__dirname,'directory.js'),'utf8')}</script></body></html>`;
}

function exportResult(result, format) {
  result = enrichResult(result);
  if (format === 'json') return { type: 'application/json', data: JSON.stringify(result, null, 2) };
  if (format === 'csv') return { type: 'text/csv; charset=utf-8', data: csv(result.records) };
  if (format === 'html') return { type: 'text/html; charset=utf-8', data: html(result) };
  if (format === 'txt') return { type: 'text/plain; charset=utf-8', data: result.pages.map(p => `--- ${p.sourceFile ? `${p.sourceFile} · ` : ''}PDF page ${p.page} (${p.method}) ---\n${p.text}`).join('\n\n') };
  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    const add = (title, rows, header) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows, { header }), title);
    const voterRows = exportRows(result.records).map(r => Object.fromEntries(fields.map(field => [field,r[field] ?? ''])));
    add('Voters', voterRows, fields);
    add('Households', result.households.map(h => ({ id:h.id, sourceFile:h.sourceFile, sourceId:h.sourceId, house:h.house, ward:h.ward, part:h.part, section:h.section, members:h.members.join(' | '), status:h.status })));
    add('Suggested links', result.records.flatMap(r => r.links.map(l => ({ source:r.recordId, ...l }))));
    add('Alias evidence', result.records.flatMap(r => r.contextAliases.map(a => ({ record:r.recordId, ...a }))));
    // Excel limits cell text to 32,767 characters; chunk rather than discard raw text.
    const textRows = [];
    for (const p of result.pages) for (let offset = 0; offset < Math.max(1, p.text.length); offset += 30000)
      textRows.push({ sourceFile:p.sourceFile || '', sourceId:p.sourceId || '', page: p.page, method: p.method, chunk: offset / 30000 + 1, warning: p.warning, text: p.text.slice(offset, offset + 30000) });
    add('Page text', textRows);
    // Bound long card text too; full originals remain available in JSON/TXT.
    for (const sheet of Object.values(wb.Sheets)) for (const [key, cell] of Object.entries(sheet))
      if (!key.startsWith('!') && typeof cell.v === 'string' && cell.v.length > 32767) cell.v = cell.v.slice(0, 32700) + '\n[Full text in JSON/TXT export]';
    add('Source', [{ title: result.title, sourceSha256: result.sourceSha256, notice: result.notice, options: JSON.stringify(result.options) }]);
    if (result.sources) add('Source PDFs',result.sources);
    return { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', data: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) };
  }
  throw Error('Unknown export format');
}
module.exports = { exportResult, html, csv };
