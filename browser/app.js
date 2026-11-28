const form=document.getElementById('convert-form'),status=document.getElementById('status'),result=document.getElementById('result');
const picker=document.getElementById('pdf'),submit=document.getElementById('submit'),cancel=document.getElementById('cancel');
let processor,running=false,cancelTimer,cancelRequested=false;
const urls=new Map();
function message(text,error=false){status.textContent=text;status.className=error?'error':'';}
function busy(value){running=value;for(const control of form.elements)control.disabled=value;cancel.hidden=!value;cancel.disabled=false;}
function revoke(){for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();}
function reset(){clearTimeout(cancelTimer);processor?.terminate();processor=undefined;revoke();busy(false);result.hidden=true;}
function downloadsDisabled(value){document.querySelectorAll('#downloads button').forEach(button=>button.disabled=value);}
picker.addEventListener('change',()=>{document.getElementById('file-label').textContent=picker.files.length>1?`${picker.files.length} PDFs selected`:picker.files[0]?.name || 'Choose one or more PDFs';});
form.addEventListener('submit',async event=>{
  event.preventDefault();if(running)return;
  const files=[...picker.files];if(!files.length)return;
  if(files.length>20)return message('Choose at most 20 PDFs.',true);
  if(files.reduce((n,file)=>n+file.size,0)>50*1024*1024)return message('Selected PDFs must total at most 50 MB.',true);
  if(!globalThis.Worker || !globalThis.OffscreenCanvas || !crypto.subtle)return message('Use a current desktop Chrome, Edge, Firefox or Safari browser with worker and canvas support.',true);
  const options=Object.fromEntries(new FormData(form));reset();cancelRequested=false;busy(true);message('Reading selected files on this device…');
  try {
    const sources=await Promise.all(files.map(async file=>({name:file.name,data:await file.arrayBuffer()})));
    if(!running || cancelRequested){reset();message('Conversion cancelled. Selected PDFs were not uploaded.');return;}
    processor=new Worker(new URL(__PROCESSOR_URL__,import.meta.url),{type:'module'});
    const active=processor;
    processor.onerror=event=>{if(processor!==active)return;reset();message(`Browser processing stopped: ${event.message || 'unable to load processing engine'}`,true);};
    processor.onmessage=({data})=>{
      if(processor!==active)return;
      if(data.type==='progress' && !cancelRequested)message(data.progress.message+' · OCR can take several minutes per page. Keep this tab open.');
      if(data.type==='error'){reset();message(data.message,true);}
      if(data.type==='cancelled'){reset();message('Conversion cancelled. Selected PDFs were not uploaded.');}
      if(data.type==='complete'){
        if(cancelRequested){reset();message('Conversion cancelled. Selected PDFs were not uploaded.');return;}
        busy(false);const s=data.summary;message('Conversion complete. PDFs stayed on this device.');
        document.getElementById('summary').textContent=`${s.records} draft records from ${s.pages} pages across ${s.files} PDF${s.files===1?'':'s'}. Check OCR readings against the originals.`;
        document.getElementById('review').textContent=[s.emptyPages.length?`No cards on PDF pages ${s.emptyPages.join(', ')}. Covers, maps and summaries normally contain no voter cards.`:'',s.reviewPages.length?`Review unreadable cards on ${s.reviewPages.join(', ')}.`:''].filter(Boolean).join(' ');
        const links=document.getElementById('downloads');links.replaceChildren();
        for(const format of ['html','xlsx','csv','json','txt']){
          const button=document.createElement('button');button.type='button';button.className='download';button.textContent=format==='xlsx'?'EXCEL':format.toUpperCase();
          button.addEventListener('click',()=>{downloadsDisabled(true);message(`Preparing ${button.textContent} download on this device…`);processor.postMessage({type:'export',format});});links.append(button);
        }
        result.hidden=false;
      }
      if(data.type==='export'){
        if(urls.has(data.format))URL.revokeObjectURL(urls.get(data.format));
        const url=URL.createObjectURL(new Blob([data.data],{type:data.mime}));
        urls.set(data.format,url);const link=document.createElement('a');link.href=url;link.download=`electoral-roll.${data.format}`;document.body.append(link);link.click();link.remove();
        downloadsDisabled(false);message('Download ready. Results remain on this device until cleared or this tab closes.');
      }
      if(data.type==='export-error'){downloadsDisabled(false);message(data.message,true);}
    };
    processor.postMessage({type:'start',sources,options},sources.map(s=>s.data));
  }catch(error){reset();message(error.message,true);}
});
cancel.addEventListener('click',()=>{
  cancelRequested=true;cancel.disabled=true;message('Cancelling conversion…');processor?.postMessage({type:'cancel'});
  cancelTimer=setTimeout(()=>{reset();message('Conversion cancelled. Selected PDFs were not uploaded.');},3000);
});
document.getElementById('clear').addEventListener('click',()=>{reset();picker.value='';document.getElementById('file-label').textContent='Choose one or more PDFs';message('Results cleared from memory. Files already downloaded remain on your device.');});
window.addEventListener('beforeunload',()=>{processor?.terminate();revoke();});
