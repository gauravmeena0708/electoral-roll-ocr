const {createHash}=require('node:crypto');
const {cardIdentity,sectionLines,createMetadataTracker}=require('./metadata-core.cjs');
async function openMetadata(data,filename='') {
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await getDocument({data:new Uint8Array(data),verbosity:0}).promise;
  const track=createMetadataTracker(text=>createHash('sha256').update(text).digest('hex'));
  return {
    async page(number,image,cards,worker) {
      const page=await doc.getPage(number),viewport=page.getViewport({scale:1});
      const content=await page.getTextContent();
      const items=content.items.filter(i=>i.str?.trim()).map(i=>{
        const [x,y]=viewport.convertToViewportPoint(i.transform[4],i.transform[5]);
        return {text:i.str,x,y,width:i.width,height:i.height};
      });
      const scale=image?image.width/viewport.width:1;
      return track({number,items,width:viewport.width,height:viewport.height,cards,scale,filename,
        recognizeSection:image&&worker?async line=>{
          const sharp=require('sharp'),top=Math.max(0,Math.floor((line.y-14)*scale)),left=Math.max(0,Math.floor((line.x-3)*scale));
          const crop=await sharp(image.data).extract({left,top,width:image.width-left,height:Math.min(Math.ceil(20*scale),image.height-top)}).grayscale().normalize().png().toBuffer();
          await worker.setParameters({tessedit_pageseg_mode:'7'});
          return (await worker.recognize(crop)).data.text.replace(/\s+/g,' ').trim();
        }:undefined});
    },close:()=>doc.destroy()
  };
}
module.exports={openMetadata,cardIdentity,sectionLines};
