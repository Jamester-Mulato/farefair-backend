/* Fare seeds — one page, one pipeline.
 *
 *   1  Upload the ordinance
 *   2  Confirm the rows, write them to the matrix
 *   3  Validate and compile a seed
 *   4  Publish it (or roll back to an earlier one)
 *
 * The page always says what the next action is, so there is no dead end after
 * an upload and no guessing which button belongs to which step.
 */
(function () {
  'use strict';

  const FF = window.FF;
  const Api = window.FareFairApi;

  const ui = {
    vehicleId: '',
    upload: null,
    pages: [],
    notice: null,
    checks: null,
    artifacts: [],
    events: [],
    reason: '',
    busy: false,
    polling: null,
    pollTimer: null,
    pollStartedAt: 0,
    pollNextAt: 0,
    pollDelay: 2000,
    pollTimeout: 15000,
    pollError: '',
    message: null,
    loaded: false,
  };

  /* ------------------------------------------------------------------ */
  /* data                                                                */
  /* ------------------------------------------------------------------ */

  function cityId() {
    return FF.activeCityId() || 'cabadbaran';
  }

  function vehicles() {
    return FF.getVehicles(cityId()) || [];
  }

  function ensureVehicle() {
    const list = vehicles();
    if (!ui.vehicleId || !list.some((v) => v.vehicleId === ui.vehicleId)) {
      const tricycle = list.find((v) => v.vehicleId === 'tricycle');
      ui.vehicleId = tricycle ? tricycle.vehicleId : (list[0] ? list[0].vehicleId : 'tricycle');
    }
  }

  function describe(error) {
    return error && error.message ? error.message : String(error);
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function elapsedText(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
  }

  function stopPollTimer() {
    if (ui.pollTimer) {
      clearInterval(ui.pollTimer);
      ui.pollTimer = null;
    }
  }

  function updatePollStatus() {
    const target = document.getElementById('ord-loading-detail');
    if (!target) return;
    const parts = [];
    const warning = ui.upload && ui.upload.status === 'processing'
      ? String(ui.upload.warning || '').trim()
      : '';
    if (warning) parts.push(warning);
    const elapsed = Date.now() - (ui.pollStartedAt || Date.now());
    parts.push('elapsed ' + elapsedText(elapsed));
    const pageMatch = warning.match(/Reading page (\d+) of (\d+)/i);
    if (pageMatch && !ui.pollError) {
      const page = Number(pageMatch[1]);
      const pages = Number(pageMatch[2]);
      if (page > 0 && pages > page) {
        const remaining = Math.max(
          1,
          Math.round((elapsed / page) * (pages - page) / 1000),
        );
        parts.push('~' + remaining + 's left');
      }
    }
    if (ui.pollError) {
      parts.push(ui.pollError + ' retrying in ' + Math.ceil(ui.pollDelay / 1000) + 's');
    } else if (ui.pollNextAt) {
      const wait = Math.max(0, Math.ceil((ui.pollNextAt - Date.now()) / 1000));
      parts.push('next check in ' + wait + 's');
    }
    target.textContent = parts.join(' · ');
  }

  function startPoll(uploadId) {
    if (!uploadId || ui.polling === uploadId) return;
    stopPollTimer();
    ui.polling = uploadId;
    ui.pollStartedAt = Date.now();
    ui.pollNextAt = 0;
    ui.pollDelay = 2000;
    ui.pollTimeout = 15000;
    ui.pollError = '';
    ui.pollTimer = setInterval(updatePollStatus, 1000);
    updatePollStatus();
    void pollUpload(uploadId).finally(function () {
      if (ui.polling === uploadId) ui.polling = null;
      stopPollTimer();
      updatePollStatus();
    });
  }

  async function pollUpload(uploadId) {
    // The server is doing the real work in the background. Poll quickly on a
    // fast link and back off automatically when the link or the API is slow.
    for (let attempt = 0; attempt < 600; attempt += 1) {
      if (ui.polling !== uploadId) return;
      const delay = ui.pollDelay;
      ui.pollNextAt = Date.now() + delay;
      updatePollStatus();
      await sleep(delay);
      if (ui.polling !== uploadId) return;

      if (navigator.onLine === false) {
        ui.pollError = 'You are offline.';
        ui.pollDelay = 15000;
        updatePollStatus();
        continue;
      }

      const started = Date.now();
      let detail;
      try {
        detail = await Api.request(
          'GET',
          '/v1/admin/ordinance-uploads/' + encodeURIComponent(uploadId),
          undefined,
          { timeoutMs: ui.pollTimeout },
        );
      } catch (error) {
        ui.pollError = error && error.status === 0
          ? 'No connection to the API.'
          : describe(error);
        ui.pollDelay = Math.min(30000, Math.max(5000, Math.round(ui.pollDelay * 1.8)));
        ui.pollTimeout = Math.min(60000, Math.max(15000, ui.pollTimeout + 5000));
        updatePollStatus();
        continue;
      }

      const latency = Date.now() - started;
      ui.pollError = '';
      if (!detail || !detail.upload) {
        ui.pollDelay = Math.min(15000, Math.max(2500, Math.round(ui.pollDelay * 1.4)));
        updatePollStatus();
        continue;
      }

      const previousStatus = ui.upload && ui.upload.status;
      ui.upload = {
        ...(ui.upload || {}),
        ...detail.upload,
        rows: detail.rows || [],
      };
      ui.pages = detail.upload.ocr_text || [];

      if (detail.upload.status !== 'processing') {
        const status = detail.upload.status;
        const count = (detail.rows || []).length;
        await load();
        ui.message = status === 'ocr'
          ? {
              kind: 'success',
              text: 'The AI read ' + count + ' row(s). Review them below.',
            }
          : {
              kind: 'warn',
              text: detail.upload.warning ||
                ('The AI finished with status ' + status + '.'),
            };
        render();
        return;
      }

      // Stay on the same screen while the AI works. Only re-render when the
      // upload actually changes shape; otherwise just update the live status.
      if (previousStatus !== 'processing') render();
      else updatePollStatus();
      ui.pollDelay = Math.max(2000, Math.min(12000, Math.round(latency * 2 + 1500)));
      ui.pollTimeout = Math.min(60000, Math.max(15000, Math.round(latency * 4 + 8000)));
    }
    ui.message = {
      kind: 'warn',
      text: 'The AI is taking longer than expected. The server is still working; refresh this page to check again.',
    };
    render();
  }

  window.addEventListener('online', function () {
    if (!ui.polling) return;
    ui.pollError = '';
    ui.pollDelay = 2000;
    updatePollStatus();
  });

  window.addEventListener('offline', function () {
    if (!ui.polling) return;
    ui.pollError = 'You are offline.';
    ui.pollDelay = 15000;
    updatePollStatus();
  });

  function blocking(checks) {
    return (checks || []).filter((c) => !c.ok && c.blocking !== false);
  }

  function warnings(checks) {
    return (checks || []).filter((c) => !c.ok && c.blocking === false);
  }

  async function load() {
    ensureVehicle();
    const city = encodeURIComponent(cityId());
    const vehicle = encodeURIComponent(ui.vehicleId);
    ui.message = null;
    try {
      const seeds = await Api.get(
        `/v1/admin/cities/${city}/seeds?vehicleId=${vehicle}`,
      );
      ui.artifacts = seeds.artifacts || [];
      ui.events = seeds.events || [];
    } catch (error) {
      ui.artifacts = [];
      ui.events = [];
      ui.message = { kind: 'warn', text: describe(error) };
    }

    try {
      const list = await Api.get(
        `/v1/admin/cities/${city}/ordinances?vehicleId=${vehicle}`,
      );
      ui.notice = list.notice || null;
      const latest = (list.uploads || [])[0] || null;
      if (latest) {
        const detail = await Api.get(
          `/v1/admin/ordinance-uploads/${encodeURIComponent(latest.id)}`,
        );
        ui.upload = { ...latest, ...detail.upload, rows: detail.rows || [] };
        ui.pages = detail.upload.ocr_text || [];
        if (ui.upload.status === 'processing') startPoll(ui.upload.id);
      } else {
        ui.upload = null;
        ui.pages = [];
      }
    } catch (error) {
      ui.upload = null;
      ui.pages = [];
      ui.notice = null;
    }

    try {
      ui.checks = await validateRemote();
    } catch (_) {
      ui.checks = null;
    }

    ui.loaded = true;
    render();
  }

  async function validateRemote() {
    const result = await Api.post(
      `/v1/admin/cities/${encodeURIComponent(cityId())}/seeds/validate`,
      { vehicleId: ui.vehicleId },
    );
    return result.checks || [];
  }

  /* ------------------------------------------------------------------ */
  /* derived state                                                       */
  /* ------------------------------------------------------------------ */

  function publishedSeed() {
    return ui.artifacts.find((a) => a.status === 'published') || null;
  }

  function draftSeed() {
    return ui.artifacts.find((a) => a.status === 'draft') || null;
  }

  function uploadRows() {
    return (ui.upload && ui.upload.rows) || [];
  }

  function uploadDiffers() {
    const diff = (ui.upload && ui.upload.diff) || {};
    return ((diff.changed || []).length + (diff.missingInMatrix || []).length) > 0;
  }

  function steps() {
    const upload = ui.upload;
    const processing = Boolean(upload && upload.status === 'processing');
    const applied = upload && upload.status === 'applied';
    const bad = blocking(ui.checks);
    const upToDate = (ui.checks || []).some((c) => c.code === 'seed.up_to_date' && c.ok);
    const raw = [
      {
        key: 'upload',
        title: 'Upload the ordinance',
        done: Boolean(upload && !processing),
        active: !upload || processing,
        hint: !upload
          ? 'The AI reads typed and scanned PDFs or Word files.'
          : processing
            ? `${upload.filename} · the AI is reading it`
            : `${upload.filename} · ${upload.status}`,
      },
      {
        key: 'matrix',
        title: 'Confirm rows into the matrix',
        done: Boolean(upload && applied),
        active: Boolean(upload) && !applied && !processing,
        hint: !upload
          ? 'Waiting for an ordinance.'
          : processing
            ? 'Waiting for the AI to finish reading.'
            : upload.status === 'scan'
              ? 'This upload has no readable table.'
              : upload.status === 'not_matrix'
                ? 'This file is not a fare matrix.'
                : applied
                  ? 'The matrix matches this upload.'
                  : `${uploadRows().length} row(s) ready to review.`,
      },
      {
        key: 'compile',
        title: 'Validate and compile a seed',
        done: Boolean(draftSeed()) || Boolean(publishedSeed() && upToDate),
        active: Boolean(upload && applied) && !draftSeed(),
        hint: bad.length
          ? `${bad.length} blocking check(s) failed.`
          : draftSeed()
            ? `Seed v${draftSeed().version} compiled, waiting to publish.`
            : publishedSeed()
              ? `Published seed v${publishedSeed().version}.`
              : 'No seed yet.',
      },
      {
        key: 'publish',
        title: 'Publish',
        done: Boolean(publishedSeed()) && upToDate,
        active: Boolean(draftSeed()),
        hint: publishedSeed()
          ? `Seed v${publishedSeed().version} is live for clients.`
          : 'Nothing is live yet.',
      },
    ];

    // A later step cannot be complete while an earlier one is open.
    let blocked = false;
    return raw.map((step) => {
      const done = !blocked && step.done;
      const active = !blocked && !done && step.active;
      if (!done) blocked = true;
      return { ...step, done, active, blocked: !done && !active };
    });
  }

  function nextAction() {
    const upload = ui.upload;
    const bad = blocking(ui.checks);
    const draft = draftSeed();
    const published = publishedSeed();
    const upToDate = (ui.checks || []).some((c) => c.code === 'seed.up_to_date' && c.ok);

    if (!upload) {
      return { label: 'Choose an ordinance file below', action: null };
    }
    if (upload.status === 'processing') {
      return {
        label: 'The AI is reading this file. The rows will appear here automatically.',
        action: null,
      };
    }
    if (upload.status === 'scan') {
      return {
        label: 'This upload is a scan with no readable table. Upload the typed document.',
        action: null,
      };
    }
    if (upload.status === 'not_matrix') {
      return {
        label: upload.warning || 'This file is not a fare matrix.',
        action: null,
      };
    }
    if (upload.status !== 'applied') {
      return uploadRows().length
        ? { label: `Review ${uploadRows().length} row(s), then apply them`, action: 'apply' }
        : { label: 'No rows were read from this upload.', action: null };
    }
    if (bad.length) {
      return { label: `${bad[0].message}`, action: 'validate' };
    }
    if (draft) {
      return { label: `Seed v${draft.version} is ready. Publish it to reach clients.`, action: 'publish' };
    }
    if (published && upToDate) {
      return { label: `Nothing to do: seed v${published.version} matches the matrix.`, action: 'validate' };
    }
    return { label: 'Compile a seed from the current matrix.', action: 'compile' };
  }

  /* ------------------------------------------------------------------ */
  /* render                                                              */
  /* ------------------------------------------------------------------ */

  function render() {
    if (!FF.state.data) return;
    ensureVehicle();

    const stage = steps();
    const next = nextAction();
    const upload = ui.upload;
    const rows = uploadRows();

    FF.dom.page.innerHTML =
      FF.pageHead(
        'Fare seeds',
        'One pipeline: ordinance file → matrix → validated seed → published to the app.',
        '<span class="pill pill-live pill-dot">Governance enabled</span>',
      ) +
      pipelineHtml(stage) +
      nextHtml(next) +
      stepUpload(upload) +
      (upload && ['scan', 'processing', 'not_matrix'].indexOf(upload.status) === -1
        ? stepMatrix(upload, rows)
        : '') +
      stepCompile() +
      stepPublish() +
      eventsHtml();

    wire();
  }

  function pipelineHtml(stage) {
    const parts = stage.map((step, index) => {
      const cls = step.done ? 'is-done' : step.active ? 'is-active' : 'is-blocked';
      return '<div class="pipe-step ' + cls + '">' +
        '<span class="pipe-dot">' + (step.done ? '✓' : index + 1) + '</span>' +
        '<span class="pipe-text"><strong>' + FF.esc(step.title) + '</strong>' +
        '<small>' + FF.esc(step.hint) + '</small></span>' +
      '</div>';
    }).join('<div class="pipe-line"></div>');
    return '<div class="pipe" style="margin-top:16px">' + parts + '</div>';
  }

  function nextHtml(next) {
    return '<div class="card next-card" style="margin-top:16px">' +
      '<div class="card-body" style="display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap">' +
        '<div><div class="lbl">Next action</div>' +
        '<div style="font-size:16px;font-weight:600;margin-top:4px">' + FF.esc(next.label) + '</div></div>' +
        (next.action === 'apply'
          ? '<button class="btn" data-action="apply">Apply ' + uploadRows().length + ' row(s)</button>'
          : next.action === 'compile'
            ? '<button class="btn" data-action="compile">Compile seed</button>'
            : next.action === 'publish' && draftSeed()
              ? '<button class="btn" data-action="publish">Publish v' + draftSeed().version + '</button>'
              : next.action === 'validate'
                ? '<button class="btn btn-ghost" data-action="validate">Re-check</button>'
                : '') +
      '</div>' +
    '</div>';
  }

  function stepUpload(upload) {
    const canEdit = canCompile();
    const diff = (upload && upload.diff) || {};
    const classification = [diff.documentType, diff.sourceType]
      .filter(Boolean)
      .join(' · ');
    const notice = ui.notice
      ? FF.notice(
          ui.notice.kind === 'match' || ui.notice.kind === 'applied' ? 'success' : 'warn',
          FF.esc(ui.notice.text),
        )
      : '';
    return '<div class="card step-card" style="margin-top:16px">' +
      '<div class="card-head"><div><h3><span class="step-no">1</span> Ordinance file</h3>' +
        '<p>The AI reads the signed ordinance, typed or scanned, and shows every row for review. Nothing is applied automatically.</p></div>' +
        (upload ? statusPill(upload.status) : '') +
      '</div>' +
      '<div class="card-body">' +
        notice +
        '<div class="row-actions" style="margin-top:12px">' +
          '<input id="ord-file" type="file" accept=".docx,.pdf"' + (ui.busy ? ' disabled' : '') + '>' +
          '<button class="btn" id="ord-upload"' + (ui.busy || !canEdit ? ' disabled' : '') + '>Upload and read</button>' +
        '</div>' +
        (upload && upload.status === 'processing'
          ? '<div class="ord-loading" id="ord-loading">' +
              '<span class="ord-spinner" aria-hidden="true"></span>' +
              '<div class="ord-loading-copy">' +
                '<strong>Reading the document with AI</strong>' +
                '<div class="ord-loading-detail" id="ord-loading-detail">Starting the reader…</div>' +
                '<div class="muted-note">Typed files are usually under a minute. A scanned ordinance can take 2–4 minutes. This page updates itself; you can leave it open.</div>' +
              '</div>' +
            '</div>'
          : '') +
        (upload && upload.status !== 'processing' && upload.warning
          ? '<p class="muted-note">' + FF.esc(upload.warning) + '</p>'
          : '') +
        (classification ? '<p class="muted-note">AI classification: ' + FF.esc(classification) + '</p>' : '') +
        pagesHtml() +
      '</div>' +
    '</div>';
  }

  function pagesHtml() {
    if (!ui.pages.length) return '';
    const body = ui.pages.map((page) =>
      '<div class="page-review">' +
        '<div class="lbl">Page ' + FF.esc(String(page.page)) + '</div>' +
        (page.image
          ? '<img alt="Scanned page ' + FF.esc(String(page.page)) + '" ' +
            'src="data:image/jpeg;base64,' + page.image + '">'
          : '') +
        '<pre>' + FF.esc(String(page.text || '').slice(0, 1400)) + '</pre>' +
      '</div>').join('');
    return '<details class="pages"><summary>Review ' + ui.pages.length +
      ' scanned page(s) against the paper</summary>' + body + '</details>';
  }

  function stepMatrix(upload, rows) {
    const applied = upload.status === 'applied';
    const diff = upload.diff || {};
    const changed = diff.changed || [];
    const added = diff.missingInMatrix || [];
    const canEdit = canCompile();

    let diffBlock = '';
    if (applied) {
      diffBlock = FF.notice('success', 'These rows are already in the active matrix.');
    } else if (changed.length || added.length) {
      diffBlock = FF.notice(
        'warn',
        changed.length + ' row(s) differ and ' + added.length + ' are new. ' +
          'Confirm the amounts, then apply them.',
      );
    } else if (rows.length) {
      diffBlock = FF.notice('success', 'Every row matches the active matrix.');
    }

    const table = rows.length ? rowsTable(rows, !applied) : '';

    return '<div class="card step-card" style="margin-top:16px">' +
      '<div class="card-head"><div><h3><span class="step-no">2</span> Confirm rows into the matrix</h3>' +
        '<p>The matrix only takes the amounts you confirm here; applying is audited.</p></div>' +
        (applied
          ? '<span class="pill pill-live pill-dot">Applied</span>'
          : '<span class="pill pill-quiet">' + rows.length + ' row(s)</span>') +
      '</div>' +
      '<div class="card-body">' + diffBlock + table +
        (!applied && rows.length && canEdit
          ? '<div class="row-actions" style="margin-top:12px">' +
              '<button class="btn" data-action="apply">Apply reviewed rows to the matrix</button>' +
              '<span class="muted-note">Applies the amounts shown above.</span>' +
            '</div>'
          : '') +
      '</div>' +
    '</div>';
  }

  function rowsTable(rows, editable) {
    const head = '<tr><th>#</th><th>Origin</th><th>Destination</th>' +
      '<th>Amount A</th><th>Amount B</th><th>Page</th></tr>';
    const body = rows.map((row) => {
      const number = row.row_number;
      return '<tr>' +
        '<td class="mono">' + FF.esc(String(number)) + '</td>' +
        '<td>' + FF.esc(row.from_label || '') + '</td>' +
        '<td>' + FF.esc(row.to_label || '') + '</td>' +
        '<td>' + (editable
          ? '<input class="ord-amount" data-row="' + number + '" data-field="regular" value="' +
            Number(row.regular).toFixed(2) + '">'
          : '<span class="mono">₱' + Number(row.regular).toFixed(2) + '</span>') + '</td>' +
        '<td>' + (editable
          ? '<input class="ord-amount" data-row="' + number + '" data-field="discounted" value="' +
            (row.discounted === null || row.discounted === undefined ? '' : Number(row.discounted).toFixed(2)) + '">'
          : '<span class="mono">' + (row.discounted === null ? '—' : '₱' + Number(row.discounted).toFixed(2)) + '</span>') + '</td>' +
        '<td class="mono">' + (row.page ? FF.esc(String(row.page)) : '—') + '</td>' +
      '</tr>';
    }).join('');
    return '<div class="table-wrap tall"><table class="table"><thead>' + head +
      '</thead><tbody>' + body + '</tbody></table></div>';
  }

  function stepCompile() {
    const checks = ui.checks || [];
    const bad = blocking(checks);
    const canEdit = canCompile();
    const checkRows = checks.map((c) => {
      const tone = c.ok ? 'is-ok' : c.blocking === false ? 'is-warn' : 'is-fail';
      return '<li class="seed-check ' + tone + '"><span class="seed-check-dot"></span>' +
        '<span><strong>' + FF.esc(c.code) + '</strong> — ' + FF.esc(c.message) + '</span></li>';
    }).join('');

    return '<div class="card step-card" style="margin-top:16px">' +
      '<div class="card-head"><div><h3><span class="step-no">3</span> Validate and compile</h3>' +
        '<p>Twelve checks must pass before a seed can be built.</p></div>' +
        (bad.length
          ? '<span class="pill pill-quiet">' + bad.length + ' blocking</span>'
          : '<span class="pill pill-live pill-dot">Ready</span>') +
      '</div>' +
      '<div class="card-body">' +
        (checks.length ? '<ul class="seed-checks">' + checkRows + '</ul>' : '<p class="muted-note">Run the checks to see the state of the matrix.</p>') +
        '<div class="row-actions" style="margin-top:14px">' +
          '<button class="btn btn-ghost" data-action="validate">Re-run checks</button>' +
          '<button class="btn" data-action="compile"' + (canEdit && !bad.length ? '' : ' disabled') + '>Compile a new seed</button>' +
        '</div>' +
        (ui.message ? FF.notice(ui.message.kind, FF.esc(ui.message.text)) : '') +
      '</div>' +
    '</div>';
  }

  function stepPublish() {
    const canPublish = FF.state.user &&
      (FF.state.user.role === 'super_admin' || FF.state.user.role === 'admin');
    const all = ui.artifacts;
    const rows = all.length
      ? all.map((a) => {
          const isPublished = a.status === 'published';
          const isDraft = a.status === 'draft';
          const isSuperseded = a.status === 'superseded';
          return '<tr>' +
            '<td class="mono">v' + FF.esc(String(a.version)) + '</td>' +
            '<td>' + statusPill(a.status) + '</td>' +
            '<td class="mono" title="' + FF.esc(a.sha256 || '') + '">' +
              FF.esc((a.sha256 || '').slice(0, 10)) + '…</td>' +
            '<td>' + FF.esc(a.created_by_name || 'System') + '</td>' +
            '<td class="mono">' + when(a.created_at) + '</td>' +
            '<td>' + (canPublish && isDraft
              ? '<button class="btn btn-sm" data-action="publish" data-seed="' + FF.esc(a.id) + '">Publish</button>'
              : canPublish && isSuperseded
                ? '<button class="btn btn-sm btn-ghost" data-action="rollback" data-seed="' + FF.esc(a.id) + '">Roll back</button>'
                : isPublished
                  ? '<span class="muted-note">Live</span>'
                  : '') + '</td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="6" class="muted-note">No seeds yet.</td></tr>';

    return '<div class="card step-card" style="margin-top:16px">' +
      '<div class="card-head"><div><h3><span class="step-no">4</span> Publish</h3>' +
        '<p>Published seeds reach the app immediately. Rolling back publishes the older ordinance as a new live version.</p></div></div>' +
      '<div class="card-body">' +
        '<label class="field"><span>Reason for the change (required)</span>' +
          '<input id="seed-reason" type="text" maxlength="500" value="' + FF.esc(ui.reason) +
          '" placeholder="e.g. Posting of 17 Jul 2026, row 6 corrected to ₱40"></label>' +
        '<div class="table-wrap" style="margin-top:12px"><table class="table">' +
        '<thead><tr><th>Seed</th><th>Status</th><th>Hash</th><th>Created by</th><th>Created</th><th></th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  function eventsHtml() {
    if (!ui.events.length) return '';
    const rows = ui.events.slice(0, 12).map((e) =>
      '<tr><td class="mono">' + when(e.occurred_at) + '</td><td>' + FF.esc(e.action) +
      '</td><td>' + FF.esc(e.actor_name || 'System') + '</td><td>' + FF.esc(e.reason || '—') +
      '</td></tr>').join('');
    return '<div class="card" style="margin-top:16px">' +
      '<div class="card-head"><div><h3>Seed events</h3><p>Every compile, publish and rollback.</p></div></div>' +
      '<div class="card-body"><div class="table-wrap"><table class="table">' +
      '<thead><tr><th>When</th><th>Action</th><th>Account</th><th>Reason</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div></div>';
  }

  /* ------------------------------------------------------------------ */
  /* helpers                                                             */
  /* ------------------------------------------------------------------ */

  function canCompile() {
    const user = FF.state.user;
    const Auth = window.FareFairAuth;
    return Boolean(Auth) && Auth.can(user, 'fare.edit', cityId());
  }

  function statusPill(status) {
    const cls = status === 'published' || status === 'applied'
      ? 'pill-live pill-dot'
      : status === 'processing'
        ? 'pill-quiet pill-dot'
        : status === 'draft' || status === 'ocr' || status === 'not_matrix'
          ? 'pill-quiet'
          : '';
    return '<span class="pill ' + cls + '">' + FF.esc(status) + '</span>';
  }

  function when(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return FF.esc(date.toISOString().slice(0, 16).replace('T', ' '));
  }

  function reasonValue() {
    const input = FF.byId('seed-reason');
    return input ? String(input.value || '').trim() : '';
  }

  function requireReason() {
    const value = reasonValue();
    if (value.length < 5) {
      FF.toast('Write a reason of at least 5 characters first.');
      return null;
    }
    ui.reason = value;
    return value;
  }

  /* ------------------------------------------------------------------ */
  /* actions                                                             */
  /* ------------------------------------------------------------------ */

  function wire() {
    const file = FF.byId('ord-file');
    const upload = FF.byId('ord-upload');
    if (upload) upload.addEventListener('click', runUpload);
    if (file) {
      file.addEventListener('change', function () {
        if (file.files && file.files[0]) ui.filename = file.files[0].name;
      });
    }
    FF.qsa('[data-action]', FF.dom.page).forEach((button) => {
      button.addEventListener('click', function () {
        const action = button.getAttribute('data-action');
        if (action === 'apply') runApply();
        if (action === 'validate') runValidate();
        if (action === 'compile') runCompile();
        if (action === 'publish') runPublish(button.getAttribute('data-seed'));
        if (action === 'rollback') runRollback(button.getAttribute('data-seed'));
      });
    });
    const reason = FF.byId('seed-reason');
    if (reason) {
      reason.addEventListener('input', function () {
        ui.reason = reason.value;
      });
    }
  }

  async function runUpload() {
    const input = FF.byId('ord-file');
    const file = input && input.files && input.files[0];
    if (!file) {
      FF.toast('Choose a .docx or .pdf first.');
      return;
    }
    ui.busy = true;
    render();
    try {
      const buffer = await file.arrayBuffer();
      const url = Api.base().replace(/\/+$/, '') +
        '/v1/admin/cities/' + encodeURIComponent(cityId()) +
        '/ordinances?vehicleId=' + encodeURIComponent(ui.vehicleId) +
        '&async=1&filename=' + encodeURIComponent(file.name);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          authorization: 'Bearer ' + Api.token(),
        },
        body: buffer,
      });
      const json = await response.json().catch(function () { return null; });
      if (!response.ok) {
        throw new Error((json && json.error && json.error.message) || 'Upload failed.');
      }
      if (json && json.upload) {
        ui.upload = { ...json.upload, rows: json.rows || [] };
        ui.pages = json.ocrPages || [];
      }
      await load();
      if (json && json.upload && json.upload.status === 'processing') {
        ui.message = {
          kind: 'success',
          text: 'The AI is reading the document. The rows will appear here automatically.',
        };
      }
    } catch (error) {
      ui.message = { kind: 'warn', text: describe(error) };
    } finally {
      ui.busy = false;
      render();
    }
  }

  function reviewedRows() {
    const rows = uploadRows();
    const amounts = {};
    FF.qsa('.ord-amount', FF.dom.page).forEach(function (input) {
      const row = input.getAttribute('data-row');
      const field = input.getAttribute('data-field');
      amounts[row] = amounts[row] || {};
      amounts[row][field] = input.value;
    });
    return rows.map(function (row) {
      const values = amounts[String(row.row_number)] || {};
      const regular = Number(String(values.regular || row.regular).replace(',', '.'));
      const discounted = values.discounted
        ? Number(String(values.discounted).replace(',', '.'))
        : null;
      return {
        row: row.row_number,
        from: row.from_label,
        to: row.to_label,
        regular: Number.isFinite(regular) ? regular : Number(row.regular),
        discounted: discounted !== null && Number.isFinite(discounted) ? discounted : null,
        remark: row.remark || '',
      };
    });
  }

  async function runApply() {
    if (!ui.upload) return;
    const reason = requireReason();
    if (!reason) return;
    ui.busy = true;
    render();
    try {
      const result = await Api.post(
        '/v1/admin/ordinance-uploads/' + encodeURIComponent(ui.upload.id) + '/apply',
        { reason: reason, rows: reviewedRows() },
      );
      ui.message = {
        kind: 'success',
        text: 'Applied ' + result.updated + ' update(s) and ' + result.inserted +
          ' new row(s). Next: compile a seed.',
      };
      await load();
    } catch (error) {
      ui.message = { kind: 'warn', text: describe(error) };
    } finally {
      ui.busy = false;
      render();
    }
  }

  async function runValidate() {
    ui.busy = true;
    render();
    try {
      ui.checks = await validateRemote();
      ui.message = null;
    } catch (error) {
      ui.message = { kind: 'warn', text: describe(error) };
    } finally {
      ui.busy = false;
      render();
    }
  }

  async function runCompile() {
    const reason = requireReason();
    if (!reason) return;
    ui.busy = true;
    render();
    try {
      await Api.post(
        `/v1/admin/cities/${encodeURIComponent(cityId())}/seeds/compile`,
        { vehicleId: ui.vehicleId, reason: reason },
      );
      ui.message = { kind: 'success', text: 'Seed compiled. Publish it below.' };
      await load();
    } catch (error) {
      ui.message = { kind: 'warn', text: describe(error) };
    } finally {
      ui.busy = false;
      render();
    }
  }

  async function runPublish(seedId) {
    const reason = requireReason();
    if (!reason || !seedId) return;
    ui.busy = true;
    render();
    try {
      await Api.post(`/v1/admin/seeds/${encodeURIComponent(seedId)}/publish`, { reason });
      ui.message = { kind: 'success', text: 'Published. Clients receive it on their next sync.' };
      await load();
    } catch (error) {
      ui.message = { kind: 'warn', text: describe(error) };
    } finally {
      ui.busy = false;
      render();
    }
  }

  async function runRollback(seedId) {
    const reason = requireReason();
    if (!reason || !seedId) return;
    ui.busy = true;
    render();
    try {
      const result = await Api.post(
        `/v1/admin/seeds/${encodeURIComponent(seedId)}/rollback`,
        { reason },
      );
      const from = result && result.rolledBackTo ? result.rolledBackTo.version : '?';
      const to = result && result.artifact ? result.artifact.version : '?';
      ui.message = {
        kind: 'success',
        text: `Rolled back to seed v${from} and published it as live seed v${to}.`,
      };
      await load();
    } catch (error) {
      ui.message = { kind: 'warn', text: describe(error) };
    } finally {
      ui.busy = false;
      render();
    }
  }

  FF.pages.seeds = function renderSeeds() {
    if (!ui.loaded) {
      FF.dom.page.innerHTML = '<div class="page-loading"><span class="spinner"></span> Reading fare seeds.</div>';
      load();
      return;
    }
    render();
    load();
  };
})();
