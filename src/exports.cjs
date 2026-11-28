const XLSX = require('xlsx');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fields = ['page', 'column', 'name', 'relation', 'relative', 'house', 'age', 'gender', 'method', 'review', 'raw'];
const safeCell = value => typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
const csv = rows => '\uFEFF' + [fields, ...rows.map(row => fields.map(field => safeCell(row[field] ?? '')))]
  .map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');

function html(result) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(result.title)}</title>
<style>body{font:17px Georgia,serif;margin:4vw;color:#182f32;background:#faf8f2}h1{font-size:2.5rem}input{padding:12px;width:min(90%,500px);font:inherit}table{border-collapse:collapse;width:100%;margin-top:24px;font:14px sans-serif}td,th{padding:10px;text-align:left;border-bottom:1px solid #ccc}thead{background:#e3eae4}.scroll{overflow:auto}details{margin-top:20px}pre{white-space:pre-wrap}@media print{input{display:none}thead{display:table-header-group}}</style>
<h1>${escape(result.title)}</h1><p>${result.records.length} draft records · ${result.pages.length} processed pages</p><p>${escape(result.notice)}</p>
<label>Search records <input id="search" type="search" placeholder="Name, house or source page"></label><div class="scroll"><table><thead><tr>${fields.map(f => `<th>${f}</th>`).join('')}</tr></thead><tbody>${result.records.map(row => `<tr>${fields.map(f => `<td>${escape(row[f])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
${result.pages.map(p => `<details><summary>PDF page ${p.page} · ${p.method} · ${p.records} records</summary><p>${escape(p.warning)}</p><pre>${escape(p.text)}</pre></details>`).join('')}
<p>Source SHA256: ${escape(result.sourceSha256)}</p><script>document.getElementById('search').addEventListener('input',event=>{const q=event.target.value.toLocaleLowerCase();document.querySelectorAll('tbody tr').forEach(row=>row.hidden=!row.textContent.toLocaleLowerCase().includes(q))})</script></html>`;
}

function exportResult(result, format) {
  if (format === 'json') return { type: 'application/json', data: JSON.stringify(result, null, 2) };
  if (format === 'csv') return { type: 'text/csv; charset=utf-8', data: csv(result.records) };
  if (format === 'html') return { type: 'text/html; charset=utf-8', data: html(result) };
  if (format === 'txt') return { type: 'text/plain; charset=utf-8', data: result.pages.map(p => `--- PDF page ${p.page} (${p.method}) ---\n${p.text}`).join('\n\n') };
  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    const add = (title, rows, header) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows, { header }), title);
    add('Voters', result.records, fields);
    // Excel limits cell text to 32,767 characters; chunk rather than discard raw text.
    const textRows = [];
    for (const p of result.pages) for (let offset = 0; offset < Math.max(1, p.text.length); offset += 30000)
      textRows.push({ page: p.page, method: p.method, chunk: offset / 30000 + 1, warning: p.warning, text: p.text.slice(offset, offset + 30000) });
    add('Page text', textRows);
    // Bound long card text too; full originals remain available in JSON/TXT.
    for (const sheet of Object.values(wb.Sheets)) for (const [key, cell] of Object.entries(sheet))
      if (!key.startsWith('!') && typeof cell.v === 'string' && cell.v.length > 32767) cell.v = cell.v.slice(0, 32700) + '\n[Full text in JSON/TXT export]';
    add('Source', [{ title: result.title, sourceSha256: result.sourceSha256, notice: result.notice, options: JSON.stringify(result.options) }]);
    return { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', data: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) };
  }
  throw Error('Unknown export format');
}
module.exports = { exportResult, html, csv };
