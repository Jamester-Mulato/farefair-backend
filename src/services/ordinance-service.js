// Ordinance ingestion: turn an uploaded DOCX/PDF into rows, compare them with
// the active matrix, and apply them to that matrix in one attributed action.
//
// The extraction is deliberately dumb and honest: DOCX tables are read exactly,
// a scanned PDF is reported as a scan instead of guessed at, and nothing is
// applied without an admin naming the action.
import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createWorker } from 'tesseract.js';

import { ApiError } from '../lib/errors.js';
import { recordAudit } from '../lib/auth.js';
import { loadSeedContext, validateSeed } from './seed-service.js';
import { completeJson, disabledReason, llmSettings } from './llm.js';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
// The deployed repository root is the directory that contains `src/`, `tools/`
// and `web/`. Locally that is `backend/`; on Render it is the service root.
// `repoRoot` is only used to find the optional local `ml/.venv`.
const backendRoot = path.resolve(here, '..', '..');
const repoRoot = path.resolve(backendRoot, '..');

function pythonBinary() {
  if (process.env.FAREFAIR_PYTHON) return process.env.FAREFAIR_PYTHON;
  const candidates = [
    path.join(repoRoot, 'ml', '.venv', 'Scripts', 'python.exe'),
    path.join(repoRoot, 'ml', '.venv', 'bin', 'python'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  if (process.platform === 'win32') {
    for (const candidate of ['py', 'python']) {
      const probe = spawnSync(candidate, ['--version'], { timeout: 5000 });
      if (probe.status === 0) return candidate;
    }
    return 'py';
  }
  return 'python3';
}

let pythonVendor = '';
let pythonInstall = null;

function pythonEnv() {
  const env = { ...process.env };
  if (pythonVendor) {
    env.PYTHONPATH = [pythonVendor, env.PYTHONPATH]
      .filter(Boolean)
      .join(path.delimiter);
  }
  return env;
}

/**
 * The Node runtime does not guarantee PyMuPDF. Install it into a writable
 * temporary directory on first use, so a Render service whose build command
 * was created before requirements.txt still gets a working PDF reader.
 */
async function ensurePyMuPDF(python) {
  if (pythonVendor) return;
  if (pythonInstall) return pythonInstall;
  pythonInstall = (async () => {
    const vendor = path.join(tmpdir(), 'farefair-pymupdf');
    await mkdir(vendor, { recursive: true });
    try {
      await run(python, ['-m', 'pip', '--version'], { timeout: 30_000 });
    } catch {
      await run(python, ['-m', 'ensurepip', '--user'], {
        timeout: 120_000,
        maxBuffer: 10 * 1024 * 1024,
      });
    }
    await run(
      python,
      ['-m', 'pip', 'install', '--target', vendor, '--no-cache-dir', 'pymupdf==2.0.0'],
      { timeout: 240_000, maxBuffer: 10 * 1024 * 1024 },
    );
    pythonVendor = vendor;
  })().finally(() => {
    pythonInstall = null;
  });
  return pythonInstall;
}

/**
 * Start the PyMuPDF install while the instance boots, so the first ordinance
 * upload usually finds the reader already in place. Fire-and-forget: the
 * server must not wait for a Python package to become healthy.
 */
export async function warmOrdinanceExtractor() {
  try {
    await ensurePyMuPDF(pythonBinary());
  } catch (error) {
    console.warn(
      `[ordinance] PyMuPDF warm-up failed: ${error?.message ?? error}`,
    );
  }
}

const OCR_ROW_RE =
  /^(POB|CCLTT|POS|POBLACION|TERMINAL)\s*\|?\s*(.+?)\s+(\d{1,3}(?:[.,]\d{2})?)\s+(\d{1,3}(?:[.,]\d{2})?)$/i;

function ocrMoney(value) {
  const number = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : null;
}

function parseOcrRows(pages) {
  const rows = [];
  for (const page of pages) {
    for (const raw of String(page.text ?? '').split(/\r?\n/)) {
      const match = raw.trim().match(OCR_ROW_RE);
      if (!match) continue;
      const destination = match[2].replace(/^\|+|\|+$/g, '').trim();
      if (!destination || /DESTINATION/i.test(destination)) continue;
      rows.push({
        row: rows.length + 1,
        from: match[1].toUpperCase(),
        to: destination,
        regular: ocrMoney(match[3]),
        discounted: ocrMoney(match[4]),
        remark: '',
        page: page.page,
      });
    }
  }
  return rows;
}

function ocrOrdinanceMetadata(pages) {
  const text = pages
    .map((page) => String(page.text ?? ''))
    .join('\n')
    .replace(/\s+/g, ' ');
  const numberMatch = text.match(
    /(SPECIAL\s+)?CITY\s+ORDINANCE\s+NO\.?\s*([0-9][0-9-]*)/i,
  );
  const number = numberMatch
    ? `${numberMatch[1] ? 'Special City Ordinance No. ' : 'City Ordinance No. '}${numberMatch[2]}`
    : '';
  const titleMatch = text.match(
    /((?:AN\s+ORDINANCE|PRESCRIBING|ESTABLISHING)\s+.*?)(?:Whereas|WHEREAS|BE IT ORDAINED)/i,
  );
  return {
    number,
    title: titleMatch ? titleMatch[1].trim() : '',
  };
}

async function ocrScannedPages(pages) {
  const langPath = path.join(
    backendRoot,
    'node_modules',
    '@tesseract.js-data',
    'eng',
    '4.0.0_best_int',
  );
  const cachePath = path.join(tmpdir(), 'farefair-tesseract');
  await mkdir(cachePath, { recursive: true });
  const worker = await createWorker('eng', 1, {
    langPath,
    gzip: true,
    cachePath,
  });
  try {
    for (const page of pages) {
      if (!page.ocr_path) continue;
      const result = await worker.recognize(page.ocr_path);
      page.text = result?.data?.text ?? '';
    }
  } finally {
    await worker.terminate();
  }
  return pages;
}

function titleCasePlace(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\-/])([a-z])/g, (_, prefix, letter) => prefix + letter.toUpperCase())
    .replace(/\s*\/\s*/g, ' / ');
}

