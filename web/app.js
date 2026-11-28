const form = document.getElementById('convert-form');
const status = document.getElementById('status');
const submit = document.getElementById('submit');
const result = document.getElementById('result');
let jobId;
const message = (text, error = false) => { status.textContent = text; status.className = error ? 'error' : ''; };
const request = async (url, options) => {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Request failed');
  return data;
};
document.getElementById('pdf').addEventListener('change', event => {
  const files = [...event.target.files];
  document.getElementById('file-label').textContent = files.length > 1 ? `${files.length} PDFs selected` : files[0]?.name || 'Choose one or more PDFs';
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  const files = [...document.getElementById('pdf').files];
  if (!files.length) return;
  if (files.length > 20) return message('Choose at most 20 PDFs.',true);
  if (files.reduce((size,file)=>size+file.size,0) > 50 * 1024 * 1024) return message('Selected PDFs must total at most 50 MB.', true);
  submit.disabled = true; result.hidden = true;
  message('Uploading to your local workspace…');
  try {
    const params = new URLSearchParams(new FormData(form));
    const upload = new FormData();
    for (const file of files) upload.append('pdfs',file,file.name);
    jobId = (await request(`/api/jobs?${params}`, { method: 'POST', body:upload })).id;
    for (;;) {
      const job = await request(`/api/jobs/${jobId}`);
      if (job.status === 'failed') throw Error(job.error);
      if (job.status === 'complete') {
        message('Conversion complete.');
        document.getElementById('summary').textContent = `${job.summary.records} draft records from ${job.summary.pages} pages across ${job.summary.files} PDF${job.summary.files === 1 ? '' : 's'}. ${job.summary.notice}`;
        document.getElementById('review').textContent = job.summary.emptyPages.length
          ? `No voter cards detected on PDF pages ${job.summary.emptyPages.join(', ')}. Their extracted text is included. For voter pages, retry with OCR or adjust columns.` : 'Check extracted values against the source before sharing.';
        if (job.summary.reviewPages?.length) document.getElementById('review').textContent += ` Some detected cards could not be parsed on PDF pages ${job.summary.reviewPages.join(', ')}. Review their raw page text and the original PDF.`;
        const links = document.getElementById('downloads'); links.replaceChildren();
        for (const format of ['html', 'xlsx', 'csv', 'json', 'txt']) {
          const link = document.createElement('a'); link.href = `/api/jobs/${jobId}/${format}`;
          link.textContent = format === 'xlsx' ? 'EXCEL' : format.toUpperCase(); link.download = `ward-roll.${format}`; links.append(link);
        }
        result.hidden = false; break;
      }
      message(job.progress.message + ' · OCR can take several minutes per page.');
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
  } catch (error) { message(error.message, true); }
  finally { submit.disabled = false; }
});
document.getElementById('clear').addEventListener('click', async () => {
  try { await request(`/api/jobs/${jobId}`, { method: 'DELETE' }); result.hidden = true; message('Session results cleared. Downloaded files stay on your computer.'); }
  catch (error) { message(error.message, true); }
});
