const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { convert } = require('./convert.cjs');
const { convertMany, validateSources } = require('./batch.cjs');
const { validateOptions } = require('./records.cjs');
const { exportResult } = require('./exports.cjs');
const MAX_BYTES = 50 * 1024 * 1024;
const TTL = 60 * 60 * 1000;

function createApp(processPdf = convert, completedJobs = []) {
  const jobs = new Map();
  for (const { id,result } of completedJobs.slice(-5)) {
    if (!/^[a-f0-9-]+$/.test(id) || !Array.isArray(result?.records) || !Array.isArray(result?.pages)) throw Error('Invalid completed job');
    jobs.set(id,{status:'complete',result,progress:{message:'Conversion complete'},updated:Date.now()});
  }
  let busy = false;
  const webRoot = path.resolve(__dirname, '../web');
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const send = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    try {
      // Local service: reject browser requests from other sites and DNS rebinding.
      if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host || '')) return send(403, { error: 'Local access only' });
      if (req.headers.origin && ![`http://${req.headers.host}`].includes(req.headers.origin)) return send(403, { error: 'Cross-origin request rejected' });
      const url = new URL(req.url, `http://${req.headers.host}`);
      for (const [id, job] of jobs) if (job.status !== 'processing' && Date.now() - job.updated > TTL) jobs.delete(id);
      if (req.method === 'GET' && ['/', '/app.js', '/style.css'].includes(url.pathname)) {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.css') ? 'text/css' : 'text/javascript',
          'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
        return fs.createReadStream(path.join(webRoot, file)).pipe(res);
      }
      if (req.method === 'POST' && url.pathname === '/api/jobs') {
        if (busy) return send(429, { error: 'Another conversion is processing. Please wait for it to finish.' });
        const contentType = req.headers['content-type'] || '';
        if (!['application/pdf','multipart/form-data'].includes(contentType.split(';')[0])) return send(415, { error: 'Upload PDF files' });
        const options = validateOptions(Object.fromEntries(url.searchParams));
        if (Number(req.headers['content-length']) > MAX_BYTES + 1024 * 1024) return send(413, { error: 'Selected PDFs must total at most 50 MB' });
        busy = true;
        let data, sources;
        try {
          const chunks = []; let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > MAX_BYTES + 1024 * 1024) { const error = Error('Selected PDFs must total at most 50 MB'); error.status = 413; throw error; }
            chunks.push(chunk);
          }
          data = Buffer.concat(chunks);
          if (contentType.startsWith('multipart/form-data')) {
            const form = await new Request('http://localhost/upload',{ method:'POST', headers:{ 'Content-Type':contentType },body:data }).formData();
            const files = form.getAll('pdfs');
            if (!files.length || files.length > 20 || files.some(file=>typeof file.arrayBuffer !== 'function')) throw Error('Choose between 1 and 20 PDF files');
            sources = await Promise.all(files.map(async file => ({ name:file.name, data:Buffer.from(await file.arrayBuffer()) })));
          } else sources = [{ name:url.searchParams.get('filename') || 'ward-roll.pdf', data }];
          validateSources(sources);
        } catch (error) { busy = false; throw error; }
        if (jobs.size >= 5) {
          const oldest = [...jobs.entries()].find(([, j]) => j.status !== 'processing');
          if (oldest) jobs.delete(oldest[0]);
        }
        const id = randomUUID();
        const job = { status: 'processing', progress: { message: 'Opening PDF' }, updated: Date.now() };
        jobs.set(id, job);
        send(202, { id });
        Promise.resolve().then(() => convertMany(sources, options, progress => { job.progress = progress; },processPdf))
          .then(result => { job.result = result; job.status = 'complete'; })
          .catch(error => { job.status = 'failed'; job.error = error.message; })
          .finally(() => { job.updated = Date.now(); busy = false; });
        return;
      }
      const match = url.pathname.match(/^\/api\/jobs\/([a-f0-9-]+)(?:\/(html|xlsx|csv|json|txt))?$/);
      if (match) {
        const job = jobs.get(match[1]);
        if (!job) return send(404, { error: 'Job not found or expired; upload the PDF again' });
        if (req.method === 'DELETE' && !match[2]) {
          if (job.status === 'processing') return send(409, { error: 'Wait for processing to finish before clearing' });
          jobs.delete(match[1]); return send(200, { cleared: true });
        }
        if (req.method === 'GET' && !match[2]) return send(200, { status: job.status, progress: job.progress, error: job.error,
          summary: job.result && { records: job.result.records.length, pages: job.result.pages.length, files:job.result.sources.length,
            emptyPages: job.result.pages.filter(p => !p.records).map(p => `${p.sourceFile}: ${p.page}`),
            reviewPages: job.result.pages.filter(p => p.unreadCards).map(p => `${p.sourceFile}: ${p.page}`), notice: job.result.notice } });
        if (req.method === 'GET' && match[2]) {
          if (job.status !== 'complete') return send(409, { error: 'Job is not complete' });
          const exported = exportResult(job.result, match[2]);
          res.writeHead(200, { 'Content-Type': exported.type, 'Content-Disposition': `attachment; filename="ward-roll.${match[2]}"` });
          return res.end(exported.data);
        }
      }
      send(404, { error: 'Not found' });
    } catch (error) { if (!res.headersSent) send(error.status || 400, { error: error.message }); else res.end(); }
  });
  const cleanup = setInterval(() => { for (const [id, job] of jobs) if (job.status !== 'processing' && Date.now() - job.updated > TTL) jobs.delete(id); }, 60000);
  cleanup.unref();
  server.on('close', () => clearInterval(cleanup));
  server.requestTimeout = 120000;
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const server = createApp();
  server.listen(port, '127.0.0.1', () => console.log(`Ward Studio is ready at http://127.0.0.1:${server.address().port}`));
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { createApp };