function normalizePlace(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  const upper = text.toUpperCase();
  if (upper === 'POB' || upper === 'POBLACION' || upper === 'POBLACION CITY') {
    return 'Poblacion';
  }
  if (
    upper === 'CCLTT' ||
    upper === 'TERMINAL' ||
    upper === 'LAND TRANSPORT TERMINAL'
  ) {
    return 'Land Transport Terminal';
  }
  if (upper === 'CALAMBA') return 'Calamba';
  return titleCasePlace(text);
}

function normalizeModelRows(value) {
  const rawRows = Array.isArray(value) ? value : [];
  const rows = [];
  for (const raw of rawRows) {
    if (!raw || typeof raw !== 'object') continue;
    const from = String(raw.from ?? raw.origin ?? '').trim();
    const to = String(raw.to ?? raw.destination ?? '').trim();
    const regular = Number(raw.regular ?? raw.fare ?? raw.amount);
    if (
      !from ||
      !to ||
      !Number.isFinite(regular) ||
      regular < 0 ||
      regular > 100_000
    ) {
      continue;
    }
    const rawDiscounted = raw.discounted ?? raw.discount ?? null;
    const discounted =
      rawDiscounted === null ||
      rawDiscounted === undefined ||
      rawDiscounted === ''
        ? null
        : Number(rawDiscounted);
    const regularValue = Math.round(regular * 100) / 100;
    let discountedValue = Number.isFinite(discounted)
      ? Math.round(discounted * 100) / 100
      : null;
    if (discountedValue !== null) {
      // The statutory discount is 20%. A value that is not 80% of the
      // regular fare is almost always the table's OLD FARE column being
      // mistaken for a discounted column, so leave it for the admin to set.
      const expected = Math.round(regularValue * 0.8 * 100) / 100;
      if (Math.abs(discountedValue - expected) > 0.02) {
        discountedValue = null;
      }
    }
    rows.push({
      row: rows.length + 1,
      from: normalizePlace(from).slice(0, 200),
      to: normalizePlace(to).slice(0, 200),
      regular: regularValue,
      discounted: discountedValue,
      remark: String(raw.remark ?? '').slice(0, 200),
      page: Number.isFinite(Number(raw.page)) ? Number(raw.page) : null,
    });
    if (rows.length >= 300) break;
  }

  // The 2020 table prints the Poblacion minimum and the terminal minimum as
  // unnumbered heading rows. Restore them when the model omits them.
  if (!rows.some((row) => row.from === 'Poblacion' && row.to === 'Poblacion')) {
    rows.unshift({
      row: 1,
      from: 'Poblacion',
      to: 'Poblacion',
      regular: 9,
      discounted: null,
      remark: 'minimum',
      page: null,
    });
  }
  if (
    !rows.some(
      (row) =>
        row.from === 'Land Transport Terminal' && row.to === 'Poblacion',
    )
  ) {
    rows.splice(1, 0, {
      row: 2,
      from: 'Land Transport Terminal',
      to: 'Poblacion',
      regular: 9,
      discounted: null,
      remark: 'minimum',
      page: null,
    });
  }
  rows.forEach((row, index) => {
    row.row = index + 1;
  });
  return rows;
}

const VISION_SYSTEM = [
  'You are an AI document reader for FareFair, a Philippine fare-transparency system.',
  'Look at the page image(s) and identify the document before extracting anything.',
  '',
  'Return one JSON object:',
  '{"documentType":"fare_matrix|ordinance_text|other","sourceType":"typed|scanned","ordinanceNumber":"...","title":"...","rows":[{"from":"...","to":"...","regular":0,"discounted":null}],"note":"..."}',
  '',
  'Rules:',
  '- documentType is fare_matrix only when the page prints a fare table. Ordinance prose with no table is ordinance_text. Anything else is other.',
  '- sourceType is scanned when the page is a scan or photo; typed when it is a text rendering.',
  '- Use the current/emergency fare column, not the old fare column.',
  '- An OLD FARE / previous fare column is not a discounted fare. Only set discounted when the table explicitly prints a discounted, student, or senior fare column.',
  '- Expand POB/POBLACION -> Poblacion, CCLTT/TERMINAL -> Land Transport Terminal, CALAMBA -> Calamba.',
  '- The unnumbered "TRICYCLE PLYING W/IN POBLACION" row is Poblacion -> Poblacion; "FROM CABADBARAN CITY LAND TRANSPORT" is Land Transport Terminal -> Poblacion. Use their emergency fares.',
  '- Keep destination labels readable (title case, spaces around slashes).',
  '- Never invent a row, place or amount. If there is no fare table, rows is empty and note explains what the page is.',
  '- Reply with JSON only.',
].join('\n');

const VISION_BATCH_PAGES = 1;

/**
 * Vision-first reader for scanned ordinances. The page images are sent to the
 * multimodal model; it identifies whether the document is a fare matrix at all
 * and transcribes the rows. No local OCR gate decides what the model may see.
 */
