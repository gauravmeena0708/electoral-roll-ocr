# Electoral Roll OCR

Turn a ward electoral-roll PDF into **searchable HTML, Excel (.xlsx), CSV, JSON and plain text** on your own computer. Upload one or more PDFs through the local browser app, or process files from the command line. Each download combines all selected PDFs into one file for that format. No village names, fixed ward numbers, historical rolls or personal research files are required.

## GitHub Pages: process PDFs in the browser

The static version uses PDF.js, browser canvas and Tesseract.js WebAssembly. Selected PDFs are read directly from the user's device, processed in a dedicated worker, and downloaded as HTML, Excel, CSV, JSON or text. There is no upload API, server-side job store, analytics or remote OCR service. All runtime engines, fonts and Hindi/English language models are served from the same site. Language models can be cached by the browser; PDF content and results are kept only in memory and cleared when the tab closes or the user clears results.

Use a current browser with Web Workers, OffscreenCanvas and Web Crypto. Desktop browsers are recommended for large batches; device memory and speed affect OCR performance. Keep the tab open while processing. The browser version supports multiple PDFs, original source/page provenance, ward/serial/EPIC/mohalla readings, generated English search alternatives and provisional household links. Cancel stops the current batch; no partial result is offered as a completed batch.

Build and preview it locally:

```sh
npm ci --include=optional
npm run build:pages
npm run preview:pages
```

Open `http://127.0.0.1:4173/electoral-roll-ocr/`. The first build downloads pinned, public Hindi and English models to the ignored `.cache/pages-assets/` directory. `dist/` contains only the explicit application asset allowlist, bundled third-party engines, public OCR models and licenses. The build never reads local PDFs, `input/`, `output/`, `exports/` or root-level OCR models. JavaScript entry points have content hashes to avoid mixing cached application versions.

`.github/workflows/pages.yml` runs tests, builds `dist/` and deploys **only that directory** to GitHub Pages after pushes to `master`. In repository Settings → Pages, select **GitHub Actions** as the publishing source. No generated ward data is published. The workflow can also be started manually.

The local Node application below remains available for command-line processing and workloads unsuitable for browser memory. Its localhost `/api/jobs` endpoints are not used by the Pages version.

## Quick start

Install **Node.js 22.13+** (Node 24 recommended), then run:

```sh
npm install --include=optional
npm start
```

Open **http://127.0.0.1:3000**, choose one or more PDFs, and click **Create my exports**. The interface shows progress and download links. Set the `PORT` environment variable to change the port.

Dependencies include platform-specific PDF rendering and image libraries. Install dependencies on the machine where you run the app; do not copy `node_modules` between Windows and Linux.

## Choose extraction settings

- **Automatic:** reads embedded text, using OCR for short/empty pages or Hindi pages without recognizable Hindi labels. Automatic detection is a heuristic; inspect the results.
- **Embedded text:** fast, suitable for PDFs with a readable text layer. Text order in multi-column PDFs can be unreliable; use OCR if fields are mixed.
- **Image OCR:** renders each page, detects bordered card grids and reads each card separately. When a complete grid is not found, it reads one, two or three vertical columns. Choose the number of columns matching your voter-card layout. Hindi, English and combined Hindi/English are available.
- **Page range:** uses PDF page numbers, including covers. Start with a few voter pages to check the layout before processing a large roll. Up to 20 PDFs, 50 MB total upload size, and 300 processed pages across all files per job. Extraction settings and the selected page range apply to every file; leave the last page empty to read each PDF to its end.

OCR uses Tesseract.js and may download language models on first use. For offline processing, put the required `hin.traineddata` and/or `eng.traineddata` beside `package.json` before starting. If all selected models exist locally, downloads are disabled. Language models are not included in the repository or shareable packages. `WARD_OCR_CACHE` can select a writable OCR cache directory.

## Outputs and accuracy

Each conversion offers all five formats, with all uploaded PDFs combined into a single download per format. Source filenames and original PDF page numbers are preserved, and record IDs remain unique across files:

| Output | Contents |
| --- | --- |
| HTML | Offline bilingual voter cards, English/Hindi search, household groups, clickable relative-name suggestions and original page text |
| Excel | Voters with English aliases, household groups, suggested links, alias evidence, page text and source metadata |
| CSV | UTF-8 with BOM for Excel, with formula-like values protected |
| JSON | Complete extracted records, raw text, settings, source SHA256 and review flags |
| Text | Extracted text grouped by original PDF page |

The parser recognizes **Hindi and English labelled voter cards**: elector/voter name (including short `नाम:` / `Name:` labels used in panchayat rolls), father/husband/mother name, house number, age and gender. Every extracted row is a draft and carries its PDF page, column, extraction method and raw card text. Names and house numbers receive no village-specific corrections. Printed ages are not converted to current ages. Printed roll serials and EPICs are read from positioned card-header text and are distinct from generated record IDs and page-local card positions. When OCR detects a voter card and positioned PDF text yields no EPIC, a targeted English OCR pass tries the card header. Exports identify OCR-derived EPICs for review. For this retry with local language files, place `eng.traineddata` beside `package.json`. Ward comes from a printed header where readable, with filename fallback recorded as evidence. Mohalla/section headers are read separately and tracked at within-page boundaries; OCR labels remain drafts, and missing values show Not read. Records are not deduplicated or merged, and deletion/revision status is not inferred. Printed house numbers and relative names can suggest household/family links, which always remain provisional.

