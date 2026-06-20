'use strict';

const fs       = require('fs');
const path     = require('path');
const Papa     = require('papaparse');
const XLSX     = require('xlsx');

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function normaliseHeader(header) {
  return String(header || '').toLowerCase().replace(/[\s_-]+/g, '');
}

function buildHeaderMap(headers) {
  const mapping = {
    name:            ['name', 'fullname', 'contactname', 'firstname'],
    email:           ['email', 'emailaddress', 'mail'],
    role:            ['role', 'jobtitle', 'title', 'position', 'designation'],
    company:         ['company', 'companyname', 'organization', 'organisation'],
    companyWebsite:  ['companywebsite', 'website', 'url', 'companydomain'],
  };

  const result = {};
  for (const [canonical, aliases] of Object.entries(mapping)) {
    for (const header of headers) {
      if (aliases.includes(normaliseHeader(header))) {
        result[canonical] = header;
        break;
      }
    }
  }
  return result;
}

function rowToContact(row, headerMap) {
  const get = (canonical) => {
    const key = headerMap[canonical];
    return key ? String(row[key] || '').trim() : '';
  };

  return {
    name:           get('name'),
    email:          get('email').toLowerCase(),
    role:           get('role'),
    company:        get('company'),
    companyWebsite: get('companyWebsite'),
  };
}

function parseCsv(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const result  = Papa.parse(content, {
    header:          true,
    skipEmptyLines:  true,
    trimHeaders:     true,
    dynamicTyping:   false,
  });

  if (result.errors && result.errors.length > 0) {
    const critical = result.errors.filter((e) => e.type !== 'Quotes');
    if (critical.length > 0) {
      console.warn('[contactParser] CSV parse warnings:', critical);
    }
  }

  return result.data;
}

function parseExcel(filePath) {
  const workbook  = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const sheet     = workbook.Sheets[sheetName];
  return XLSX.utils.sheet_to_json(sheet, { defval: '' });
}

function parseContacts(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  let rows;
  if (ext === '.csv') {
    rows = parseCsv(filePath);
  } else if (['.xlsx', '.xls', '.ods'].includes(ext)) {
    rows = parseExcel(filePath);
  } else {
    throw new Error(`Unsupported file format: ${ext}. Please upload a CSV or Excel file.`);
  }

  if (!rows || rows.length === 0) {
    throw new Error('The uploaded file is empty or could not be parsed.');
  }

  const headers   = Object.keys(rows[0]);
  const headerMap = buildHeaderMap(headers);

  if (!headerMap.email) {
    throw new Error(
      'Could not find an "Email" column. Please ensure your file has a column named Email, EmailAddress, or Mail.'
    );
  }
  if (!headerMap.name) {
    throw new Error(
      'Could not find a "Name" column. Please ensure your file has a column named Name or FullName.'
    );
  }

  const contacts  = [];
  const seen      = new Set();
  const duplicates = [];
  const invalid   = [];

  for (const row of rows) {
    const contact = rowToContact(row, headerMap);

    if (!contact.email && !contact.name) continue;

    if (!isValidEmail(contact.email)) {
      invalid.push(contact.email || '(empty)');
      continue;
    }

    if (seen.has(contact.email)) {
      duplicates.push(contact.email);
      continue;
    }

    seen.add(contact.email);
    contacts.push(contact);
  }

  console.log(
    `[contactParser] Parsed ${contacts.length} valid contacts, ` +
    `${duplicates.length} duplicates, ${invalid.length} invalid emails.`
  );

  return { contacts, duplicates, invalid };
}

module.exports = { parseContacts };