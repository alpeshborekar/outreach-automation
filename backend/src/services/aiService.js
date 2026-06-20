'use strict';

/**
 * services/aiService.js
 * Unified AI service supporting both OpenAI and Google Gemini.
 * All prompt engineering for Alpesh Borekar's internship outreach is here.
 */

const OpenAI                   = require('openai');
const { GoogleGenerativeAI }   = require('@google/generative-ai');
const config                   = require('../config');

// ----------------------------------------------------------------
// Candidate hardcoded profile (used as system context)
// ----------------------------------------------------------------
const CANDIDATE = {
  name:        'Alpesh Borekar',
  role:        'Software Engineering Student',
  skills:      'Node.js, PostgreSQL, Redis, Docker, full-stack development',
  keyProject:  'CloudStash — a file storage system with pluggable S3/MinIO drivers, BullMQ async workers, Redis cache-aside pattern, and Prometheus instrumentation.',
  portfolio:   'https://portfolio-alpesh.vercel.app/',
  github:      'https://github.com/alpeshborekar',
  lookingFor:  'Software Engineering Internship',
};

// ----------------------------------------------------------------
// Role classification helpers
// ----------------------------------------------------------------

const ROLE_TYPES = {
  ENGINEER:  'engineer',
  HR:        'hr',
  FOUNDER:   'founder',
  MANAGER:   'manager',
};

/**
 * Classify a contact's role string into one of ROLE_TYPES.
 * @param {string} role
 * @returns {string}
 */
function classifyRole(role) {
  if (!role) return ROLE_TYPES.ENGINEER;
  const r = role.toLowerCase();

  if (/\b(hr|human resources?|recruiter|talent|people ops?|hiring)\b/.test(r)) {
    return ROLE_TYPES.HR;
  }
  if (/\b(founder|ceo|chief executive|co-founder|cofounder|cto|chief technology|vp|vice president|director)\b/.test(r)) {
    return ROLE_TYPES.FOUNDER;
  }
  if (/\b(manager|lead|head of|principal|staff engineer|engineering manager|team lead)\b/.test(r)) {
    return ROLE_TYPES.MANAGER;
  }
  return ROLE_TYPES.ENGINEER;
}

/**
 * Get the role-specific closing paragraph.
 * @param {string} roleType
 * @param {string} companyName
 * @returns {string}
 */
function getRoleClosing(roleType, companyName) {
  switch (roleType) {
    case ROLE_TYPES.HR:
      return 'If you feel my profile could be a fit for any current or upcoming opportunities, I would be grateful if you could consider my application.';
    case ROLE_TYPES.FOUNDER:
      return `If you feel my profile could be a fit for ${companyName}, I would be grateful if you could consider my profile or connect me with the appropriate hiring team.`;
    case ROLE_TYPES.MANAGER:
      return 'If you feel my profile could be a fit, I would be grateful if you could consider me or guide me to the right person.';
    case ROLE_TYPES.ENGINEER:
    default:
      return `If you feel my profile could be a fit for ${companyName} or any upcoming opportunities, would you be open to referring me or sharing my profile internally?`;
  }
}

// ----------------------------------------------------------------
// OpenAI client
// ----------------------------------------------------------------
let openaiClient = null;
function getOpenAI() {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: config.ai.openaiApiKey });
  }
  return openaiClient;
}

// ----------------------------------------------------------------
// Gemini client
// ----------------------------------------------------------------
let geminiClient = null;
function getGemini() {
  if (!geminiClient) {
    geminiClient = new GoogleGenerativeAI(config.ai.geminiApiKey);
  }
  return geminiClient;
}

// ----------------------------------------------------------------
// Low-level: send prompt and get text back
// ----------------------------------------------------------------

/**
 * Call the configured AI provider with a system + user prompt.
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @returns {Promise<string>}
 */
async function callAI(systemPrompt, userPrompt) {
  const provider = config.ai.provider;

  if (provider === 'openai') {
    const client = getOpenAI();
    const response = await client.chat.completions.create({
      model: config.ai.openaiModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user',   content: userPrompt },
      ],
      temperature: 0.7,
      max_tokens:  1500,
    });
    return response.choices[0].message.content.trim();

  } else if (provider === 'gemini') {
    const client = getGemini();
    const model  = client.getGenerativeModel({ model: config.ai.geminiModel });
    const fullPrompt = `${systemPrompt}\n\n${userPrompt}`;
    const result = await model.generateContent(fullPrompt);
    return result.response.text().trim();

  } else {
    throw new Error(`Unsupported AI provider: ${provider}`);
  }
}

