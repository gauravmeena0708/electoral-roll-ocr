import {getDocument,GlobalWorkerOptions,PDFWorker} from 'pdfjs-dist/build/pdf.mjs';
import {createWorker} from 'tesseract.js';
import records from '../src/records.cjs';
import layout from '../src/layout.cjs';
import metadata from '../src/metadata-core.cjs';
import households from '../src/households.cjs';

const {parsePage,validateOptions}=records;
const {detectCards}=layout;
const {createMetadataTracker,withEpicFallback}=metadata;
const {enrichResult}=households;
const pdfAssets=new URL(__PDF_ASSET_PATH__,import.meta.url).href;
const ocrAssets=new URL(__OCR_ASSET_PATH__,import.meta.url).href;
const languages=new URL('./tessdata-1.0.0/',import.meta.url).href;
GlobalWorkerOptions.workerSrc=pdfAssets+'pdf.worker.min.mjs';
const check=signal=>{if(signal?.aborted)throw new DOMException('Conversion cancelled','AbortError');};
export async function sha256(value) {
  const bytes=typeof value==='string'?new TextEncoder().encode(value):value;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
class CanvasFactory {
  create(width,height){const canvas=new OffscreenCanvas(width,height);return {canvas,context:canvas.getContext('2d')};}
  reset(target,width,height){target.canvas.width=width;target.canvas.height=height;}
  destroy(target){target.canvas.width=target.canvas.height=0;target.canvas=null;target.context=null;}
}
function grayscale(canvas) {
  const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
  const gray=new Uint8Array(canvas.width*canvas.height);
  for(let p=0;p<gray.length;p++)gray[p]=Math.round(data[p*4]*.2126+data[p*4+1]*.7152+data[p*4+2]*.0722);
  return gray;
}
async function crop(canvas,bounds,scale=1,padding=0) {
  const width=bounds.width*scale,height=bounds.height*scale;
  const target=new OffscreenCanvas(width+2*padding,height+2*padding),ctx=target.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,target.width,target.height);
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(canvas,bounds.left,bounds.top,bounds.width,bounds.height,padding,padding,width,height);
  const pixels=ctx.getImageData(0,0,target.width,target.height);
  for(let p=0;p<pixels.data.length;p+=4){const g=Math.round(pixels.data[p]*.2126+pixels.data[p+1]*.7152+pixels.data[p+2]*.0722);pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=g;}
  ctx.putImageData(pixels,0,0);
  const image=new Uint8Array(await (await target.convertToBlob({type:'image/png'})).arrayBuffer());
  target.width=target.height=0;
  return image;
}