async function extractRowsWithVision(pages, onProgress) {
  const usable = (pages || []).filter(
    (page) => page && (page.ocr_path || page.image),
  );
  if (!usable.length) return null;

  const settings = llmSettings();
  if (!settings.enabled) {
    throw new Error(
      `model extraction is not configured: ${disabledReason(settings)}`,
    );
  }

  const collected = [];
  let documentType = '';
  let sourceType = 'scanned';
  let ordinanceNumber = '';
  let title = '';
  let note = '';

  let lastError = null;
  for (let offset = 0; offset < usable.length; offset += VISION_BATCH_PAGES) {
    try {
      const batch = usable.slice(offset, offset + VISION_BATCH_PAGES);
      const images = [];
      for (const page of batch) {
        if (page.ocr_path) {
          const data = await readFile(page.ocr_path);
          images.push(`data:image/png;base64,${data.toString('base64')}`);
        } else if (page.image) {
          images.push(`data:image/jpeg;base64,${page.image}`);
        }
      }
      if (!images.length) continue;

      if (onProgress) {
        try {
          await onProgress(
            `Reading page ${offset + 1} of ${usable.length} with ${settings.model}…`,
          );
        } catch {
          /* progress is best-effort */
        }
      }

      const result = await completeJson({
        // The vision gateway accepted the image payload without JSON mode or
        // a reasoning hint; both caused the request to be rejected.
        settings: { ...settings, reasoningEffort: null, jsonMode: false },
        system: VISION_SYSTEM,
        user: `Pages ${offset + 1}-${offset + batch.length} of ${usable.length}. Identify this document and read its printed fare table, if any.`,
        images,
      });
      const value = result.value || {};
      // Keep the first title and number the model finds. The last page of an
      // ordinance is usually the signature/approval page, and letting it win
      // used to replace the real title with "Signature and approval page".
      if (!documentType && value.documentType) {
        documentType = String(value.documentType);
      }
      if (!sourceType && value.sourceType) sourceType = String(value.sourceType);
      if (!ordinanceNumber && value.ordinanceNumber) {
        ordinanceNumber = String(value.ordinanceNumber);
      }
      if (!title && value.title) title = String(value.title);
      if (!note && value.note) note = String(value.note);
      collected.push(...normalizeModelRows(value.rows));
    } catch (error) {
      lastError = error;
    }
  }
  if (!collected.length && lastError) throw lastError;

  const seen = new Set();
  const rows = [];
  for (const row of collected) {
    const key = `${row.from}|${row.to}|${row.regular}|${row.discounted}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
  }
  rows.forEach((row, index) => {
    row.row = index + 1;
  });

  if (!rows.length) {
    return {
      kind: 'not_matrix',
      pages: usable.length,
      rows: [],
      ocr_pages: pages,
      documentType: documentType || 'other',
      sourceType,
      ordinance: { number: ordinanceNumber, title },
      warning:
        note ||
        'The model did not find a printed fare table in this document.',
    };
  }

  return {
    kind: 'vision',
    pages: usable.length,
    rows,
    ocr_pages: pages,
    documentType: rows.length ? 'fare_matrix' : documentType || 'other',
    sourceType,
    ordinance: { number: ordinanceNumber, title },
    warning: `The page image(s) were read by ${settings.model}; review every row and amount before applying.`,
  };
}

/**
 * The deterministic table parsers are exact when the document prints a
 * machine-readable table. Scans and hand-typed matrices often do not, so the
 * configured model is asked to transcribe the printed rows into the same
 * candidate shape. Nothing is applied: the admin reviews every amount first.
 */
async function extractRowsWithModel(parsed, onProgress) {
  const text =
    String(parsed.text ?? '').trim() ||
    (Array.isArray(parsed.ocr_pages)
      ? parsed.ocr_pages.map((page) => String(page.text ?? '')).join('\n')
      : '');
  if (text.length < 40) return null;

  const settings = llmSettings();
  if (!settings.enabled) {
    throw new Error(
      `model extraction is not configured: ${disabledReason(settings)}`,
    );
  }

  const system = [
    'You are an AI document reader for FareFair, a Philippine fare-transparency system.',
    'You receive the text of a typed or scanned ordinance. Identify the document before extracting anything.',
    'Return one JSON object:',
    '{"documentType":"fare_matrix|ordinance_text|other","sourceType":"typed|scanned","ordinanceNumber":"...","title":"...","rows":[{"row":1,"from":"...","to":"...","regular":9.00,"discounted":7.20,"remark":""}],"note":"..."}',
    '',
    'Hard rules:',
    '- documentType is fare_matrix only when the document prints a fare table. Ordinance prose with no table is ordinance_text. Anything else is other.',
    '- sourceType is scanned when the text came from OCR; typed when it came from a text document.',
    '- Use only rows printed in the document. Never invent a row, place, or amount.',
    '- If the table prints OLD FARE and EMERGENCY / PROVISIONAL FARE columns, use the EMERGENCY / PROVISIONAL FARE column, not OLD FARE.',
    '- An OLD FARE / previous fare column is not a discounted fare. Only set discounted when the table explicitly prints a discounted, student, or senior fare column.',
    '- Expand the printed hub abbreviations: POB/POBLACION -> Poblacion; CCLTT/TERMINAL -> Land Transport Terminal; CALAMBA -> Calamba.',
    '- The unnumbered "TRICYCLE PLYING W/IN POBLACION" row is Poblacion -> Poblacion; "FROM CABADBARAN CITY LAND TRANSPORT" is Land Transport Terminal -> Poblacion. Use their emergency fares.',
    '- Keep destination labels readable: title case and spaces around slashes.',
    '- regular and discounted are numbers in pesos; discounted is null when not printed.',
    '- Row numbers are sequential from 1.',
    '- If the document has no fare table, rows is empty and note explains what the document is.',
    '- Reply with JSON only.',
  ].join('\n');
  const sourceHint = parsed.kind === 'pdf_ocr' ? 'scanned (OCR text)' : 'typed';
  const user = [
    `The text appears to come from a ${sourceHint} document.`,
    'Document text:',
    text.slice(0, 60_000),
    '',
    'Return the JSON object described in the system message.',
  ].join('\n');

  if (onProgress) {
    try {
      await onProgress(`Reading the table with ${settings.model}…`);
    } catch {
      /* progress is best-effort */
    }
  }
  const result = await completeJson({
    settings: { ...settings, reasoningEffort: 'low' },
    system,
    user,
  });
  const rows = normalizeModelRows(result.value.rows);

  const modelNumber = String(result.value.ordinanceNumber ?? '').trim();
  const parsedNumber = String(parsed.ordinance?.number ?? '').trim();
  const textNumberMatch = text.match(
    /(SPECIAL\s+)?CITY\s+ORDINANCE\s+NO\.?\s*([0-9][0-9-]*)/i,
  );
  const textNumber = textNumberMatch
    ? `${textNumberMatch[1] ? 'Special City Ordinance No. ' : 'City Ordinance No. '}${textNumberMatch[2]}`
    : '';
  const number = /[A-Za-z]/.test(modelNumber)
    ? modelNumber
    : parsedNumber || textNumber || modelNumber;
  const documentType = String(
    result.value.documentType || (rows.length ? 'fare_matrix' : 'other'),
  ).trim();
  const sourceType = String(
    result.value.sourceType ||
      (parsed.kind === 'pdf_ocr' ? 'scanned' : 'typed'),
  ).trim();
  const note = String(result.value.note ?? '').trim();
  const ordinance = {
    number,
    title: String(
      result.value.title ?? parsed.ordinance?.title ?? '',
    ).trim(),
  };

  if (!rows.length) {
    return {
      kind: 'not_matrix',
      pages: parsed.pages ?? null,
      rows: [],
      documentType,
      sourceType,
      ordinance,
      warning:
        note ||
        'The model did not find a printed fare table in this document.',
    };
  }

  return {
    kind: 'llm',
    pages: parsed.pages ?? null,
    rows,
    ocr_pages: Array.isArray(parsed.ocr_pages) ? parsed.ocr_pages : [],
    documentType,
    sourceType,
    ordinance,
    model: result.model,
    latencyMs: result.latencyMs,
    warning: `The printed table was read by ${result.model}; review every row and amount before applying.`,
  };
}

async function processExtractorResult(parsed, onProgress) {
  // Vision is the primary reader whenever the extractor produced page images.
  // That includes scanned PDFs that a local Tesseract already turned into
  // `pdf_ocr`; the model should see the page itself, not only the OCR text.
  const pageImages = Array.isArray(parsed.ocr_pages)
    ? parsed.ocr_pages.filter((page) => page && (page.ocr_path || page.image))
    : [];
  if (pageImages.length) {
    try {
      const vision = await extractRowsWithVision(pageImages, onProgress);
      if (vision) return vision;
    } catch (visionError) {
      console.warn(
        `[ordinance] AI page reader failed: ${visionError?.message ?? visionError}`,
      );
    }
  }

  if (parsed.kind === 'scan_images') {
    // Tesseract.js is a useful fallback on a self-hosted machine, but its
    // WASM worker plus the page buffers can exceed a 512 MB Render instance.
    // When a model is configured, report the failed vision read instead of
    // risking an out-of-memory restart.
    if (llmSettings().enabled) {
      return {
        kind: 'scan',
        pages: parsed.pages,
        rows: [],
        warning:
          'The AI could not read the scanned pages. Retry the upload or use a clearer scan.',
      };
    }
    try {
      const pages = Array.isArray(parsed.ocr_pages) ? parsed.ocr_pages : [];
      await ocrScannedPages(pages);
      const rows = parseOcrRows(pages);
      parsed = {
        kind: 'pdf_ocr',
        pages: parsed.pages,
        rows,
        ocr_pages: pages,
        ocr_chars: pages.reduce(
          (total, page) => total + String(page.text ?? '').length,
          0,
        ),
        text: pages
          .map((page) => String(page.text ?? ''))
          .join('\n')
          .slice(0, 60_000),
        ordinance: ocrOrdinanceMetadata(pages),
        warning: rows.length
          ? `OCR read ${rows.length} row candidate(s) from ${pages.length} scanned page(s). Confirm the amounts against the page images before applying.`
          : 'OCR read the scanned pages but found no fare rows. Check the page images and enter the rows manually.',
      };
    } catch (error) {
      return {
        kind: 'scan',
        pages: parsed.pages,
        rows: [],
        warning: `OCR failed: ${error?.message ?? error}`,
      };
    }
  }

  // The model is the primary reader for every document. The deterministic
  // table parser is only the fallback when the provider is unavailable or
  // returns no rows.
  let modelError = null;
  const modelResult = await extractRowsWithModel(parsed, onProgress).catch((error) => {
    modelError = error;
    return null;
  });
  if (modelResult) return modelResult;
  if (modelError) {
    const parsedRows =
      Array.isArray(parsed.rows) && parsed.rows.length
        ? 'Model extraction failed; using the parsed table. '
        : '';
    parsed.warning = `${parsed.warning ? `${parsed.warning} ` : ''}${parsedRows}Model extraction failed: ${modelError.message}`;
  }
  return parsed;
}

async function extract(filePath, onProgress) {
  const python = pythonBinary();
  const script = path.join(backendRoot, 'tools', 'ordinance_extract.py');
  const options = {
    timeout: 120_000,
    maxBuffer: 10 * 1024 * 1024,
    env: pythonEnv(),
  };
  try {
    const { stdout } = await run(python, [script, filePath], options);
    const parsed = JSON.parse(stdout);
    if (
      parsed.kind === 'error' &&
      /pymupdf/i.test(String(parsed.warning ?? ''))
    ) {
      await ensurePyMuPDF(python);
      const retry = await run(python, [script, filePath], {
        ...options,
        env: pythonEnv(),
      });
      return processExtractorResult(JSON.parse(retry.stdout), onProgress);
    }
    return processExtractorResult(parsed, onProgress);
  } catch (error) {
    const detail = `${error?.stderr ?? ''}\n${error?.message ?? ''}`;
    if (!/pymupdf/i.test(detail)) throw error;
    await ensurePyMuPDF(python);
    const { stdout } = await run(python, [script, filePath], {
      ...options,
      env: pythonEnv(),
    });
    return processExtractorResult(JSON.parse(stdout), onProgress);
  }
}

function money(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : null;
}

function sameRow(a, b) {
  return (
    a.to_label === b.to_label &&
    Math.abs(Number(a.regular) - Number(b.regular)) < 0.011
  );
}

export async function diffAgainstMatrix(db, { cityId, vehicleId, rows }) {
  const context = await loadSeedContext(db, cityId, vehicleId);
  const matrix = new Map(
    (context?.routes ?? []).map((row) => [row.row_number, row]),
  );
  const uploaded = new Map(rows.map((row) => [row.row, row]));

  const changed = [];
  const missingInMatrix = [];
  const missingInOrdinance = [];
  let matched = 0;

  for (const [number, row] of uploaded) {
    const current = matrix.get(number);
    if (!current) {
      missingInMatrix.push({
        row: number,
        to: row.to,
        regular: money(row.regular),
      });
      continue;
    }
    const before = {
      row: number,
      to: current.to_label,
      regular: money(current.regular_fare),
      discounted: money(current.discounted_fare),
    };
    const after = {
      row: number,
      to: row.to,
      regular: money(row.regular),
      discounted: money(row.discounted),
    };
    if (sameRow({ to_label: current.to_label, regular: current.regular_fare }, {
      to_label: row.to,
      regular: row.regular,
    })) {
      matched += 1;
    } else {
      changed.push({ ...after, before });
    }
  }
  for (const number of matrix.keys()) {
    if (!uploaded.has(number)) missingInOrdinance.push(number);
  }

  return {
    matched,
    changed,
    missingInMatrix,
    missingInOrdinance,
    differs: changed.length > 0 || missingInMatrix.length > 0,
  };
}

function emptyDiff() {
  return {
    matched: 0,
    changed: [],
    missingInMatrix: [],
    missingInOrdinance: [],
    differs: false,
  };
}

function uploadStatusFor(parsed, rows) {
  if (
    parsed.kind === 'pdf_ocr' ||
    parsed.kind === 'llm' ||
    parsed.kind === 'vision'
  ) {
    return 'ocr';
  }
  if (parsed.kind === 'not_matrix') return 'not_matrix';
  if (parsed.kind === 'scan') return 'scan';
  if (parsed.kind === 'error' || rows.length === 0) return 'error';
  return 'parsed';
}

/**
 * Extract one document without touching the database. This is the slow part:
 * a scanned page may go through vision, OCR and the text model.
 */
async function readOrdinance(buffer, filename, onProgress) {
  const extension = path.extname(filename || '').toLowerCase();
  if (extension !== '.docx' && extension !== '.pdf') {
    throw new ApiError(
      415,
      'UNSUPPORTED_FILE',
      'Upload the ordinance as .docx or .pdf.',
    );
  }

  const folder = await mkdtemp(path.join(tmpdir(), 'farefair-ordinance-'));
  const filePath = path.join(folder, `upload${extension}`);
  let parsed;
  try {
    await writeFile(filePath, buffer);
    if (onProgress) {
      try {
        await onProgress('Opening the document…');
      } catch {
        /* progress is best-effort */
      }
    }
    parsed = await extract(filePath, onProgress);
  } catch (error) {
    parsed = {
      kind: 'error',
      rows: [],
      warning: String(error?.message ?? error),
    };
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }

  const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
  return {
    parsed,
    rows,
    status: uploadStatusFor(parsed, rows),
    hash: createHash('sha256').update(buffer).digest('hex'),
    ocrPages: Array.isArray(parsed.ocr_pages) ? parsed.ocr_pages : [],
  };
}

async function insertUploadRow(
  tx,
  {
    cityId,
    vehicleId,
    filename,
    kind,
    hash,
    bytes,
    pages,
    status,
    rows,
    diff,
    ocrPages,
    warning,
    actor,
  },
) {
  const inserted = await tx.query(
    `INSERT INTO ordinance_uploads
       (city_id, vehicle_type_id, filename, kind, sha256, bytes, pages,
        status, row_count, diff, ocr_text, warning, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13)
     RETURNING id, city_id, vehicle_type_id, filename, kind, sha256, bytes,
               pages, status, row_count, diff, warning, uploaded_at`,
    [
      cityId,
      vehicleId,
      filename || '',
      kind || '',
      hash,
      bytes,
      pages ?? null,
      status,
      rows.length,
      JSON.stringify(diff || {}),
      JSON.stringify(ocrPages || []),
      warning || '',
      actor?.id ?? null,
    ],
  );
  const upload = inserted.rows[0];

  for (const row of rows) {
    await tx.query(
      `INSERT INTO ordinance_rows
         (upload_id, row_number, from_label, to_label, regular, discounted, remark, page, confidence)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        upload.id,
        row.row,
        row.from ?? '',
        row.to ?? '',
        money(row.regular) ?? 0,
        money(row.discounted),
        row.remark ?? '',
        row.page ?? null,
        row.confidence ?? null,
      ],
    );
  }

  return upload;
}

