const { createHash } = require('node:crypto');
const { toEnglish } = require('./names.cjs');
const digits = value => String(value || '').replace(/[०-९]/g,c=>'०१२३४५६७८९'.indexOf(c));
const epicPattern = /^(?:[A-Z]{2,4}\d{6,12}|[A-Z]{2}\/\d{2}\/\d{3}\/\d{6,12})$/i;

function cardIdentity(items, bounds, scale=1) {
  const box = Object.fromEntries(Object.entries(bounds).filter(([key])=>['left','top','width','height'].includes(key)).map(([key,value])=>[key,value/scale]));
  const header = items.filter(item => item.x >= box.left-3 && item.x < box.left+box.width && item.y >= box.top-3 && item.y < box.top+box.height*.27);
  const serials = header.filter(item => item.x < box.left+box.width*.25 && /^\d{1,5}$/.test(digits(item.text).trim())).map(item=>digits(item.text).trim());
  const epics = header.map(item=>item.text.replace(/\s/g,'')).filter(text=>epicPattern.test(text));
  return { rollSerial:[...new Set(serials)].length===1 ? serials[0] : '', epic:[...new Set(epics)].length===1 ? epics[0].toUpperCase() : '' };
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

async function openMetadata(data, filename='') {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({data:new Uint8Array(data),verbosity:0}).promise;
  let currentSection = null;
  let previousPage = 0;
  const sections = new Map();
  return {
    async page(number, image, cards, worker) {
      const page = await doc.getPage(number), viewport=page.getViewport({scale:1});
      const content = await page.getTextContent();
      const items = content.items.filter(i=>i.str?.trim()).map(i=>{
        const [x,y]=viewport.convertToViewportPoint(i.transform[4],i.transform[5]);
        return {text:i.str,x,y,width:i.width,height:i.height};
      });
      const text=items.map(i=>i.text).join('\n');
      if(number !== previousPage + 1 || /(?:पूरक|परक)[\s-]*[0-9०-९]|Supplement|परररधरन|नरलयपन/iu.test(text)) currentSection=null;
      previousPage=number;
      const wardMatch=text.match(/(?:वार्ड\s*(?:क्रमांक|संख्या|नं\.?|नम्बर)?|Ward\s*(?:No\.?|Number)?|ररर+\s*कमरपक)\s*[:ः-]?\s*([0-9०-९]+)/iu);
      const ward = wardMatch ? digits(wardMatch[1]) : filename.match(/ward[\s_-]*(?:no[.\s_-]*)?0*(\d+)/i)?.[1] || '';
      const scale=image ? image.width/viewport.width : 1;
      const candidates=cards.length ? sectionLines(items,viewport.width,viewport.height,cards,scale) : [];
      const found=[];
      for(const line of candidates) {
        const key=createHash('sha256').update(line.text.normalize('NFC')).digest('hex').slice(0,12);
        let section=sections.get(key);
        if(!section) {
          let mohalla='';
          if(image && worker) {
            const sharp=require('sharp');
            const top=Math.max(0,Math.floor((line.y-14)*scale));
            const left=Math.max(0,Math.floor((line.x-3)*scale));
            const height=Math.min(Math.ceil(20*scale),image.height-top);
            const crop=await sharp(image.data).extract({left,top,width:image.width-left,height}).grayscale().normalize().png().toBuffer();
            await worker.setParameters({tessedit_pageseg_mode:'7'});
            mohalla=(await worker.recognize(crop)).data.text.replace(/\s+/g,' ').trim();
          } else if(/(?:Mohalla|Locality|Section)/i.test(line.text)) mohalla=line.text;
          section={ section:`section-${key}`,mohalla,mohallaEnglish:toEnglish(mohalla),mohallaPage:number,sectionRaw:line.text };
          sections.set(key,section);
        }
        found.push({y:line.y,...section});
      }
      const before=currentSection;
      if(found.length) currentSection=found.at(-1);
      return { ward,wardEvidence:wardMatch?'PDF header':ward?'Source filename':'Not read',items,
        forCard(bounds) {
          const top=bounds.top/scale;
          const section=found.filter(s=>s.y<top).at(-1) || before;
          return {ward,wardEvidence:wardMatch?'PDF header':ward?'Source filename':'Not read',...cardIdentity(items,bounds,scale),
            ...(section ? { section:section.section,mohalla:section.mohalla,mohallaEnglish:section.mohallaEnglish,mohallaPage:section.mohallaPage } : {}),metadataEvidence:'Printed card/header text; mohalla label is OCR draft'};
        }
      };
    },
    close:()=>doc.destroy()
  };
}
module.exports={openMetadata,cardIdentity,sectionLines};
