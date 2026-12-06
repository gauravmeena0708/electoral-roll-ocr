// Generic labelled-card parser. Never load village-specific corrections or evidence.
const digits = text => String(text).replace(/[०-९]/g, c => '०१२३४५६७८९'.indexOf(c));
const NAME = /(?:निर्वाचक\s*का\s*नाम|मतदाता\s*का\s*नाम|Elector(?:'s)?\s*Name|Voter(?:'s)?\s*Name|Name\s*of\s*(?:Elector|Voter))\s*[:ः]?\s*|(?:^|\n)[ \t]*(?:नाम|Name)[ \t]*[:ः][ \t]*/gimu;

// Only retry a complete relationship label at the start of an OCR line.
const OCR_RELATIVE = /^[ \t]*(पि[ \t]*ता|प[ \t]*ति|मा[ \t]*ता|दिता|विता|पीता)[ \t]*क[ \t]*ा[ \t]*ना[ \t]*म(?:[ \t]*[:ः;：-]+[ \t]*|[ \t]+)([^\n\r\t]+)/mu;
const OCR_FATHER_LABEL = /^(?:दिता|विता|पीता)$/u;

function parsePage(text, page, method, column = 1) {
  const starts = [...text.matchAll(NAME)];
  return starts.map((match, index) => {
    const raw = text.slice(match.index, starts[index + 1]?.index ?? text.length).trimEnd();
    const body = raw.slice(match[0].length);
    const name = body.split(/\n|\t|\s{2,}|Photo\s+is|(?:पिता|पति|माता)\s*का\s*नाम|(?:Father|Husband|Mother)(?:'s)?\s*Name/i)[0].trim();
    const printedRelative = raw.match(/(पिता|पति|माता)\s*का\s*नाम\s*[:ः]*\s*([^\n\t]+)/i)
      || raw.match(/(Father|Husband|Mother)(?:'s)?\s*Name\s*[:ः]?\s*([^\n\t]+)/i);
    const ocrRelative = !printedRelative && method === 'ocr' ? raw.match(OCR_RELATIVE) : null;
    const relative = printedRelative || ocrRelative;
    const house = raw.match(/(?:ग[ृु]ह\s*संख्या|मकान\s*(?:नं\.?|संख्या)|House\s*(?:No\.?|Number))\s*[:ः]?\s*[_ ]*([^\s]+)/i)?.[1] || '';
    const ageText = raw.match(/(?:उम्र|आयु|Age)\s*[:ः]?\s*([0-9०-९]+)/i)?.[1];
    const age = ageText ? Number(digits(ageText)) : null;
    const gender = raw.match(/(?:लिंग|Gender|Sex)\s*[:ः]?\s*(पुरुष|पुरूष|महिला|स्त्री|अन्य|Male|Female|Other|[MF])/iu)?.[1] || '';
    const relativeName = relative?.[2]?.trim().split(/\s{2,}|Photo\s+is|मकान\s*(?:नं\.?|संख्या)|ग[ृु]ह\s*संख्या|House\s*(?:No\.?|Number)|(?:उम्र|आयु|लिंग|Age|Gender|Sex)\s*[:ः]/i)[0].trim() || '';
    const label = relativeName ? relative[1].replace(/[ \t]/g, '') : '';
    const relation = ocrRelative && OCR_FATHER_LABEL.test(label) ? 'पिता' : label;
    const warnings = ['Unverified extraction; compare with original PDF'];
    if (!relativeName) warnings.push('Relative not found');
    if (ocrRelative && relativeName) warnings.push('Relationship label recovered from OCR');
    if (!house) warnings.push('House not found');
    if (age === null || age < 18 || age > 120) warnings.push('Age missing or outside expected range');
    // A standalone heading such as "Name: polling station" is not a voter card.
    if (/^(?:नाम|Name)\s*[:ः]/iu.test(match[0].trim()) && !relativeName && !house && age === null) return null;
    return { page, column, name, relation, relative: relativeName,
      house: digits(house), age, gender, method, review: warnings.join('; '), raw: raw.trim() };
  }).filter(row => row?.name);
}

function validateOptions(input = {}) {
  const mode = input.mode ?? 'auto';
  const language = input.language ?? 'hin';
  const columns = Number(input.columns ?? 3);
  const first = Number(input.first ?? 1);
  const last = input.last === '' || input.last == null ? null : Number(input.last);
  if (!['auto', 'text', 'ocr'].includes(mode)) throw Error('Choose auto, text or ocr extraction');
  if (!['hin', 'eng', 'hin+eng'].includes(language)) throw Error('Choose Hindi, English or Hindi + English');
  if (![1, 2, 3].includes(columns)) throw Error('Columns must be 1, 2 or 3');
  if (!Number.isSafeInteger(first) || first < 1 || (last !== null && (!Number.isSafeInteger(last) || last < first))) throw Error('Invalid PDF page range');
  return { mode, language, columns, first, last, title: String(input.title || 'Ward roll').slice(0, 120) };
}

module.exports = { parsePage, validateOptions };