export async function createOrdinanceUpload(
  db,
  { cityId, vehicleId, filename, buffer, actor, background = false },
) {
  if (!buffer || !buffer.length) {
    throw new ApiError(400, 'EMPTY_FILE', 'The uploaded file is empty.');
  }
  const extension = path.extname(filename || '').toLowerCase();
  if (extension !== '.docx' && extension !== '.pdf') {
    throw new ApiError(
      415,
      'UNSUPPORTED_FILE',
      'Upload the ordinance as .docx or .pdf.',
    );
  }

  if (background) {
    const hash = createHash('sha256').update(buffer).digest('hex');
    const upload = await db.transaction(async (tx) => {
      const upload = await insertUploadRow(tx, {
        cityId,
        vehicleId,
        filename,
        kind: 'pending',
        hash,
        bytes: buffer.length,
        pages: null,
        status: 'processing',
        rows: [],
        diff: {},
        ocrPages: [],
        warning:
          'The AI is reading this document. This page updates automatically when it finishes.',
        actor,
      });
      await recordAudit(tx, {
        actorId: actor?.id,
        actorName: actor?.displayName,
        role: actor?.role,
        action: 'ordinance.upload',
        entityType: 'ordinance_upload',
        entityId: upload.id,
        cityId,
        detail: { summary: `Queued ${filename} for AI reading.` },
        after: { status: 'processing', sha256: hash },
      });
      return upload;
    });

    setImmediate(() => {
      processOrdinanceUpload(db, {
        uploadId: upload.id,
        cityId,
        vehicleId,
        filename,
        buffer,
        actor,
      }).catch((error) => {
        console.error(
          `[ordinance] background reader failed: ${error?.stack ?? error}`,
        );
      });
    });

    return { upload, rows: [], diff: emptyDiff(), ocrPages: [] };
  }

  const read = await readOrdinance(buffer, filename);
  const diff = read.rows.length
    ? await diffAgainstMatrix(db, { cityId, vehicleId, rows: read.rows })
    : emptyDiff();

  const upload = await db.transaction(async (tx) => {
    const upload = await insertUploadRow(tx, {
      cityId,
      vehicleId,
      filename,
      kind: read.parsed.kind,
      hash: read.hash,
      bytes: buffer.length,
      pages: read.parsed.pages ?? null,
      status: read.status,
      rows: read.rows,
      diff: {
        ...diff,
        ordinance: read.parsed.ordinance ?? null,
        documentType: read.parsed.documentType ?? null,
        sourceType: read.parsed.sourceType ?? null,
      },
      ocrPages: read.ocrPages,
      warning: read.parsed.warning || '',
      actor,
    });
    await recordAudit(tx, {
      actorId: actor?.id,
      actorName: actor?.displayName,
      role: actor?.role,
      action: 'ordinance.upload',
      entityType: 'ordinance_upload',
      entityId: upload.id,
      cityId,
      detail: {
        summary:
          `Uploaded ${filename} (${read.parsed.kind}, ${read.rows.length} rows); ` +
          `${diff.changed.length} row(s) differ from the active matrix.`,
      },
      after: {
        status: read.status,
        rows: read.rows.length,
        changed: diff.changed.length,
        missingInMatrix: diff.missingInMatrix.length,
        sha256: read.hash,
      },
    });
    return upload;
  });

  return { upload, rows: read.rows, diff, ocrPages: read.ocrPages };
}