/**
 * Parse JSON safely from an AI response that may contain markdown fences.
 * @param {string} text
 * @returns {object}
 */
function parseJsonFromAI(text) {
  // Strip markdown code fences if present
  const cleaned = text
    .replace(/^```(?:json)?\s*/im, '')
    .replace(/\s*```\s*$/im, '')
    .trim();
  return JSON.parse(cleaned);
}

// ----------------------------------------------------------------
// 1. generateEmail
// ----------------------------------------------------------------

/**
 * Generate a personalised outreach email for Alpesh Borekar.
 *
 * @param {object} contact  { name, email, role, company }
 * @param {object} company  { name, description, industry, products, recent_activity, hiring_signals }
 * @param {object} candidateProfile  (loaded from cache or default)
 * @returns {Promise<{ subject: string, body: string, matchScore: number, reasonForOutreach: string }>}
 */
async function generateEmail(contact, company, candidateProfile) {
  const roleType      = classifyRole(contact.role);
  const roleClosing   = getRoleClosing(roleType, company.name || contact.company);
  const companyName   = company.name || contact.company || 'your company';
  const contactName   = contact.name || 'there';
  const contactRole   = contact.role || 'professional';

  const systemPrompt = `You are a professional email writer helping ${CANDIDATE.name} (a software engineering student) send personalised cold outreach emails for internship opportunities.

Candidate Profile:
- Name: ${CANDIDATE.name}
- Skills: ${CANDIDATE.skills}
- Key Project: ${CANDIDATE.keyProject}
- Portfolio: ${CANDIDATE.portfolio}
- GitHub: ${CANDIDATE.github}
- Seeking: ${CANDIDATE.lookingFor}

Rules:
1. The email MUST follow the exact template structure provided.
2. The [specific achievement/journey/expertise] line MUST be tailored to the recipient's actual role, company, and background. Make it genuine and specific — do NOT use generic filler.
3. matchScore: Integer 0-100 representing how well Alpesh's Node.js/backend profile fits this company and role.
4. reasonForOutreach: 1-2 sentences explaining why this person was chosen.
5. Return ONLY valid JSON — no markdown, no prose outside the JSON.`;

  const userPrompt = `
Contact Details:
- Name: ${contactName}
- Role: ${contactRole}
- Company: ${companyName}

Company Research:
- Industry: ${company.industry || 'Technology'}
- Description: ${company.description || 'Not available'}
- Products: ${company.products || 'Not available'}
- Recent Activity: ${company.recent_activity || 'Not available'}
- Hiring Signals: ${company.hiring_signals || 'Not available'}

Role Type (for closing): ${roleType}
Role-Specific Closing to use verbatim: "${roleClosing}"

Generate an email following EXACTLY this template:

Subject: [Choose between "Internship Opportunity at ${companyName}" or "Software Engineering Internship Opportunity at ${companyName}"]

Body:
Hi ${contactName},

I saw you work at ${companyName} as a ${contactRole}.

I really admire [specific achievement, journey, expertise, or company contribution — make this genuine and specific].

I'm Alpesh Borekar, a Software Engineering student with experience in Node.js, PostgreSQL, Redis, Docker, and full-stack development. Recently, I built CloudStash: a file storage system with pluggable S3/MinIO drivers, BullMQ async workers, Redis cache-aside, and Prometheus instrumentation.

I'm currently looking for a Software Engineering Internship.

${roleClosing}

My resume is attached for your reference.

Portfolio: https://portfolio-alpesh.vercel.app/
GitHub: https://github.com/alpeshborekar

Regards,
Alpesh Borekar

Return this JSON:
{
  "subject": "<email subject>",
  "body": "<complete email body — preserve all line breaks with \\n>",
  "matchScore": <0-100>,
  "reasonForOutreach": "<1-2 sentence explanation>"
}`;

  let raw;
  try {
    raw = await callAI(systemPrompt, userPrompt);
    const parsed = parseJsonFromAI(raw);

    return {
      subject:           parsed.subject           || `Internship Opportunity at ${companyName}`,
      body:              parsed.body               || '',
      matchScore:        Number(parsed.matchScore) || 50,
      reasonForOutreach: parsed.reasonForOutreach  || '',
    };
  } catch (err) {
    console.error('[aiService.generateEmail] Failed to parse AI response:', err.message);
    console.error('[aiService.generateEmail] Raw response:', raw);
    // Return a safe fallback
    return {
      subject:           `Software Engineering Internship Opportunity at ${companyName}`,
      body:              buildFallbackEmailBody(contactName, contactRole, companyName, roleClosing),
      matchScore:        50,
      reasonForOutreach: `Reaching out to ${contactName} at ${companyName} regarding internship opportunities.`,
    };
  }
}

