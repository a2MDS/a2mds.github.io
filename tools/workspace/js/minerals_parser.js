/**
 * js/minerals_parser.js
 * RMI CMRT / EMRT / AMRT Universal Client-side Parser & Minerals Engine
 * - Dynamic Label & Header Matching (Zero Coordinate Hardcoding)
 * - Scope & Revision Auto-detection, [NL] / [NYI] Reserved Word Extraction
 * - 3-Tier Conformance Evaluation & O(1) Map Hash Indexing
 * - 1:1 Official Template Inspection Renderer, Audit Snapshot & Inline Diff Engine
 * - Excel Export & Vendor Master Bulk Upsert Parser
 */

window.MineralsParser = (function () {
  'use strict';

  // ==========================================
  // 0. INTERNAL MASTER DB HASH INDEX HELPERS
  // ==========================================
  function getMasterColIndices() {
    const col = (key, fb) => (typeof getColIndex === 'function' ? getColIndex(key) : fb);
    return {
      cid: col('cid', 3),
      metal: col('metal', 2),
      name: col('name', 7),
      country: col('country', 8),
      level: col('level', 5)
    };
  }

  function buildMasterDbMap(masterDb) {
    const map = new Map();
    if (!Array.isArray(masterDb) || !masterDb.length) return map;
    const { cid: idIdx } = getMasterColIndices();
    masterDb.forEach(m => {
      const cid = trimVal(m[idIdx] || m.cid).toUpperCase();
      if (cid && !map.has(cid)) map.set(cid, m);
    });
    return map;
  }

  function enrichMasterSmelter(cid, masterMap, cols) {
    const match = masterMap.get(trimVal(cid).toUpperCase());
    const ddStatus = match ? (match._rmap || 'Identified') : 'Unmatched';
    const metal = match ? (match[cols.metal] || '') : '';
    const facName = resolveFacilityName(cid, match ? match[cols.name] : null);
    const country = match ? (match[cols.country] || '') : '';
    const cahra = match ? cleanVal(match._cahra) : '';
    const socs = match ? cleanVal(match._socs) : '';
    const level = match ? (match[cols.level] || '') : '';

    return {
      metal, cid, ddStatus, cahra, socs, level, facName, country,
      cidHtml: formatCidBadge(cid),
      statusHtml: getStatusBadge(ddStatus),
      cahraHtml: getCahraBadge(cahra)
    };
  }

  // ==========================================
  // 1. MAIN PARSING ENTRYPOINT
  // ==========================================
  async function parseMrtFile(file, expectedScope, smelterMasterDb) {
    if (!window.XLSX) throw new Error('SheetJS(XLSX) 라이브러리가 로드되지 않았습니다.');

    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const templateInfo = detectTemplateAndVersion(workbook);

    if (expectedScope && templateInfo.scope !== 'UNKNOWN' && templateInfo.scope !== expectedScope) {
      const err = new Error(`Scope 불일치: 현재 프로젝트는 [${expectedScope}]이나 업로드된 파일은 [${templateInfo.scope} (${templateInfo.version})] 양식입니다.`);
      err.code = 'SCOPE_MISMATCH';
      err.detectedScope = templateInfo.scope;
      err.detectedVersion = templateInfo.version;
      throw err;
    }

    const declParsed = parseDeclarationSheet(workbook);
    const smelterParsed = parseTableSheet(workbook, 'smelter list', ['metal', 'smelter look-up', 'smelter identification']);
    const productParsed = parseTableSheet(workbook, 'product list', ['responder product number', 'product number', 'product name']);
    const scopeParsed = parseTableSheet(workbook, 'minerals scope', ['select minerals', 'minerals/metals in scope', 'reasons for inclusion']);
    const mineParsed = parseTableSheet(workbook, 'mine list', ['mine facility', 'name of smelter', 'mine identification']);

    const smelterSheetName = findSheetName(workbook, ['smelter list']);
    const extractedCids = extractUniqueCidsFromSheet(smelterSheetName ? workbook.Sheets[smelterSheetName] : null);
    const verification = evaluateSmelterConformance(extractedCids, smelterMasterDb);

    return {
      summary: {
        companyNameTemplate: declParsed.companyName || file.name.replace(/\.[^/.]+$/, '').replace(/[_ -]?(cmrt|emrt|amrt).*/i, ''),
        templateVersion: templateInfo.version || expectedScope,
        scopeClass: declParsed.scopeClass || '-',
        verificationResult: verification.status,
        smelterCount: extractedCids.length,
        cids: extractedCids,
        issueDetails: verification.issues,
        fileName: file.name
      },
      fullBackup: {
        declaration: declParsed.rawRows,
        smelterList: smelterParsed.rows,
        productList: productParsed.rows,
        mineralsScope: scopeParsed.rows,
        mineList: mineParsed.rows
      },
      rawFile: file
    };
  }

  // ==========================================
  // 2. TEMPLATE & FORM ENGINES
  // ==========================================
  function detectTemplateAndVersion(workbook) {
    const declSheetName = findSheetName(workbook, ['declaration']) || workbook.SheetNames[0];
    const sheet = workbook.Sheets[declSheetName];
    if (!sheet) return { scope: 'UNKNOWN', version: 'Unknown Version' };

    let headerText = '', versionText = '';
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:T20');
    for (let R = range.s.r; R <= Math.min(range.e.r, 15); ++R) {
      for (let C = range.s.c; C <= Math.min(range.e.c, 20); ++C) {
        const cell = sheet[XLSX.utils.encode_cell({ r: R, c: C })];
        if (!cell?.v) continue;
        const val = trimVal(cell.v);
        headerText += ' ' + val;
        const revMatch = val.match(/(?:Revision|Release|Rev|Rel)\s*([0-9.]+)/i);
        if (revMatch && !versionText) versionText = revMatch[1];
      }
    }

    const upper = headerText.toUpperCase();
    let scope = 'UNKNOWN';
    if (upper.includes('ADDITIONAL MINERALS') || upper.includes('AMRT')) scope = 'AMRT';
    else if (upper.includes('EXTENDED MINERALS') || upper.includes('EMRT')) scope = 'EMRT';
    else if (upper.includes('CONFLICT MINERALS') || upper.includes('CMRT') || (!upper.includes('EXTENDED') && !upper.includes('ADDITIONAL') && versionText.startsWith('6.'))) scope = 'CMRT';

    return { scope, version: versionText ? `${scope} v${versionText}` : scope };
  }

  function parseDeclarationSheet(workbook) {
    const sheetName = findSheetName(workbook, ['declaration']);
    if (!sheetName) return { companyName: '', scopeClass: '', rawRows: [] };

    const jsonRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '' });
    let companyName = '', scopeClass = '';
    const cleanRows = [];

    for (const row of jsonRows) {
      if (!Array.isArray(row) || row.every(v => !trimVal(v))) continue;
      const trimmedRow = row.map(trimVal);
      if (trimmedRow.some(Boolean)) cleanRows.push(trimmedRow);

      for (let c = 0; c < row.length; c++) {
        const cellVal = trimmedRow[c];
        if (!companyName && /company\s*name\s*\(\*\)|기업명/i.test(cellVal)) {
          companyName = trimmedRow.slice(c + 1).find(v => v && !v.includes('*')) || '';
        }
        if (!scopeClass && /declaration\s*scope|선언\s*범위/i.test(cellVal)) {
          scopeClass = trimmedRow.slice(c + 1).find(Boolean) || '';
        }
      }
    }
    return { companyName, scopeClass, rawRows: cleanRows };
  }

  function parseTableSheet(workbook, targetSheetNamePattern, headerKeywords) {
    const sheetName = findSheetName(workbook, [targetSheetNamePattern]);
    if (!sheetName) return { headers: [], rows: [] };

    const rawData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '' });
    if (!rawData?.length) return { headers: [], rows: [] };

    let headerRowIdx = -1, headers = [];
    for (let r = 0; r < Math.min(rawData.length, 15); r++) {
      const row = rawData[r];
      if (!Array.isArray(row)) continue;
      const matched = row.filter(cell => {
        const s = trimVal(cell).toLowerCase();
        return s.length > 0 && s.length < 80 && headerKeywords.some(kw => s.includes(kw));
      });
      if (matched.length >= 2) { headerRowIdx = r; headers = row.map(trimVal); break; }
    }
    if (headerRowIdx === -1) return { headers: [], rows: [] };

    const cleanRows = [];
    for (let r = headerRowIdx + 1; r < rawData.length; r++) {
      const row = rawData[r];
      if (!Array.isArray(row)) continue;
      const hasData = row.slice(0, 6).some(c => {
        const s = trimVal(c);
        return s && s !== '0' && s !== '-' && s !== 'Unknown' && !s.startsWith('©');
      });
      if (!hasData) continue;

      const rowObj = {};
      let hasValidKey = false;
      for (let c = 0; c < Math.min(headers.length, row.length); c++) {
        const h = headers[c], val = trimVal(row[c]);
        if (h && val) { rowObj[h] = val; hasValidKey = true; }
      }
      if (hasValidKey) cleanRows.push(rowObj);
    }

    return { headers: headers.filter(Boolean), rows: cleanRows };
  }

  // ==========================================
  // 3. SMELTER EXTRACTION & CONFORMANCE EVALUATION
  // ==========================================
  function extractUniqueCidsFromSheet(sheet) {
    if (!sheet) return [];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const cidSet = new Set();
    const cidRegex = /CID\d{6}/i;

    for (let r = 3; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      let foundCid = false;

      [0, 5].forEach(colIdx => {
        const m = trimVal(row[colIdx]).match(cidRegex);
        if (m) { cidSet.add(m[0].toUpperCase()); foundCid = true; }
      });

      if (!foundCid) {
        const valC = trimVal(row[2]);
        if (/smelter\s*not\s*yet\s*identified/i.test(valC)) cidSet.add('Smelter not yet identified');
        else if (/smelter\s*not\s*listed/i.test(valC)) cidSet.add('Smelter not listed');
      }
    }
    return Array.from(cidSet);
  }

  function evaluateSmelterConformance(cids, masterDb) {
    if (!cids?.length) return { status: 'Action Needed', issues: ['보고된 제련소(CID)가 없습니다.'] };

    const issues = [];
    let hasIssue = false, hasActive = false, hasSanctioned = false;
    const { name: nameIdx } = getMasterColIndices();
    const masterMap = buildMasterDbMap(masterDb);

    cids.forEach(item => {
      const cleanItem = trimVal(item);
      if (/^smelter\s*not\s*yet\s*identified$/i.test(cleanItem)) {
        issues.push('공급망 내 미식별 제련소 기재 (Smelter not yet identified)');
        hasIssue = true; return;
      }
      if (/^smelter\s*not\s*listed$/i.test(cleanItem)) {
        issues.push('RMI 미등재 제련소 기재 (Smelter not listed)');
        hasIssue = true; return;
      }

      const master = masterMap.get(cleanItem.toUpperCase());
      if (!master) {
        issues.push(`${cleanItem}: RMI Master DB에 등록되지 않은 제련소 (Unmatched)`);
        hasIssue = true; return;
      }

      if (trimVal(master._socs || master.soc).startsWith('Y') || master.sanctioned === 'Sanctioned') {
        issues.push(`${cleanItem}: 제재 및 우려(SoCs) 대상 제련소`);
        hasSanctioned = true;
      }

      const status = master._rmap || master.ddStatus || 'Identified';
      if (status === 'Active') hasActive = true;
      else if (status !== 'Conformant') {
        issues.push(`${cleanItem} (${master[nameIdx] || master.standardName || 'Unknown'}): ${status}`);
        hasIssue = true;
      }
    });

    const status = (!hasSanctioned && !hasIssue)
      ? (hasActive ? 'All Conformant or Active' : 'All Conformant')
      : 'Action Needed';
    return { status, issues };
  }

  // ==========================================
  // 4. DATA AGGREGATION & MASTER JOIN ENGINE
  // ==========================================
  function normalizeCidArray(rawCids) {
    if (Array.isArray(rawCids)) return rawCids.map(trimVal).filter(Boolean);
    if (typeof rawCids === 'string' && rawCids.trim()) return rawCids.split(',').map(c => c.trim()).filter(Boolean);
    return [];
  }

  function aggregateAllSmelters(submissions, activeProjectId, masterDb) {
    const slots = (submissions || []).filter(s => s['Project ID'] === activeProjectId && s['Status'] === 'Submitted');
    const masterMap = buildMasterDbMap(masterDb);
    const cols = getMasterColIndices();

    const opt = { suppliers: new Set(), statuses: new Set(), cahras: new Set(), socs: new Set(), levels: new Set() };
    const rows = [];

    slots.forEach(slot => {
      const supplierLabel = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Unknown';
      normalizeCidArray(slot['Reported CIDs']).forEach(cid => {
        const enriched = enrichMasterSmelter(cid, masterMap, cols);
        opt.suppliers.add(supplierLabel);
        opt.statuses.add(enriched.ddStatus);
        opt.cahras.add(enriched.cahra);
        opt.socs.add(enriched.socs);
        opt.levels.add(enriched.level);
        rows.push({ slotId: slot['Slot ID'], supplierLabel, ...enriched });
      });
    });

    return { rows, filterOptions: opt };
  }

  function aggregateUniqueSmelters(submissions, activeProjectId, masterDb) {
    const slots = (submissions || []).filter(s => s['Project ID'] === activeProjectId && s['Status'] === 'Submitted');
    const masterMap = buildMasterDbMap(masterDb);
    const cols = getMasterColIndices();
    const uniqueMap = new Map();

    slots.forEach(slot => {
      const supplierLabel = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Unknown';
      normalizeCidArray(slot['Reported CIDs']).forEach(cid => {
        const uKey = cid.toUpperCase();
        if (!uniqueMap.has(uKey)) uniqueMap.set(uKey, { rawCid: cid, suppliers: new Set() });
        uniqueMap.get(uKey).suppliers.add(supplierLabel);
      });
    });

    const opt = { suppliers: new Set(), statuses: new Set(), cahras: new Set(), socs: new Set(), levels: new Set() };
    const rows = Array.from(uniqueMap.keys()).sort().map(uKey => {
      const entry = uniqueMap.get(uKey);
      const suppliersArr = Array.from(entry.suppliers);
      const enriched = enrichMasterSmelter(entry.rawCid, masterMap, cols);
      suppliersArr.forEach(s => opt.suppliers.add(s));
      opt.statuses.add(enriched.ddStatus);
      opt.cahras.add(enriched.cahra);
      opt.socs.add(enriched.socs);
      opt.levels.add(enriched.level);
      return { ...enriched, suppliersArr, suppliersText: suppliersArr.join(', ') };
    });

    return { rows, filterOptions: opt };
  }

  function mapModalSmelterRows(cids, masterDb) {
    const masterMap = buildMasterDbMap(masterDb);
    const cols = getMasterColIndices();
    return (cids || []).map(cid => enrichMasterSmelter(cid, masterMap, cols));
  }

  // ==========================================
  // 5. UI BADGES & TEXT FORMATTERS
  // ==========================================
  function formatCidBadge(cid) {
    const clean = trimVal(cid);
    if (/^smelter\s*not\s*listed$/i.test(clean)) {
      return '<span class="clickable-cid" data-cid="Smelter not listed" onclick="copyTextToClipboard(\'Smelter not listed\', this, event)" data-tooltip="Smelter not listed (Click to copy)">[NL]</span>';
    }
    if (/^smelter\s*not\s*yet\s*identified$/i.test(clean)) {
      return '<span class="clickable-cid" data-cid="Smelter not yet identified" onclick="copyTextToClipboard(\'Smelter not yet identified\', this, event)" data-tooltip="Smelter not yet identified (Click to copy)">[NYI]</span>';
    }
    const safe = escapeHtml(clean);
    return `<span class="clickable-cid" data-cid="${escapeHtmlAttr(clean)}" onclick="copyTextToClipboard('${clean.replace(/'/g, "\\'")}', this, event)" data-tooltip="Click to copy">${safe}</span>`;
  }

  function resolveFacilityName(cid, rawFacName) {
    const clean = trimVal(cid);
    if (/^smelter\s*not\s*listed$/i.test(clean)) return 'Smelter not listed';
    if (/^smelter\s*not\s*yet\s*identified$/i.test(clean)) return 'Smelter not yet identified';
    return rawFacName || 'Unregistered Facility';
  }

  const getStatusBadge = status => {
    const s = cleanVal(status);
    if (!s) return '';
    return s === 'Conformant' ? '<span class="text-conformant-green">Conformant</span>' : `<span class="text-body font-normal">${escapeHtml(s)}</span>`;
  };

  const getCahraBadge = cahra => {
    const c = cleanVal(cahra);
    return c ? `<span class="text-body font-normal">${escapeHtml(c)}</span>` : '';
  };

  const getLevelBadge = level => {
    const l = cleanVal(level);
    if (!l) return '';
    return l === 'Pinch Point' ? `<span class="text-conformant-green">${escapeHtml(l)}</span>` : `<span class="text-body font-normal">${escapeHtml(l)}</span>`;
  };

  function findSheetName(workbook, candidates) {
    return workbook.SheetNames.find(name => {
      const lower = name.toLowerCase().trim();
      return candidates.some(c => lower.includes(c.toLowerCase()));
    });
  }

  function cleanDateString(rawDate) {
    const str = trimVal(rawDate);
    if (!str) return '-';
    if (/^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(str)) return str;
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return str.split(' GMT')[0].split('T')[0];
  }

  // ==========================================
  // 6. OFFICIAL RMI TEMPLATE 1:1 INSPECTION RENDERER
  // ==========================================
  function renderMrtInspectionHtml(slot, slotBackup) {
    const backup = slotBackup?.backup || {};
    const declRows = Array.isArray(backup.declaration) ? backup.declaration : [];
    const products = Array.isArray(backup.productList) ? backup.productList : [];
    const summary = slotBackup?.summary || {};
    const templateVer = slot['Template Version'] || summary.templateVersion || '-';

    const getFieldVal = labelRegex => {
      for (const row of declRows) {
        if (!Array.isArray(row)) continue;
        for (let c = 0; c < row.length; c++) {
          if (labelRegex.test(trimVal(row[c]))) {
            for (let nextC = c + 1; nextC < row.length; nextC++) {
              const val = trimVal(row[nextC]);
              if (val && !val.startsWith('(*)') && !labelRegex.test(val)) return val;
            }
          }
        }
      }
      return '';
    };

    const companyInfoFields = [
      { label: 'Company Name (*):', val: getFieldVal(/^company\s*name\s*\(\*\):?$/i) || slot['Company Name (Template)'] || summary.companyNameTemplate || '-' },
      { label: 'Declaration Scope or Class (*):', val: getFieldVal(/^declaration\s*scope\s*or\s*class\s*\(\*\):?$/i) || summary.scopeClass || '-' },
      { label: 'Description of Scope:', val: getFieldVal(/^description\s*of\s*scope:?$/i) || '-' },
      { label: 'Company Unique ID:', val: getFieldVal(/^company\s*unique\s*id:?$/i) || '-' },
      { label: 'Company Unique ID Authority:', val: getFieldVal(/^company\s*unique\s*id\s*authority:?$/i) || '-' },
      { label: 'Address:', val: getFieldVal(/^address:?$/i) || '-' },
      { label: 'Contact Name (*):', val: getFieldVal(/^contact\s*name\s*\(\*\):?$/i) || '-' },
      { label: 'Email – Contact (*):', val: getFieldVal(/^email\s*[–-]\s*contact\s*\(\*\):?$/i) || '-' },
      { label: 'Phone – Contact (*):', val: getFieldVal(/^phone\s*[–-]\s*contact\s*\(\*\):?$/i) || '-' },
      { label: 'Authorizer (*):', val: getFieldVal(/^authorizer\s*\(\*\):?$/i) || '-' },
      { label: 'Title - Authorizer:', val: getFieldVal(/^title\s*[–-]\s*authorizer:?$/i) || '-' },
      { label: 'Email - Authorizer (*):', val: getFieldVal(/^email\s*[–-]\s*authorizer\s*\(\*\):?$/i) || '-' },
      { label: 'Phone - Authorizer:', val: getFieldVal(/^phone\s*[–-]\s*authorizer:?$/i) || '-' },
      { label: 'Effective Date (*):', val: cleanDateString(getFieldVal(/^effective\s*date\s*\(\*\):?$/i)) }
    ];

    const companyInfoHtml = companyInfoFields.map(f => `
      <div class="flex-start text-xs mb-1" style="padding:4px 0; border-bottom:1px solid #f1f5f9;">
        <span class="font-semibold text-muted" style="width:230px; min-width:230px;">${f.label}</span>
        <span class="text-main" style="flex:1; word-break:break-all;">${escapeHtml(f.val || '-')}</span>
      </div>`).join('');

    const mineralQuestions = [], companyQuestions = [];
    let currentMineralQ = null, parsingCompanyLevel = false, ansColIdx = -1, commColIdx = -1;

    for (let r = 0; r < declRows.length; r++) {
      const row = declRows[r];
      if (!Array.isArray(row) || !row.length) continue;

      row.forEach((v, c) => {
        const lower = trimVal(v).toLowerCase();
        if (lower === 'answer') ansColIdx = c;
        if (lower === 'comments' || lower === 'comment') commColIdx = c;
      });

      const nonEmpties = row.map((v, idx) => ({ val: trimVal(v), idx })).filter(item => item.val);
      if (!nonEmpties.length) continue;
      const firstCell = nonEmpties[0].val;

      if (/answer\s*the\s*following\s*questions\s*at\s*a\s*company\s*level|company\s*level\s*questions/i.test(firstCell)) {
        if (currentMineralQ) { mineralQuestions.push(currentMineralQ); currentMineralQ = null; }
        parsingCompanyLevel = true;
        continue;
      }

      const targetAnsCol = ansColIdx >= 0 ? ansColIdx : 1;
      const targetCommCol = commColIdx >= 0 ? commColIdx : targetAnsCol + 1;

      if (!parsingCompanyLevel) {
        if (/^(\d+[\.\)])\s*(.+)/.test(firstCell)) {
          if (currentMineralQ) mineralQuestions.push(currentMineralQ);
          currentMineralQ = { title: firstCell, minerals: [] };
          continue;
        }
        if (currentMineralQ) {
          if (/^([A-J][\.\)])\s*(.+)/i.test(firstCell)) {
            mineralQuestions.push(currentMineralQ);
            currentMineralQ = null;
            parsingCompanyLevel = true;
            r--;
            continue;
          }
          let mineralLabel = '';
          for (let c = targetAnsCol - 1; c >= 0; c--) {
            const cellStr = trimVal(row[c]);
            if (cellStr && !/^(mineral\s*\/\s*metal|answer|comments|\d+[\.\)])$/i.test(cellStr) && cellStr.length < 50 && (cellStr.includes('(*)') || /^[A-Za-z\s\(\)\-\/]+$/.test(cellStr))) {
              mineralLabel = cellStr; break;
            }
          }
          const rawAns = trimVal(row[targetAnsCol]);
          const rawComm = targetCommCol >= 0 ? trimVal(row[targetCommCol]) : '';
          if (mineralLabel && rawAns && !/^(answer|comments)$/i.test(rawAns)) {
            currentMineralQ.minerals.push({ name: mineralLabel, answer: rawAns || '-', comments: rawComm || '-' });
          }
        }
      } else if (/^([A-J][\.\)])\s*(.+)/i.test(firstCell)) {
        const isInvalid = v => !v || v === '-' || v === '0' || /^\d{1,4}$/.test(v) || /change\s*drop\s*down\s*menu/i.test(v) || /^(answer|comments?|yes\s*\/\s*no)$/i.test(v);
        let ans = isInvalid(trimVal(row[targetAnsCol])) ? '-' : trimVal(row[targetAnsCol]);
        let comm = isInvalid(trimVal(row[targetCommCol])) ? '-' : trimVal(row[targetCommCol]);

        if (ans === '-') {
          for (let i = 1; i < nonEmpties.length; i++) {
            const v = nonEmpties[i].val;
            if (!isInvalid(v) && /^(yes|no|unknown)/i.test(v)) {
              ans = v;
              const nextComm = nonEmpties.slice(i + 1).find(x => !isInvalid(x.val) && x.val !== ans);
              if (nextComm) comm = nextComm.val;
              break;
            }
          }
        }
        if (comm === '-') {
          const found = nonEmpties.slice(1).find(x => !isInvalid(x.val) && x.val !== ans);
          if (found) comm = found.val;
        }
        companyQuestions.push({ qText: firstCell, answer: ans, comments: isInvalid(comm) ? '-' : comm });
      }
    }
    if (currentMineralQ) mineralQuestions.push(currentMineralQ);

    const mineralQuestionsHtml = mineralQuestions.map(q => `
      <div style="margin-bottom:12px; border:1px solid #e2e8f0; border-radius:6px; overflow:hidden;">
        <div class="bg-slate font-semibold text-main text-sm" style="padding:7px 10px; border-bottom:1px solid #e2e8f0;">${escapeHtml(q.title)}</div>
        <table style="width:100%; border-collapse:collapse; font-size:0.77rem;">
          <thead><tr style="background:#fff; color:#64748b; font-size:0.71rem; text-transform:uppercase; border-bottom:1px solid #f1f5f9;">
            <th class="data-table-th" style="width:35%;">Mineral / Metal</th><th class="data-table-th" style="width:20%;">Answer</th><th class="data-table-th" style="width:45%;">Comments</th>
          </tr></thead>
          <tbody>${q.minerals.length ? q.minerals.map(m => `
            <tr>
              <td class="data-cell text-body" style="padding:6px 8px; border-bottom:1px solid #f1f5f9;">${escapeHtml(m.name)}</td>
              <td class="data-cell text-center text-main font-semibold" style="padding:6px 8px; border-bottom:1px solid #f1f5f9;">${escapeHtml(m.answer)}</td>
              <td class="data-cell text-muted text-xs" style="padding:6px 8px; border-bottom:1px solid #f1f5f9;">${escapeHtml(m.comments)}</td>
            </tr>`).join('') : '<tr><td colspan="3" class="empty-state-row text-sm" style="padding:8px;">No response</td></tr>'}</tbody>
        </table>
      </div>`).join('');

    const companyQuestionsHtml = companyQuestions.map(cq => `
      <div class="text-xs" style="padding:8px 0; border-bottom:1px dashed #e2e8f0;">
        <div class="font-medium text-main mb-1">${escapeHtml(cq.qText)}</div>
        <div class="flex-start gap-3" style="padding-left:8px;">
          <span class="font-semibold text-main">${escapeHtml(cq.answer)}</span>
          ${cq.comments !== '-' ? `<span class="text-muted text-xs">(${escapeHtml(cq.comments)})</span>` : ''}
        </div>
      </div>`).join('');

    let productsRowsHtml = '';
    if (products.length) {
      productsRowsHtml = products.slice(0, 100).map((p, idx) => `
        <tr>
          <td class="data-cell text-center text-muted text-xs">${idx + 1}</td>
          <td class="data-cell font-mono text-main text-xs">${escapeHtml(p['Responder Product Number (*)'] || p['Responder Product Number'] || p.itemNumber || '-')}</td>
          <td class="data-cell text-body text-xs">${escapeHtml(p['Responder Product Name'] || p.itemName || '-')}</td>
          <td class="data-cell font-mono text-body text-xs">${escapeHtml(p['Requester Product Number'] || p.reqItemNumber || '-')}</td>
          <td class="data-cell text-body text-xs">${escapeHtml(p['Requester Product Name'] || p.reqItemName || '-')}</td>
          <td class="data-cell text-muted text-xs">${escapeHtml(p['Comments'] || p.comments || '-')}</td>
        </tr>`).join('');
      if (products.length > 100) {
        productsRowsHtml += `<tr><td colspan="6" class="empty-state-row text-xs" style="padding:8px;">Showing first 100 parts out of ${products.length} registered parts.</td></tr>`;
      }
    } else {
      productsRowsHtml = '<tr><td colspan="6" class="empty-state-row text-sm" style="padding:16px;">No item rows registered in Product List sheet (Completion required only if reporting level "Product" selected).</td></tr>';
    }

    return `
      <div class="flex-col gap-3">
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:12px 16px;">
          <div class="flex-between mb-2" style="border-bottom:1px solid #cbd5e1; padding-bottom:8px;">
            <strong class="text-main text-sm" style="text-transform:uppercase;">Company Information</strong>
            <span class="font-mono text-info font-semibold text-xs" style="background:#e0f2fe; padding:2px 8px; border-radius:4px;">${escapeHtml(templateVer)}</span>
          </div>
          <div class="flex-col">${companyInfoHtml}</div>
        </div>
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:12px 16px;">
          <strong class="text-main text-sm mb-2" style="display:block; text-transform:uppercase;">Due Diligence Questions</strong>
          <div class="flex-col">${mineralQuestionsHtml || '<div class="text-muted text-xs p-2">No mineral question responses found.</div>'}</div>
        </div>
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:12px 16px;">
          <strong class="text-main text-sm mb-2" style="display:block; text-transform:uppercase;">Answer the Following Questions at a Company Level</strong>
          <div class="flex-col">${companyQuestionsHtml || '<div class="text-muted text-xs p-2">No company-level question responses found.</div>'}</div>
        </div>
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:12px 16px;">
          <div class="flex-between mb-2">
            <strong class="text-main text-sm" style="text-transform:uppercase;">Product List</strong>
            <span class="text-muted font-semibold text-xs">Total: ${products.length} item(s)</span>
          </div>
          <div style="max-height:220px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:6px;">
            <table class="data-table" style="font-size:0.75rem;">
              <colgroup><col style="width:5%;"><col style="width:22%;"><col style="width:25%;"><col style="width:18%;"><col style="width:18%;"><col style="width:12%;"></colgroup>
              <thead><tr>
                <th class="data-table-th">No.</th><th class="data-table-th">Responder Product Number (*)</th><th class="data-table-th">Responder Product Name</th>
                <th class="data-table-th">Requester Product Number</th><th class="data-table-th">Requester Product Name</th><th class="data-table-th">Comments</th>
              </tr></thead>
              <tbody>${productsRowsHtml}</tbody>
            </table>
          </div>
        </div>
      </div>`;
  }

  // ==========================================
  // 7. SNAPSHOT & AUDIT DIFF ENGINE
  // ==========================================
  function buildProjectSnapshot(project, submissions, masterDb, completedBy, harvestDate) {
    const projectId = project['Project ID'];
    const allAgg = aggregateAllSmelters(submissions, projectId, masterDb);
    const uniqueAgg = aggregateUniqueSmelters(submissions, projectId, masterDb);
    const projectSlots = (submissions || []).filter(s => s['Project ID'] === projectId);

    const slotSmelters = {};
    projectSlots.forEach(s => {
      slotSmelters[s['Slot ID']] = mapModalSmelterRows(normalizeCidArray(s['Reported CIDs']), masterDb);
    });

    return {
      completedAt: getKstTimestamp(),
      completedDate: getKstDateOnly(),
      completedBy: completedBy || 'Admin',
      masterHarvestDate: harvestDate || 'Current Harvest',
      summary: {
        totalSlots: projectSlots.length,
        submittedSlots: projectSlots.filter(s => s['Status'] === 'Submitted').length,
        totalSmelters: allAgg.rows.length,
        uniqueSmelters: uniqueAgg.rows.length
      },
      allSmelters: allAgg.rows,
      uniqueSmelters: uniqueAgg.rows,
      slotSmelters
    };
  }

  function compareUniqueSmeltersDiff(snapshotUniqueRows, masterDb) {
    const masterMap = buildMasterDbMap(masterDb);
    const fmtOld = v => cleanVal(v) || '(None)';
    const fmtSoc = v => {
      const s = cleanVal(v);
      if (!s) return '';
      return s.startsWith('Y') ? `<span class="text-danger font-semibold">${escapeHtml(s)}</span>` : `<span class="text-body">${escapeHtml(s)}</span>`;
    };

    return (snapshotUniqueRows || []).map(r => {
      const match = masterMap.get(trimVal(r.cid).toUpperCase());
      const liveStatus = match ? (match._rmap || 'Identified') : 'Unmatched';
      const liveCahra = match ? (match._cahra || '-') : '-';
      const liveSocs = match ? (match._socs || '-') : '-';

      const statusChanged = r.ddStatus !== liveStatus;
      const cahraChanged = r.cahra !== liveCahra;
      const socsChanged = r.socs !== liveSocs;

      return {
        ...r,
        isChanged: statusChanged || cahraChanged || socsChanged,
        liveStatus, liveCahra, liveSocs,
        diffStatusHtml: statusChanged ? `<s><em>${escapeHtml(fmtOld(r.ddStatus))}</em></s><br>${getStatusBadge(liveStatus)}` : r.statusHtml,
        diffCahraHtml: cahraChanged ? `<s><em>${escapeHtml(fmtOld(r.cahra))}</em></s><br>${getCahraBadge(liveCahra)}` : r.cahraHtml,
        diffSocsHtml: socsChanged ? `<s><em>${escapeHtml(fmtOld(r.socs))}</em></s><br>${fmtSoc(liveSocs)}` : fmtSoc(r.socs)
      };
    });
  }

  // ==========================================
  // 8. EXCEL EXPORT, CLIPBOARD & VENDOR BULK PARSER
  // ==========================================
  function exportHtmlTableToExcel(tableId, defaultFileName, sheetTitle, projectName = 'Project') {
    if (!window.XLSX) throw new Error('SheetJS(XLSX) 라이브러리가 로드되지 않았습니다.');
    const table = typeof tableId === 'string' ? document.getElementById(tableId) : tableId;
    if (!table) throw new Error('테이블 요소를 찾을 수 없습니다.');

    const headers = Array.from(table.querySelectorAll('thead tr:first-child th')).map(th => th.textContent.trim()).filter(Boolean);
    const rows = [headers];

    table.querySelectorAll('tbody tr').forEach(tr => {
      const row = Array.from(tr.querySelectorAll('td')).map(td => {
        const badgeEl = td.querySelector('.clickable-cid');
        return badgeEl?.getAttribute('data-cid') || td.textContent.trim().replace(/\s+/g, ' ');
      });
      if (row.length === headers.length) rows.push(row);
    });
    if (rows.length <= 1) return false;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheetTitle);
    const cleanPName = (projectName || 'Project').replace(/[\\/:*?"<>|]/g, '_');
    XLSX.writeFile(wb, `${cleanPName}_${defaultFileName}_${getKstDateOnly().replace(/-/g, '')}.xlsx`);
    return true;
  }

  const copyFormattedTable = (headers, rowsData, triggerBtn = null, btnSuccessLabel = '📑 Copy (All)') =>
    copyFormattedTableToClipboard(headers, rowsData, triggerBtn, btnSuccessLabel);

  const VENDOR_EXCEL_HEADERS = [
    'Vendor Name (Master)', 'Vendor Code (Internal)', 'Status',
    'Contact 1 Name', 'Contact 1 Email', 'Contact 2 Name', 'Contact 2 Email',
    'Contact 3 Name', 'Contact 3 Email', 'Contact 4 Name', 'Contact 4 Email', 'Remarks'
  ];

  function exportVendorsToExcel(vendors, defaultFileName = 'Vendor_Master') {
    if (!window.XLSX) throw new Error('SheetJS(XLSX) 라이브러리가 로드되지 않았습니다.');

    const rows = [VENDOR_EXCEL_HEADERS, ...(vendors || []).map(v => [
      v['Vendor Name (Master)'] || v['Master Vendor Name'] || '',
      v['Vendor Code (Internal)'] || v['Internal Code'] || '',
      v['Status'] || 'Active',
      v['Contact 1 Name'] || '', v['Contact 1 Email'] || '',
      v['Contact 2 Name'] || '', v['Contact 2 Email'] || '',
      v['Contact 3 Name'] || '', v['Contact 3 Email'] || '',
      v['Contact 4 Name'] || '', v['Contact 4 Email'] || '',
      v['Remarks'] || ''
    ])];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 25 }, { wch: 18 }, { wch: 10 }, { wch: 15 }, { wch: 25 }, { wch: 15 }, { wch: 25 }, { wch: 15 }, { wch: 25 }, { wch: 15 }, { wch: 25 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Vendors');
    XLSX.writeFile(wb, `${defaultFileName}_${getKstDateOnly().replace(/-/g, '')}.xlsx`);
    return rows.length - 1;
  }

  async function parseVendorMasterFile(file, existingVendors) {
    if (!window.XLSX) throw new Error('SheetJS(XLSX) 라이브러리가 로드되지 않았습니다.');

    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
    if (!rawRows || rawRows.length < 2) throw new Error('엑셀 파일에 유효한 데이터 행이 없습니다.');

    let headerRowIdx = -1;
    const colMap = {};
    for (let r = 0; r < Math.min(rawRows.length, 5); r++) {
      const row = rawRows[r];
      if (!Array.isArray(row)) continue;
      const rowStr = row.map(c => trimVal(c).toLowerCase());
      if (rowStr.some(c => c.includes('vendor name') || c.includes('사명') || c.includes('업체명'))) {
        headerRowIdx = r;
        rowStr.forEach((h, idx) => {
          if (h.includes('vendor name') || h.includes('사명') || h.includes('업체명')) colMap.name = idx;
          else if (h.includes('vendor code') || h.includes('internal code') || h.includes('업체코드') || h === 'code') colMap.code = idx;
          else if (h === 'status' || h.includes('상태')) colMap.status = idx;
          else if (h.includes('remark') || h.includes('비고')) colMap.remarks = idx;
          else {
            for (let i = 1; i <= 4; i++) {
              if (h.includes(`contact ${i} name`) || h === `c${i} name`) colMap[`c${i}Name`] = idx;
              if (h.includes(`contact ${i} email`) || h === `c${i} email`) colMap[`c${i}Email`] = idx;
            }
          }
        });
        break;
      }
    }
    if (headerRowIdx === -1 || colMap.name === undefined) {
      throw new Error('엑셀에서 [Vendor Name (Master)] 헤더 열을 찾을 수 없습니다.');
    }

    const existingCodeMap = new Map(), existingNameMap = new Map();
    (existingVendors || []).forEach(v => {
      const vName = trimVal(v['Vendor Name (Master)'] || v['Master Vendor Name']).toLowerCase();
      const vCode = trimVal(v['Vendor Code (Internal)'] || v['Internal Code']).toLowerCase();
      if (vName) existingNameMap.set(vName, v);
      if (vCode) existingCodeMap.set(vCode, v);
    });

    const toInsert = [], toUpdate = [], skipped = [], allPayloadVendors = [];
    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!Array.isArray(row) || row.every(c => !trimVal(c))) continue;

      const vName = trimVal(row[colMap.name]);
      if (!vName) { skipped.push({ row: r + 1, reason: '사명(Vendor Name)이 비어 있어 제외됨' }); continue; }

      const vCode = colMap.code !== undefined ? trimVal(row[colMap.code]) : '';
      const vStatus = (colMap.status !== undefined ? trimVal(row[colMap.status]) : 'Active').toLowerCase() === 'inactive' ? 'Inactive' : 'Active';
      const vRemarks = colMap.remarks !== undefined ? trimVal(row[colMap.remarks]) : '';
      const contacts = [1, 2, 3, 4].map(i => ({
        name: colMap[`c${i}Name`] !== undefined ? trimVal(row[colMap[`c${i}Name`]]) : '',
        email: colMap[`c${i}Email`] !== undefined ? trimVal(row[colMap[`c${i}Email`]]) : ''
      }));

      const lowerCode = vCode.toLowerCase(), lowerName = vName.toLowerCase();
      if (lowerCode && existingCodeMap.has(lowerCode)) {
        const existing = existingCodeMap.get(lowerCode);
        const existingName = trimVal(existing['Vendor Name (Master)'] || existing['Master Vendor Name']);
        if (existingName.toLowerCase() !== lowerName) {
          skipped.push({ row: r + 1, name: vName, code: vCode, reason: `코드 [${vCode}]는 이미 사명 [${existingName}]으로 등록되어 있어 사명 변경 차단` });
          continue;
        }
        toUpdate.push({ name: existingName, code: vCode, status: vStatus, contacts, remarks: vRemarks, vendorId: existing['Vendor ID'] });
        allPayloadVendors.push({ id: existing['Vendor ID'], name: existingName, code: vCode, status: vStatus, contacts, remarks: vRemarks });
      } else if (existingNameMap.has(lowerName)) {
        const existing = existingNameMap.get(lowerName);
        const targetCode = vCode || existing['Vendor Code (Internal)'] || existing['Internal Code'] || '';
        const resolvedName = existing['Vendor Name (Master)'] || vName;
        toUpdate.push({ name: resolvedName, code: targetCode, status: vStatus, contacts, remarks: vRemarks, vendorId: existing['Vendor ID'] });
        allPayloadVendors.push({ id: existing['Vendor ID'], name: resolvedName, code: targetCode, status: vStatus, contacts, remarks: vRemarks });
      } else {
        const newVndId = `vnd-${Date.now()}-${toInsert.length}`;
        toInsert.push({ name: vName, code: vCode, status: vStatus, contacts, remarks: vRemarks, vendorId: newVndId });
        allPayloadVendors.push({ id: newVndId, name: vName, code: vCode, status: vStatus, contacts, remarks: vRemarks });
      }
    }

    return { toInsert, toUpdate, skipped, allPayloadVendors };
  }

  return {
    parseMrtFile,
    detectTemplateAndVersion,
    aggregateAllSmelters,
    aggregateUniqueSmelters,
    mapModalSmelterRows,
    formatCidBadge,
    resolveFacilityName,
    getStatusBadge,
    getCahraBadge,
    getLevelBadge,
    renderMrtInspectionHtml,
    buildProjectSnapshot,
    compareUniqueSmeltersDiff,
    exportHtmlTableToExcel,
    copyFormattedTable,
    exportVendorsToExcel,
    parseVendorMasterFile
  };
})();