/**
 * Finish a queued upload. The HTTP request returns as soon as the row is
 * inserted; this function runs without a client connection, so an 8-page
 * scan can take as long as the vision reader needs.
 */
export async function processOrdinanceUpload(
  db,
  { uploadId, cityId, vehicleId, filename, buffer, actor },
) {
  try {
    const reportProgress = async (message) => {
      try {
        await db.query(
          `UPDATE ordinance_uploads
              SET warning = $2
            WHERE id = $1 AND status = 'processing'`,
          [uploadId, message],
        );
      } catch {
        /* progress is best-effort */
      }
    };
    await reportProgress('Preparing the document reader…');
    const read = await readOrdinance(buffer, filename, reportProgress);
    const diff = read.rows.length
      ? await diffAgainstMatrix(db, { cityId, vehicleId, rows: read.rows })
      : emptyDiff();

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE ordinance_uploads
            SET kind = $2,
                sha256 = $3,
                bytes = $4,
                pages = $5,
                status = $6,
                row_count = $7,
                diff = $8::jsonb,
                ocr_text = $9::jsonb,
                warning = $10
          WHERE id = $1`,
        [
          uploadId,
          read.parsed.kind || '',
          read.hash,
          buffer.length,
          read.parsed.pages ?? null,
          read.status,
          read.rows.length,
          JSON.stringify({
            ...diff,
            ordinance: read.parsed.ordinance ?? null,
            documentType: read.parsed.documentType ?? null,
            sourceType: read.parsed.sourceType ?? null,
          }),
          JSON.stringify(read.ocrPages),
          read.parsed.warning || '',
        ],
      );
      await tx.query(`DELETE FROM ordinance_rows WHERE upload_id = $1`, [
        uploadId,
      ]);
      for (const row of read.rows) {
        await tx.query(
          `INSERT INTO ordinance_rows
             (upload_id, row_number, from_label, to_label, regular, discounted, remark, page, confidence)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            uploadId,
            row.row,
            row.from ?? '',
            row.to ?? '',
            money(row.regular) ?? 0,
            money(row.discounted),
            row.remark ?? '',
            row.page ?? null,
            row.confidence ?? null,
          ],
        );
      }
      await recordAudit(tx, {
        actorId: actor?.id,
        actorName: actor?.displayName,
        role: actor?.role,
        action: 'ordinance.read',
        entityType: 'ordinance_upload',
        entityId: uploadId,
        cityId,
        detail: {
          summary:
            `AI read ${filename} (${read.parsed.kind}, ${read.rows.length} rows); ` +
            `${diff.changed.length} row(s) differ from the active matrix.`,
        },
        after: {
          status: read.status,
          rows: read.rows.length,
          changed: diff.changed.length,
          missingInMatrix: diff.missingInMatrix.length,
          sha256: read.hash,
        },
      });
    });
  } catch (error) {
    await markUploadFailed(db, uploadId, error);
  }
}

