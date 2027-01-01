/**
 * js/minerals_demo.js
 * Standalone Read-Only Sample Dataset for Minerals PRO Demo Preview
 * Zero live DB sync required — uses self-contained sample master facilities,
 * 3 templates (CMRT, EMRT, AMRT), Products, Mines, Battery SC, Audit Snapshot,
 * Activity Logs, and Sample CAHRAs / SoCs, evaluated with the production parser.
 */

window.MineralsDemo = (function () {
  'use strict';

  // Self-contained Sample Master Facilities (never collides with or depends on live DB sync)
  const DEMO_FACILITIES = [
    // CMRT (3TG)
    { cid: 'CID900101', metal: 'Gold', ddStatus: 'Conformant', level: 'Pinch Point', name: 'Nippon Precious Metals Refinery (Sample)', country: 'JAPAN', cahra: '-', socs: '-' },
    { cid: 'CID900102', metal: 'Tin', ddStatus: 'Conformant', level: 'Pinch Point', name: 'Andes Tin Smelting S.A. (Sample)', country: 'PERU', cahra: '-', socs: '-' },
    { cid: 'CID900103', metal: 'Tungsten', ddStatus: 'Conformant', level: 'Pinch Point', name: 'Alpine Tungsten Works GmbH (Sample)', country: 'AUSTRIA', cahra: '-', socs: '-' },
    { cid: 'CID900104', metal: 'Tantalum', ddStatus: 'Active', level: 'Pinch Point', name: 'Kigali Tantalum Processing Ltd. (Sample)', country: 'RWANDA', cahra: 'EU & US', socs: '-' },
    { cid: 'CID900105', metal: 'Gold', ddStatus: 'Removed', level: 'Pinch Point', name: 'Ural Gold Refining JSC (Sample)', country: 'RUSSIAN FEDERATION', cahra: 'User-defined', socs: 'Common' },

    // EMRT (Cobalt, Natural Mica)
    { cid: 'CID900201', metal: 'Cobalt', ddStatus: 'Conformant', level: 'Pinch Point', name: 'Nordic Cobalt Chemicals Oy (Sample)', country: 'FINLAND', cahra: '-', socs: '-' },
    { cid: 'CID900202', metal: 'Natural Mica', ddStatus: 'Conformant', level: 'Pinch Point', name: 'Antananarivo Mica Processing (Sample)', country: 'MADAGASCAR', cahra: '-', socs: '-' },
    { cid: 'CID900203', metal: 'Cobalt', ddStatus: 'Active', level: 'Pinch Point', name: 'Katanga Hydrometallurgy SARL (Sample)', country: 'CONGO, DEMOCRATIC REPUBLIC OF THE', cahra: 'EU & US', socs: '-' },
    { cid: 'CID900204', metal: 'Cobalt', ddStatus: 'Non-Conformant', level: 'Pinch Point', name: 'Shandong Battery Metals Co. (Sample)', country: 'CHINA', cahra: 'User-defined', socs: 'User-defined' },

    // AMRT (Copper, Lithium, Nickel, Natural Graphite)
    { cid: 'CID900301', metal: 'Copper', ddStatus: 'Conformant', level: 'Pinch Point', name: 'Atacama Copper Refinery S.A. (Sample)', country: 'CHILE', cahra: '-', socs: '-' },
    { cid: 'CID900302', metal: 'Lithium', ddStatus: 'Conformant', level: 'Pinch Point', name: 'Kwinana Lithium Hydroxide Pty (Sample)', country: 'AUSTRALIA', cahra: '-', socs: '-' },
    { cid: 'CID900303', metal: 'Nickel', ddStatus: 'Active', level: 'Pinch Point', name: 'Sulawesi Nickel Matte Plant (Sample)', country: 'INDONESIA', cahra: '-', socs: '-' },
    { cid: 'CID900304', metal: 'Natural Graphite', ddStatus: 'Removed', level: 'Pinch Point', name: 'Mekong Anode Graphite Ltd. (Sample)', country: 'MYANMAR', cahra: 'EU CAHRA', socs: 'Common' }
  ];

  const DEMO_FACILITY_MAP = new Map(DEMO_FACILITIES.map(f => [f.cid, f]));

  function getDemoMasterSmelters() {
    const col = (key, fb) => {
      const idx = typeof getColIndex === 'function' ? getColIndex(key) : -1;
      return idx >= 0 ? idx : fb;
    };
    const cMetal = col('metal', 2);
    const cCid = col('cid', 3);
    const cLevel = col('level', 5);
    const cName = col('name', 7);
    const cCountry = col('country', 8);
    const cRmap = col('rmap', 12);
    const rowLen = Math.max(14, cMetal + 1, cCid + 1, cLevel + 1, cName + 1, cCountry + 1, cRmap + 1);

    return DEMO_FACILITIES.map((f, i) => {
      const row = new Array(rowLen).fill('');
      row[0] = i + 1;
      row[cMetal] = f.metal;
      row[cCid] = f.cid;
      row[cLevel] = f.level;
      row[cName] = f.name;
      row[cCountry] = f.country;
      row[cRmap] = f.ddStatus;
      row.cid = f.cid;
      row.standardName = f.name;
      row.ddStatus = f.ddStatus;
      row._rmap = f.ddStatus;
      row._cahra = f.cahra || '-';
      row._socs = f.socs || '-';
      return row;
    });
  }

  function buildSmelterListRows(cids, fallbackMetal = 'Gold') {
    return (cids || []).map(raw => {
      const clean = String(raw || '').trim();
      const f = DEMO_FACILITY_MAP.get(clean.toUpperCase());
      if (f) {
        return {
          'Smelter Identification Number Input Column': f.cid,
          'Metal (*)': f.metal,
          'Smelter Look-up (*)': f.name,
          'Smelter Name': f.name,
          'Smelter Country (*)': f.country,
          'Smelter Identification': f.cid
        };
      }
      return {
        'Smelter Identification Number Input Column': '',
        'Metal (*)': fallbackMetal,
        'Smelter Look-up (*)': clean,
        'Smelter Name': clean,
        'Smelter Country (*)': '',
        'Smelter Identification': ''
      };
    });
  }

  function buildDemoDeclarationBackup({
    companyName,
    scope,
    effectiveDate,
    contactName,
    contactEmail,
    authorizerName,
    authorizerEmail,
    cids = [],
    fallbackMetal = 'Gold',
    declaredMinerals = null,
    policyAns = 'Yes',
    policyUrl = 'https://example.com/responsible-minerals-policy',
    responseRate = '100%',
    checkerD2 = 0,
    productList = [],
    mineList = [],
    batteryScList = null,
    mineralsScope = []
  }) {
    const smelterList = buildSmelterListRows(cids, fallbackMetal);
    const derivedMinerals = Array.from(new Set(smelterList.map(r => r['Metal (*)']).filter(Boolean)));
    const minerals = Array.isArray(declaredMinerals) && declaredMinerals.length
      ? declaredMinerals
      : (derivedMinerals.length ? derivedMinerals : [fallbackMetal]);

    const q1Rows = minerals.map(m => ['', '', m, 'Yes', '', '', '']);
    const q2Rows = minerals.map(m => ['', '', m, 'Yes', '', '', '']);
    const q5Rows = minerals.map(m => ['', '', m, responseRate, '', '', '']);

    const backup = {
      declaration: [
        ['Company Name (*):', companyName],
        ['Declaration Scope or Class (*):', scope],
        ['Contact Name (*):', contactName],
        ['Email - Contact (*):', contactEmail],
        ['Authorizer (*):', authorizerName],
        ['Email - Authorizer (*):', authorizerEmail],
        ['Effective Date (*):', effectiveDate],
        ['1. Is any 3TG intentionally added or used in the product or in the production process? (*)', '', '', 'Answer', '', '', 'Comments'],
        ...q1Rows,
        ['2. Does any 3TG remain in the product? (*)', '', '', 'Answer', '', '', 'Comments'],
        ...q2Rows,
        ['5. What percentage of relevant suppliers have provided a response to your supply chain survey? (*)', '', '', 'Answer', '', '', 'Comments'],
        ...q5Rows,
        ['Answer the following questions at a company level'],
        ['A. Have you established a responsible minerals sourcing policy? (*)', '', '', policyAns, '', '', ''],
        ['B. Is your responsible minerals sourcing policy publicly available on your website? (*)', '', '', policyAns === 'Yes' ? 'Yes' : 'No', '', '', policyUrl]
      ],
      smelterList,
      checker: { d2: checkerD2 },
      uploadedAt: new Date().toISOString()
    };

    if (Array.isArray(productList) && productList.length) backup.productList = productList;
    if (Array.isArray(mineList) && mineList.length) backup.mineList = mineList;
    if (batteryScList) backup.batteryScList = batteryScList;
    if (Array.isArray(mineralsScope) && mineralsScope.length) backup.mineralsScope = mineralsScope;
    return backup;
  }

  function createDemoRiskConfigs(today) {
    const ts = `${today} 09:00`;
    const cahraCommon = [
      { id: 'DEMO-CAHRA-C1', scope: 'common', type: 'EU CAHRA', isoAlpha2: 'CD', canonicalCountry: 'CONGO, DEMOCRATIC REPUBLIC OF THE', country: 'CONGO, DEMOCRATIC REPUBLIC OF THE', remarks: 'Sample EU CAHRA entry', updated: ts, userId: 'Demo System' },
      { id: 'DEMO-CAHRA-C2', scope: 'common', type: 'US Dodd-Frank', isoAlpha2: 'CD', canonicalCountry: 'CONGO, DEMOCRATIC REPUBLIC OF THE', country: 'CONGO, DEMOCRATIC REPUBLIC OF THE', remarks: 'Sample US Dodd-Frank covered country', updated: ts, userId: 'Demo System' },
      { id: 'DEMO-CAHRA-C3', scope: 'common', type: 'EU CAHRA', isoAlpha2: 'RW', canonicalCountry: 'RWANDA', country: 'RWANDA', remarks: 'Sample EU CAHRA entry', updated: ts, userId: 'Demo System' },
      { id: 'DEMO-CAHRA-C4', scope: 'common', type: 'US Dodd-Frank', isoAlpha2: 'RW', canonicalCountry: 'RWANDA', country: 'RWANDA', remarks: 'Sample US Dodd-Frank covered country', updated: ts, userId: 'Demo System' },
      { id: 'DEMO-CAHRA-C5', scope: 'common', type: 'EU CAHRA', isoAlpha2: 'MM', canonicalCountry: 'MYANMAR', country: 'MYANMAR', remarks: 'Sample EU CAHRA entry', updated: ts, userId: 'Demo System' },
      { id: 'DEMO-CAHRA-C6', scope: 'common', type: 'EU CAHRA', isoAlpha2: 'CO', canonicalCountry: 'COLOMBIA', country: 'COLOMBIA', remarks: 'Sample EU CAHRA entry', updated: ts, userId: 'Demo System' }
    ];

    const cahraUser = [
      { id: 'DEMO-CAHRA-U1', scope: 'company', type: 'User-defined', isoAlpha2: 'RU', canonicalCountry: 'RUSSIAN FEDERATION', country: 'RUSSIAN FEDERATION', remarks: 'Sample company internal watch country', updated: ts, userId: 'Demo Manager' },
      { id: 'DEMO-CAHRA-U2', scope: 'company', type: 'User-defined', isoAlpha2: 'CN', canonicalCountry: 'CHINA', country: 'CHINA', remarks: 'Sample company custom screening region', updated: ts, userId: 'Demo Manager' }
    ];

    const socsCommon = [
      { id: 'DEMO-SOC-C1', scope: 'common', cid: 'CID900105', ddStatus: 'Removed', metal: 'Gold', facilityName: 'Ural Gold Refining JSC (Sample)', country: 'RUSSIAN FEDERATION', remarks: 'Sample common SoC entry (Demo)', updated: ts, userId: 'Demo System' },
      { id: 'DEMO-SOC-C2', scope: 'common', cid: 'CID900304', ddStatus: 'Removed', metal: 'Natural Graphite', facilityName: 'Mekong Anode Graphite Ltd. (Sample)', country: 'MYANMAR', remarks: 'Sample common SoC entry (Demo)', updated: ts, userId: 'Demo System' }
    ];

    const socsUser = [
      { id: 'DEMO-SOC-U1', scope: 'company', cid: 'CID900204', ddStatus: 'Non-Conformant', metal: 'Cobalt', facilityName: 'Shandong Battery Metals Co. (Sample)', country: 'CHINA', remarks: 'Sample company-defined SoC (OEM customer list)', updated: ts, userId: 'Demo Manager' }
    ];

    return { cahraCommon, cahraUser, socsCommon, socsUser };
  }

  function createDemoDataset(today) {
    const nowIso = new Date().toISOString();
    const masterSmelters = getDemoMasterSmelters();

    const projects = [
      {
        'Project ID': 'PRJ-DEMO-01',
        'Company ID': 'DEMO',
        'Project Name': '2026 CMRT Annual Survey (Sample)',
        'Scope': 'CMRT',
        'Declaration Scope': 'Company',
        'Status': 'In Progress',
        'Created By': 'Demo Manager',
        'Created At': today,
        'Created At Full': `${today} 09:00`,
        'Status Changed': today,
        'Status Changed Full': `${today} 09:00`,
        'Status History': [{ at: nowIso, from: 'New', to: 'In Progress', by: 'Demo Manager' }],
        'Remarks': 'Sample CMRT (3TG) project — click project name to explore verification workflow'
      },
      {
        'Project ID': 'PRJ-DEMO-02',
        'Company ID': 'DEMO',
        'Project Name': '2026 EMRT Cobalt & Mica Review (Sample)',
        'Scope': 'EMRT',
        'Declaration Scope': 'Product',
        'Status': 'Completed',
        'Created By': 'Demo Manager',
        'Created At': today,
        'Created At Full': `${today} 09:15`,
        'Status Changed': today,
        'Status Changed Full': `${today} 11:30`,
        'Status History': [
          { at: nowIso, from: 'New', to: 'In Progress', by: 'Demo Manager' },
          { at: nowIso, from: 'In Progress', to: 'Completed', by: 'Demo Manager' }
        ],
        'Remarks': 'Completed EMRT sample with Audit Snapshot Lock, Products, Mines & Battery SC'
      },
      {
        'Project ID': 'PRJ-DEMO-03',
        'Company ID': 'DEMO',
        'Project Name': '2026 AMRT Copper & Lithium Survey (Sample)',
        'Scope': 'AMRT',
        'Declaration Scope': 'Product',
        'Status': 'In Progress',
        'Created By': 'Demo Manager',
        'Created At': today,
        'Created At Full': `${today} 10:00`,
        'Status Changed': today,
        'Status Changed Full': `${today} 10:00`,
        'Status History': [{ at: nowIso, from: 'New', to: 'In Progress', by: 'Demo Manager' }],
        'Remarks': 'Sample AMRT project covering Copper, Graphite, Lithium & Nickel'
      }
    ];

    const vendors = [
      { 'Vendor ID': 'VND-DEMO-01', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Hansung Precision Co., Ltd.', 'Master Vendor Name': 'Hansung Precision Co., Ltd.', 'Vendor Code (Internal)': 'V-1001', 'Internal Code': 'V-1001', 'Status': 'Active', 'Contact 1 Name': 'Kim Minsoo', 'Contact 1 Email': 'ms.kim@hansung-sample.com', 'Contact 2 Name': 'Jung Taeho', 'Contact 2 Email': 'th.jung@hansung-sample.com', 'Remarks': 'Tier-2 Press & Stamping' },
      { 'Vendor ID': 'VND-DEMO-02', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Daehan Metal Tech Co., Ltd.', 'Master Vendor Name': 'Daehan Metal Tech Co., Ltd.', 'Vendor Code (Internal)': 'V-1002', 'Internal Code': 'V-1002', 'Status': 'Active', 'Contact 1 Name': 'Lee Jiwon', 'Contact 1 Email': 'jw.lee@daehan-sample.com', 'Remarks': 'Die Casting & Battery Housing' },
      { 'Vendor ID': 'VND-DEMO-03', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Global Micro Parts Ltd.', 'Master Vendor Name': 'Global Micro Parts Ltd.', 'Vendor Code (Internal)': 'V-1003', 'Internal Code': 'V-1003', 'Status': 'Active', 'Contact 1 Name': 'Sarah Chen', 'Contact 1 Email': 'schen@globalmicro-sample.com', 'Remarks': 'PCB & Connectors' },
      { 'Vendor ID': 'VND-DEMO-04', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Seojin Electronics Co., Ltd.', 'Master Vendor Name': 'Seojin Electronics Co., Ltd.', 'Vendor Code (Internal)': 'V-1004', 'Internal Code': 'V-1004', 'Status': 'Active', 'Contact 1 Name': 'Park Hyunwoo', 'Contact 1 Email': 'hw.park@seojin-sample.com', 'Remarks': 'Sensor & BMS Assembly' },
      { 'Vendor ID': 'VND-DEMO-05', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Pacific Alloy Corp.', 'Master Vendor Name': 'Pacific Alloy Corp.', 'Vendor Code (Internal)': 'V-1005', 'Internal Code': 'V-1005', 'Status': 'Active', 'Contact 1 Name': 'Alex Rivera', 'Contact 1 Email': 'arivera@pacificalloy-sample.com', 'Remarks': 'Raw Material Alloy & Busbar' },
      { 'Vendor ID': 'VND-DEMO-06', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Koryo Fastener Inc.', 'Master Vendor Name': 'Koryo Fastener Inc.', 'Vendor Code (Internal)': 'V-1006', 'Internal Code': 'V-1006', 'Status': 'Active', 'Contact 1 Name': 'Choi Yuna', 'Contact 1 Email': 'yn.choi@koryo-sample.com', 'Remarks': 'Fasteners & Clips' },
      { 'Vendor ID': 'VND-DEMO-07', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'NeoVolt Materials Co., Ltd.', 'Master Vendor Name': 'NeoVolt Materials Co., Ltd.', 'Vendor Code (Internal)': 'V-1007', 'Internal Code': 'V-1007', 'Status': 'Inactive', 'Contact 1 Name': 'Han Seoyeon', 'Contact 1 Email': 'sy.han@neovolt-sample.com', 'Remarks': 'Legacy cathode sub-supplier (Inactive)' }
    ];

    const submissions = [
      // ---- PRJ-DEMO-01 (CMRT, Company, In Progress) ----
      {
        'Slot ID': 'SUB-DEMO-01', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Hansung Precision Co., Ltd.', 'Company Name (Master)': 'Hansung Precision Co., Ltd.',
        'Template Version': 'CMRT v6.5', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID900101', 'CID900102', 'CID900103'],
        'Issue Details': [], 'File Name': 'Hansung_CMRT_6.5_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Verified clean submission',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-02', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Daehan Metal Tech', 'Company Name (Master)': 'Daehan Metal Tech Co., Ltd.',
        'Template Version': 'CMRT v6.5', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant or Active', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID900101', 'CID900102', 'CID900104'],
        'Issue Details': [], 'File Name': 'Daehan_CMRT_6.5_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Contains 1 Active RMAP smelter',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-03', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Global Micro Parts Ltd.', 'Company Name (Master)': 'Global Micro Parts Ltd.',
        'Template Version': 'CMRT v6.31', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Attention Required', 'Effective Date': '2025-01-15',
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID900101', 'CID900105', 'Smelter not listed'],
        'Issue Details': [], 'File Name': 'GlobalMicro_CMRT_6.31_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Revision requested (Outdated, SoC & NL smelter)',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-04', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Seojin Electronics Co., Ltd.', 'Company Name (Master)': 'Seojin Electronics Co., Ltd.',
        'Template Version': 'CMRT v6.5', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900101', 'CID900103'],
        'Issue Details': [], 'File Name': 'Seojin_CMRT_6.5_Sample.xlsx', 'Storage Path': '', 'Remarks': '',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-05', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Pacific Alloy Corp.', 'Company Name (Master)': 'Pacific Alloy Corp.',
        'Template Version': 'CMRT v6.5', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900102', 'Smelter not yet identified'],
        'Issue Details': [], 'File Name': 'PacificAlloy_CMRT_6.5_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Follow-up on [NYI] smelter',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-06', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': '', 'Company Name (Master)': 'Koryo Fastener Inc.',
        'Template Version': '', 'Scope Class': '', 'Status': 'Pending',
        'Smelter Verification': '', 'Quality Status': '', 'Effective Date': '',
        'Reported Smelters Count': 0, 'Reported CIDs': [],
        'Issue Details': [], 'File Name': '', 'Storage Path': '', 'Remarks': '1st reminder sent',
        'Created At': nowIso, 'Updated At': nowIso
      },

      // ---- PRJ-DEMO-02 (EMRT, Product, Completed + Audit Snapshot) ----
      {
        'Slot ID': 'SUB-DEMO-07', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-02', 'Project Name': projects[1]['Project Name'],
        'Company Name (Template)': 'Hansung Precision Co., Ltd.', 'Company Name (Master)': 'Hansung Precision Co., Ltd.',
        'Template Version': 'EMRT v2.01', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900201', 'CID900202'],
        'Issue Details': [], 'File Name': 'Hansung_EMRT_2.01_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Audit snapshot locked',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-08', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-02', 'Project Name': projects[1]['Project Name'],
        'Company Name (Template)': 'Daehan Metal Tech Co., Ltd.', 'Company Name (Master)': 'Daehan Metal Tech Co., Ltd.',
        'Template Version': 'EMRT v2.01', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant or Active', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900201', 'CID900203'],
        'Issue Details': [], 'File Name': 'Daehan_EMRT_2.01_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Includes Battery SC & Mine disclosures',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-09', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-02', 'Project Name': projects[1]['Project Name'],
        'Company Name (Template)': 'Seojin Electronics Co., Ltd.', 'Company Name (Master)': 'Seojin Electronics Co., Ltd.',
        'Template Version': 'EMRT v2.01', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900202', 'CID900204'],
        'Issue Details': [], 'File Name': 'Seojin_EMRT_2.01_Sample.xlsx', 'Storage Path': '', 'Remarks': '1 Non-Conformant SoC flagged',
        'Created At': nowIso, 'Updated At': nowIso
      },

      // ---- PRJ-DEMO-03 (AMRT, Product, In Progress) ----
      {
        'Slot ID': 'SUB-DEMO-10', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-03', 'Project Name': projects[2]['Project Name'],
        'Company Name (Template)': 'Pacific Alloy Corp.', 'Company Name (Master)': 'Pacific Alloy Corp.',
        'Template Version': 'AMRT v1.21', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900301', 'CID900302'],
        'Issue Details': [], 'File Name': 'PacificAlloy_AMRT_1.21_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Copper & Lithium busbar assembly',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-11', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-03', 'Project Name': projects[2]['Project Name'],
        'Company Name (Template)': 'Seojin Electronics Co., Ltd.', 'Company Name (Master)': 'Seojin Electronics Co., Ltd.',
        'Template Version': 'AMRT v1.21', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant or Active', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900301', 'CID900303'],
        'Issue Details': [], 'File Name': 'Seojin_AMRT_1.21_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Includes Nickel Active refiner',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-12', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-03', 'Project Name': projects[2]['Project Name'],
        'Company Name (Template)': 'Global Micro Parts Ltd.', 'Company Name (Master)': 'Global Micro Parts Ltd.',
        'Template Version': 'AMRT v1.21', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Attention Required', 'Effective Date': '2025-02-10',
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID900304', 'Smelter not yet identified'],
        'Issue Details': [], 'File Name': 'GlobalMicro_AMRT_1.21_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Removed SoC & NYI refiner flagged',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-13', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-03', 'Project Name': projects[2]['Project Name'],
        'Company Name (Template)': '', 'Company Name (Master)': 'Daehan Metal Tech Co., Ltd.',
        'Template Version': '', 'Scope Class': '', 'Status': 'Pending',
        'Smelter Verification': '', 'Quality Status': '', 'Effective Date': '',
        'Reported Smelters Count': 0, 'Reported CIDs': [],
        'Issue Details': [], 'File Name': '', 'Storage Path': '', 'Remarks': 'Awaiting AMRT v1.21 upload',
        'Created At': nowIso, 'Updated At': nowIso
      }
    ];

    const backupsByProject = {
      'PRJ-DEMO-01': {
        'SUB-DEMO-01': buildDemoDeclarationBackup({ companyName: 'Hansung Precision Co., Ltd.', scope: 'Company', effectiveDate: today, contactName: 'Kim Minsoo', contactEmail: 'ms.kim@hansung-sample.com', authorizerName: 'Jung Taeho', authorizerEmail: 'th.jung@hansung-sample.com', cids: ['CID900101', 'CID900102', 'CID900103'], fallbackMetal: 'Gold' }),
        'SUB-DEMO-02': buildDemoDeclarationBackup({ companyName: 'Daehan Metal Tech', scope: 'Company', effectiveDate: today, contactName: 'Lee Jiwon', contactEmail: 'jw.lee@daehan-sample.com', authorizerName: 'Kang Dongmin', authorizerEmail: 'dm.kang@daehan-sample.com', cids: ['CID900101', 'CID900102', 'CID900104'], fallbackMetal: 'Gold' }),
        'SUB-DEMO-03': buildDemoDeclarationBackup({ companyName: 'Global Micro Parts Ltd.', scope: 'Company', effectiveDate: '2025-01-15', contactName: 'Sarah Chen', contactEmail: 'schen@globalmicro-sample.com', authorizerName: 'David Lin', authorizerEmail: 'dlin@globalmicro-sample.com', cids: ['CID900101', 'CID900105', 'Smelter not listed'], fallbackMetal: 'Gold', declaredMinerals: ['Gold', 'Tantalum'], policyAns: 'No', policyUrl: '', responseRate: '75%', checkerD2: 2 }),
        'SUB-DEMO-04': buildDemoDeclarationBackup({ companyName: 'Seojin Electronics Co., Ltd.', scope: 'Company', effectiveDate: today, contactName: 'Park Hyunwoo', contactEmail: 'hw.park@seojin-sample.com', authorizerName: 'Yoon Seojun', authorizerEmail: 'sj.yoon@seojin-sample.com', cids: ['CID900101', 'CID900103'], fallbackMetal: 'Gold' }),
        'SUB-DEMO-05': buildDemoDeclarationBackup({ companyName: 'Pacific Alloy Corp.', scope: 'Company', effectiveDate: today, contactName: 'Alex Rivera', contactEmail: 'arivera@pacificalloy-sample.com', authorizerName: 'Maria Gomez', authorizerEmail: 'mgomez@pacificalloy-sample.com', cids: ['CID900102', 'Smelter not yet identified'], fallbackMetal: 'Tin' })
      },
      'PRJ-DEMO-02': {
        'SUB-DEMO-07': buildDemoDeclarationBackup({
          companyName: 'Hansung Precision Co., Ltd.', scope: 'Product', effectiveDate: today,
          contactName: 'Kim Minsoo', contactEmail: 'ms.kim@hansung-sample.com',
          authorizerName: 'Jung Taeho', authorizerEmail: 'th.jung@hansung-sample.com',
          cids: ['CID900201', 'CID900202'], fallbackMetal: 'Cobalt',
          productList: [
            { 'Responder Product Number (*)': 'HS-EV-4010', 'Responder Product Name': 'EV Cell Thermal Insulation Sheet', 'Requester Product Number': 'OEM-BATT-101', 'Requester Product Name': 'Module Mica Pad', 'Comments': 'Contains natural mica' },
            { 'Responder Product Number (*)': 'HS-EV-4025', 'Responder Product Name': 'Battery Pack Busbar Bracket', 'Requester Product Number': 'OEM-BATT-104', 'Requester Product Name': 'HV Bracket Assy', 'Comments': 'Sample product scope item' }
          ],
          mineList: [
            { 'Metal': 'Cobalt', 'Name of Smelter(s) sourcing from this Mine Facility': 'CID900201', 'Mine Facility (Site) Name': 'Sotkamo Sample Cobalt Mine', 'Mine Identification (e.g. CID)': 'CID900201', 'Mine Facility Country': 'FINLAND', 'Mine Facility Contact Name': 'J. Virtanen', 'Mine Facility Contact Email': 'compliance@sample-mine.example', 'Comments': 'Sample upstream mine disclosure' }
          ],
          batteryScList: {
            questions: [{ id: 'EB1', question: 'Does your product enter the EU battery supply chain?', answer: 'Yes' }],
            rows: [
              { 'Battery Supply Chain Stage (*)': 'Cathode Active Material (CAM)', 'Materials': 'Cobalt, Nickel', 'Battery Supply Chain Facility (Site) Name (*)': 'K-Cathode Plant #1 (Sample)', 'Battery Supply Chain Facility Identification': 'CID900201', 'Battery Supply Chain Facility Contact Name': 'Kim Minsoo', 'Battery Supply Chain Facility Contact Email': 'ms.kim@hansung-sample.com', 'Associated Smelter(s) / Refiner(s) (e.g. CID)': 'CID900201', 'Comments': 'EU Battery Reg. sample disclosure' }
            ]
          }
        }),
        'SUB-DEMO-08': buildDemoDeclarationBackup({
          companyName: 'Daehan Metal Tech Co., Ltd.', scope: 'Product', effectiveDate: today,
          contactName: 'Lee Jiwon', contactEmail: 'jw.lee@daehan-sample.com',
          authorizerName: 'Kang Dongmin', authorizerEmail: 'dm.kang@daehan-sample.com',
          cids: ['CID900201', 'CID900203'], fallbackMetal: 'Cobalt',
          productList: [
            { 'Responder Product Number (*)': 'DH-CAST-882', 'Responder Product Name': 'Die-Cast Battery Module Frame', 'Requester Product Number': 'OEM-BATT-208', 'Requester Product Name': 'Module Housing', 'Comments': 'Mica gasket pre-installed' }
          ],
          mineList: [
            { 'Metal': 'Cobalt', 'Name of Smelter(s) sourcing from this Mine Facility': 'CID900203', 'Mine Facility (Site) Name': 'Kolwezi Sample Cobalt Site', 'Mine Identification (e.g. CID)': 'CID900203', 'Mine Facility Country': 'CONGO, DEMOCRATIC REPUBLIC OF THE', 'Mine Facility Contact Name': 'M. Ilunga', 'Mine Facility Contact Email': 'qa@cobalt-sample.example', 'Comments': 'RMAP Active audit in progress' }
          ],
          batteryScList: {
            questions: [{ id: 'EB1', question: 'Does your product enter the EU battery supply chain?', answer: 'Yes' }],
            rows: [
              { 'Battery Supply Chain Stage (*)': 'Cell Manufacturing', 'Materials': 'Cobalt, Natural Mica', 'Battery Supply Chain Facility (Site) Name (*)': 'Daehan EV Cell Assembly (Sample)', 'Battery Supply Chain Facility Identification': 'CID900203', 'Battery Supply Chain Facility Contact Name': 'Lee Jiwon', 'Battery Supply Chain Facility Contact Email': 'jw.lee@daehan-sample.com', 'Associated Smelter(s) / Refiner(s) (e.g. CID)': 'CID900201, CID900203', 'Comments': 'Sample cell stage row' }
            ]
          }
        }),
        'SUB-DEMO-09': buildDemoDeclarationBackup({
          companyName: 'Seojin Electronics Co., Ltd.', scope: 'Product', effectiveDate: today,
          contactName: 'Park Hyunwoo', contactEmail: 'hw.park@seojin-sample.com',
          authorizerName: 'Yoon Seojun', authorizerEmail: 'sj.yoon@seojin-sample.com',
          cids: ['CID900202', 'CID900204'], fallbackMetal: 'Cobalt',
          productList: [
            { 'Responder Product Number (*)': 'SJ-BMS-510', 'Responder Product Name': 'BMS High-Voltage Sensor Module', 'Requester Product Number': 'OEM-BATT-312', 'Requester Product Name': 'BMS Control Unit', 'Comments': 'Product-level declaration' }
          ]
        })
      },
      'PRJ-DEMO-03': {
        'SUB-DEMO-10': buildDemoDeclarationBackup({
          companyName: 'Pacific Alloy Corp.', scope: 'Product', effectiveDate: today,
          contactName: 'Alex Rivera', contactEmail: 'arivera@pacificalloy-sample.com',
          authorizerName: 'Maria Gomez', authorizerEmail: 'mgomez@pacificalloy-sample.com',
          cids: ['CID900301', 'CID900302'], fallbackMetal: 'Copper',
          productList: [
            { 'Responder Product Number (*)': 'PA-CU-901', 'Responder Product Name': 'High-Conductivity Copper Busbar', 'Requester Product Number': 'OEM-PWR-019', 'Requester Product Name': 'HV Busbar Set', 'Comments': 'AMRT Copper scope' },
            { 'Responder Product Number (*)': 'PA-LI-204', 'Responder Product Name': 'Lithium Electrolyte Additive Pack', 'Requester Product Number': 'OEM-PWR-042', 'Requester Product Name': 'Cell Additive Kit', 'Comments': 'AMRT Lithium scope' }
          ],
          mineList: [
            { 'Metal': 'Copper', 'Name of Smelter(s) sourcing from this Mine Facility': 'CID900301', 'Mine Facility (Site) Name': 'Atacama Sample Copper Mine', 'Mine Identification (e.g. CID)': 'CID900301', 'Mine Facility Country': 'CHILE', 'Mine Facility Contact Name': 'C. Morales', 'Mine Facility Contact Email': 'esg@atacama-sample.example', 'Comments': 'Sample AMRT copper mine' }
          ],
          batteryScList: {
            questions: [{ id: 'EB1', question: 'Does your product enter the EU battery supply chain?', answer: 'Yes' }],
            rows: [
              { 'Battery Supply Chain Stage (*)': 'Precursor Active Material (pCAM)', 'Materials': 'Lithium, Nickel', 'Battery Supply Chain Facility (Site) Name (*)': 'Pacific Precursor Works (Sample)', 'Battery Supply Chain Facility Identification': 'CID900302', 'Battery Supply Chain Facility Contact Name': 'Alex Rivera', 'Battery Supply Chain Facility Contact Email': 'arivera@pacificalloy-sample.com', 'Associated Smelter(s) / Refiner(s) (e.g. CID)': 'CID900301, CID900302', 'Comments': 'Sample AMRT battery SC row' }
            ]
          },
          mineralsScope: [
            { 'Mineral': 'Copper', 'In Scope': 'Yes', 'Comments': 'Busbar & winding wire' },
            { 'Mineral': 'Lithium', 'In Scope': 'Yes', 'Comments': 'Battery cell chemistry' }
          ]
        }),
        'SUB-DEMO-11': buildDemoDeclarationBackup({
          companyName: 'Seojin Electronics Co., Ltd.', scope: 'Product', effectiveDate: today,
          contactName: 'Park Hyunwoo', contactEmail: 'hw.park@seojin-sample.com',
          authorizerName: 'Yoon Seojun', authorizerEmail: 'sj.yoon@seojin-sample.com',
          cids: ['CID900301', 'CID900303'], fallbackMetal: 'Copper',
          productList: [
            { 'Responder Product Number (*)': 'SJ-INV-770', 'Responder Product Name': 'Traction Inverter Power Module', 'Requester Product Number': 'OEM-PWR-115', 'Requester Product Name': 'Inverter Assy', 'Comments': 'Copper & Nickel trace verified' }
          ],
          mineralsScope: [
            { 'Mineral': 'Copper', 'In Scope': 'Yes', 'Comments': 'Power leadframe' },
            { 'Mineral': 'Nickel', 'In Scope': 'Yes', 'Comments': 'Surface plating' }
          ]
        }),
        'SUB-DEMO-12': buildDemoDeclarationBackup({
          companyName: 'Global Micro Parts Ltd.', scope: 'Product', effectiveDate: '2025-02-10',
          contactName: 'Sarah Chen', contactEmail: 'schen@globalmicro-sample.com',
          authorizerName: 'David Lin', authorizerEmail: 'dlin@globalmicro-sample.com',
          cids: ['CID900304', 'Smelter not yet identified'], fallbackMetal: 'Lithium',
          declaredMinerals: ['Natural Graphite', 'Lithium'],
          policyAns: 'No', policyUrl: '', responseRate: '60%', checkerD2: 1,
          productList: [
            { 'Responder Product Number (*)': 'GM-CONN-33', 'Responder Product Name': 'HV Interlock Connector', 'Requester Product Number': 'OEM-PWR-203', 'Requester Product Name': 'HV Connector', 'Comments': 'Pending upstream refiner CID' }
          ],
          mineralsScope: [
            { 'Mineral': 'Natural Graphite', 'In Scope': 'Yes', 'Comments': 'Thermal pad' },
            { 'Mineral': 'Lithium', 'In Scope': 'Yes', 'Comments': 'Under supplier follow-up' }
          ]
        })
      }
    };

    // Run exact production parser evaluation against standalone sample master facilities
    submissions.forEach(slot => {
      if (slot['Status'] !== 'Submitted') return;
      const cids = slot['Reported CIDs'] || [];
      slot['Reported Smelters Count'] = cids.length;
      if (window.MineralsParser?.evaluateSmelterConformance) {
        const evalRes = window.MineralsParser.evaluateSmelterConformance(cids, masterSmelters);
        slot['Smelter Verification'] = evalRes.status;
        slot['Issue Details'] = evalRes.issues;
      }
      const backup = backupsByProject?.[slot['Project ID']]?.[slot['Slot ID']];
      if (backup && window.MineralsParser?.evaluateQuality) {
        const qEval = window.MineralsParser.evaluateQuality(backup, slot['Created At'] || slot['Updated At'], slot['Scope Class']);
        slot['Quality Status'] = qEval.overall;
      }
    });

    const activitiesByProject = {
      'PRJ-DEMO-01': [
        { created_at: `${today} 11:20`, user_name: 'Demo Manager', action: 'FILE_UPLOAD', target_label: 'PacificAlloy_CMRT_6.5_Sample.xlsx', details: 'Parsed 2 smelters (1 NYI flagged)' },
        { created_at: `${today} 10:45`, user_name: 'Demo Manager', action: 'FILE_UPLOAD', target_label: 'GlobalMicro_CMRT_6.31_Sample.xlsx', details: 'Outdated version, SoC & NL smelter detected' },
        { created_at: `${today} 10:12`, user_name: 'Demo Manager', action: 'SLOT_VENDOR_MAP', target_label: 'Daehan Metal Tech', details: 'Mapped to Daehan Metal Tech Co., Ltd.' },
        { created_at: `${today} 09:30`, user_name: 'Demo Manager', action: 'SLOT_ADD', target_label: '6 Vendors', details: 'Added target suppliers from Vendor Master' },
        { created_at: `${today} 09:00`, user_name: 'Demo Manager', action: 'PROJECT_CREATE', target_label: '2026 CMRT Annual Survey (Sample)', details: 'Template: CMRT / Scope: Company' }
      ],
      'PRJ-DEMO-02': [
        { created_at: `${today} 11:30`, user_name: 'Demo Manager', action: 'PROJECT_STATUS_CHANGE', target_label: 'In Progress → Completed', details: 'Audit snapshot captured & locked' },
        { created_at: `${today} 10:40`, user_name: 'Demo Manager', action: 'FILE_UPLOAD', target_label: 'Seojin_EMRT_2.01_Sample.xlsx', details: '1 Non-Conformant SoC flagged' },
        { created_at: `${today} 10:05`, user_name: 'Demo Manager', action: 'FILE_UPLOAD', target_label: 'Daehan_EMRT_2.01_Sample.xlsx', details: 'Products, Mines & Battery SC extracted' },
        { created_at: `${today} 09:15`, user_name: 'Demo Manager', action: 'PROJECT_CREATE', target_label: '2026 EMRT Cobalt & Mica Review (Sample)', details: 'Template: EMRT / Scope: Product' }
      ],
      'PRJ-DEMO-03': [
        { created_at: `${today} 11:10`, user_name: 'Demo Manager', action: 'FILE_UPLOAD', target_label: 'GlobalMicro_AMRT_1.21_Sample.xlsx', details: 'Removed SoC & NYI smelter flagged' },
        { created_at: `${today} 10:35`, user_name: 'Demo Manager', action: 'FILE_UPLOAD', target_label: 'PacificAlloy_AMRT_1.21_Sample.xlsx', details: 'Copper & Lithium scope parsed' },
        { created_at: `${today} 10:00`, user_name: 'Demo Manager', action: 'PROJECT_CREATE', target_label: '2026 AMRT Copper & Lithium Survey (Sample)', details: 'Template: AMRT / Scope: Product' }
      ]
    };

    return { projects, vendors, submissions, backupsByProject, activitiesByProject, masterSmelters };
  }

  return { createDemoDataset, createDemoRiskConfigs, getDemoMasterSmelters };
})();