/** Build a hardcoded fallback email body if AI parsing fails */
function buildFallbackEmailBody(contactName, contactRole, companyName, roleClosing) {
  return (
    `Hi ${contactName},\n\n` +
    `I saw you work at ${companyName} as a ${contactRole}.\n\n` +
    `I really admire the work being done at ${companyName}.\n\n` +
    `I'm Alpesh Borekar, a Software Engineering student with experience in Node.js, PostgreSQL, Redis, Docker, and full-stack development. Recently, I built CloudStash: a file storage system with pluggable S3/MinIO drivers, BullMQ async workers, Redis cache-aside, and Prometheus instrumentation.\n\n` +
    `I'm currently looking for a Software Engineering Internship.\n\n` +
    `${roleClosing}\n\n` +
    `My resume is attached for your reference.\n\n` +
    `Portfolio: https://portfolio-alpesh.vercel.app/\n` +
    `GitHub: https://github.com/alpeshborekar\n\n` +
    `Regards,\nAlpesh Borekar`
  );
}

// ----------------------------------------------------------------
// 2. generateFollowUp
// ----------------------------------------------------------------

/**
 * Generate a follow-up email.
 *
 * @param {object} contact          { name, email, role, company }
 * @param {object} company          { name }
 * @param {object} originalEmail    { subject, body }
 * @param {number} followUpNumber   1 or 2
 * @returns {Promise<{ subject: string, body: string }>}
 */
async function generateFollowUp(contact, company, originalEmail, followUpNumber) {
  const companyName = company.name || contact.company || 'your company';
  const contactName = contact.name || 'there';
  const subject     = `Re: ${originalEmail.subject}`;

  const systemPrompt = `You are a professional email writer helping ${CANDIDATE.name} send a brief, polite follow-up email for an internship application.
Keep it short (3-4 sentences), professional, and non-pushy.
Return ONLY valid JSON — no markdown.`;

  const userPrompt = `
Follow-up #${followUpNumber} for:
- Contact: ${contactName}
- Company: ${companyName}
- Original Subject: ${originalEmail.subject}

Use this exact template, adjusting only the company references:

Subject: Re: ${originalEmail.subject}

Hi ${contactName},

Just following up on my previous email regarding internship opportunities at ${companyName}.

I remain very interested in contributing and learning at ${companyName}. If there are any suitable opportunities, I would be grateful for your consideration.

Thank you for your time.

Regards,
Alpesh Borekar

Return JSON:
{
  "subject": "${subject}",
  "body": "<complete follow-up body with \\n for newlines>"
}`;

  try {
    const raw    = await callAI(systemPrompt, userPrompt);
    const parsed = parseJsonFromAI(raw);

    return {
      subject: parsed.subject || subject,
      body:    parsed.body    || buildFallbackFollowUpBody(contactName, companyName),
    };
  } catch (err) {
    console.error('[aiService.generateFollowUp] Error:', err.message);
    return {
      subject,
      body: buildFallbackFollowUpBody(contactName, companyName),
    };
  }
}

function buildFallbackFollowUpBody(contactName, companyName) {
  return (
    `Hi ${contactName},\n\n` +
    `Just following up on my previous email regarding internship opportunities at ${companyName}.\n\n` +
    `I remain very interested in contributing and learning at ${companyName}. ` +
    `If there are any suitable opportunities, I would be grateful for your consideration.\n\n` +
    `Thank you for your time.\n\n` +
    `Regards,\nAlpesh Borekar`
  );
}

// ----------------------------------------------------------------
// 3. extractCandidateProfile
// ----------------------------------------------------------------

/**
 * Extract a structured candidate profile from raw resume text.
 *
 * @param {string} resumeText
 * @returns {Promise<object>}
 */
