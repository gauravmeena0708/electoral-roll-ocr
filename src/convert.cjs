const { createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { parsePage, validateOptions } = require('./records.cjs');
const { detectCards } = require('./layout.cjs');
const { enrichResult } = require('./households.cjs');
const { openMetadata } = require('./pdf-metadata.cjs');
const { withEpicFallback } = require('./metadata-core.cjs');

async function convert(data, input = {}, progress = () => {}) {
  const options = validateOptions(input);
  const { PDFParse } = require('pdf-parse');
  const pdf = new PDFParse({ data: new Uint8Array(data) });
  const root = path.resolve(__dirname, '..');
  const cachePath = process.env.WARD_OCR_CACHE || require('node:os').tmpdir();
  const localModels = options.language.split('+').every(lang => fs.existsSync(path.join(root, `${lang}.traineddata`)));
  const localEnglish = fs.existsSync(path.join(root, 'eng.traineddata'));
  const workerOptions = { cachePath, ...(localModels ? { langPath: root, gzip: false } : {}) };
  let worker, epicWorker, epicUnavailable = localModels && !localEnglish;
  let metadata;
  const recognizeEpic = async (sharp, buffer, header, mode) => {
    if (epicUnavailable) return '';
    try {
      if (options.language !== 'eng' && !epicWorker) {
        const { createWorker } = require('tesseract.js');
        const language = localEnglish ? 'eng' : options.language;
        const settings = localEnglish ? { langPath: root, gzip: false, cachePath } : workerOptions;
        epicWorker = await createWorker(language, 1, { ...settings, errorHandler: () => {} });
        if (language !== 'eng') await epicWorker.reinitialize('eng');
      }
      const image = await sharp(buffer).extract(header).flatten({ background: '#fff' }).grayscale()
        .resize(header.width * 2, header.height * 2).extend({ top: 10, bottom: 10, left: 10, right: 10, background: '#fff' })
        .png().toBuffer();
      return (await (epicWorker ?? worker).recognize(image, { tessedit_pageseg_mode: mode })).data.text;
    } catch {
      epicUnavailable = true;
      return '';
    }
  };
  try {
    const info = await pdf.getInfo();
    const last = options.last ?? info.total;
    if (options.first > info.total || last > info.total) throw Error(`PDF contains ${info.total} pages; choose a range within it`);
    if (last - options.first + 1 > (input.pageLimit ?? 300)) throw Error('Process at most 300 pages per job across all PDFs; select a smaller page range');
    const pages = [], records = [];
    metadata=await openMetadata(data,input.sourceName || '');
    for (let page = options.first; page <= last; page++) {
      progress({ page, last, totalPages:info.total, message: `Reading PDF page ${page} of ${info.total}` });
      let text = '', method = 'text', chunks, pageRecords, pageMetadata, detectedCards = 0;
      if (options.mode !== 'ocr') text = (await pdf.getText({ partial: [page] })).pages[0]?.text || '';
      // Labels are a useful signal for broken legacy Hindi encodings. Users can force OCR.
      const needsOCR = options.mode === 'ocr' || (options.mode === 'auto' && (text.trim().length < 40 ||
        !parsePage(text, page, 'text').length));
      if (needsOCR) {
        method = 'ocr';
        if (!worker) {
          const { createWorker } = require('tesseract.js');
          worker = await createWorker(options.language, 1, workerOptions);
          // Preserve the wide gap between personal fields and photo placeholders.
          await worker.setParameters({ preserve_interword_spaces: '1' });
        }
        const sharp = require('sharp');
        const shot = await pdf.getScreenshot({ partial: [page], scale: 3, imageDataUrl: false });
        const buffer = shot.pages[0].data;
        const { width, height } = await sharp(buffer).metadata();
        const pixels = await sharp(buffer).flatten({ background: '#fff' }).greyscale().raw().toBuffer();
        const cards = detectCards(pixels, width, height, options.columns);
        pageMetadata=await metadata.page(page,{data:buffer,width,height},cards,worker);
        detectedCards = cards.length;
        chunks = [];
        if (cards.length) {
          pageRecords = [];
          await worker.setParameters({ tessedit_pageseg_mode: '6' });
          for (const [index, card] of cards.entries()) {
            progress({ page, last, totalPages:info.total, message: `Reading PDF page ${page} of ${info.total} · card ${index + 1} of ${cards.length}` });
            const { column, ...region } = card;
            const image = await sharp(buffer).extract(region).grayscale().normalize().png().toBuffer();
            const cardText = (await worker.recognize(image)).data.text;
            chunks.push(cardText);
            const found = parsePage(cardText, page, method, column);
            for (const row of found) row.card = index + 1;
            if (found.length === 1) Object.assign(found[0], await withEpicFallback(pageMetadata.forCard(card), card,
              (header, mode) => recognizeEpic(sharp, buffer, header, mode)));
            pageRecords.push(...found);
          }
        } else {
          await worker.setParameters({ tessedit_pageseg_mode: '3' });
          for (let col = 0; col < options.columns; col++) {
            progress({ page, last, totalPages:info.total, message:`Reading PDF page ${page} of ${info.total} · column ${col + 1} of ${options.columns}` });
            const left = Math.floor(width * col / options.columns), right = Math.floor(width * (col + 1) / options.columns);
            const image = await sharp(buffer).extract({ left, top: 0, width: right - left, height }).grayscale().normalize().png().toBuffer();
            chunks.push((await worker.recognize(image)).data.text);
          }
        }
        text = chunks.join('\n\n');
      } else chunks = [text];
      const found = pageRecords ?? chunks.flatMap((chunk, col) => parsePage(chunk, page, method, col + 1));
      if(method==='text') {
        pageMetadata=await metadata.page(page,null,[],null);
      }
      for(const row of found) if(!row.ward && pageMetadata?.ward) Object.assign(row,{ward:pageMetadata.ward,wardEvidence:pageMetadata.wardEvidence});
      const unreadCards = Math.max(0, detectedCards - found.length);
      pages.push({ page, method, records: found.length, detectedCards, unreadCards, text,
        warning: unreadCards ? `${unreadCards} of ${detectedCards} detected cards could not be parsed. Their raw OCR remains in this page's text; review the PDF.`
          : found.length ? '' : 'No labelled voter cards detected. Review extracted text or retry with OCR and a different column count.' });
      records.push(...found);
    }
    return enrichResult({ schemaVersion: 1, title: options.title, sourceSha256: createHash('sha256').update(data).digest('hex'),
      createdAt: new Date().toISOString(), options, totalPdfPages: info.total, records, pages,
      notice: 'Draft extraction. Ages are as printed. Household and relative-name links are suggestions for review, not confirmed family relationships.' });
  } finally {
    try { await Promise.all([worker, epicWorker].filter(Boolean).map(ocr => ocr.terminate())); } finally {
      try { if(metadata) await metadata.close(); } finally { await pdf.destroy(); }
    }
  }
}
module.exports = { convert };
