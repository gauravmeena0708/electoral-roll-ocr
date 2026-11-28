const fs = require('node:fs');
const path = require('node:path');
const core = require('./export-core.cjs');
const assets = () => ({ css:fs.readFileSync(path.join(__dirname,'directory.css'),'utf8'), script:fs.readFileSync(path.join(__dirname,'directory.js'),'utf8') });
module.exports = {
  exportResult:(result,format)=>core.exportResult(result,format,format==='html'?assets():undefined),
  html:result=>core.html(result,assets()),
  csv:core.csv,
};
