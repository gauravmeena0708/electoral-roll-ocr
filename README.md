# Ward Studio

Turn a ward electoral-roll PDF into **searchable HTML, Excel (.xlsx), CSV, JSON and plain text** on your own computer. Upload your own PDF through the local browser app, or process files from the command line. No village names, fixed ward numbers, historical rolls or personal research files are required.

## Quick start

Install **Node.js 22.13+** (Node 24 recommended), then run:

```sh
npm install --include=optional
npm start
```

Open **http://127.0.0.1:3000**, choose a PDF, and click **Create my exports**. The interface shows progress and download links. Set the `PORT` environment variable to change the port.

Dependencies include platform-specific PDF rendering and image libraries. Install dependencies on the machine where you run the app; do not copy `node_modules` between Windows and Linux.

## Choose extraction settings

- **Automatic:** reads embedded text, using OCR for short/empty pages or Hindi pages without recognizable Hindi labels. Automatic detection is a heuristic; inspect the results.
- **Embedded text:** fast, suitable for PDFs with a readable text layer. Text order in multi-column PDFs can be unreliable; use OCR if fields are mixed.
- **Image OCR:** renders each page and reads one, two or three vertical columns. Choose the number of columns matching your voter-card layout. Hindi, English and combined Hindi/English are available.
- **Page range:** uses PDF page numbers, including covers. Start with a few voter pages to check the layout before processing a large roll. Up to 300 pages and 50 MB per job.

OCR uses Tesseract.js and may download language models on first use. For offline processing, put the required `hin.traineddata` and/or `eng.traineddata` beside `package.json` before starting. If all selected models exist locally, downloads are disabled. Language models are not included in the repository or shareable packages. `WARD_OCR_CACHE` can select a writable OCR cache directory.

## Outputs and accuracy

Each conversion offers all five formats:

| Output | Contents |
| --- | --- |
| HTML | Standalone searchable records and expandable original page text; opens offline; browser Print can save a PDF |
| Excel | Voters, page text and source metadata in separate sheets |
| CSV | UTF-8 with BOM for Excel, with formula-like values protected |
| JSON | Complete extracted records, raw text, settings, source SHA256 and review flags |
| Text | Extracted text grouped by original PDF page |

The parser recognizes **Hindi and English labelled voter cards**: elector/voter name, father/husband/mother name, house number, age and gender. Every extracted row is a draft and carries its PDF page, column, extraction method and raw card text. Names and house numbers receive no village-specific corrections. Printed ages are not converted to current ages. Records are not deduplicated or linked into families, and deletion/revision status is not inferred.

**This is not a universal electoral-roll parser.** Other languages, tabular rolls, unusual labels, merged OCR cards and damaged text may produce incomplete or no structured records. Extracted page text remains available in every non-CSV export, and zero-record pages are flagged. Compare outputs with the PDF before relying on them. For a new layout, extend `src/records.cjs` and add a synthetic fixture in `tests/ward-studio.test.cjs`.

## Command line

```sh
npm run convert -- /path/to/ward.pdf --out exports/ward-12 --title "Ward 12" --mode ocr --language hin --columns 3 --first 3 --last 8
```

The output directory receives `ward-roll.html`, `.xlsx`, `.csv`, `.json` and `.txt`. Omit `--last` to process through the final PDF page. Existing files in the chosen output directory are overwritten. No input filename convention is required.

## Local data and sharing the tool

The app binds to `127.0.0.1` and serves only its interface and job endpoints. It does not serve repository files, source PDFs or the old `output/` directory. Uploaded bytes and job results are held in memory. Completed jobs expire after one hour; at most five recent jobs are retained. Clear a finished job with the interface button, or stop the server to clear all jobs. Files you download remain on disk. One PDF processes at a time. This is a single-user local app, not an authenticated public hosting service.

Create a clean, shareable application archive with:

```sh
npm run release
```

The release builder copies an explicit allowlist: `src/`, `web/`, the synthetic test suite, `README.md` and package metadata with only the portable application commands. Local PDFs, OCR models, `input/`, `output/`, research scripts and private research documentation are excluded. Inspect the resulting archive with `tar -tzf ward-studio-2.0.0.tgz`.

The repository starts with a fresh application-only history. Root ignore rules allow only application source, package metadata, documentation and synthetic tests to be added. Personal research files, source PDFs and generated outputs stay local. A history reset here does not change older copies or remote repositories.

## Development

```sh
npm test
```

The default tests use synthetic records and temporary local HTTP servers. They require no personal data. `src/convert.cjs` handles PDF/OCR extraction, `src/records.cjs` parses records, `src/exports.cjs` creates outputs, and `src/server.cjs` provides the browser API. The web interface has no CDN, external fonts or frontend build step.

Any earlier research scripts, documentation and data remaining in an existing working folder are local, ignored files. They are independent of Ward Studio and are not included in Git or the application archive. The public commands are `start`, `convert`, `test` and `release`.
