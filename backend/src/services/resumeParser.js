'use strict';

const fs      = require('fs');
const path    = require('path');
const pdfParse = require('pdf-parse');
const aiService = require('./aiService');

const CACHE_PATH = path.join(__dirname, '../../uploads/candidate-profile.json');

function ensureUploadsDir() {
  const dir = path.dirname(CACHE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function extractPdfText(filePath) {
  const buffer = fs.readFileSync(filePath);
  const data   = await pdfParse(buffer);
  return data.text;
}

async function parseResume(pdfPath) {
  ensureUploadsDir();

  console.log('[resumeParser] Extracting text from PDF:', pdfPath);
  const rawText = await extractPdfText(pdfPath);

  if (!rawText || rawText.trim().length === 0) {
    throw new Error('Could not extract text from the provided PDF. The file may be image-based.');
  }

  console.log('[resumeParser] Sending resume text to AI for structured extraction...');
  const profile = await aiService.extractCandidateProfile(rawText);

  fs.writeFileSync(CACHE_PATH, JSON.stringify(profile, null, 2), 'utf8');
  console.log('[resumeParser] Profile cached to:', CACHE_PATH);

  return profile;
}

function loadCachedProfile() {
  if (fs.existsSync(CACHE_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
    } catch {
    }
  }
  return getDefaultProfile();
}

function getDefaultProfile() {
  return {
    name: 'Alpesh Borekar',
    email: '',
    phone: '',
    skills: [
      'Node.js', 'Express.js', 'PostgreSQL', 'Redis',
      'Docker', 'BullMQ', 'REST APIs', 'JavaScript',
      'TypeScript', 'React', 'HTML', 'CSS',
    ],
    technologies: [
      'Node.js', 'PostgreSQL', 'Redis', 'Docker',
      'BullMQ', 'MinIO', 'S3', 'Prometheus',
    ],
    projects: [
      {
        name: 'CloudStash',
        description:
          'A file storage system with pluggable S3/MinIO drivers, BullMQ async workers, Redis cache-aside pattern, and Prometheus instrumentation for observability.',
        technologies: ['Node.js', 'BullMQ', 'Redis', 'MinIO', 'S3', 'Prometheus', 'Docker'],
      },
    ],
    education: [
      {
        degree: 'B.E. / B.Tech in Computer Engineering',
        institution: '',
        year: '',
      },
    ],
    experience: [],
    portfolio: 'https://portfolio-alpesh.vercel.app/',
    github: 'https://github.com/alpeshborekar',
    summary:
      'Software Engineering student with experience in Node.js, PostgreSQL, Redis, Docker, and full-stack development.',
  };
}

module.exports = { parseResume, loadCachedProfile, getDefaultProfile };