async function extractCandidateProfile(resumeText) {
  const systemPrompt = `You are a resume parsing assistant. Extract structured information from resume text.
Return ONLY valid JSON matching this schema exactly. No markdown, no extra text.`;

  const userPrompt = `
Extract candidate information from the following resume text and return JSON:

{
  "name": "string",
  "email": "string",
  "phone": "string",
  "summary": "string",
  "skills": ["string"],
  "technologies": ["string"],
  "projects": [
    {
      "name": "string",
      "description": "string",
      "technologies": ["string"]
    }
  ],
  "education": [
    {
      "degree": "string",
      "institution": "string",
      "year": "string"
    }
  ],
  "experience": [
    {
      "title": "string",
      "company": "string",
      "duration": "string",
      "description": "string"
    }
  ],
  "portfolio": "string",
  "github": "string"
}

Resume Text:
${resumeText.slice(0, 6000)}`;

  try {
    const raw    = await callAI(systemPrompt, userPrompt);
    const parsed = parseJsonFromAI(raw);
    return parsed;
  } catch (err) {
    console.error('[aiService.extractCandidateProfile] Error:', err.message);
    // Return minimal profile so the system still works
    return {
      name:         'Alpesh Borekar',
      email:        '',
      phone:        '',
      summary:      'Software Engineering student',
      skills:       ['Node.js', 'PostgreSQL', 'Redis', 'Docker'],
      technologies: ['Node.js', 'PostgreSQL', 'Redis', 'Docker'],
      projects:     [],
      education:    [],
      experience:   [],
      portfolio:    CANDIDATE.portfolio,
      github:       CANDIDATE.github,
    };
  }
}

// ----------------------------------------------------------------
// 4. analyzeReplySentiment
// ----------------------------------------------------------------

/**
 * Analyze the sentiment of an email reply.
 *
 * @param {string} replyText
 * @returns {Promise<'positive'|'neutral'|'negative'|'interview_request'|'unknown'>}
 */
async function analyzeReplySentiment(replyText) {
  const systemPrompt = `You are an email sentiment analyzer for a job search assistant.
Classify the email reply into exactly one of these categories:
- "interview_request": They want to schedule an interview or call
- "positive": Positive response, encouragement, or referral offered
- "neutral": Acknowledgement or informational (e.g. "we'll keep your resume on file")
- "negative": Rejection or no interest
- "unknown": Cannot determine

Return ONLY valid JSON: { "sentiment": "one_of_the_above" }`;

  const userPrompt = `Classify this email reply:\n\n${replyText.slice(0, 3000)}`;

  try {
    const raw    = await callAI(systemPrompt, userPrompt);
    const parsed = parseJsonFromAI(raw);
    const valid  = ['positive', 'neutral', 'negative', 'interview_request', 'unknown'];
    return valid.includes(parsed.sentiment) ? parsed.sentiment : 'unknown';
  } catch (err) {
    console.error('[aiService.analyzeReplySentiment] Error:', err.message);
    return 'unknown';
  }
}

// ----------------------------------------------------------------
// 5. researchCompany
// ----------------------------------------------------------------

/**
 * Extract structured company information from website text.
 *
 * @param {string} companyName
 * @param {string} website
 * @param {string} websiteText   Scraped website text (may be empty string)
 * @returns {Promise<{
 *   description: string,
 *   industry: string,
 *   products: string,
 *   recent_activity: string,
 *   hiring_signals: string
 * }>}
 */
async function researchCompany(companyName, website, websiteText) {
  const systemPrompt = `You are a company research assistant helping a job-seeking software engineer understand companies.
Extract structured information. If information is not available, use an empty string.
Return ONLY valid JSON — no markdown, no extra text.`;

  const userPrompt = `
Research this company and return structured JSON:

Company Name: ${companyName}
Website: ${website || 'Not provided'}
Website Content:
${websiteText ? websiteText.slice(0, 3500) : 'Not available — infer from company name and any general knowledge.'}

Return JSON:
{
  "description": "2-3 sentence company overview",
  "industry": "Primary industry/sector",
  "products": "Key products or services offered",
  "recent_activity": "Recent news, launches, funding, or initiatives if known",
  "hiring_signals": "Any signals of hiring (job listings, growth, expansion) if detectable"
}`;

  try {
    const raw    = await callAI(systemPrompt, userPrompt);
    const parsed = parseJsonFromAI(raw);
    return {
      description:     parsed.description     || '',
      industry:        parsed.industry        || '',
      products:        parsed.products        || '',
      recent_activity: parsed.recent_activity || '',
      hiring_signals:  parsed.hiring_signals  || '',
    };
  } catch (err) {
    console.error('[aiService.researchCompany] Error:', err.message);
    return { description: '', industry: '', products: '', recent_activity: '', hiring_signals: '' };
  }
}

module.exports = {
  generateEmail,
  generateFollowUp,
  extractCandidateProfile,
  analyzeReplySentiment,
  researchCompany,
  classifyRole,
  getRoleClosing,
  ROLE_TYPES,
  CANDIDATE,
};