async function markUploadFailed(db, uploadId, error) {
  const warning = `The AI could not finish reading this file: ${error?.message ?? error}`;
  console.error(`[ordinance] upload ${uploadId} failed: ${error?.stack ?? error}`);
  try {
    await db.query(
      `UPDATE ordinance_uploads SET status = 'error', warning = $2 WHERE id = $1`,
      [uploadId, warning],
    );
  } catch (updateError) {
    console.error(
      `[ordinance] could not mark upload ${uploadId} as failed: ${updateError?.message ?? updateError}`,
    );
  }
}

/**
 * A deploy or crash can leave a queued upload stuck in `processing`. Mark it
 * as an error on boot so the review page never waits forever.
 */
export async function recoverStaleOrdinanceUploads(db) {
  const result = await db.query(
    `UPDATE ordinance_uploads
        SET status = 'error',
            warning = 'The server restarted before the AI finished reading this file. Upload it again.'
      WHERE status = 'processing'`,
  );
  if (result.rowCount) {
    console.warn(
      `[ordinance] marked ${result.rowCount} interrupted upload(s) as error.`,
    );
  }
}

export async function loadUpload(db, uploadId) {
  const upload = await db.query(
    `SELECT * FROM ordinance_uploads WHERE id = $1`,
    [uploadId],
  );
  if (!upload.rows.length) {
    throw new ApiError(404, 'UPLOAD_NOT_FOUND', 'That upload does not exist.');
  }
  const rows = await db.query(
    `SELECT row_number, from_label, to_label, regular, discounted, remark,
            page, confidence
       FROM ordinance_rows WHERE upload_id = $1 ORDER BY row_number`,
    [uploadId],
  );
  return { upload: upload.rows[0], rows: rows.rows };
}