export async function processFiles(sources,input,progress,signal) {
  const options=validateOptions(input);
  if(!sources.length || sources.length>20)throw Error('Choose between 1 and 20 PDFs');
  if(sources.reduce((n,s)=>n+s.data.byteLength,0)>50*1024*1024)throw Error('Selected PDFs must total at most 50 MB');
  for(const source of sources)if(!new TextDecoder('latin1').decode(new Uint8Array(source.data,0,Math.min(1024,source.data.byteLength))).includes('%PDF-'))throw Error(`${source.name}: file does not have a PDF header`);
  const completed=[];
  let ocr,epicWorker,epicUnavailable=false,processed=0;
  const workerOptions={workerPath:ocrAssets+'worker.min.js',corePath:ocrAssets+'core/',langPath:languages,
    gzip:true,workerBlobURL:false,cacheMethod:'write'};
  const stopWorkers=()=>Promise.all([ocr,epicWorker].filter(Boolean).map(w=>w.terminate().catch(()=>{})));
  const terminate=()=>{void stopWorkers();};
  signal?.addEventListener('abort',terminate,{once:true});
  const worker=async emit=>{
    check(signal);
    if(!ocr){
      emit({message:'Loading OCR engine and language files'});
      ocr=await createWorker(options.language,1,workerOptions);
      check(signal);
      await ocr.setParameters({preserve_interword_spaces:'1'});
    }
    return ocr;
  };
  const recognizeEpic=async (canvas,header,mode)=>{
    check(signal);
    if(epicUnavailable)return '';
    try {
      if(options.language!=='eng' && !epicWorker){
        epicWorker=await createWorker(options.language,1,{...workerOptions,errorHandler:()=>{}});
        check(signal);
        await epicWorker.reinitialize('eng');
      }
      check(signal);
      const image=await crop(canvas,header,2,10);
      check(signal);
      return (await (epicWorker??ocr).recognize(image,{tessedit_pageseg_mode:mode})).data.text;
    } catch {
      epicUnavailable=true;
      check(signal);
      return '';
    }
  };
  try {
    for(const [index,source] of sources.entries()) {
      check(signal);
      const name=source.name.split(/[\\/]/).at(-1).slice(0,240),id=`S${index+1}`;
      const emit=state=>progress({...state,fileIndex:index+1,fileCount:sources.length,sourceFile:name,
        message:`File ${index+1}/${sources.length} · ${name} · ${state.message}`});
      emit({message:'Opening PDF'});
      const hash=await sha256(source.data);
      check(signal);
      const pdfThread=new Worker(GlobalWorkerOptions.workerSrc,{type:'module'}),pdfWorker=new PDFWorker({port:pdfThread});
      const loading=getDocument({data:new Uint8Array(source.data),verbosity:0,CanvasFactory,disableFontFace:true,worker:pdfWorker,useWorkerFetch:true,
        isEvalSupported:false,cMapUrl:pdfAssets+'cmaps/',cMapPacked:true,standardFontDataUrl:pdfAssets+'standard_fonts/',wasmUrl:pdfAssets+'wasm/'});
      let doc;
      const abortPdf=()=>{void loading.destroy();};signal?.addEventListener('abort',abortPdf,{once:true});
      try {
        doc=await loading.promise;
        const first=options.first,last=options.last??doc.numPages;
        if(first>doc.numPages || last>doc.numPages)throw Error(`PDF contains ${doc.numPages} pages; choose a range within it`);
        if(processed+last-first+1>300)throw Error('Process at most 300 pages across all selected PDFs');
        const pages=[],voters=[],track=createMetadataTracker(sha256);
        for(let number=first;number<=last;number++) {
          check(signal);
          const page=await doc.getPage(number),unit=page.getViewport({scale:1}),content=await page.getTextContent();
          const items=content.items.filter(i=>i.str?.trim()).map(i=>{const [x,y]=unit.convertToViewportPoint(i.transform[4],i.transform[5]);return {text:i.str,x,y,width:i.width,height:i.height};});
          let text='',line='';
          for(const item of content.items){line+=item.str || '';if(item.hasEOL){text+=line+'\n';line='';}else line+=' ';}text+=line;
          const pageProgress=detail=>emit({page:number,last,totalPages:doc.numPages,message:`Reading PDF page ${number} of ${doc.numPages}${detail?' · '+detail:''}`});
          pageProgress();
          const needsOCR=options.mode==='ocr' || options.mode==='auto' && (text.trim().length<40 || !parsePage(text,number,'text').length);
          let found,detectedCards=0,method='text',canvas;
          try {
            if(needsOCR) {
              method='ocr';const recognizer=await worker(emit);
              const scale=3,view=page.getViewport({scale});
              if(view.width*view.height>22000000)throw Error('Page dimensions are too large to process safely in this browser');
              canvas=new OffscreenCanvas(Math.ceil(view.width),Math.ceil(view.height));
              await page.render({canvasContext:canvas.getContext('2d'),viewport:view,background:'#ffffff'}).promise;
              check(signal);
              const cards=detectCards(grayscale(canvas),canvas.width,canvas.height,options.columns);detectedCards=cards.length;
              const info=await track({number,items,width:unit.width,height:unit.height,cards,scale,filename:name,
                recognizeSection:async header=>{
                  check(signal);const top=Math.max(0,Math.floor((header.y-14)*scale)),left=Math.max(0,Math.floor((header.x-3)*scale));
                  await recognizer.setParameters({tessedit_pageseg_mode:'7'});
                  const image=await crop(canvas,{left,top,width:canvas.width-left,height:Math.min(Math.ceil(20*scale),canvas.height-top)});
                  return (await recognizer.recognize(image)).data.text.replace(/\s+/g,' ').trim();
                }});
              const chunks=[];found=[];
              if(cards.length) {
                await recognizer.setParameters({tessedit_pageseg_mode:'6'});
                for(const [cardIndex,card] of cards.entries()) {
                  check(signal);pageProgress(`card ${cardIndex+1} of ${cards.length}`);
                  const reading=(await recognizer.recognize(await crop(canvas,card))).data.text;chunks.push(reading);
                  const rows=parsePage(reading,number,method,card.column);
                  for(const row of rows)row.card=cardIndex+1;
                  if(rows.length===1)Object.assign(rows[0],await withEpicFallback(info.forCard(card),card,
                    (header,mode)=>recognizeEpic(canvas,header,mode)));
                  found.push(...rows);
                }
              } else {
                await recognizer.setParameters({tessedit_pageseg_mode:'3'});
                for(let col=0;col<options.columns;col++) {
                  check(signal);pageProgress(`column ${col+1} of ${options.columns}`);
                  const left=Math.floor(canvas.width*col/options.columns),right=Math.floor(canvas.width*(col+1)/options.columns);
                  const reading=(await recognizer.recognize(await crop(canvas,{left,top:0,width:right-left,height:canvas.height}))).data.text;
                  chunks.push(reading);found.push(...parsePage(reading,number,method,col+1));
                }
              }
              text=chunks.join('\n\n');
              for(const row of found)if(!row.ward)Object.assign(row,{ward:info.ward,wardEvidence:info.wardEvidence});
            } else {
              found=parsePage(text,number,method);
              const info=await track({number,items,width:unit.width,height:unit.height,filename:name});
              for(const row of found)Object.assign(row,{ward:info.ward,wardEvidence:info.wardEvidence});
            }
            const stamp=row=>({...row,sourceId:id,sourceFile:name,sourceSha256:hash});
            const unreadCards=Math.max(0,detectedCards-found.length);
            pages.push(stamp({page:number,method,text,records:found.length,detectedCards,unreadCards,
              warning:unreadCards?`${unreadCards} of ${detectedCards} cards could not be parsed. Review original page text.`:found.length?'':'No labelled voter cards detected; this may be a cover, map or summary page. Original page text is retained.'}));
            voters.push(...found.map(stamp));processed++;
          } finally {if(canvas)canvas.width=canvas.height=0;page.cleanup();}
        }
        completed.push({id,name,sha256:hash,totalPdfPages:doc.numPages,records:voters,pages});
      } catch(error) {check(signal);throw Error(`${name}: ${error.message}`);}
      finally {signal?.removeEventListener('abort',abortPdf);await loading.destroy();pdfWorker.destroy();pdfThread.terminate();}
    }
    check(signal);
    const sourcesMeta=completed.map(s=>({id:s.id,name:s.name,sha256:s.sha256,totalPdfPages:s.totalPdfPages,processedPages:s.pages.length,records:s.records.length}));
    return enrichResult({schemaVersion:2,title:options.title,options,createdAt:new Date().toISOString(),sources:sourcesMeta,
      sourceSha256:completed.length===1?completed[0].sha256:await sha256(JSON.stringify(sourcesMeta)),
      totalPdfPages:completed.reduce((n,s)=>n+s.totalPdfPages,0),records:completed.flatMap(s=>s.records),pages:completed.flatMap(s=>s.pages),
      notice:'Draft extraction processed on your device. Ages are as printed. Household links require review; no records or addresses are merged across PDFs.'});
  } finally {signal?.removeEventListener('abort',terminate);await stopWorkers();}
}
