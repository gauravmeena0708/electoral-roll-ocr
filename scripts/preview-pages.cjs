const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../dist'),base='/electoral-roll-ocr/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.gz':'application/gzip','.txt':'text/plain'};
const app=http.createServer((req,res)=>{
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.writeHead(302,{Location:base});return res.end();}
  if(!url.pathname.startsWith(base)){res.writeHead(404);return res.end();}
  let relative;
  try{relative=decodeURIComponent(url.pathname.slice(base.length));}catch{res.writeHead(400);return res.end();}
  const file=path.resolve(root,relative || 'index.html');
  if(!file.startsWith(root+path.sep)){res.writeHead(404);return res.end();}
  fs.stat(file,(error,stat)=>{
    if(error || !stat.isFile()){res.writeHead(404);return res.end();}
    res.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});
    if(req.method==='HEAD')return res.end();
    fs.createReadStream(file).pipe(res);
  });
});
app.listen(Number(process.env.PORT || 4173),'127.0.0.1',()=>console.log(`Pages preview: http://127.0.0.1:${app.address().port}${base}`));
app.on('error',error=>{console.error(error.message);process.exitCode=1;});
