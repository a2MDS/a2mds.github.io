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
    const col = (key, fb) => {
      const idx = typeof getColIndex === 'function' ? getColIndex(key) : -1;
      return idx >= 0 ? idx : fb;
    };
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

  function parseManualNoCidToken(raw) {
    const m = trimVal(raw).match(/^No CID\s*\|\s*([^|]*)\|\s*(.*)$/i);
    if (!m) return null;
    return { metal: trimVal(m[1]), name: trimVal(m[2]) || 'Unnamed Smelter' };
  }

  function enrichMasterSmelter(cid, masterMap, cols) {
    const manual = parseManualNoCidToken(cid);
    if (manual) {
      return {
        metal: manual.metal || 'Other',
        cid,
        ddStatus: 'Unmatched',
        cahra: '',
        socs: '',
        level: '',
        facName: `[Manual] ${manual.name}`,
        country: '',
        cidHtml: formatCidBadge(cid),
        statusHtml: getStatusBadge('Unmatched'),
        cahraHtml: getCahraBadge('')
      };
    }

    const match = masterMap.get(trimVal(cid).toUpperCase());
    const ddStatus = match ? (match._rmap || 'Identified') : 'Unmatched';
    const metal = match ? (match[cols.metal] || '') : '';
    const facName = resolveFacilityName(cid, match ? match[cols.name] : null);
    const country = match ? (match[cols.country] || '') : '';
    const cahra = match ? cleanVal(match._cahra) : '';
    const socs = match ? normalizeSocValue(match._socs) : '';
    const level = match ? (match[cols.level] || '') : '';

    return {
      metal, cid, ddStatus, cahra, socs, level, facName, country,
      cidHtml: formatCidBadge(cid),
      statusHtml: getStatusBadge(ddStatus),
      cahraHtml: getCahraBadge(cahra)
    };
  }

  const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

  // Declarative Sheet Registry: add new RMI tabs here; only sheets present in the workbook are saved.
  // canonicalHeaders + fallbackHeaderRowIdx enable language-independent parsing (Korean/Chinese/Japanese/EU/etc.).
  const MRT_SHEET_REGISTRY = [
    {
      key: 'declaration',
      label: 'Declaration',
      patterns: ['declaration'],
      type: 'declaration'
    },
    {
      key: 'smelterList',
      label: 'Smelter List',
      patterns: ['smelter list'],
      type: 'table',
      headerKeywords: ['metal', 'smelter look-up', 'smelter identification'],
      fallbackHeaderRowIdx: 3,
      minHeaderCols: 4
    },
    {
      key: 'productList',
      label: 'Product List',
      patterns: ['product list'],
      type: 'table',
      headerKeywords: ['responder product number', 'product number', 'product name'],
      fallbackHeaderRowIdx: 3,
      minHeaderCols: 3,
      canonicalHeaders: [
        'Responder Product Number (*)',
        'Responder Product Name',
        'Requester Product Number',
        'Requester Product Name',
        'Comments'
      ]
    },
    {
      key: 'mineralsScope',
      label: 'Minerals Scope',
      patterns: ['minerals scope'],
      type: 'table',
      headerKeywords: ['select minerals', 'minerals/metals in scope', 'reasons for inclusion'],
      fallbackHeaderRowIdx: 6,
      minHeaderCols: 2,
      canonicalHeaders: [
        'Select Minerals/Metals in Scope',
        'Reasons for inclusion on the AMRT'
      ]
    },
    {
      key: 'mineList',
      label: 'Mine List',
      patterns: ['mine list'],
      type: 'table',
      headerKeywords: ['mine facility', 'name of smelter', 'mine identification'],
      fallbackHeaderRowIdx: 3,
      minHeaderCols: 5,
      canonicalHeaders: [
        'Metal',
        'Name of Smelter(s) sourcing from this Mine Facility',
        'Mine Facility (Site) Name',
        'Mine Identification (e.g. CID)',
        'Source of Mine Facility Identification Number',
        'Mine Facility Country',
        'Mine Facility Street',
        'Mine Facility City',
        'Mine Facility Location: State / Province',
        'Mine Facility Contact Name',
        'Mine Facility Contact Email',
        'Proposed next steps',
        'Comments'
      ]
    },
    {
      key: 'batteryScList',
      label: 'Battery SC List',
      patterns: ['battery sc list', 'battery supply chain list'],
      type: 'formTable',
      headerKeywords: ['battery supply chain stage', 'battery supply chain facility', 'associated smelter'],
      fallbackHeaderRowIdx: 9,
      minHeaderCols: 5,
      canonicalHeaders: [
        'Battery Supply Chain Stage (*)',
        'Materials',
        'Battery Supply Chain Facility (Site) Name (*)',
        'Battery Supply Chain Facility Identification',
        'Source of Facility Identification Number',
        'Battery Supply Chain Facility Country',
        'Battery Supply Chain Facility Street',
        'Battery Supply Chain Facility City',
        'Battery Supply Chain Facility Location: State / Province',
        'Battery Supply Chain Facility Contact Name',
        'Battery Supply Chain Facility Contact Email',
        'Associated Smelter(s) / Refiner(s) (e.g. CID)',
        'Proposed next steps',
        'Comments'
      ]
    }
  ];

  // ==========================================
  // 1. MAIN PARSING ENTRYPOINT
  // ==========================================
  async function parseMrtFile(file, expectedScope, smelterMasterDb) {
    if (!window.XLSX) throw new Error('SheetJS (XLSX) library is not loaded.');
    if (file && file.size > MAX_UPLOAD_BYTES) throw new Error('File size exceeds the 20MB limit. Please reduce the file size and try again.');

    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const templateInfo = detectTemplateAndVersion(workbook);

    if (expectedScope && templateInfo.scope !== 'UNKNOWN' && templateInfo.scope !== expectedScope) {
      const err = new Error(`Template mismatch: Current project is [${expectedScope}], but uploaded file is [${templateInfo.scope} (${templateInfo.version})].`);
      err.code = 'SCOPE_MISMATCH';
      err.detectedScope = templateInfo.scope;
      err.detectedVersion = templateInfo.version;
      throw err;
    }

    let declParsed = { companyName: '', scopeClass: '', rawRows: [] };
    const fullBackup = {};

    for (const spec of MRT_SHEET_REGISTRY) {
      const matchedSheetName = findSheetName(workbook, spec.patterns);
      if (!matchedSheetName) continue;

      if (spec.type === 'declaration') {
        declParsed = parseDeclarationSheet(workbook, matchedSheetName);
        fullBackup[spec.key] = declParsed.rawRows;
      } else if (spec.type === 'formTable') {
        const parsed = parseFormTableSheet(workbook, matchedSheetName, spec);
        fullBackup[spec.key] = { questions: parsed.questions, rows: parsed.rows };
      } else {
        const parsed = parseTableSheet(workbook, matchedSheetName, spec);
        fullBackup[spec.key] = parsed.rows;
      }
    }

    const checkerSheetName = findSheetName(workbook, ['checker']);
    if (checkerSheetName && workbook.Sheets[checkerSheetName]) {
      const d2Cell = workbook.Sheets[checkerSheetName]['D2'];
      const EXCEL_ERR_MAP = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };
      let d2Val = null;
      if (d2Cell) {
        if (d2Cell.t === 'e') d2Val = d2Cell.w || EXCEL_ERR_MAP[d2Cell.v] || '#ERROR';
        else d2Val = d2Cell.v !== undefined ? d2Cell.v : d2Cell.w;
      }
      fullBackup.checker = { d2: d2Val };
    }
    fullBackup.uploadedAt = new Date().toISOString();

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
      fullBackup,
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

  function extractRequiredFieldCandidates(cleanRows) {
    // Structural fallback for non-English Declaration sheets:
    // Company Info rows precede the first numbered question (1. ...) and end with (*): or (*)
    const candidates = [];
    for (const row of cleanRows) {
      if (!Array.isArray(row)) continue;
      const nonEmpties = row.map((v, idx) => ({ val: trimVal(v), idx })).filter(x => x.val);
      if (!nonEmpties.length) continue;
      if (/^1[\.\)]\s+/.test(nonEmpties[0].val)) break;

      const labelItem = nonEmpties[0];
      const lbl = labelItem.val;
      if (lbl.length > 60 || !/\(\*\)\s*:?\s*$/.test(lbl)) continue;
      const valItem = nonEmpties.slice(1).find(x => x.val && !x.val.includes('(*)') && !/^(note|참고|注|注意)\s*:/i.test(x.val));
      candidates.push({ label: lbl, val: valItem ? valItem.val : '' });
    }
    return candidates;
  }

  function parseDeclarationSheet(workbook, exactSheetName = null) {
    const sheetName = exactSheetName || findSheetName(workbook, ['declaration']);
    if (!sheetName) return { companyName: '', scopeClass: '', rawRows: [] };

    const jsonRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '' });
    let companyName = '', scopeClass = '';
    const cleanRows = [];

    for (const row of jsonRows) {
      if (!Array.isArray(row)) continue;
      // Restrict to visible form columns (A..J, indices 0..9) to exclude hidden formula columns (K..AH)
      const visibleRow = row.slice(0, 10).map(trimVal);
      if (visibleRow.every(v => !v)) continue;

      // Stop at copyright footer to exclude hidden dropdown lists below the form
      if (visibleRow.some(v => /^©\s*\d{4}\s*Responsible Minerals Initiative/i.test(v))) break;

      cleanRows.push(visibleRow);

      for (let c = 0; c < visibleRow.length; c++) {
        const cellVal = visibleRow[c];
        if (!companyName && /(company\s*name\s*\(\*\)|회사\s*이름\s*\(\*\)|기업명|公司名称\s*\(\*\)|会社名\s*\(\*\)|firmenname\s*\(\*\)|nom\s*de\s*la\s*soci[eé]t[eé]\s*\(\*\))/i.test(cellVal)) {
          companyName = visibleRow.slice(c + 1, c + 4).find(v => v && !v.includes('*')) || '';
        }
        if (!scopeClass && /(declaration\s*scope|선언\s*범위|声明范围|宣言範囲|erkl[aä]rungsumfang|port[eé]e\s*de\s*la\s*d[eé]claration)/i.test(cellVal)) {
          scopeClass = visibleRow.slice(c + 1, c + 4).find(v => v && !/^(note|참고|注|注意)\s*[:：]/i.test(v)) || '';
        }
      }
    }

    // Positional fallback for any other language (1st (*) field = Company Name, 2nd (*) field = Declaration Scope)
    if (!companyName || !scopeClass) {
      const reqFields = extractRequiredFieldCandidates(cleanRows);
      if (!companyName && reqFields[0]?.val) companyName = reqFields[0].val;
      if (!scopeClass && reqFields[1]?.val) scopeClass = reqFields[1].val;
    }

    return { companyName, scopeClass, rawRows: cleanRows };
  }

  function extractTableFromRawData(rawData, specOrKeywords, maxHeaderScanRows = 20, sheet = null) {
    if (!rawData?.length) return { headerRowIdx: -1, headers: [], rows: [] };

    const isSpec = specOrKeywords && !Array.isArray(specOrKeywords);
    const headerKeywords = isSpec ? (specOrKeywords.headerKeywords || []) : (specOrKeywords || []);
    const canonicalHeaders = isSpec && Array.isArray(specOrKeywords.canonicalHeaders) ? specOrKeywords.canonicalHeaders : null;
    const minHeaderCols = (isSpec && specOrKeywords.minHeaderCols) || 2;
    const fallbackHintIdx = isSpec && Number.isInteger(specOrKeywords.fallbackHeaderRowIdx) ? specOrKeywords.fallbackHeaderRowIdx : -1;
    const hiddenColSet = new Set();
    if (Array.isArray(sheet?.['!cols'])) {
      sheet['!cols'].forEach((colInfo, idx) => { if (colInfo?.hidden) hiddenColSet.add(idx); });
    }

    let headerRowIdx = -1, matchedByEnglish = false;

    // Pass 1: English keyword header detection
    for (let r = 0; r < Math.min(rawData.length, maxHeaderScanRows); r++) {
      const row = rawData[r];
      if (!Array.isArray(row)) continue;
      const matched = row.filter((cell, cIdx) => {
        if (hiddenColSet.has(cIdx)) return false;
        const s = trimVal(cell).toLowerCase();
        return s.length > 0 && s.length < 100 && headerKeywords.some(kw => s.includes(kw));
      });
      if (matched.length >= 2) {
        headerRowIdx = r;
        matchedByEnglish = true;
        break;
      }
    }

    // Pass 2: Language-independent structural fallback (for Korean/Chinese/Japanese/German/French/etc.)
    if (headerRowIdx === -1) {
      let bestScore = -1;
      for (let r = 0; r < Math.min(rawData.length, maxHeaderScanRows); r++) {
        const row = rawData[r];
        if (!Array.isArray(row)) continue;
        const nonEmptyCells = row
          .map((v, idx) => (hiddenColSet.has(idx) ? '' : trimVal(v)))
          .filter(Boolean);
        if (nonEmptyCells.length < minHeaderCols) continue;
        if (nonEmptyCells.some(s => s.length > 140 || /^(step\s*1|to\s*begin|select\s*language|©|http)/i.test(s))) continue;

        let score = nonEmptyCells.length * 10;
        if (canonicalHeaders && nonEmptyCells.length >= canonicalHeaders.length) score += 50;
        if (fallbackHintIdx >= 0) score -= Math.abs(r - fallbackHintIdx) * 3;
        if (score > bestScore) {
          bestScore = score;
          headerRowIdx = r;
        }
      }
    }

    if (headerRowIdx === -1) return { headerRowIdx: -1, headers: [], rows: [] };

    // Build strictly official visible column map (excludes hidden helper/formula columns like N..S in Mine List)
    const rawHeaderRow = rawData[headerRowIdx] || [];
    const activeCols = [];
    for (let c = 0; c < rawHeaderRow.length; c++) {
      if (hiddenColSet.has(c)) continue;
      const hRaw = trimVal(rawHeaderRow[c]);
      if (!hRaw) continue;
      if (canonicalHeaders) {
        if (activeCols.length >= canonicalHeaders.length) break;
        activeCols.push({ idx: c, key: canonicalHeaders[activeCols.length] });
      } else {
        if (hRaw !== '__proto__' && hRaw !== 'constructor' && hRaw !== 'prototype') {
          activeCols.push({ idx: c, key: hRaw });
        }
      }
    }

    const cleanRows = [];
    for (let r = headerRowIdx + 1; r < rawData.length; r++) {
      const row = rawData[r];
      if (!Array.isArray(row)) continue;
      const hasData = activeCols.some(col => {
        const s = trimVal(row[col.idx]);
        return s && s !== '0' && s !== '-' && !s.startsWith('©');
      });
      if (!hasData) continue;

      const rowObj = {};
      let hasValidKey = false;
      for (const col of activeCols) {
        const val = trimVal(row[col.idx]);
        if (val) {
          rowObj[col.key] = val;
          hasValidKey = true;
        }
      }
      if (hasValidKey) cleanRows.push(rowObj);
    }

    return { headerRowIdx, headers: activeCols.map(c => c.key), rows: cleanRows, matchedByEnglish };
  }

  function parseTableSheet(workbook, targetSheetNameOrPattern, specOrKeywords) {
    const sheetName = workbook.Sheets[targetSheetNameOrPattern]
      ? targetSheetNameOrPattern
      : findSheetName(workbook, [targetSheetNameOrPattern]);
    if (!sheetName) return { headers: [], rows: [] };

    const sheet = workbook.Sheets[sheetName];
    const rawData = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const { headers, rows } = extractTableFromRawData(rawData, specOrKeywords, 18, sheet);
    return { headers, rows };
  }

  function parseFormTableSheet(workbook, targetSheetNameOrPattern, specOrKeywords) {
    const sheetName = workbook.Sheets[targetSheetNameOrPattern]
      ? targetSheetNameOrPattern
      : findSheetName(workbook, [targetSheetNameOrPattern]);
    if (!sheetName) return { questions: [], headers: [], rows: [] };

    const sheet = workbook.Sheets[sheetName];
    const rawData = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const { headerRowIdx, headers, rows } = extractTableFromRawData(rawData, specOrKeywords, 20, sheet);
    const scanEnd = headerRowIdx > 0 ? headerRowIdx : Math.min(rawData.length, 10);
    const maxVisibleCols = Array.isArray(specOrKeywords?.canonicalHeaders) ? specOrKeywords.canonicalHeaders.length : 14;

    const questions = [];
    let lastAnsColIdx = -1;
    for (let r = 0; r < scanEnd; r++) {
      const row = rawData[r];
      if (!Array.isArray(row)) continue;
      // Restrict to visible columns (e.g. A..N, indices 0..13) to ignore hidden dropdown lists in P..R
      const nonEmpties = row.slice(0, maxVisibleCols).map((v, idx) => ({ val: trimVal(v), idx })).filter(item => item.val);
      if (!nonEmpties.length) continue;

      const first = nonEmpties[0];
      const qMatch = first.val.match(/^([A-Z]{1,4}\d+)[\.\)]\s*(.+)/i);
      if (qMatch) {
        const ansItem = nonEmpties.slice(1).find(item => item.val && !/^step\s*\d/i.test(item.val));
        lastAnsColIdx = ansItem ? ansItem.idx : -1;
        questions.push({
          id: qMatch[1].toUpperCase(),
          question: first.val,
          answer: ansItem ? ansItem.val : '',
          necessary: ''
        });
      } else if (questions.length > 0 && !questions[questions.length - 1].necessary) {
        const isEnNec = /is\s*it\s*necessary\s*to\s*include/i.test(first.val);
        const sameColItem = lastAnsColIdx >= 0 ? nonEmpties.find(item => item.idx === lastAnsColIdx && item.val.length <= 20) : null;
        if (isEnNec || sameColItem) {
          const necItem = sameColItem || nonEmpties.slice(1).find(item => item.val);
          if (necItem) questions[questions.length - 1].necessary = necItem.val;
        }
      }
    }

    return { questions, headers, rows };
  }

  // ==========================================
  // 3. SMELTER EXTRACTION & CONFORMANCE EVALUATION
  // ==========================================
  function isPlaceholderSmelterCell(val) {
    const s = trimVal(val).toLowerCase();
    if (!s || s === '-' || s === '0' || s === 'n/a' || s === 'none' || s === 'false') return true;
    return /^(select\b|smelter\s*look-?up|smelter\s*name|metal\s*\(|country|©|http)/i.test(s);
  }

  function extractUniqueCidsFromSheet(sheet) {
    if (!sheet) return [];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const cidSet = new Set();
    const cidRegex = /CID\d{6}/i;

    // Dynamically detect Smelter List header row (fallback to standard row index 3)
    let headerRowIdx = 3;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      const joined = row.slice(0, 8).map(v => trimVal(v).toLowerCase()).join(' | ');
      if ((joined.includes('metal') || joined.includes('광물') || joined.includes('金属') || joined.includes('メタル')) &&
          (joined.includes('smelter') || joined.includes('제련소') || joined.includes('look-up') || joined.includes('精錬所'))) {
        headerRowIdx = r;
        break;
      }
    }

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      let foundCid = false;

      [0, 5].forEach(colIdx => {
        const m = trimVal(row[colIdx]).match(cidRegex);
        if (m) { cidSet.add(m[0].toUpperCase()); foundCid = true; }
      });

      if (!foundCid) {
        const valB = trimVal(row[1]);
        const valC = trimVal(row[2]);
        const valD = trimVal(row[3]);
        const valE = trimVal(row[4]);

        if (/smelter\s*not\s*yet\s*identified/i.test(valC) || /smelter\s*not\s*yet\s*identified/i.test(valD)) {
          cidSet.add('Smelter not yet identified');
        } else if (/smelter\s*not\s*listed/i.test(valC) || /smelter\s*not\s*listed/i.test(valD)) {
          cidSet.add('Smelter not listed');
        } else {
          // FIX-03: Detect manually entered smelter rows lacking a valid CID
          const metalClean = isPlaceholderSmelterCell(valB) ? '' : valB;
          const nameClean = !isPlaceholderSmelterCell(valD)
            ? valD
            : (!isPlaceholderSmelterCell(valC) ? valC : '');
          const countryClean = isPlaceholderSmelterCell(valE) ? '' : valE;
          if (nameClean || (metalClean && countryClean)) {
            const labelName = nameClean || countryClean;
            cidSet.add(`No CID | ${metalClean || 'Other'} | ${labelName}`);
          }
        }
      }
    }
    return Array.from(cidSet);
  }

  function evaluateSmelterConformance(cids, masterDb) {
    if (!cids?.length) return { status: 'Attention Required', issues: ['No smelters (CIDs) reported.'] };

    const issues = [];
    let hasIssue = false, hasActive = false, hasSanctioned = false;
    const { name: nameIdx } = getMasterColIndices();
    const masterMap = buildMasterDbMap(masterDb);

    cids.forEach(item => {
      const cleanItem = trimVal(item);
      if (/^smelter\s*not\s*yet\s*identified$/i.test(cleanItem)) {
        issues.push('Unidentified smelter reported in supply chain (Smelter not yet identified)');
        hasIssue = true; return;
      }
      if (/^smelter\s*not\s*listed$/i.test(cleanItem)) {
        issues.push('Smelter not listed in RMI (Smelter not listed)');
        hasIssue = true; return;
      }
      const manual = parseManualNoCidToken(cleanItem);
      if (manual) {
        issues.push(`Manual smelter entry without CID (${manual.metal ? manual.metal + ': ' : ''}${manual.name})`);
        hasIssue = true; return;
      }

      const master = masterMap.get(cleanItem.toUpperCase());
      if (!master) {
        issues.push(`${cleanItem}: Not found in RMI Master DB (Unmatched)`);
        hasIssue = true; return;
      }

      if (Boolean(normalizeSocValue(master._socs || master.soc)) || master.sanctioned === 'Sanctioned') {
        issues.push(`${cleanItem}: Sanctioned / Smelter of Concern (SoCs)`);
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
      : 'Attention Required';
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

  function aggregateAllSmelters(submissions, activeProjectId, masterDb, prebuiltMasterMap = null) {
    const slots = (submissions || []).filter(s => s['Project ID'] === activeProjectId && s['Status'] === 'Submitted');
    const masterMap = prebuiltMasterMap || buildMasterDbMap(masterDb);
    const cols = getMasterColIndices();
    const rows = [];

    slots.forEach(slot => {
      const supplierLabel = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Unknown';
      normalizeCidArray(slot['Reported CIDs']).forEach(cid => {
        const enriched = enrichMasterSmelter(cid, masterMap, cols);
        rows.push({ slotId: slot['Slot ID'], supplierLabel, ...enriched });
      });
    });

    return { rows };
  }

  function aggregateUniqueSmelters(submissions, activeProjectId, masterDb, prebuiltMasterMap = null) {
    const slots = (submissions || []).filter(s => s['Project ID'] === activeProjectId && s['Status'] === 'Submitted');
    const masterMap = prebuiltMasterMap || buildMasterDbMap(masterDb);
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

    const rows = Array.from(uniqueMap.keys()).sort().map(uKey => {
      const entry = uniqueMap.get(uKey);
      const suppliersArr = Array.from(entry.suppliers);
      const enriched = enrichMasterSmelter(entry.rawCid, masterMap, cols);
      return { ...enriched, suppliersArr, suppliersText: suppliersArr.join(', ') };
    });

    return { rows };
  }

  function mapModalSmelterRows(cids, masterDb, prebuiltMasterMap = null) {
    const masterMap = prebuiltMasterMap || buildMasterDbMap(masterDb);
    const cols = getMasterColIndices();
    return (cids || []).map(cid => enrichMasterSmelter(cid, masterMap, cols));
  }

  function resolveFacilityDdStatus(rawId, masterMap) {
    const cleanId = trimVal(rawId);
    if (!cleanId || cleanId === '-') {
      return { id: '', ddStatus: '', cidHtml: '', statusHtml: '' };
    }
    const match = masterMap.get(cleanId.toUpperCase());
    const ddStatus = match ? (match._rmap || 'Identified') : 'Unmatched';
    return {
      id: cleanId,
      ddStatus,
      cidHtml: formatCidBadge(cleanId),
      statusHtml: getStatusBadge(ddStatus)
    };
  }

  function pickRowVal(row, keyMatchers) {
    if (!row || typeof row !== 'object') return '';
    const keys = Object.keys(row);
    for (const matcher of keyMatchers) {
      if (typeof matcher === 'string') {
        if (row[matcher] !== undefined && trimVal(row[matcher])) return trimVal(row[matcher]);
        const target = matcher.toLowerCase();
        const found = keys.find(k => k.toLowerCase().trim() === target && trimVal(row[k]));
        if (found) return trimVal(row[found]);
      } else if (matcher instanceof RegExp) {
        const found = keys.find(k => matcher.test(k) && trimVal(row[k]));
        if (found) return trimVal(row[found]);
      }
    }
    return '';
  }

  function aggregateProducts(submissions, activeProjectId, backupsBySlotId) {
    const slots = (submissions || []).filter(s => s['Project ID'] === activeProjectId && s['Status'] === 'Submitted');
    const rows = [];

    slots.forEach(slot => {
      const slotId = slot['Slot ID'];
      const supplierLabel = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Unknown';
      const productList = backupsBySlotId?.[slotId]?.productList;
      if (!Array.isArray(productList) || !productList.length) return;

      productList.forEach(p => {
        rows.push({
          slotId,
          supplierLabel,
          responderPartNum: pickRowVal(p, ['Responder Product Number (*)', 'Responder Product Number', /responder\s*product\s*number/i, 'itemNumber']),
          responderPartName: pickRowVal(p, ['Responder Product Name', /responder\s*product\s*name/i, 'itemName']),
          requesterPartNum: pickRowVal(p, ['Requester Product Number', /requester\s*product\s*number/i, 'reqItemNumber']),
          requesterPartName: pickRowVal(p, ['Requester Product Name', /requester\s*product\s*name/i, 'reqItemName']),
          comments: pickRowVal(p, ['Comments', 'Comment', /^comments?$/i, 'comments'])
        });
      });
    });

    return { rows };
  }

  function aggregateMines(submissions, activeProjectId, backupsBySlotId, masterDb, prebuiltMasterMap = null) {
    const slots = (submissions || []).filter(s => s['Project ID'] === activeProjectId && s['Status'] === 'Submitted');
    const masterMap = prebuiltMasterMap || buildMasterDbMap(masterDb);
    const rows = [];

    slots.forEach(slot => {
      const slotId = slot['Slot ID'];
      const supplierLabel = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Unknown';
      const mineList = backupsBySlotId?.[slotId]?.mineList;
      if (!Array.isArray(mineList) || !mineList.length) return;

      mineList.forEach(m => {
        const rawMineId = pickRowVal(m, ['Mine Identification (e.g. CID)', /mine\s*identification/i]);
        const dd = resolveFacilityDdStatus(rawMineId, masterMap);
        rows.push({
          slotId,
          supplierLabel,
          metal: pickRowVal(m, ['Metal', /^metal$/i]),
          smelterName: pickRowVal(m, ['Name of Smelter(s) sourcing from this Mine Facility', /name\s*of\s*smelter/i]),
          mineName: pickRowVal(m, ['Mine Facility (Site) Name', /mine\s*facility.*name/i]),
          mineId: dd.id,
          mineIdHtml: dd.cidHtml,
          ddStatus: dd.ddStatus,
          statusHtml: dd.statusHtml,
          country: pickRowVal(m, ['Mine Facility Country', /mine\s*facility\s*country/i]),
          contactName: pickRowVal(m, ['Mine Facility Contact Name', /contact\s*name/i]),
          contactEmail: pickRowVal(m, ['Mine Facility Contact Email', /contact\s*email/i]),
          comments: pickRowVal(m, ['Comments', 'Comment', /^comments?$/i])
        });
      });
    });

    return { rows };
  }

  function aggregateBatterySc(submissions, activeProjectId, backupsBySlotId, masterDb, prebuiltMasterMap = null) {
    const slots = (submissions || []).filter(s => s['Project ID'] === activeProjectId && s['Status'] === 'Submitted');
    const masterMap = prebuiltMasterMap || buildMasterDbMap(masterDb);
    const rows = [];

    slots.forEach(slot => {
      const slotId = slot['Slot ID'];
      const supplierLabel = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Unknown';
      const bscData = backupsBySlotId?.[slotId]?.batteryScList;
      if (!bscData) return;

      const isObj = !Array.isArray(bscData) && typeof bscData === 'object';
      const questions = isObj && Array.isArray(bscData.questions) ? bscData.questions : [];
      const bscRows = isObj ? (Array.isArray(bscData.rows) ? bscData.rows : []) : (Array.isArray(bscData) ? bscData : []);
      const eb1Q = questions.find(q => /^EB1$/i.test(trimVal(q.id))) || questions[0] || null;
      const eb1Answer = trimVal(eb1Q?.answer);

      if (!bscRows.length) {
        if (eb1Answer) {
          rows.push({
            slotId,
            supplierLabel,
            eb1Answer,
            stage: '',
            materials: '',
            facilityName: '',
            facilityId: '',
            facilityIdHtml: '',
            ddStatus: '',
            statusHtml: '',
            contactName: '',
            contactEmail: '',
            associatedSmelters: '',
            comments: ''
          });
        }
        return;
      }

      bscRows.forEach(b => {
        const rawFacId = pickRowVal(b, ['Battery Supply Chain Facility Identification', /facility\s*identification$/i]);
        const dd = resolveFacilityDdStatus(rawFacId, masterMap);
        rows.push({
          slotId,
          supplierLabel,
          eb1Answer,
          stage: pickRowVal(b, ['Battery Supply Chain Stage (*)', 'Battery Supply Chain Stage', /supply\s*chain\s*stage/i]),
          materials: pickRowVal(b, ['Materials', /^materials?$/i]),
          facilityName: pickRowVal(b, ['Battery Supply Chain Facility (Site) Name (*)', 'Battery Supply Chain Facility (Site) Name', /facility.*site.*name/i]),
          facilityId: dd.id,
          facilityIdHtml: dd.cidHtml,
          ddStatus: dd.ddStatus,
          statusHtml: dd.statusHtml,
          contactName: pickRowVal(b, ['Battery Supply Chain Facility Contact Name', /contact\s*name/i]),
          contactEmail: pickRowVal(b, ['Battery Supply Chain Facility Contact Email', /contact\s*email/i]),
          associatedSmelters: pickRowVal(b, ['Associated Smelter(s) / Refiner(s) (e.g. CID)', /associated\s*smelter/i]),
          comments: pickRowVal(b, ['Comments', 'Comment', /^comments?$/i])
        });
      });
    });

    return { rows };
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
    const manual = parseManualNoCidToken(clean);
    if (manual) {
      return `<span class="clickable-cid" data-cid="${escapeHtmlAttr(manual.name)}" onclick="copyTextToClipboard(this.getAttribute('data-cid'), this, event)" data-tooltip="Manual smelter entry without CID (Click to copy)">[No CID]</span>`;
    }
    const safe = escapeHtml(clean);
    return `<span class="clickable-cid" data-cid="${escapeHtmlAttr(clean)}" onclick="copyTextToClipboard(this.getAttribute('data-cid'), this, event)" data-tooltip="Click to copy">${safe}</span>`;
  }

  function resolveFacilityName(cid, rawFacName) {
    const clean = trimVal(cid);
    if (/^smelter\s*not\s*listed$/i.test(clean)) return 'Smelter not listed';
    if (/^smelter\s*not\s*yet\s*identified$/i.test(clean)) return 'Smelter not yet identified';
    const manual = parseManualNoCidToken(clean);
    if (manual) return `[Manual] ${manual.name}`;
    return rawFacName || 'Unregistered Facility';
  }

  const normalizeSocValue = soc => {
    const s = cleanVal(soc);
    if (!s) return '';
    const lower = s.toLowerCase();
    if (lower === 'common' || lower === 'y (common)') return 'Common';
    if (lower === 'user-defined' || lower === 'y (user)') return 'User-defined';
    return s;
  };

  const getSocBadge = soc => {
    const s = normalizeSocValue(soc);
    return s ? `<span class="text-body font-normal">${escapeHtml(s)}</span>` : '';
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
  // 6. OFFICIAL RMI TEMPLATE 1:1 INSPECTION RENDERER (TABBED VIEW)
  // ==========================================
  const DECL_ANSWER_HEADER_RE = /^(answer|답변|응답|回答|réponse|antwort|respuesta)$/i;
  const DECL_COMMENT_HEADER_RE = /^(comments?|코멘트|의견|비고|설명|备注|コメント|commentaires?|kommentare?|comentarios?)$/i;
  const DECL_COMPANY_SECTION_RE = /answer\s*the\s*following\s*questions\s*at\s*a\s*company\s*level|company\s*level\s*questions|회사\s*차원에서\s*다음\s*질문/i;

  function extractDeclFieldVal(declRows, labelRegex) {
    for (const row of declRows) {
      for (let c = 0; c < Math.min(row.length, 6); c++) {
        if (labelRegex.test(row[c])) {
          for (let nextC = c + 1; nextC <= Math.min(c + 3, row.length - 1); nextC++) {
            const val = row[nextC];
            if (val && !val.startsWith('(*)') && !labelRegex.test(val) && !/^(note|참고|注|注意)\s*[:：]/i.test(val)) return val;
          }
          return '';
        }
      }
    }
    return '';
  }

  function isInvalidDeclAnswer(v) {
    return !v || v === '-' || v === '0' || /^\d{1,4}$/.test(v)
      || /change\s*drop\s*down\s*menu/i.test(v)
      || DECL_ANSWER_HEADER_RE.test(v)
      || DECL_COMMENT_HEADER_RE.test(v)
      || /^yes\s*\/\s*no$/i.test(v);
  }

  function parseDeclarationQuestions(declRows) {
    const mineralQuestions = [], companyQuestions = [];
    let currentMineralQ = null, currentCompanyQ = null, parsingCompanyLevel = false, ansColIdx = -1, commColIdx = -1;

    for (let r = 0; r < declRows.length; r++) {
      const row = declRows[r];
      if (!Array.isArray(row) || !row.length) continue;

      row.forEach((v, c) => {
        if (DECL_ANSWER_HEADER_RE.test(v)) ansColIdx = c;
        if (DECL_COMMENT_HEADER_RE.test(v)) commColIdx = c;
      });

      const nonEmpties = row.map((v, idx) => ({ val: v, idx })).filter(item => item.val);
      if (!nonEmpties.length) continue;
      const firstCell = nonEmpties[0].val;

      if (DECL_COMPANY_SECTION_RE.test(firstCell)) {
        if (currentMineralQ) { mineralQuestions.push(currentMineralQ); currentMineralQ = null; }
        parsingCompanyLevel = true;
        continue;
      }

      const targetAnsCol = ansColIdx >= 0 ? ansColIdx : 3;
      const targetCommCol = commColIdx >= 0 ? commColIdx : targetAnsCol + 3;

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
            const cellStr = row[c];
            if (
              cellStr &&
              !DECL_ANSWER_HEADER_RE.test(cellStr) &&
              !DECL_COMMENT_HEADER_RE.test(cellStr) &&
              !/^(mineral\s*\/\s*metal|\d+[\.\)]?)$/i.test(cellStr) &&
              cellStr.length < 60
            ) {
              mineralLabel = cellStr; break;
            }
          }
          let rawAns = trimVal(row[targetAnsCol]);
          let rawComm = targetCommCol >= 0 ? trimVal(row[targetCommCol]) : '';
          if (!rawAns && nonEmpties.length >= 2 && mineralLabel) {
            const labelItemIdx = nonEmpties.findIndex(x => x.val === mineralLabel);
            if (labelItemIdx >= 0 && nonEmpties[labelItemIdx + 1]) {
              rawAns = nonEmpties[labelItemIdx + 1].val;
              if (!rawComm && nonEmpties[labelItemIdx + 2]) rawComm = nonEmpties[labelItemIdx + 2].val;
            }
          }
          if (mineralLabel && rawAns && !DECL_ANSWER_HEADER_RE.test(rawAns) && !DECL_COMMENT_HEADER_RE.test(rawAns)) {
            currentMineralQ.minerals.push({ name: mineralLabel, answer: rawAns || '-', comments: rawComm || '-' });
          }
        }
      } else if (/^([A-J][\.\)])\s*(.+)/i.test(firstCell)) {
        if (currentCompanyQ) companyQuestions.push(currentCompanyQ);
        let ans = isInvalidDeclAnswer(trimVal(row[targetAnsCol])) ? '-' : trimVal(row[targetAnsCol]);
        let comm = isInvalidDeclAnswer(trimVal(row[targetCommCol])) ? '-' : trimVal(row[targetCommCol]);

        if (ans === '-') {
          for (let i = 1; i < nonEmpties.length; i++) {
            const v = nonEmpties[i].val;
            if (!isInvalidDeclAnswer(v) && (/^(yes|no|unknown|partially|예|아니오|모름|알\s*수\s*없음|是|否|未知|はい|いいえ|不明|oui|non|ja|nein|sí)/i.test(v) || v.length <= 45)) {
              ans = v;
              const nextComm = nonEmpties.slice(i + 1).find(x => !isInvalidDeclAnswer(x.val) && x.val !== ans);
              if (nextComm) comm = nextComm.val;
              break;
            }
          }
        }
        if (comm === '-') {
          const found = nonEmpties.slice(1).find(x => !isInvalidDeclAnswer(x.val) && x.val !== ans);
          if (found) comm = found.val;
        }
        currentCompanyQ = { qText: firstCell, answer: ans, comments: isInvalidDeclAnswer(comm) ? '-' : comm, minerals: [], nonEmpties };
      } else if (currentCompanyQ) {
        let mineralLabel = '';
        for (let c = targetAnsCol - 1; c >= 0; c--) {
          const cellStr = row[c];
          if (cellStr && !DECL_ANSWER_HEADER_RE.test(cellStr) && !DECL_COMMENT_HEADER_RE.test(cellStr) && cellStr.length < 60) {
            mineralLabel = cellStr; break;
          }
        }
        const rawAns = trimVal(row[targetAnsCol]);
        const rawComm = targetCommCol >= 0 ? trimVal(row[targetCommCol]) : '';
        if (mineralLabel && rawAns && !DECL_ANSWER_HEADER_RE.test(rawAns) && !DECL_COMMENT_HEADER_RE.test(rawAns)) {
          currentCompanyQ.minerals.push({ name: mineralLabel, answer: rawAns, comments: rawComm || '-' });
        }
      }
    }
    if (currentMineralQ) mineralQuestions.push(currentMineralQ);
    if (currentCompanyQ) companyQuestions.push(currentCompanyQ);
    return { mineralQuestions, companyQuestions };
  }

  function switchInspectTab(tabKey, btnEl) {
    const root = btnEl?.closest('.mrt-inspect-root') || document.getElementById('mrtInspectBodyContainer');
    if (!root) return;
    root.querySelectorAll('.mrt-inspect-tab-btn').forEach(b => b.classList.remove('active'));
    root.querySelectorAll('.mrt-inspect-tab-pane').forEach(p => { p.style.display = 'none'; });
    if (btnEl) btnEl.classList.add('active');
    const pane = root.querySelector(`.mrt-inspect-tab-pane[data-tab="${tabKey}"]`);
    if (pane) pane.style.display = 'block';
  }

  function renderDynamicFullTableHtml(rows, emptyMessage, canonicalHeaders = null) {
    if (!Array.isArray(rows) || !rows.length) {
      return `<div class="empty-state-row text-sm" style="padding:20px;">${escapeHtml(emptyMessage)}</div>`;
    }
    let headerSet = [];
    if (Array.isArray(canonicalHeaders) && canonicalHeaders.length) {
      headerSet = canonicalHeaders.slice();
    } else {
      const seen = new Set();
      rows.forEach(r => {
        if (!r || typeof r !== 'object') return;
        Object.keys(r).forEach(k => {
          if (!seen.has(k)) { seen.add(k); headerSet.push(k); }
        });
      });
    }
    if (!headerSet.length) {
      return `<div class="empty-state-row text-sm" style="padding:20px;">${escapeHtml(emptyMessage)}</div>`;
    }

    const ths = `<th class="data-table-th" style="min-width:44px;">No.</th>` +
      headerSet.map(h => `<th class="data-table-th" style="min-width:130px; white-space:nowrap;">${escapeHtml(h)}</th>`).join('');

    const maxRows = 300;
    const bodyRows = rows.slice(0, maxRows).map((r, idx) => {
      const tds = headerSet.map(h => {
        const val = cleanVal(r[h]);
        return `<td class="data-cell cell-left cell-ellipsis text-body text-xs" style="max-width:240px;" title="${escapeHtmlAttr(val)}">${escapeHtml(val)}</td>`;
      }).join('');
      return `<tr><td class="data-cell cell-center text-muted text-xs">${idx + 1}</td>${tds}</tr>`;
    }).join('');

    const truncNotice = rows.length > maxRows
      ? `<tr><td colspan="${headerSet.length + 1}" class="empty-state-row text-xs" style="padding:8px;">Showing first ${maxRows} rows out of ${rows.length} total rows.</td></tr>`
      : '';

    return `
      <div style="max-height:420px; overflow:auto; border:1px solid #e2e8f0; border-radius:6px;">
        <table class="data-table" style="font-size:0.75rem; width:max-content; min-width:100%;">
          <thead><tr>${ths}</tr></thead>
          <tbody>${bodyRows}${truncNotice}</tbody>
        </table>
      </div>`;
  }

  function renderMrtInspectionHtml(slot, slotBackup) {
    const backup = slotBackup?.backup || {};
    const rawDeclRows = Array.isArray(backup.declaration) ? backup.declaration : [];
    // Trim to visible columns A..J (0..9) and stop at copyright footer (also cleans legacy DB rows)
    const declRows = [];
    for (const row of rawDeclRows) {
      if (!Array.isArray(row)) continue;
      const vis = row.slice(0, 10).map(trimVal);
      if (vis.some(v => /^©\s*\d{4}\s*Responsible Minerals Initiative/i.test(v))) break;
      if (vis.some(Boolean)) declRows.push(vis);
    }

    const summary = slotBackup?.summary || {};
    const templateVer = slot['Template Version'] || summary.templateVersion || '-';
    const upperVer = String(templateVer).toUpperCase();

    // Read only immediate input columns (c + 1 .. c + 3) so blank fields never read hidden/note columns
    const getFieldVal = labelRegex => extractDeclFieldVal(declRows, labelRegex);

    // Extract EMRT v3.0 "Select Minerals/Metals in Scope (*)" (multi-row list under D12..D15)
    let selectedMineralsScope = '';
    for (let r = 0; r < declRows.length; r++) {
      const row = declRows[r];
      const lblCol = row.findIndex(v => /select\s*minerals\s*\/\s*metals\s*in\s*scope|범위\s*내\s*광물/i.test(v));
      if (lblCol !== -1) {
        const valCol = row.findIndex((v, idx) => idx > lblCol && idx <= lblCol + 3 && v);
        if (valCol !== -1) {
          const minerals = [];
          for (let nr = r; nr < Math.min(r + 12, declRows.length); nr++) {
            const nextRow = declRows[nr];
            if (nr > r && nextRow[lblCol] && !/^(note|참고|注|注意)\s*[:：]/i.test(nextRow[lblCol])) break;
            const mVal = trimVal(nextRow[valCol]);
            if (mVal && !mVal.startsWith('(Delete') && !/^(note|참고|注|注意)\s*[:：]/i.test(mVal)) minerals.push(mVal);
          }
          selectedMineralsScope = minerals.join(', ');
        }
        break;
      }
    }

    // Extract EMRT v3.0 battery/AAM/CAM question (Row 10 H10 -> J10)
    let batteryContainAns = '';
    for (let r = 0; r < Math.min(declRows.length, 25); r++) {
      const row = declRows[r];
      for (let c = 0; c < row.length; c++) {
        if (/contain\s*batteries|anode\s*active\s*materials|cathode\s*active\s*materials|배터리.*양극|배터리.*포함/i.test(row[c])) {
          const ans = row.slice(c + 1, c + 4).find(Boolean);
          if (ans) batteryContainAns = ans;
          break;
        }
      }
      if (batteryContainAns) break;
    }

    const hasEnglishCompanyFields = Boolean(getFieldVal(/^company\s*name\s*\(\*\):?$/i));
    let companyInfoFields;

    if (hasEnglishCompanyFields) {
      companyInfoFields = [
        { label: 'Company Name (*):', val: getFieldVal(/^company\s*name\s*\(\*\):?$/i) || slot['Company Name (Template)'] || summary.companyNameTemplate || '-' },
        { label: 'Declaration Scope or Class (*):', val: getFieldVal(/^declaration\s*scope\s*or\s*class\s*\(\*\):?$/i) || summary.scopeClass || '-' },
        { label: 'Description of Scope:', val: getFieldVal(/^description\s*of\s*scope:?$/i) || '-' },
        ...(selectedMineralsScope ? [{ label: 'Minerals/Metals in Scope (*):', val: selectedMineralsScope }] : []),
        ...(batteryContainAns ? [{ label: 'Products Contain Batteries / AAM / CAM:', val: batteryContainAns }] : []),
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
    } else {
      // Language-independent Company Info extraction for localized templates (Korean/Chinese/Japanese/EU/etc.)
      companyInfoFields = [];
      let started = false;
      for (const row of declRows) {
        const nonEmpties = row.map((v, idx) => ({ val: v, idx })).filter(x => x.val);
        if (!nonEmpties.length) continue;
        const firstVal = nonEmpties[0].val;
        const firstCol = nonEmpties[0].idx;
        if (/^1[\.\)]\s+/.test(firstVal)) break;

        if (!started && /\(\*\)\s*:?\s*$/.test(firstVal) && firstVal.length <= 60) started = true;
        if (!started) continue;
        if (!/[:：]\s*$/.test(firstVal) && !/\(\*\)\s*$/.test(firstVal)) continue;
        if (firstVal.length > 70) continue;

        const valItem = nonEmpties.slice(1).find(x => x.idx <= firstCol + 3 && x.val && !/^(note|참고|注|注意)\s*[:：]/i.test(x.val));
        let val = valItem ? valItem.val : '-';
        if (/date|날짜|일자|日期|日付|datum/i.test(firstVal) && val !== '-') val = cleanDateString(val);
        companyInfoFields.push({ label: firstVal, val });
      }
      if (selectedMineralsScope) companyInfoFields.push({ label: 'Minerals/Metals in Scope (*):', val: selectedMineralsScope });
      if (batteryContainAns) companyInfoFields.push({ label: 'Products Contain Batteries / AAM / CAM:', val: batteryContainAns });
      if (!companyInfoFields.length) {
        companyInfoFields = [
          { label: 'Company Name (*):', val: slot['Company Name (Template)'] || summary.companyNameTemplate || '-' },
          { label: 'Declaration Scope or Class (*):', val: summary.scopeClass || '-' }
        ];
      }
    }

    const companyInfoHtml = companyInfoFields.map(f => `
      <div class="flex-start text-xs mb-1" style="padding:4px 0; border-bottom:1px solid #f1f5f9;">
        <span class="font-semibold text-muted" style="width:240px; min-width:240px;">${escapeHtml(f.label)}</span>
        <span class="text-main" style="flex:1; word-break:break-all;">${escapeHtml(f.val || '-')}</span>
      </div>`).join('');

    const { mineralQuestions, companyQuestions } = parseDeclarationQuestions(declRows);

    const mineralQuestionsHtml = mineralQuestions.map(q => `
      <div style="margin-bottom:12px; border:1px solid #e2e8f0; border-radius:6px; overflow:hidden;">
        <div class="bg-slate font-semibold text-main text-sm" style="padding:7px 10px; border-bottom:1px solid #e2e8f0;">${escapeHtml(q.title)}</div>
        <table style="width:100%; border-collapse:collapse; font-size:0.77rem;">
          <thead><tr style="background:#fff; color:#64748b; font-size:0.71rem; text-transform:uppercase; border-bottom:1px solid #f1f5f9;">
            <th class="data-table-th" style="width:35%;">Mineral / Metal</th><th class="data-table-th" style="width:20%;">Answer</th><th class="data-table-th" style="width:45%;">Comments</th>
          </tr></thead>
          <tbody>${q.minerals.length ? q.minerals.map(m => `
            <tr>
              <td class="data-cell cell-ellipsis text-body" style="padding:6px 8px; border-bottom:1px solid #f1f5f9;" title="${escapeHtmlAttr(m.name)}">${escapeHtml(m.name)}</td>
              <td class="data-cell text-center text-main" style="padding:6px 8px; border-bottom:1px solid #f1f5f9;" title="${escapeHtmlAttr(m.answer)}">${escapeHtml(m.answer)}</td>
              <td class="data-cell cell-ellipsis text-muted text-xs" style="padding:6px 8px; border-bottom:1px solid #f1f5f9;" title="${escapeHtmlAttr(m.comments)}">${escapeHtml(m.comments)}</td>
            </tr>`).join('') : '<tr><td colspan="3" class="empty-state-row text-sm" style="padding:8px;">No response</td></tr>'}</tbody>
        </table>
      </div>`).join('');

    const companyQuestionsHtml = companyQuestions.map(cq => {
      if (cq.minerals?.length) {
        const subRows = cq.minerals.map(m => `
          <tr>
            <td class="data-cell cell-ellipsis text-body" style="padding:5px 8px; border-bottom:1px solid #f1f5f9;" title="${escapeHtmlAttr(m.name)}">${escapeHtml(m.name)}</td>
            <td class="data-cell text-center text-main" style="padding:5px 8px; border-bottom:1px solid #f1f5f9;" title="${escapeHtmlAttr(m.answer)}">${escapeHtml(m.answer)}</td>
            <td class="data-cell cell-ellipsis text-muted text-xs" style="padding:5px 8px; border-bottom:1px solid #f1f5f9;" title="${escapeHtmlAttr(m.comments)}">${escapeHtml(m.comments)}</td>
          </tr>`).join('');
        return `
          <div class="text-xs" style="padding:8px 0; border-bottom:1px dashed #e2e8f0;">
            <div class="font-medium text-main mb-1">${escapeHtml(cq.qText)}</div>
            <div style="margin-top:6px; border:1px solid #e2e8f0; border-radius:6px; overflow:hidden;">
              <table style="width:100%; border-collapse:collapse; font-size:0.75rem;">
                <thead><tr style="background:#f8fafc; color:#64748b; font-size:0.7rem; text-transform:uppercase; border-bottom:1px solid #f1f5f9;">
                  <th class="data-table-th" style="width:35%;">Mineral / Metal</th><th class="data-table-th" style="width:20%;">Answer</th><th class="data-table-th" style="width:45%;">Comments</th>
                </tr></thead>
                <tbody>${subRows}</tbody>
              </table>
            </div>
          </div>`;
      }
      return `
        <div class="text-xs" style="padding:8px 0; border-bottom:1px dashed #e2e8f0;">
          <div class="font-medium text-main mb-1">${escapeHtml(cq.qText)}</div>
          <div class="flex-start gap-3" style="padding-left:8px;">
            <span class="font-semibold text-main">${escapeHtml(cq.answer)}</span>
            ${cq.comments !== '-' ? `<span class="text-muted text-xs">(${escapeHtml(cq.comments)})</span>` : ''}
          </div>
        </div>`;
    }).join('');

    const declarationPaneHtml = `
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
      </div>`;

    const hasOwn = key => Object.prototype.hasOwnProperty.call(backup, key);
    const getCanonical = key => MRT_SHEET_REGISTRY.find(s => s.key === key)?.canonicalHeaders || null;
    const tabs = [{ key: 'declaration', label: 'Declaration', count: null, html: declarationPaneHtml }];

    if (hasOwn('mineralsScope') && (backup.mineralsScope?.length > 0 || upperVer.includes('AMRT'))) {
      const scopeRows = Array.isArray(backup.mineralsScope) ? backup.mineralsScope : [];
      tabs.push({
        key: 'mineralsScope',
        label: 'Minerals Scope',
        count: scopeRows.length,
        html: `
          <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:12px 16px;">
            <div class="flex-between mb-2"><strong class="text-main text-sm" style="text-transform:uppercase;">Minerals Scope</strong><span class="text-muted text-xs">Total: ${scopeRows.length} row(s)</span></div>
            ${renderDynamicFullTableHtml(scopeRows, 'No minerals scope rows registered.', getCanonical('mineralsScope'))}
          </div>`
      });
    }

    const tabBtnsHtml = tabs.map((t, idx) => `
      <button type="button" class="smelter-sub-tab-btn mrt-inspect-tab-btn${idx === 0 ? ' active' : ''}" onclick="MineralsParser.switchInspectTab('${t.key}', this)">
        ${escapeHtml(t.label)}${t.count !== null ? ` <span class="viewer-badge">${t.count}</span>` : ''}
      </button>`).join('');

    const tabPanesHtml = tabs.map((t, idx) => `
      <div class="mrt-inspect-tab-pane" data-tab="${t.key}" style="display:${idx === 0 ? 'block' : 'none'};">${t.html}</div>`).join('');

    const tabBarHtml = tabs.length > 1
      ? `<div class="smelter-sub-tabs-wrapper" style="margin-bottom:2px;"><div class="smelter-sub-tabs">${tabBtnsHtml}</div></div>`
      : '';

    return `
      <div class="mrt-inspect-root flex-col gap-3">
        ${tabBarHtml}
        ${tabPanesHtml}
      </div>`;
  }

  // ==========================================
  // 7. SNAPSHOT & AUDIT DIFF ENGINE
  // ==========================================
  function buildProjectSnapshot(project, submissions, masterDb, completedBy, harvestDate) {
    const projectId = project['Project ID'];
    const masterMap = buildMasterDbMap(masterDb);
    const allAgg = aggregateAllSmelters(submissions, projectId, masterDb, masterMap);
    const uniqueAgg = aggregateUniqueSmelters(submissions, projectId, masterDb, masterMap);
    const projectSlots = (submissions || []).filter(s => s['Project ID'] === projectId);

    const slotSmelters = {};
    projectSlots.forEach(s => {
      slotSmelters[s['Slot ID']] = mapModalSmelterRows(normalizeCidArray(s['Reported CIDs']), masterDb, masterMap);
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
    const fmtSoc = v => getSocBadge(v);

    return (snapshotUniqueRows || []).map(r => {
      const match = masterMap.get(trimVal(r.cid).toUpperCase());
      const liveStatus = match ? (match._rmap || 'Identified') : 'Unmatched';
      const liveCahra = match ? (match._cahra || '-') : '-';
      const liveSocs = match ? (normalizeSocValue(match._socs) || '-') : '-';
      const snapSocs = normalizeSocValue(r.socs) || '-';

      const statusChanged = r.ddStatus !== liveStatus;
      const cahraChanged = cleanVal(r.cahra) !== cleanVal(liveCahra);
      const socsChanged = cleanVal(snapSocs) !== cleanVal(liveSocs);

      return {
        ...r,
        socs: cleanVal(snapSocs),
        isChanged: statusChanged || cahraChanged || socsChanged,
        liveStatus, liveCahra, liveSocs,
        diffStatusHtml: statusChanged ? `<s><em>${escapeHtml(fmtOld(r.ddStatus))}</em></s><br>${getStatusBadge(liveStatus)}` : r.statusHtml,
        diffCahraHtml: cahraChanged ? `<s><em>${escapeHtml(fmtOld(r.cahra))}</em></s><br>${getCahraBadge(liveCahra)}` : r.cahraHtml,
        diffSocsHtml: socsChanged ? `<s><em>${escapeHtml(fmtOld(snapSocs))}</em></s><br>${fmtSoc(liveSocs)}` : fmtSoc(snapSocs)
      };
    });
  }

  // ==========================================
  // 8. EXCEL EXPORT, CLIPBOARD & VENDOR BULK PARSER
  // ==========================================
  function exportHtmlTableToExcel(tableId, defaultFileName, sheetTitle, projectName = 'Project') {
    if (!window.XLSX) throw new Error('SheetJS (XLSX) library is not loaded.');
    const table = typeof tableId === 'string' ? document.getElementById(tableId) : tableId;
    if (!table) throw new Error('Table element not found.');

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
    if (!window.XLSX) throw new Error('SheetJS (XLSX) library is not loaded.');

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
    if (!window.XLSX) throw new Error('SheetJS (XLSX) library is not loaded.');
    if (file && file.size > MAX_UPLOAD_BYTES) throw new Error('File size exceeds the 20MB limit. Please reduce the file size and try again.');

    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
    if (!rawRows || rawRows.length < 2) throw new Error('No valid data rows found in the Excel file.');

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
      throw new Error('Could not find the [Vendor Name (Master)] header column in the Excel file.');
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
      if (!vName) { skipped.push({ row: r + 1, reason: 'Skipped: Vendor Name is empty' }); continue; }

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
          skipped.push({ row: r + 1, name: vName, code: vCode, reason: `Code [${vCode}] is already registered under [${existingName}]; renaming blocked` });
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

  const MINERAL_SHORT_MAP = {
    gold: 'Au', tin: 'Sn', tantalum: 'Ta', tungsten: 'W',
    cobalt: 'Co', copper: 'Cu', lithium: 'Li', nickel: 'Ni',
    aluminum: 'Al', aluminium: 'Al', manganese: 'Mn', zinc: 'Zn',
    molybdenum: 'Mo', silver: 'Ag', lead: 'Pb', platinum: 'Pt',
    palladium: 'Pd', rhodium: 'Rh', iridium: 'Ir', ruthenium: 'Ru',
    iron: 'Fe', cadmium: 'Cd', chromium: 'Cr', rhenium: 'Re',
    tellurium: 'Te', selenium: 'Se', titanium: 'Ti', zirconium: 'Zr',
    magnesium: 'Mg', silicon: 'Si', antimony: 'Sb', bismuth: 'Bi',
    indium: 'In', vanadium: 'V', gallium: 'Ga', germanium: 'Ge',
    'natural graphite': 'Gr', graphite: 'Gr', 'graphite (artificial)': 'Gr (Art.)',
    'natural mica': 'Mica', mica: 'Mica',
    'rare earth elements': 'REE', 'rare earths': 'REE'
  };

  function formatMineralShort(name) {
    const clean = trimVal(name).replace(/\s*\(\*\)\s*$/g, '').trim();
    if (!clean) return '';
    return MINERAL_SHORT_MAP[clean.toLowerCase()] || clean;
  }

  function extractDeclaredMineralsFromQuestions(mineralQuestions) {
    if (!Array.isArray(mineralQuestions) || !mineralQuestions.length) return [];
    const isYesAns = v => /^(yes|예|是|はい|oui|ja|sí|si)\b/i.test(trimVal(v));
    const normName = n => trimVal(n).replace(/\s*\(\*\)\s*$/g, '').trim();
    const pctTitleRe = /(percentage|%|퍼센트|비율|百分比|パーセント|pourcent|prozentsatz|porcentaje|percentuale)/i;

    const q1 = mineralQuestions.find(q => /^1[\.\)]\s*/.test(q.title)) || mineralQuestions[0];
    if (!q1 || !Array.isArray(q1.minerals) || !q1.minerals.length) return [];

    const q2 = mineralQuestions.find(q => /^2[\.\)]\s*/.test(q.title));
    const hasQ2Remain = Boolean(
      q2 &&
      Array.isArray(q2.minerals) &&
      q2.minerals.length &&
      !pctTitleRe.test(q2.title) &&
      !q2.minerals.some(m => /\d+\s*%/.test(m.answer))
    );

    const q2YesSet = hasQ2Remain
      ? new Set(q2.minerals.filter(m => isYesAns(m.answer)).map(m => normName(m.name).toLowerCase()).filter(Boolean))
      : null;

    const result = [];
    const seen = new Set();
    q1.minerals.forEach(m => {
      if (!isYesAns(m.answer)) return;
      const clean = normName(m.name);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (q2YesSet && !q2YesSet.has(key)) return;
      if (seen.has(key)) return;
      seen.add(key);
      result.push(clean);
    });
    return result;
  }

  function extractDeclarationSummary(backup, fallbackScopeClass = '') {
    const declRows = (backup?.declaration || []).map(row => (Array.isArray(row) ? row.map(trimVal) : []));
    const getFieldVal = labelRegex => extractDeclFieldVal(declRows, labelRegex);

    const rawScope = getFieldVal(/^declaration\s*scope\s*or\s*class\s*\(\*\):?$/i)
      || getFieldVal(/(declaration\s*scope|선언\s*범위|声明范围|宣言範囲|erkl[aä]rungsumfang|port[eé]e\s*de\s*la\s*d[eé]claration)/i)
      || trimVal(fallbackScopeClass);
    let scope = (rawScope && rawScope !== '-')
      ? rawScope.replace(/^[A-Z]\.\s*/i, '').replace(/\s*\[[^\]]*\]\s*$/g, '').trim()
      : '';
    if (/^user[\s-]*defined\b/i.test(scope)) scope = 'User-defined';
    else if (/^product\s*\(or\s*list\s*of\s*products\)$/i.test(scope)) scope = 'Product';

    const rawEffDate = getFieldVal(/^effective\s*date\s*\(\*\):?$/i)
      || getFieldVal(/(effective\s*date|발효일|효력\s*발생일|유효\s*일자|生效日期|発効日|gültigkeitsdatum|date\s*d['’]entrée\s*en\s*vigueur)/i);
    const cleanedEffDate = rawEffDate ? cleanDateString(rawEffDate) : '';
    const effectiveDate = (cleanedEffDate && cleanedEffDate !== '-') ? cleanedEffDate : '';

    // Parse Question A (Policy Answer), Question B (Policy Link) & Q1/Q2 Declared Minerals via shared question parser
    const { mineralQuestions, companyQuestions } = parseDeclarationQuestions(declRows);
    const declaredMinerals = extractDeclaredMineralsFromQuestions(mineralQuestions);
    const declaredMineralsShort = declaredMinerals.map(formatMineralShort).filter(Boolean).join(', ');
    const declaredMineralsFull = declaredMinerals.join(', ');
    let policyAnswer = '';
    let policyUrl = '';
    for (const cq of companyQuestions) {
      if (/^A[\.\)]\s+/i.test(cq.qText) && !policyAnswer) {
        policyAnswer = cq.answer && cq.answer !== '-' ? cq.answer : '';
      } else if (/^B[\.\)]\s+/i.test(cq.qText) && !policyUrl) {
        const urlRe = /(?:https?:\/\/|www\.)[^\s<>"'()]+|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>"'()]*)?/gi;
        for (let i = 1; i < (cq.nonEmpties || []).length; i++) {
          const rawCell = cq.nonEmpties[i].val;
          urlRe.lastIndex = 0;
          let m;
          while ((m = urlRe.exec(rawCell)) !== null) {
            const idx = m.index;
            const prevChar = idx > 0 ? rawCell[idx - 1] : '';
            if (prevChar === '@' || /[a-z0-9._-]/i.test(prevChar)) continue;
            const rawUrl = m[0].replace(/[.,;)\]]+$/, '');
            const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
            if (/^https?:\/\//i.test(normalized)) {
              policyUrl = normalized;
              break;
            }
          }
          if (policyUrl) break;
        }
      }
    }

    // Extract Contact & Authorizer (Name + Email)
    const contactName = getFieldVal(/^contact\s*name\s*\(\*\):?$/i)
      || getFieldVal(/^(contact\s*name|담당자\s*이름|담당자명|联系人姓名|連絡先担当者)/i);
    const contactEmail = getFieldVal(/^email\s*[–-]\s*contact\s*\(\*\):?$/i)
      || getFieldVal(/(email.*contact|담당자.*이메일|이메일.*담당자|联系人.*邮箱)/i);
    const authorizerName = getFieldVal(/^authorizer\s*\(\*\):?$/i)
      || getFieldVal(/^(authorizer|승인자|授权人|承認者)/i);
    const authorizerEmail = getFieldVal(/^email\s*[–-]\s*authorizer\s*\(\*\):?$/i)
      || getFieldVal(/(email.*authorizer|승인자.*이메일|이메일.*승인자|授权人.*邮箱)/i);

    const contacts = [];
    const seenEmails = new Set();
    const pushContact = (name, email, role) => {
      const cleanName = (trimVal(name) === '-' ? '' : trimVal(name));
      const cleanEmail = (trimVal(email) === '-' ? '' : trimVal(email));
      if (!cleanName && !cleanEmail) return;
      const key = cleanEmail.toLowerCase();
      if (key && seenEmails.has(key)) return;
      if (key) seenEmails.add(key);
      contacts.push({ name: cleanName, email: cleanEmail, role });
    };
    pushContact(contactName, contactEmail, 'Contact');
    pushContact(authorizerName, authorizerEmail, 'Authorizer');

    return { scope, effectiveDate, policyAnswer, policyUrl, contacts, declaredMinerals, declaredMineralsShort, declaredMineralsFull };
  }

  function extractResponseRateAnswers(backup) {
    const declRows = (backup?.declaration || []).map(row => (Array.isArray(row) ? row.map(trimVal) : []));
    const { mineralQuestions } = parseDeclarationQuestions(declRows);
    const pctTitleRe = /(percentage|%|퍼센트|비율|百分比|パーセント|pourcent|prozentsatz|porcentaje|percentuale)/i;
    let targetQ = mineralQuestions.find(q => pctTitleRe.test(q.title));
    if (!targetQ) {
      targetQ = mineralQuestions.find(q => q.minerals.some(m => /\d+\s*%/.test(m.answer)));
    }
    return targetQ ? targetQ.minerals.filter(m => m.answer && m.answer !== '-') : [];
  }

  function parseYmdDate(ymdStr) {
    const m = trimVal(ymdStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function subtractMonthsClamped(dateObj, months) {
    const targetMonthIndex = dateObj.getMonth() - months;
    const base = new Date(dateObj.getFullYear(), targetMonthIndex, 1);
    const maxDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    return new Date(base.getFullYear(), base.getMonth(), Math.min(dateObj.getDate(), maxDay));
  }

  function formatYmdLocal(dateObj) {
    const pad = n => String(n).padStart(2, '0');
    return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}`;
  }

  function evaluateQuality(backup, uploadIsoDate = '', fallbackScopeClass = '', smelterMasterDb = null) {
    const summary = extractDeclarationSummary(backup, fallbackScopeClass);

    // 1. Completeness (Checker!D2)
    let completeness;
    const rawD2 = backup?.checker ? backup.checker.d2 : undefined;
    const checkerCaption = 'Required fields remaining to be completed (Checker D2)';
    if (rawD2 === undefined || rawD2 === null || trimVal(rawD2) === '') {
      completeness = { key: 'completeness', label: 'Completeness', status: 'N/A', detail: 'Not recorded', subtext: checkerCaption };
    } else {
      const d2Str = trimVal(rawD2);
      const numVal = Number(d2Str);
      const isOk = !Number.isNaN(numVal) && numVal === 0;
      completeness = {
        key: 'completeness',
        label: 'Completeness',
        status: isOk ? 'OK' : 'NOK',
        detail: d2Str,
        subtext: checkerCaption
      };
    }

    // 2. Effective Date (between uploadDate - 10 months and uploadDate, inclusive)
    const refIso = backup?.uploadedAt || uploadIsoDate;
    const refYmd = refIso
      ? (typeof formatKstTimestampDetailed === 'function' ? formatKstTimestampDetailed(refIso).slice(0, 10) : String(refIso).slice(0, 10))
      : formatYmdLocal(new Date());
    const uploadDateObj = parseYmdDate(refYmd) || new Date();
    const minDateObj = subtractMonthsClamped(uploadDateObj, 10);
    const minYmd = formatYmdLocal(minDateObj);
    const uploadYmd = formatYmdLocal(uploadDateObj);

    let effectiveDate;
    const effStr = trimVal(summary.effectiveDate);
    const effDateObj = parseYmdDate(effStr);
    if (!effDateObj) {
      effectiveDate = {
        key: 'effectiveDate',
        label: 'Effective Date',
        status: 'NOK',
        detail: effStr ? `${effStr} (Invalid date)` : 'Blank',
        windowText: `${minYmd} ~ ${uploadYmd}`
      };
    } else if (effDateObj >= minDateObj && effDateObj <= uploadDateObj) {
      effectiveDate = {
        key: 'effectiveDate',
        label: 'Effective Date',
        status: 'OK',
        detail: effStr,
        windowText: `${minYmd} ~ ${uploadYmd}`
      };
    } else {
      const reason = effDateObj > uploadDateObj ? 'Future date' : 'Older than 10 months';
      effectiveDate = {
        key: 'effectiveDate',
        label: 'Effective Date',
        status: 'NOK',
        detail: `${effStr} (${reason})`,
        windowText: `${minYmd} ~ ${uploadYmd}`
      };
    }

    // 3. Response Rate (all reported minerals must be 100%; all blank -> N/A)
    const rateAnswers = extractResponseRateAnswers(backup);
    let responseRate;
    if (!rateAnswers.length) {
      responseRate = { key: 'responseRate', label: 'Response Rate', status: 'N/A', detail: 'All blank', minerals: [] };
    } else {
      const is100Pct = ans => {
        const s = trimVal(ans);
        return /^100(?:\.0+)?\s*%$/i.test(s) || s === '1';
      };
      const all100 = rateAnswers.every(m => is100Pct(m.answer));
      const summaryDetail = rateAnswers.map(m => `${m.name}: ${m.answer}`).join('\n');
      responseRate = {
        key: 'responseRate',
        label: 'Response Rate',
        status: all100 ? 'OK' : 'NOK',
        detail: summaryDetail,
        minerals: rateAnswers
      };
    }

    // 4. Policy (Question A: Yes -> OK, No/other -> NOK, blank -> N/A)
    const polAns = trimVal(summary.policyAnswer);
    let policy;
    if (!polAns) {
      policy = { key: 'policy', label: 'Policy', status: 'N/A', detail: 'Blank', url: summary.policyUrl || '' };
    } else if (/^(yes|예|是|はい|oui|ja|sí|si)\b/i.test(polAns)) {
      policy = { key: 'policy', label: 'Policy', status: 'OK', detail: polAns, url: summary.policyUrl || '' };
    } else {
      policy = { key: 'policy', label: 'Policy', status: 'NOK', detail: polAns, url: summary.policyUrl || '' };
    }

    const checks = [completeness, effectiveDate, responseRate, policy];

    // 5. FIX-02 & FIX-03: Smelter List cross-checks (Mineral Consistency + Manual/No-CID detection)
    const canonicalMineral = raw => {
      const s = trimVal(raw).replace(/\s*\(\*\)\s*$/g, '').trim();
      if (!s) return '';
      const low = s.toLowerCase();
      const map = {
        'artificial graphite': 'Artificial Graphite', '인조흑연': 'Artificial Graphite', '인조 흑연': 'Artificial Graphite', '人造石墨': 'Artificial Graphite', '人造黒鉛': 'Artificial Graphite',
        'natural graphite': 'Natural Graphite', graphite: 'Natural Graphite', '흑연': 'Natural Graphite', '천연흑연': 'Natural Graphite', '천연 흑연': 'Natural Graphite', '石墨': 'Natural Graphite', '天然石墨': 'Natural Graphite', '黒鉛': 'Natural Graphite',
        'natural mica': 'Mica', mica: 'Mica', '마이카': 'Mica', '운모': 'Mica', '천연운모': 'Mica', '云母': 'Mica', 'マイカ': 'Mica',
        ta: 'Tantalum', tantalum: 'Tantalum', '탄탈륨': 'Tantalum', '탄탈럼': 'Tantalum', '钽': 'Tantalum', 'タンタル': 'Tantalum',
        sn: 'Tin', tin: 'Tin', '주석': 'Tin', '锡': 'Tin', 'すず': 'Tin', 'スズ': 'Tin',
        au: 'Gold', gold: 'Gold', '금': 'Gold', '金': 'Gold',
        w: 'Tungsten', tungsten: 'Tungsten', '텅스텐': 'Tungsten', '钨': 'Tungsten', 'タングステン': 'Tungsten',
        co: 'Cobalt', cobalt: 'Cobalt', '코발트': 'Cobalt', '钴': 'Cobalt', 'コバルト': 'Cobalt',
        cu: 'Copper', copper: 'Copper', '구리': 'Copper', '동': 'Copper', '铜': 'Copper', '銅': 'Copper',
        li: 'Lithium', lithium: 'Lithium', '리튬': 'Lithium', '锂': 'Lithium', 'リチウム': 'Lithium',
        ni: 'Nickel', nickel: 'Nickel', '니켈': 'Nickel', '镍': 'Nickel', 'ニッケル': 'Nickel',
        al: 'Aluminum', aluminum: 'Aluminum', aluminium: 'Aluminum', '알루미늄': 'Aluminum', '铝': 'Aluminum', 'アルミニウム': 'Aluminum',
        ag: 'Silver', silver: 'Silver', '은': 'Silver', '银': 'Silver', '銀': 'Silver',
        pt: 'Platinum', platinum: 'Platinum', '백금': 'Platinum',
        pd: 'Palladium', palladium: 'Palladium', '팔라듐': 'Palladium',
        rh: 'Rhodium', rhodium: 'Rhodium', '로듐': 'Rhodium',
        mn: 'Manganese', manganese: 'Manganese', '망간': 'Manganese',
        zn: 'Zinc', zinc: 'Zinc', '아연': 'Zinc',
        pb: 'Lead', lead: 'Lead', '납': 'Lead',
        fe: 'Iron', iron: 'Iron', '철': 'Iron'
      };
      if (map[low]) return map[low];
      for (const [k, v] of Object.entries(map)) {
        if (k.length < 3) continue;
        if (/^[a-z\s]+$/.test(k)) {
          const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (new RegExp(`\\b${escaped}\\b`, 'i').test(low)) return v;
        } else if (low.includes(k)) {
          return v;
        }
      }
      return s;
    };

    const smRows = Array.isArray(backup?.smelterList)
      ? backup.smelterList
      : (Array.isArray(backup?.sheets?.smelterList?.rows) ? backup.sheets.smelterList.rows : null);
    if (smRows) {
      const headerSet = new Set();
      smRows.forEach(r => { if (r && typeof r === 'object') Object.keys(r).forEach(k => headerSet.add(k)); });
      const headers = Array.from(headerSet);
      const findH = (re, fallbackIdx) => headers.find(h => re.test(h)) || headers[fallbackIdx] || '';
      const hCidInput = findH(/input\s*column|smelter\s*id.*input/i, 0);
      const hMetal = findH(/^metal|광물|金属|メタル/i, 1);
      const hLookup = findH(/look-?up|조회/i, 2);
      const hName = findH(/smelter\s*name|제련소명|精錬所/i, 3);
      const hCountry = findH(/country|국가|国家|国/i, 4);
      const hCidStd = findH(/smelter\s*identification(?!.*input)|smelter\s*id(?!.*input)/i, 5);
      const cidRe = /CID\d{6}/i;

      const reportedMineralSet = new Set();
      const reportedCidSet = new Set();
      const manualNoCidList = [];

      smRows.forEach(rowObj => {
        if (!rowObj || typeof rowObj !== 'object') return;
        const vals = Object.values(rowObj).map(trimVal);
        const cidCandidates = [rowObj[hCidInput], rowObj[hCidStd], ...vals];
        let matchedCid = '';
        for (const v of cidCandidates) {
          const m = trimVal(v).match(cidRe);
          if (m) { matchedCid = m[0].toUpperCase(); break; }
        }
        const hasCid = Boolean(matchedCid);
        const lookupVal = trimVal(rowObj[hLookup]);
        const nameVal = trimVal(rowObj[hName]);
        const countryVal = trimVal(rowObj[hCountry]);
        const rawMetal = trimVal(rowObj[hMetal]);
        const metalCanon = isPlaceholderSmelterCell(rawMetal) ? '' : canonicalMineral(rawMetal);
        const isReserved = /smelter\s*not\s*yet\s*identified|smelter\s*not\s*listed/i.test(lookupVal)
          || /smelter\s*not\s*yet\s*identified|smelter\s*not\s*listed/i.test(nameVal);

        const cleanName = !isPlaceholderSmelterCell(nameVal)
          ? nameVal
          : (!isPlaceholderSmelterCell(lookupVal) ? lookupVal : '');
        const cleanCountry = isPlaceholderSmelterCell(countryVal) ? '' : countryVal;
        const isActiveRow = hasCid || isReserved || Boolean(cleanName) || Boolean(metalCanon && cleanCountry);

        if (!isActiveRow) return;
        if (metalCanon) reportedMineralSet.add(metalCanon);
        if (hasCid) reportedCidSet.add(matchedCid);

        if (!hasCid && !isReserved) {
          const entryLabel = metalCanon ? `${metalCanon}: ${cleanName || cleanCountry}` : (cleanName || cleanCountry);
          if (entryLabel && !manualNoCidList.includes(entryLabel)) {
            manualNoCidList.push(entryLabel);
          }
        }
      });

      // FIX-02: Mineral Consistency
      const declaredSet = new Set((summary.declaredMinerals || []).map(canonicalMineral).filter(Boolean));
      let mineralConsistency;
      if (!declaredSet.size && !reportedMineralSet.size) {
        mineralConsistency = { key: 'mineralConsistency', label: 'Mineral Consistency', status: 'N/A', detail: 'No declared or reported minerals' };
      } else {
        const missingInSmelter = Array.from(declaredSet).filter(m => !reportedMineralSet.has(m));
        const undeclaredInSmelter = Array.from(reportedMineralSet).filter(m => !declaredSet.has(m));
        const mismatchLines = [];
        if (missingInSmelter.length) mismatchLines.push(`Declared Yes, 0 smelters: ${missingInSmelter.join(', ')}`);
        if (undeclaredInSmelter.length) mismatchLines.push(`In Smelter List, not declared: ${undeclaredInSmelter.join(', ')}`);
        mineralConsistency = mismatchLines.length
          ? { key: 'mineralConsistency', label: 'Mineral Consistency', status: 'NOK', detail: mismatchLines.join('\n') }
          : { key: 'mineralConsistency', label: 'Mineral Consistency', status: 'OK', detail: `Matches Smelter List (${Array.from(declaredSet).join(', ')})` };
      }
      checks.push(mineralConsistency);

      // FIX-03: Retroactive Quality Check for Manual / No-CID rows
      if (manualNoCidList.length > 0) {
        const preview = manualNoCidList.slice(0, 3).join(', ') + (manualNoCidList.length > 3 ? ` +${manualNoCidList.length - 3}` : '');
        checks.push({
          key: 'manualNoCid',
          label: 'Smelter CIDs',
          status: 'NOK',
          detail: `${manualNoCidList.length} manual row(s) without CID (${preview})`
        });
      } else {
        checks.push({
          key: 'manualNoCid',
          label: 'Smelter CIDs',
          status: 'OK',
          detail: 'All smelter rows have valid CID or standard status'
        });
      }

      // Facility Level Check (Pinch Point scope)
      const totalFacilityCount = reportedCidSet.size + manualNoCidList.length;
      if (totalFacilityCount === 0) {
        checks.push({
          key: 'facilityLevel',
          label: 'Facility Level',
          status: 'N/A',
          detail: 'No smelters reported'
        });
      } else {
        const masterRows = Array.isArray(smelterMasterDb)
          ? smelterMasterDb
          : (Array.isArray(smelterMasterDb?.rows)
              ? smelterMasterDb.rows
              : (typeof window !== 'undefined' && Array.isArray(window.consolidatedDataStore)
                  ? window.consolidatedDataStore
                  : []));
        const cols = getMasterColIndices();
        const masterMap = buildMasterDbMap(masterRows);
        let hasOutsidePinchPoint = manualNoCidList.length > 0;
        if (!hasOutsidePinchPoint) {
          for (const cid of reportedCidSet) {
            const match = masterMap.get(cid);
            const lvl = match ? cleanVal(match[cols.level]) : '';
            if (!/^pinch[\s-]*point$/i.test(lvl)) {
              hasOutsidePinchPoint = true;
              break;
            }
          }
        }
        checks.push(hasOutsidePinchPoint
          ? {
              key: 'facilityLevel',
              label: 'Facility Level',
              status: 'NOK',
              detail: 'Facilities outside Pinch-Point scope reported'
            }
          : {
              key: 'facilityLevel',
              label: 'Facility Level',
              status: 'OK',
              detail: 'All reported facilities are within the scope of Pinch-Point'
            }
        );
      }
    }

    const hasNok = checks.some(c => c.status === 'NOK');
    return {
      overall: hasNok ? 'Attention Required' : 'Acceptable',
      checks,
      uploadDate: uploadYmd,
      minDate: minYmd
    };
  }

  return {
    parseMrtFile,
    evaluateSmelterConformance,
    evaluateQuality,
    extractDeclarationSummary,
    aggregateAllSmelters,
    aggregateUniqueSmelters,
    aggregateProducts,
    aggregateMines,
    aggregateBatterySc,
    mapModalSmelterRows,
    getStatusBadge,
    getCahraBadge,
    getSocBadge,
    normalizeSocValue,
    getLevelBadge,
    switchInspectTab,
    renderMrtInspectionHtml,
    buildProjectSnapshot,
    compareUniqueSmeltersDiff,
    exportHtmlTableToExcel,
    copyFormattedTable,
    exportVendorsToExcel,
    parseVendorMasterFile
  };
})();