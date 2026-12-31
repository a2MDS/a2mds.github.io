/**
 * js/minerals_demo.js
 * Read-Only Sample Dataset Builder for Minerals PRO Demo Preview
 */

window.MineralsDemo = (function () {
  'use strict';

  function buildDemoDeclarationBackup({
    companyName,
    scope,
    effectiveDate,
    contactName,
    contactEmail,
    authorizerName,
    authorizerEmail,
    policyAns = 'Yes',
    policyUrl = 'https://example.com/responsible-minerals-policy',
    responseRate = '100%',
    checkerD2 = 0,
    minerals = ['Gold', 'Tin', 'Tantalum', 'Tungsten']
  }) {
    const q1Rows = minerals.map(m => ['', '', m, 'Yes', '', '', '']);
    const q2Rows = minerals.map(m => ['', '', m, 'Yes', '', '', '']);
    const q5Rows = minerals.map(m => ['', '', m, responseRate, '', '', '']);
    return {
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
      checker: { d2: checkerD2 },
      uploadedAt: new Date().toISOString()
    };
  }

  function createDemoDataset(today) {
    const nowIso = new Date().toISOString();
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
        'Remarks': 'Sample CMRT project — click project name to explore verification workflow'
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
        'Created At Full': `${today} 09:00`,
        'Status Changed': today,
        'Status Changed Full': `${today} 11:30`,
        'Status History': [{ at: nowIso, from: 'In Progress', to: 'Completed', by: 'Demo Manager' }],
        'Remarks': 'Completed sample project with audit snapshot lock'
      }
    ];

    const vendors = [
      { 'Vendor ID': 'VND-DEMO-01', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Hansung Precision Co., Ltd.', 'Master Vendor Name': 'Hansung Precision Co., Ltd.', 'Vendor Code (Internal)': 'V-1001', 'Internal Code': 'V-1001', 'Status': 'Active', 'Contact 1 Name': 'Kim Minsoo', 'Contact 1 Email': 'ms.kim@hansung-sample.com', 'Remarks': 'Tier-2 Press & Stamping' },
      { 'Vendor ID': 'VND-DEMO-02', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Daehan Metal Tech Co., Ltd.', 'Master Vendor Name': 'Daehan Metal Tech Co., Ltd.', 'Vendor Code (Internal)': 'V-1002', 'Internal Code': 'V-1002', 'Status': 'Active', 'Contact 1 Name': 'Lee Jiwon', 'Contact 1 Email': 'jw.lee@daehan-sample.com', 'Remarks': 'Die Casting' },
      { 'Vendor ID': 'VND-DEMO-03', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Global Micro Parts Ltd.', 'Master Vendor Name': 'Global Micro Parts Ltd.', 'Vendor Code (Internal)': 'V-1003', 'Internal Code': 'V-1003', 'Status': 'Active', 'Contact 1 Name': 'Sarah Chen', 'Contact 1 Email': 'schen@globalmicro-sample.com', 'Remarks': 'PCB & Connectors' },
      { 'Vendor ID': 'VND-DEMO-04', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Seojin Electronics Co., Ltd.', 'Master Vendor Name': 'Seojin Electronics Co., Ltd.', 'Vendor Code (Internal)': 'V-1004', 'Internal Code': 'V-1004', 'Status': 'Active', 'Contact 1 Name': 'Park Hyunwoo', 'Contact 1 Email': 'hw.park@seojin-sample.com', 'Remarks': 'Sensor Assembly' },
      { 'Vendor ID': 'VND-DEMO-05', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Pacific Alloy Corp.', 'Master Vendor Name': 'Pacific Alloy Corp.', 'Vendor Code (Internal)': 'V-1005', 'Internal Code': 'V-1005', 'Status': 'Active', 'Contact 1 Name': 'Alex Rivera', 'Contact 1 Email': 'arivera@pacificalloy-sample.com', 'Remarks': 'Raw Material Alloy' },
      { 'Vendor ID': 'VND-DEMO-06', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Koryo Fastener Inc.', 'Master Vendor Name': 'Koryo Fastener Inc.', 'Vendor Code (Internal)': 'V-1006', 'Internal Code': 'V-1006', 'Status': 'Active', 'Contact 1 Name': 'Choi Yuna', 'Contact 1 Email': 'yn.choi@koryo-sample.com', 'Remarks': 'Pending submission' }
    ];

    const submissions = [
      {
        'Slot ID': 'SUB-DEMO-01', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Hansung Precision Co., Ltd.', 'Company Name (Master)': 'Hansung Precision Co., Ltd.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID000401', 'CID001070', 'CID001105'],
        'Issue Details': [], 'File Name': 'Hansung_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Verified clean submission',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-02', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Daehan Metal Tech', 'Company Name (Master)': 'Daehan Metal Tech Co., Ltd.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant or Active', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID000401', 'CID002779', 'CID003582'],
        'Issue Details': [], 'File Name': 'Daehan_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Contains 1 Active smelter',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-03', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Global Micro Parts Ltd.', 'Company Name (Master)': 'Global Micro Parts Ltd.',
        'Template Version': 'CMRT v6.31', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Attention Required', 'Effective Date': '2025-01-15',
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID000401', 'CID002920', 'Smelter not listed'],
        'Issue Details': ['Smelter not listed in RMI'], 'File Name': 'GlobalMicro_CMRT_6.31_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Revision requested (Outdated & NL smelter)',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-04', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Seojin Electronics Co., Ltd.', 'Company Name (Master)': 'Seojin Electronics Co., Ltd.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID001070', 'CID001105'],
        'Issue Details': [], 'File Name': 'Seojin_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': '',
        'Created At': nowIso, 'Updated At': nowIso
      },
      {
        'Slot ID': 'SUB-DEMO-05', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': projects[0]['Project Name'],
        'Company Name (Template)': 'Pacific Alloy Corp.', 'Company Name (Master)': 'Pacific Alloy Corp.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID000401', 'Smelter not yet identified'],
        'Issue Details': ['Unidentified smelter reported'], 'File Name': 'PacificAlloy_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Follow-up on [NYI] smelter',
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
      {
        'Slot ID': 'SUB-DEMO-07', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-02', 'Project Name': projects[1]['Project Name'],
        'Company Name (Template)': 'Hansung Precision Co., Ltd.', 'Company Name (Master)': 'Hansung Precision Co., Ltd.',
        'Template Version': 'EMRT v2.0', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID003210', 'CID003215'],
        'Issue Details': [], 'File Name': 'Hansung_EMRT_2.0_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Audit snapshot locked',
        'Created At': nowIso, 'Updated At': nowIso
      }
    ];

    const backupsByProject = {
      'PRJ-DEMO-01': {
        'SUB-DEMO-01': buildDemoDeclarationBackup({ companyName: 'Hansung Precision Co., Ltd.', scope: 'Company', effectiveDate: today, contactName: 'Kim Minsoo', contactEmail: 'ms.kim@hansung-sample.com', authorizerName: 'Jung Taeho', authorizerEmail: 'th.jung@hansung-sample.com', minerals: ['Tin', 'Gold'] }),
        'SUB-DEMO-02': buildDemoDeclarationBackup({ companyName: 'Daehan Metal Tech', scope: 'Company', effectiveDate: today, contactName: 'Lee Jiwon', contactEmail: 'jw.lee@daehan-sample.com', authorizerName: 'Kang Dongmin', authorizerEmail: 'dm.kang@daehan-sample.com', minerals: ['Tin', 'Tungsten'] }),
        'SUB-DEMO-03': buildDemoDeclarationBackup({ companyName: 'Global Micro Parts Ltd.', scope: 'Company', effectiveDate: '2025-01-15', contactName: 'Sarah Chen', contactEmail: 'schen@globalmicro-sample.com', authorizerName: 'David Lin', authorizerEmail: 'dlin@globalmicro-sample.com', policyAns: 'No', policyUrl: '', responseRate: '75%', checkerD2: 2, minerals: ['Gold', 'Tantalum', 'Tin'] }),
        'SUB-DEMO-04': buildDemoDeclarationBackup({ companyName: 'Seojin Electronics Co., Ltd.', scope: 'Company', effectiveDate: today, contactName: 'Park Hyunwoo', contactEmail: 'hw.park@seojin-sample.com', authorizerName: 'Yoon Seojun', authorizerEmail: 'sj.yoon@seojin-sample.com', minerals: ['Gold', 'Tin'] }),
        'SUB-DEMO-05': buildDemoDeclarationBackup({ companyName: 'Pacific Alloy Corp.', scope: 'Company', effectiveDate: today, contactName: 'Alex Rivera', contactEmail: 'arivera@pacificalloy-sample.com', authorizerName: 'Maria Gomez', authorizerEmail: 'mgomez@pacificalloy-sample.com', minerals: ['Tungsten', 'Tin'] })
      },
      'PRJ-DEMO-02': {
        'SUB-DEMO-07': buildDemoDeclarationBackup({ companyName: 'Hansung Precision Co., Ltd.', scope: 'Product', effectiveDate: today, contactName: 'Kim Minsoo', contactEmail: 'ms.kim@hansung-sample.com', authorizerName: 'Jung Taeho', authorizerEmail: 'th.jung@hansung-sample.com', minerals: ['Cobalt', 'Natural Mica'] })
      }
    };

    return { projects, vendors, submissions, backupsByProject };
  }

  return { createDemoDataset };
})();
