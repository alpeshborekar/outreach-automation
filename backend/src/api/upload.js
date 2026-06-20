'use strict';

const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const resumeParser = require('../services/resumeParser');
const contactParser = require('../services/contactParser');

const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    if (file.fieldname === 'resume') {
      cb(null, 'resume.pdf');
    } else {
      cb(null, `${Date.now()}-${file.originalname}`);
    }
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /pdf|csv|xlsx|xls|ods/i;
    const extname = filetypes.test(path.extname(file.originalname));
    if (extname) {
      return cb(null, true);
    }
    cb(new Error('Only PDF, CSV, and Excel spreadsheets are supported!'));
  },
});

router.post('/resume', upload.single('resume'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No resume file uploaded' });
  }

  try {
    const profile = await resumeParser.parseResume(req.file.path);
    res.json({
      message: 'Resume parsed successfully',
      file: req.file.filename,
      profile,
    });
  } catch (err) {
    console.error('[uploadApi] Resume parsing failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/contacts', upload.single('contacts'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No contacts file uploaded' });
  }

  try {
    const result = contactParser.parseContacts(req.file.path);
    fs.unlink(req.file.path, (err) => {
      if (err) console.error('[uploadApi] Failed to delete temp contact file:', err.message);
    });

    res.json({
      message: 'Contacts parsed successfully',
      contacts: result.contacts,
      duplicates: result.duplicates,
      invalid: result.invalid,
    });
  } catch (err) {
    console.error('[uploadApi] Contacts parsing failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;