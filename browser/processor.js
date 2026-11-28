import {processFiles} from './engine.js';
import core from '../src/export-core.cjs';
import css from '../src/directory.css';
import script from '../src/directory.js';
let controller,completed;
self.onmessage=async ({data})=>{
  if(data.type==='cancel'){controller?.abort();return;}
  if(data.type==='export') {
    try {
      if(!completed)throw Error('Process PDFs before downloading');
      const file=core.exportResult(completed,data.format,{css,script},'array');
      const transfer=file.data instanceof ArrayBuffer?[file.data]:[];
      self.postMessage({type:'export',format:data.format,mime:file.type,data:file.data},transfer);
    }catch(error){self.postMessage({type:'export-error',message:error.message});}
    return;
  }
  if(data.type!=='start')return;
  controller=new AbortController();completed=undefined;
  try {
    completed=await processFiles(data.sources,data.options,progress=>self.postMessage({type:'progress',progress}),controller.signal);
    self.postMessage({type:'complete',summary:{records:completed.records.length,pages:completed.pages.length,files:completed.sources.length,
      emptyPages:completed.pages.filter(p=>!p.records).map(p=>`${p.sourceFile}: ${p.page}`),
      reviewPages:completed.pages.filter(p=>p.unreadCards).map(p=>`${p.sourceFile}: ${p.page}`)}});
  }catch(error){if(!controller.signal.aborted)console.error(error.stack);self.postMessage({type:controller.signal.aborted?'cancelled':'error',message:error.message});}
};
