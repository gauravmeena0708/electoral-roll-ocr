const {toEnglish}=require('./names.cjs');
const digits = value => String(value || '').replace(/[०-९]/g,c=>'०१२३४५६७८९'.indexOf(c));
const epicFormat = String.raw`[A-Z]{2}\s*/\s*\d{2}\s*/\s*\d{3}\s*/\s*\d{6,12}|[A-Z]{2,4}\s*\d{6,12}`;
const epicPattern = new RegExp(`^(?:${epicFormat})$`, 'i');
const epicInLine = new RegExp(`(?<![\\w/])(?:${epicFormat})(?![\\w/])`, 'gi');

function cardIdentity(items, bounds, scale=1) {
  const box = Object.fromEntries(Object.entries(bounds).filter(([key])=>['left','top','width','height'].includes(key)).map(([key,value])=>[key,value/scale]));
  const header = items.filter(item => item.x >= box.left-3 && item.x < box.left+box.width && item.y >= box.top-3 && item.y < box.top+box.height*.27);
  const serials = header.filter(item => item.x < box.left+box.width*.25 && /^\d{1,5}$/.test(digits(item.text).trim())).map(item=>digits(item.text).trim());
  const epics = new Set(header.map(item=>item.text.replace(/\s/g,'').toUpperCase()).filter(text=>epicPattern.test(text)));
  return { rollSerial:[...new Set(serials)].length===1 ? serials[0] : '', epic:epics.size===1 ? [...epics][0] : '' };
}

async function withEpicFallback(identity, card, recognizeHeader) {
  if (identity.epic) return {...identity, epicEvidence:'Positioned PDF text'};
  const {left, top, width, height} = card;
  // A wider header crop can include a second text line, so allow sparse text on the retry.
  for (const [fraction, mode] of [[.18, '7'], [.27, '11']]) {
    const text = await recognizeHeader({left, top, width, height:Math.ceil(height*fraction)}, mode);
    const candidates = new Set(Array.from(text.matchAll(epicInLine), match=>match[0].replace(/\s/g,'').toUpperCase()));
    if (candidates.size === 1) return {...identity, epic:[...candidates][0], epicEvidence:'English OCR of card header'};
    if (candidates.size > 1) break;
  }
  return identity;
}

function sectionLines(items, width, height, cards=[], scale=1) {
  const lines = [];
  for(const item of items) {
    let line = lines.find(line=>Math.abs(line.y-item.y)<2);
    if(!line) { line={y:item.y,items:[]};lines.push(line); }
    line.items.push(item);
  }
  return lines.map(line=>({y:line.y,items:line.items.sort((a,b)=>a.x-b.x)})).map(line=>({ y:line.y,
    x:line.items[0]?.x || 0, text:line.items.map(i=>i.text).join(' ').trim() }))
    .filter(line=>line.x < width*.08 && line.y>height*.14 && line.y<height*.92 && line.text.length>5 &&
      (/[,،]/u.test(line.text) && !/[:ः]/u.test(line.text) || /(?:अनुभाग|मोहल्ला|Mohalla|Locality|Section)\s*(?:\d|[:ः-])/iu.test(line.text)) &&
      !cards.some(card=>line.y>card.top/scale && line.y<(card.top+card.height)/scale))
    .sort((a,b)=>a.y-b.y);
}



function createMetadataTracker(hash) {
  let currentSection=null,previousPage=0;
  const sections=new Map();
  return async ({number,items,width,height,cards=[],scale=1,filename='',recognizeSection})=>{
    const text=items.map(i=>i.text).join('\n');
    if(number!==previousPage+1 || /(?:पूरक|परक)[\s-]*[0-9०-९]|Supplement|परररधरन|नरलयपन/iu.test(text))currentSection=null;
    previousPage=number;
    const wardMatch=text.match(/(?:वार्ड\s*(?:क्रमांक|संख्या|नं\.?|नम्बर)?|Ward\s*(?:No\.?|Number)?|ररर+\s*कमरपक)\s*[:ः-]?\s*([0-9०-९]+)/iu);
    const ward=wardMatch?digits(wardMatch[1]):filename.match(/ward[\s_-]*(?:no[.\s_-]*)?0*(\d+)/i)?.[1] || '';
    const found=[];
    for(const line of cards.length?sectionLines(items,width,height,cards,scale):[]) {
      const key=(await hash(line.text.normalize('NFC'))).slice(0,12);
      let section=sections.get(key);
      if(!section) {
        const mohalla=recognizeSection?await recognizeSection(line):/(?:Mohalla|Locality|Section)/i.test(line.text)?line.text:'';
        section={section:`section-${key}`,mohalla,mohallaEnglish:toEnglish(mohalla),mohallaPage:number,sectionRaw:line.text};
        sections.set(key,section);
      }
      found.push({y:line.y,...section});
    }
    const before=currentSection;
    if(found.length)currentSection=found.at(-1);
    const base={ward,wardEvidence:wardMatch?'PDF header':ward?'Source filename':'Not read'};
    return {...base,items,forCard(bounds) {
      const section=found.filter(s=>s.y<bounds.top/scale).at(-1) || before;
      return {...base,...cardIdentity(items,bounds,scale),...(section?{section:section.section,mohalla:section.mohalla,mohallaEnglish:section.mohallaEnglish,mohallaPage:section.mohallaPage}:{}),metadataEvidence:'Printed card/header text; mohalla label is OCR draft'};
    }};
  };
}
module.exports={cardIdentity,sectionLines,createMetadataTracker,withEpicFallback};
