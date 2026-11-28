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
  document.getElementById('file-label').textContent = event.target.files[0]?.name || 'Choose a PDF file';
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  const file = document.getElementById('pdf').files[0];
  if (!file) return;
  if (file.size > 50 * 1024 * 1024) return message('Choose a PDF smaller than 50 MB.', true);
  submit.disabled = true; result.hidden = true;
  message('Uploading to your local workspace…');
  try {
    const params = new URLSearchParams(new FormData(form));
    jobId = (await request(`/api/jobs?${params}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file })).id;
    for (;;) {
      const job = await request(`/api/jobs/${jobId}`);
      if (job.status === 'failed') throw Error(job.error);
      if (job.status === 'complete') {
        message('Conversion complete.');
        document.getElementById('summary').textContent = `${job.summary.records} draft records from ${job.summary.pages} PDF pages. ${job.summary.notice}`;
        document.getElementById('review').textContent = job.summary.emptyPages.length
          ? `No voter cards detected on PDF pages ${job.summary.emptyPages.join(', ')}. Their extracted text is included. For voter pages, retry with OCR or adjust columns.` : 'Check extracted values against the source before sharing.';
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