**This is not a universal electoral-roll parser.** Other languages, tabular rolls, unusual labels, merged OCR cards and damaged text may produce incomplete or no structured records. Extracted page text remains available in every non-CSV export, and zero-record pages are flagged. Compare outputs with the PDF before relying on them. For a new layout, extend `src/records.cjs` and add a synthetic fixture in `tests/ward-studio.test.cjs`.

## English search and household suggestions

The HTML export displays original Hindi names alongside generated English spellings and bounded alternatives such as `Meena` / `Mina`, `Pooja` / `Puja`, and spaced or joined compound names. Search supports Hindi, English, roll serials and EPICs. All name-query terms must match the voter-name field group; words from separate voter and relative fields are never mixed implicitly. Use the separate relative-name filter for voter-plus-relative searches, or explicitly enable clearly labeled relative-only matches. It opens as a compact voter list with 50 records per page, ward/source filters and a Show all option. Each row shows the printed relationship, ward, roll serial, EPIC, house and mohalla where read. House members stay collapsed beneath each result; optional Group by house browsing is also available. Open a record for source text, aliases and suggested family links.

Within a source PDF and a usable printed house number, the tool compares each printed father/mother/husband name with voter names. Unique exact or constrained Hindi spelling matches can contribute additional English search alternatives to the matched person, with the referring record and reason recorded as evidence. If no stronger match exists, an omitted Chand/Lal/Kumar suffix can suggest a weaker link, provided there is only one matching expanded name in the household; competing expansions remain ambiguous. These alternatives do not change the original Hindi name or assert a verified English spelling. English phonetic search alternatives are never used as evidence for family links.

Multiple matching people remain ambiguous. Parent links with conflicting ages and parent cycles are flagged. Households are never automatically joined across PDFs, even if house numbers and names match. Within one PDF and ward, an exact printed parent/spouse name with the same usable house number may suggest a link across different mohallas. Those records remain in separate address groups and appear under Linked relatives in other mohallas, explicitly requiring review. Such links never propagate spelling aliases; ambiguous candidates are not silently selected. Zero/unknown houses are not grouped; printed ward, part and section fields scope groups when present. Without a known section, non-adjacent repeats of a house number form separate groups. Section/location information may be absent or misread, so every address group and family link needs review. Named relatives can be unlisted; no absence implies death. The tool does not import private manual links from older research outputs.

JSON retains all aliases, candidate links and evidence. Excel has `Households`, `Suggested links` and `Alias evidence` sheets alongside its voter columns. CSV includes English names, alias lists and proposed link IDs. TXT remains the unmodified extracted page text.

## Command line

```sh
npm run convert -- /path/to/ward.pdf --out exports/ward-12 --title "Ward 12" --mode ocr --language hin --columns 3 --first 3 --last 8
```

To combine several PDFs, list them before the options:

```sh
npm run convert -- ward-8.pdf ward-9.pdf ward-10.pdf --out exports/combined --title "Combined wards" --language hin
```

If any file fails, the conversion reports its filename and does not offer a silently incomplete combined result. The output directory receives `ward-roll.html`, `.xlsx`, `.csv`, `.json` and `.txt`. Omit `--last` to process through the final PDF page. Existing files in the chosen output directory are overwritten. No input filename convention is required.

## Local data and sharing the tool

The app binds to `127.0.0.1` and serves only its interface and job endpoints. It does not serve repository files, source PDFs or the old `output/` directory. Uploaded bytes and job results are held in memory. Completed jobs expire after one hour; at most five recent jobs are retained. Clear a finished job with the interface button, or stop the server to clear all jobs. Files you download remain on disk. One conversion job runs at a time; PDFs within it process sequentially with file and page progress. This is a single-user local app, not an authenticated public hosting service.

Create a clean, shareable application archive with:

```sh
npm run release
```

The release builder copies an explicit allowlist: `src/`, `web/`, `browser/`, the two Pages build/preview scripts, the synthetic test suite, `README.md` and package metadata with only the portable application commands. Local PDFs, OCR models, `input/`, `output/`, research scripts and private research documentation are excluded. Inspect the resulting archive with `tar -tzf electoral-roll-ocr-2.0.0.tgz`.

The repository starts with a fresh application-only history. Root ignore rules allow only application source, package metadata, documentation and synthetic tests to be added. Personal research files, source PDFs and generated outputs stay local. A history reset here does not change older copies or remote repositories.

## Development

```sh
npm test
```

The default tests use synthetic records and temporary local HTTP servers. They require no personal data. `src/convert.cjs` handles PDF/OCR extraction, `src/records.cjs` parses records, `src/exports.cjs` creates outputs, and `src/server.cjs` provides the browser API. The web interface has no CDN, external fonts or frontend build step.

Any earlier research scripts, documentation and data remaining in an existing working folder are local, ignored files. They are independent of Ward Studio and are not included in Git or the application archive. The public commands are `start`, `convert`, `test`, `build:pages`, `preview:pages` and `release`.