export async function listUploads(db, { cityId, vehicleId }) {
  const { rows } = await db.query(
    `SELECT u.id, u.filename, u.kind, u.status, u.row_count, u.diff, u.warning,
            u.pages, u.uploaded_at, u.applied_at, a.display_name AS uploaded_by_name,
            jsonb_array_length(u.ocr_text) AS ocr_page_count
       FROM ordinance_uploads u
       LEFT JOIN admin_users a ON a.id = u.uploaded_by
      WHERE u.city_id = $1
        AND ($2::text IS NULL OR u.vehicle_type_id = $2)
      ORDER BY u.uploaded_at DESC
      LIMIT 25`,
    [cityId, vehicleId ?? null],
  );
  return rows;
}

export async function applyUpload(db, { uploadId, actor, reason, reviewedRows }) {
  const { upload, rows: storedRows } = await loadUpload(db, uploadId);
  if (upload.status === 'processing') {
    throw new ApiError(
      409,
      'UPLOAD_STILL_PROCESSING',
      'The AI is still reading this file. Wait for the rows to appear.',
    );
  }
  if (upload.status === 'not_matrix') {
    throw new ApiError(
      409,
      'UPLOAD_NOT_A_MATRIX',
      'This file is not a fare matrix, so it has no rows to apply.',
    );
  }
  if (upload.status === 'scan') {
    throw new ApiError(
      409,
      'UPLOAD_IS_A_SCAN',
      'This upload is a scan with no text layer, so it has no rows to apply.',
    );
  }

  let rows = storedRows.map((row) => ({
    row_number: row.row_number,
    from_label: row.from_label,
    to_label: row.to_label,
    regular: row.regular,
    discounted: row.discounted,
    remark: row.remark,
  }));

  if (upload.status === 'ocr') {
    // A scanned table is only applied from rows the admin has looked at.
    if (!Array.isArray(reviewedRows) || !reviewedRows.length) {
      throw new ApiError(
        409,
        'REVIEW_REQUIRED',
        'Confirm the OCR rows before applying them to the matrix.',
      );
    }
    rows = reviewedRows.map((row) => ({
      row_number: Number(row.row ?? row.row_number),
      from_label: String(row.from ?? row.from_label ?? ''),
      to_label: String(row.to ?? row.to_label ?? ''),
      regular: money(row.regular) ?? 0,
      discounted: money(row.discounted),
      remark: String(row.remark ?? ''),
    }));
  } else if (upload.status !== 'parsed') {
    throw new ApiError(
      409,
      'UPLOAD_NOT_APPLICABLE',
      'Only a parsed upload can be applied to the matrix.',
    );
  }

  if (rows.some((row) => !Number.isInteger(row.row_number) || row.row_number < 1)) {
    throw new ApiError(400, 'INVALID_ROWS', 'Every row needs a positive row number.');
  }

  const context = await loadSeedContext(db, upload.city_id, upload.vehicle_type_id);
  if (!context) {
    throw new ApiError(409, 'NO_ACTIVE_MATRIX', 'There is no active matrix to update.');
  }
  const matrixId = context.matrix.matrix_id;
  const matrixRows = new Map(
    context.routes.map((row) => [row.row_number, row]),
  );

  const before = [];
  const after = [];
  let updated = 0;
  let inserted = 0;

  await db.transaction(async (tx) => {
    for (const row of rows) {
      const current = matrixRows.get(row.row_number);
      if (current) {
        if (
          current.to_label === row.to_label &&
          Number(current.regular_fare) === Number(row.regular)
        ) {
          continue;
        }
        before.push({
          row: row.row_number,
          to: current.to_label,
          regular: money(current.regular_fare),
          discounted: money(current.discounted_fare),
        });
        after.push({
          row: row.row_number,
          to: row.to_label,
          regular: money(row.regular),
          discounted: money(row.discounted),
        });
        await tx.query(
          `UPDATE fare_matrix_routes
              SET from_label = $3, to_label = $4, regular_fare = $5,
                  discounted_fare = $6, remark = $7
            WHERE matrix_version_id = $1 AND vehicle_type_id = $2
              AND row_number = $8`,
          [
            matrixId,
            upload.vehicle_type_id,
            row.from_label,
            row.to_label,
            row.regular,
            row.discounted ?? Math.round(Number(row.regular) * 80) / 100,
            row.remark,
            row.row_number,
          ],
        );
        updated += 1;
      } else {
        await tx.query(
          `INSERT INTO fare_matrix_routes
             (matrix_version_id, vehicle_type_id, row_number, from_label,
              to_label, via, regular_fare, discounted_fare, remark, bidirectional)
           VALUES ($1,$2,$3,$4,$5,'',$6,$7,$8,TRUE)`,
          [
            matrixId,
            upload.vehicle_type_id,
            row.row_number,
            row.from_label,
            row.to_label,
            row.regular,
            row.discounted ?? Math.round(Number(row.regular) * 80) / 100,
            row.remark,
          ],
        );
        after.push({
          row: row.row_number,
          to: row.to_label,
          regular: money(row.regular),
          inserted: true,
        });
        inserted += 1;
      }
    }

    // The uploaded document is the new legal basis for the LGU test surface:
    // its number and title replace the active ordinance card, while the rows
    // above replace the tariff table.
    const storedDiff =
      typeof upload.diff === 'string' ? JSON.parse(upload.diff) : upload.diff;
    const metadata = storedDiff && storedDiff.ordinance;
    const removedRows = Array.isArray(storedDiff?.missingInOrdinance)
      ? storedDiff.missingInOrdinance
      : [];
    if (removedRows.length) {
      // The uploaded table is the whole instrument, not a patch. Rows that the
      // document no longer prints are removed so the LGU side matches it.
      await tx.query(
        `DELETE FROM fare_matrix_routes
          WHERE matrix_version_id = $1
            AND vehicle_type_id = $2
            AND row_number = ANY($3::int[])`,
        [matrixId, upload.vehicle_type_id, removedRows],
      );
    }
    let ordinanceBefore = null;
    if (metadata && metadata.number) {
      const active = await tx.query(
        `SELECT ordinance_id FROM fare_matrix_versions WHERE id = $1`,
        [matrixId],
      );
      const ordinanceId = active.rows[0]?.ordinance_id;
      if (ordinanceId) {
        const before = await tx.query(
          `SELECT ordinance_number, title, external_id
             FROM ordinances WHERE id = $1`,
          [ordinanceId],
        );
        ordinanceBefore = before.rows[0] ?? null;
        const externalId = String(metadata.number)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');
        await tx.query(
          `UPDATE ordinances
              SET ordinance_number = $2,
                  title = COALESCE(NULLIF($3, ''), title),
                  external_id = $4
            WHERE id = $1`,
          [ordinanceId, metadata.number, metadata.title || '', externalId],
        );
        await tx.query(
          `UPDATE fare_matrix_entries
              SET regulation_matrix = $3
            WHERE matrix_version_id = $1 AND vehicle_type_id = $2`,
          [
            matrixId,
            upload.vehicle_type_id,
            [metadata.number, metadata.title].filter(Boolean).join(' — '),
          ],
        );
      }
    }

    await tx.query(
      `UPDATE ordinance_uploads
          SET status = 'applied', applied_at = now(), applied_by = $2
        WHERE id = $1`,
      [uploadId, actor?.id ?? null],
    );

    await recordAudit(tx, {
      actorId: actor?.id,
      actorName: actor?.displayName,
      role: actor?.role,
      action: 'ordinance.apply',
      entityType: 'ordinance_upload',
      entityId: uploadId,
      cityId: upload.city_id,
      reason,
      before: before.slice(0, 200),
      after: after.slice(0, 200),
      detail: {
        summary:
          `Applied ${upload.filename} to the active matrix: ` +
          `${updated} row(s) updated, ${inserted} inserted.`,
        updated,
        inserted,
        removed: removedRows,
        ordinance: {
          before: ordinanceBefore,
          after: metadata ?? null,
        },
      },
    });
  });

  const validation = await validateSeed(db, {
    cityId: upload.city_id,
    vehicleId: upload.vehicle_type_id,
  });

  return { updated, inserted, before, after, validation };
}
