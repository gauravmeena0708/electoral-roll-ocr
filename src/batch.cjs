const { createHash } = require('node:crypto');
const { convert } = require('./convert.cjs');
const { enrichResult } = require('./households.cjs');
const { validateOptions } = require('./records.cjs');
const MAX_BYTES = 50 * 1024 * 1024;
function validateSources(sources) {
  if (!sources.length || sources.length > 20) throw Error('Choose between 1 and 20 PDF files');
  if (sources.reduce((size, source) => size + source.data.length, 0) > MAX_BYTES) throw Error('Selected PDFs must total at most 50 MB');
  for (const source of sources) if (!source.data.subarray(0,1024).includes(Buffer.from('%PDF-'))) throw Error(`${source.name}: file does not have a PDF header`);
}
async function convertMany(sources, options = {}, progress = () => {}, processor = convert) {
  validateSources(sources);
  options = validateOptions(options);
  const results = [];
  let processedPages = 0;
  for (const [index, source] of sources.entries()) {
    const name = String(source.name || `source-${index + 1}.pdf`).split(/[\\/]/).at(-1).slice(0,240);
    const fileProgress = state => progress({ ...state, fileIndex:index + 1, fileCount:sources.length,
      sourceFile:name, message:`File ${index + 1}/${sources.length} · ${name} · ${state.message}` });
    fileProgress({ message:'Opening PDF' });
    try {
      const result = await processor(source.data,{ ...options, sourceName:name, pageLimit:300 - processedPages },fileProgress);
      processedPages += result.pages.length;
      if (processedPages > 300) throw Error('Select at most 300 processed pages across all PDFs');
      results.push({ result, name, id:`S${index + 1}` });
    } catch (error) { throw Error(`${name}: ${error.message}`); }
  }
  const metadata = results.map(({ result,name,id }) => ({ id,name,sha256:result.sourceSha256,
    totalPdfPages:result.totalPdfPages || result.pages.length, processedPages:result.pages.length, records:result.records.length }));
  const stamp = ({ result,name,id }, row) => ({ ...row, sourceId:id, sourceFile:name, sourceSha256:result.sourceSha256 });
  return enrichResult({ schemaVersion:2, title:options.title || 'Ward roll', createdAt:new Date().toISOString(), options,
    sourceSha256:results.length === 1 ? metadata[0].sha256 : createHash('sha256').update(JSON.stringify(metadata)).digest('hex'),
    sources:metadata, totalPdfPages:metadata.reduce((n,r)=>n+r.totalPdfPages,0),
    records:results.flatMap(source => source.result.records.map(row=>stamp(source,row))),
    pages:results.flatMap(source => source.result.pages.map(row=>stamp(source,row))),
    notice:'Draft extraction. Ages are as printed. Household and relative-name links are suggestions for review. Households are scoped by source PDF; records are not merged across PDFs.' });
}
module.exports = { convertMany, validateSources };
