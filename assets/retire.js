(function (global) {
  'use strict';

  const JAN1_UTC = Date.UTC(2027, 0, 1, 0, 0, 0);

  const RULES = [
    {
      id: 'gemini_flash_price',
      date: '2027-01-01',
      order: 1,
      category: '2x Price Hike (Not Shutdown)',
      regex: /\b(gemini-3\.[678]-flash(?:-[a-z0-9.\-]+)?)\b/gi,
      action: 'Intro pricing ends: $0.75/$3.75 -> $1.50/$7.50 per 1M in/out tokens. Review budget or routing.',
      autoReplace: null
    },
    {
      id: 'openai_tts',
      date: '2027-01-06',
      order: 2,
      category: 'Shutdown + Breaking API',
      regex: /\b(gpt-4o-mini-tts|tts-1-hd|tts-1)\b/g,
      action: 'Retires Jan 6. Replace with gpt-realtime-2.1-mini — WARNING: does NOT run on /v1/audio/speech (move to Realtime API).',
      autoReplace: null
    },
    {
      id: 'openai_tts_endpoint',
      date: '2027-01-06',
      order: 2,
      category: 'Breaking Endpoint',
      regex: /(\/v1\/audio\/speech)/g,
      action: 'gpt-realtime-2.1-mini does not support /v1/audio/speech; migrate client to Realtime API.',
      autoReplace: null
    },
    {
      id: 'openai_gpt4',
      date: '2027-01-14',
      order: 3,
      category: 'Model Shutdown',
      regex: /\b(gpt-4o-mini(?:-\d{4}-\d{2}-\d{2})?|gpt-4o(?:-\d{4}-\d{2}-\d{2})?|gpt-4\.1-mini(?:-\d{4}-\d{2}-\d{2})?|gpt-4\.1(?:-\d{4}-\d{2}-\d{2})?)\b/g,
      action: 'Retires Jan 14. Recommended replacement: gpt-6-luna.',
      autoReplace: 'gpt-6-luna'
    },
    {
      id: 'claude_opus_45',
      date: '2027-01-22',
      order: 4,
      category: 'API Shutdown (Bedrock: May 23)',
      regex: /\b(claude-opus-4-5-20251101)\b/g,
      action: 'Retires on Claude API Jan 22, 2027 (Amazon Bedrock: May 23, 2027). Migrate to a current Claude Opus model.',
      autoReplace: null
    }
  ];

  // Minimal Pure-JS ZIP Reader (Stored + Deflate)
  async function readZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd === -1) throw new Error('Invalid ZIP archive.');
    const cdSize = view.getUint32(eocd + 12, true);
    const cdOffset = view.getUint32(eocd + 16, true);
    const entries = [];
    let p = cdOffset;
    const dec = new TextDecoder('utf-8');
    while (p < cdOffset + cdSize) {
      if (view.getUint32(p, true) !== 0x02014b50) break;
      const method = view.getUint16(p + 10, true);
      const compSize = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commLen = view.getUint16(p + 32, true);
      const lfhOffset = view.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commLen;
      if (name.endsWith('/') || /node_modules\/|\.git\//.test(name)) continue;
      if (!/\.(json|ya?ml|env|py|js|ts|tsx|jsx|go|rb|md|txt|toml)$/i.test(name)) continue;
      const lNameLen = view.getUint16(lfhOffset + 26, true);
      const lExtraLen = view.getUint16(lfhOffset + 28, true);
      const dataStart = lfhOffset + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + compSize);
      let out;
      if (method === 0) out = raw;
      else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const w = ds.writable.getWriter();
        w.write(raw);
        w.close();
        out = new Uint8Array(await new Response(ds.readable).arrayBuffer());
      } else continue;
      entries.push({ name, text: dec.decode(out) });
    }
    return entries;
  }

  // Minimal Pure-JS Uncompressed ZIP Writer
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function createZipUint8Array(files) {
    const enc = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const dataBytes = enc.encode(f.content);
      const crc = crc32(dataBytes);
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      locals.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centrals.push(ch);
      offset += lh.length + dataBytes.length;
    }
    const cdSize = centrals.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + cdSize + 22);
    let pos = 0;
    for (const a of [...locals, ...centrals, eocd]) { out.set(a, pos); pos += a.length; }
    return out;
  }

  function scanFiles(files) {
    const findings = [];
    const impactedSet = new Set();
    const n8nFiles = [];
    let shutdownHits = 0;
    let priceHits = 0;
    let ttsHits = 0;

    for (const f of files) {
      const lines = f.text.split(/\r?\n/);
      let isN8n = false;
      if (f.name.toLowerCase().endsWith('.json') && f.text.includes('"nodes"') && f.text.includes('"connections"')) {
        isN8n = true;
        n8nFiles.push(f);
      }

      lines.forEach((line, idx) => {
        for (const r of RULES) {
          r.regex.lastIndex = 0;
          let m;
          while ((m = r.regex.exec(line)) !== null) {
            // Avoid double-matching gpt-4o inside gpt-4o-mini-tts
            if (r.id === 'openai_gpt4' && line.slice(m.index, m.index + 16).startsWith('gpt-4o-mini-tts')) continue;
            impactedSet.add(f.name);
            if (r.id === 'gemini_flash_price') priceHits++;
            else shutdownHits++;
            if (r.id === 'openai_tts' || r.id === 'openai_tts_endpoint') ttsHits++;

            findings.push({
              date: r.date,
              order: r.order,
              ruleId: r.id,
              category: r.category,
              match: m[1] || m[0],
              file: f.name,
              line: idx + 1,
              action: r.action,
              autoReplace: r.autoReplace
            });
          }
        }
      });
    }

    findings.sort((a, b) => a.order - b.order || a.file.localeCompare(b.file) || a.line - b.line);
    return {
      files,
      totalFiles: files.length,
      impactedFiles: impactedSet.size,
      findings,
      shutdownHits,
      priceHits,
      ttsHits,
      n8nFiles
    };
  }

  function buildUnifiedPatch(scan) {
    const gptRule = RULES.find((r) => r.id === 'openai_gpt4');
    const chunks = [];
    for (const f of scan.files) {
      const lines = f.text.split(/\r?\n/);
      const hunks = [];
      lines.forEach((line, idx) => {
        if (line.includes('gpt-4o-mini-tts')) return;
        gptRule.regex.lastIndex = 0;
        if (gptRule.regex.test(line)) {
          gptRule.regex.lastIndex = 0;
          const updated = line.replace(gptRule.regex, 'gpt-6-luna');
          if (updated !== line) {
            hunks.push('@@ -' + (idx + 1) + ',1 +' + (idx + 1) + ',1 @@\n-' + line + '\n+' + updated);
          }
        }
      });
      if (hunks.length) {
        chunks.push('--- a/' + f.name + '\n+++ b/' + f.name + '\n' + hunks.join('\n'));
      }
    }
    return chunks.length ? chunks.join('\n\n') + '\n' : '# No auto-patchable gpt-4o / gpt-4.1 lines found.\n';
  }

  function buildPatchedN8nZip(scan) {
    const gptRule = RULES.find((r) => r.id === 'openai_gpt4');
    const outFiles = scan.n8nFiles.map((f) => {
      gptRule.regex.lastIndex = 0;
      const patched = f.text.replace(gptRule.regex, (m, g1, off, str) => {
        if (str.slice(off, off + 16).startsWith('gpt-4o-mini-tts')) return m;
        return 'gpt-6-luna';
      });
      return { name: 'patched-n8n/' + f.name.replace(/^.*\//, ''), content: patched };
    });
    if (!outFiles.length) outFiles.push({ name: 'README.txt', content: 'No n8n JSON workflow files were found in this scan.\n' });
    return createZipUint8Array(outFiles);
  }

  function csvEsc(v) {
    const s = String(v === undefined || v === null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildReportMd(scan) {
    const lines = [
      '# RetireScan — Jan 2027 AI Model Audit Report',
      '',
      '- Files scanned: ' + scan.totalFiles + ' (' + scan.impactedFiles + ' impacted)',
      '- Shutdown hits (OpenAI / Anthropic): ' + scan.shutdownHits,
      '- Gemini Flash 2x price-hike hits (Jan 1, not shutdown): ' + scan.priceHits,
      '- OpenAI TTS breaking `/v1/audio/speech` hits (Jan 6): ' + scan.ttsHits,
      '',
      '| Date | Category | Match | File : Line | Action |',
      '|---|---|---|---|---|'
    ];
    scan.findings.forEach((f) => {
      lines.push('| ' + f.date + ' | ' + f.category + ' | `' + f.match + '` | `' + f.file + ':' + f.line + '` | ' + f.action + ' |');
    });
    return lines.join('\n') + '\n';
  }

  function buildReportCsv(scan) {
    const lines = ['date,category,match,file,line,action'];
    scan.findings.forEach((f) => lines.push([f.date, f.category, f.match, f.file, f.line, f.action].map(csvEsc).join(',')));
    return lines.join('\n') + '\n';
  }

  function generateSampleRepo() {
    return [
      {
        name: 'config/litellm_config.yaml',
        text: 'model_list:\n  - model_name: fast-gemini\n    litellm_params:\n      model: gemini/gemini-3.8-flash\n  - model_name: main-chat\n    litellm_params:\n      model: openai/gpt-4o-mini\n  - model_name: deep-reason\n    litellm_params:\n      model: anthropic/claude-opus-4-5-20251101\n'
      },
      {
        name: 'src/voice_worker.py',
        text: 'TTS_URL = "https://api.openai.com/v1/audio/speech"\nTTS_MODEL = "gpt-4o-mini-tts"\nBACKUP_CHAT = "gpt-4.1"\n'
      },
      {
        name: 'workflows/support-triage.n8n.json',
        text: JSON.stringify({
          name: 'Support Triage',
          nodes: [{ name: 'OpenAI', type: 'n8n-nodes-base.openAi', parameters: { model: 'gpt-4o' } }],
          connections: {}
        }, null, 2)
      }
    ];
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { scanFiles, buildUnifiedPatch, buildPatchedN8nZip, buildReportMd, generateSampleRepo };
    return;
  }

  // --- Browser UI ---
  const state = { scan: null, isPro: (typeof window !== "undefined" && !!window.RETIRE_SCAN_CONFIG && window.RETIRE_SCAN_CONFIG.offlinePro === true), activeTab: 'findings' };
  const $ = (id) => document.getElementById(id);

  function updateCountdown() {
    const diff = JAN1_UTC - Date.now();
    const el = $('countdown-pill');
    if (!el) return;
    if (diff <= 0) { el.textContent = 'Jan 2027 Rollout Active'; return; }
    el.textContent = 'Jan 1 Price Change: ' + Math.ceil(diff / 86400000) + ' days left';
  }

  function applyAffiliates() {
    const aff = global.AFFILIATES || {};
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function downloadBlob(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderScan() {
    const s = state.scan;
    if (!s) return;
    $('workspace').classList.remove('hidden');
    $('btn-clear').classList.remove('hidden');

    $('kpi-files').textContent = String(s.totalFiles);
    $('kpi-hits-files').textContent = s.impactedFiles + ' impacted';
    $('kpi-shutdowns').textContent = String(s.shutdownHits);
    $('kpi-shutdown-card').className = 'kpi-card ' + (s.shutdownHits ? 'is-danger' : '');
    $('kpi-prices').textContent = String(s.priceHits);
    $('kpi-price-card').className = 'kpi-card ' + (s.priceHits ? 'is-warn' : '');
    $('kpi-tts').textContent = String(s.ttsHits);
    $('kpi-tts-card').className = 'kpi-card ' + (s.ttsHits ? 'is-danger' : '');
    $('kpi-n8n').textContent = String(s.n8nFiles.length);

    $('exports-tier-note').textContent = state.isPro
      ? 'Pro unlocked: Full .patch diff, Patched n8n ZIP & JSON audit enabled.'
      : 'Free mode previews the diff below. Unlock Pro ($19) to download .patch, patched n8n ZIP & JSON audit.';

    const tb = $('findings-tbody');
    tb.innerHTML = '';
    if (!s.findings.length) {
      tb.innerHTML = '<tr><td colspan="5" class="muted">No Jan 2027 deprecated or price-hike model references found!</td></tr>';
    } else {
      s.findings.forEach((f) => {
        const bCls = f.ruleId === 'gemini_flash_price' ? 'badge-price' : 'badge-shutdown';
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td><code>' + esc(f.date) + '</code></td>' +
          '<td><span class="badge ' + bCls + '">' + esc(f.category) + '</span></td>' +
          '<td><code>' + esc(f.match) + '</code></td>' +
          '<td><code>' + esc(f.file) + ':' + f.line + '</code></td>' +
          '<td>' + esc(f.action) + '</td>';
        tb.appendChild(tr);
      });
    }

    $('patch-preview').textContent = buildUnifiedPatch(s);
  }

  async function handleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    const files = [];
    for (const f of Array.from(fileList)) {
      const rel = f.webkitRelativePath || f.name;
      if (/node_modules\/|\.git\//.test(rel)) continue;
      if (f.name.toLowerCase().endsWith('.zip')) {
        const entries = await readZipEntries(await f.arrayBuffer());
        files.push(...entries);
      } else if (/\.(json|ya?ml|env|py|js|ts|tsx|jsx|go|rb|md|txt|toml)$/i.test(f.name)) {
        files.push({ name: rel, text: await f.text() });
      }
    }
    state.scan = scanFiles(files);
    $('status-line').textContent = 'Scanned ' + files.length + ' file(s) offline — found ' + state.scan.findings.length + ' reference(s).';
    renderScan();
  }

  function requirePro(cb) {
    if (!state.scan) return;
    if (!state.isPro) {
      $('pro').scrollIntoView({ behavior: 'smooth' });
      $('pro-feature-note').textContent = 'Get the Pro offline package ($19 one-time) to download patches & ZIPs.';
      return;
    }
    cb();
  }

  function bindEvents() {
    const dz = $('dropzone');
    const fi = $('file-input');
    const fli = $('folder-input');

    $('btn-folder').addEventListener('click', (e) => { e.stopPropagation(); fli.click(); });
    $('btn-browse').addEventListener('click', (e) => { e.stopPropagation(); fi.click(); });
    $('btn-sample').addEventListener('click', (e) => {
      e.stopPropagation();
      state.scan = scanFiles(generateSampleRepo());
      $('status-line').textContent = 'Loaded sample multi-provider repo (LiteLLM YAML, Python TTS worker, n8n workflow JSON).';
      renderScan();
    });
    $('btn-clear').addEventListener('click', (e) => {
      e.stopPropagation();
      state.scan = null;
      $('workspace').classList.add('hidden');
      $('btn-clear').classList.add('hidden');
      $('status-line').textContent = 'Cleared from memory.';
    });

    dz.addEventListener('click', () => fi.click());
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('dragover'); handleFiles(e.dataTransfer.files); });
    fi.addEventListener('change', () => { handleFiles(fi.files); fi.value = ''; });
    fli.addEventListener('change', () => { handleFiles(fli.files); fli.value = ''; });

    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        document.querySelectorAll('.tab').forEach((b) => { b.classList.toggle('active', b === btn); b.setAttribute('aria-selected', String(b === btn)); });
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
        $('panel-' + state.activeTab).classList.add('active');
      });
    });

    $('btn-dl-report-md').addEventListener('click', () => { if (state.scan) downloadBlob('retirescan-report.md', buildReportMd(state.scan), 'text/markdown'); });
    $('btn-dl-report-csv').addEventListener('click', () => { if (state.scan) downloadBlob('retirescan-report.csv', buildReportCsv(state.scan), 'text/csv;charset=utf-8'); });

    $('btn-dl-patch').addEventListener('click', () => requirePro(() => {
      downloadBlob('retirescan-gpt6-luna.patch', buildUnifiedPatch(state.scan), 'text/plain');
    }));
    $('btn-dl-n8n-zip').addEventListener('click', () => requirePro(() => {
      downloadBlob('retirescan-patched-n8n.zip', buildPatchedN8nZip(state.scan), 'application/zip');
    }));
    $('btn-dl-audit-json').addEventListener('click', () => requirePro(() => {
      downloadBlob('retirescan-audit.json', JSON.stringify({
        totalFiles: state.scan.totalFiles,
        impactedFiles: state.scan.impactedFiles,
        shutdownHits: state.scan.shutdownHits,
        priceHits: state.scan.priceHits,
        ttsHits: state.scan.ttsHits,
        findings: state.scan.findings
      }, null, 2) + '\n', 'application/json');
    }));

  }

  applyAffiliates();
  bindEvents();
  updateCountdown();
})(typeof window !== 'undefined' ? window : globalThis);

;(function () {
  function renderProPurchase() {
    var cfg = window.RETIRE_SCAN_CONFIG || {};
    var box = document.getElementById("pro-purchase");
    if (!box) return;
    var price = cfg.proPriceLabel || ("$" + (cfg.proPriceUsd || cfg.priceUsd));
    if (!/one[ -]?time/i.test(price)) price += " one-time";
    document.getElementById("pro-purchase-price").textContent = price;
    var target = document.getElementById("pro-checkout");
    target.textContent = "";
    var url = typeof cfg.checkoutUrl === "string" ? cfg.checkoutUrl.trim() : "";
    if (url && /^https:\/\//i.test(url)) {
      var link = document.createElement("a");
      link.id = "pro-get-link";
      link.className = "btn";
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Get Pro";
      target.appendChild(link);
    } else {
      target.textContent = "Coming soon on SellApp";
    }
    if (cfg.offlinePro === true) {
      target.textContent = "You are using the Pro offline package.";
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderProPurchase);
  else renderProPurchase();
})();
