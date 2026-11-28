const { createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { parsePage, validateOptions } = require('./records.cjs');

async function convert(data, input, progress = () => {}) {
  const options = validateOptions(input);
  const { PDFParse } = require('pdf-parse');
  const pdf = new PDFParse({ data: new Uint8Array(data) });
  let worker;
  try {
    const info = await pdf.getInfo();
    const last = options.last ?? info.total;
    if (options.first > info.total || last > info.total) throw Error(`PDF contains ${info.total} pages; choose a range within it`);
    if (last - options.first + 1 > 300) throw Error('Process at most 300 pages per job; select a smaller page range');
    const pages = [], records = [];
    for (let page = options.first; page <= last; page++) {
      progress({ page, last, message: `Reading PDF page ${page} of ${last}` });
      let text = '', method = 'text', chunks;
      if (options.mode !== 'ocr') text = (await pdf.getText({ partial: [page] })).pages[0]?.text || '';
      // Labels are a useful signal for broken legacy Hindi encodings. Users can force OCR.
      const needsOCR = options.mode === 'ocr' || (options.mode === 'auto' && (text.trim().length < 40 ||
        (options.language.includes('hin') && !/(?:नाम|निर्वाचक|मतदाता)/u.test(text))));
      if (needsOCR) {
        method = 'ocr';
        if (!worker) {
          const { createWorker } = require('tesseract.js');
          const root = path.resolve(__dirname, '..');
          const languages = options.language.split('+');
          const local = languages.every(lang => fs.existsSync(path.join(root, `${lang}.traineddata`)));
          worker = await createWorker(options.language, 1, { ...(local ? { langPath: root, gzip: false } : {}), cachePath: process.env.WARD_OCR_CACHE || require('node:os').tmpdir() });
        }
        const sharp = require('sharp');
        const shot = await pdf.getScreenshot({ partial: [page], scale: 2, imageDataUrl: false });
        const buffer = shot.pages[0].data;
        const { width, height } = await sharp(buffer).metadata();
        chunks = [];
        for (let col = 0; col < options.columns; col++) {
          const left = Math.floor(width * col / options.columns), right = Math.floor(width * (col + 1) / options.columns);
          const image = await sharp(buffer).extract({ left, top: 0, width: right - left, height }).grayscale().normalize().png().toBuffer();
          chunks.push((await worker.recognize(image)).data.text);
        }
        text = chunks.join('\n\n');
      } else chunks = [text];
      const found = chunks.flatMap((chunk, col) => parsePage(chunk, page, method, col + 1));
      pages.push({ page, method, records: found.length, text, warning: found.length ? '' : 'No labelled voter cards detected. Review extracted text or retry with OCR and a different column count.' });
      records.push(...found);
    }
    return { schemaVersion: 1, title: options.title, sourceSha256: createHash('sha256').update(data).digest('hex'),
      createdAt: new Date().toISOString(), options, totalPdfPages: info.total, records, pages,
      notice: 'Draft extraction. Ages are as printed. No identities, families or roll statuses are inferred.' };
  } finally {
    try { if (worker) await worker.terminate(); } finally { await pdf.destroy(); }
  }
}
module.exports = { convert };
