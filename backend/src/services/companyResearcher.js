'use strict';

const axios   = require('axios');
const cheerio = require('cheerio');
const aiService = require('./aiService');

const REQUEST_TIMEOUT_MS = 10000;

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
    'AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
};

async function fetchWebsiteText(website) {
  if (!website) return null;

  let url = website.trim();
  if (!/^https?:\/\//i.test(url)) {
    url = 'https://' + url;
  }

  try {
    const response = await axios.get(url, {
      timeout: REQUEST_TIMEOUT_MS,
      headers: BROWSER_HEADERS,
      maxRedirects: 5,
      validateStatus: (status) => status < 400,
    });

    const $ = cheerio.load(response.data);

    $('script, style, noscript, iframe, nav, footer, header').remove();

    const selectors = [
      'main', 'article', '.about', '#about',
      '.mission', '.product', '.description',
      'p', 'h1', 'h2', 'h3', 'li',
    ];

    let text = '';
    for (const sel of selectors) {
      $(sel).each((_, el) => {
        const t = $(el).text().replace(/\s+/g, ' ').trim();
        if (t.length > 30) text += t + '\n';
      });
    }

    const lines    = [...new Set(text.split('\n').map((l) => l.trim()).filter(Boolean))];
    const combined = lines.join('\n').slice(0, 4000);
    return combined || null;
  } catch (err) {
    console.warn(`[companyResearcher] Could not fetch ${url}: ${err.message}`);
    return null;
  }
}

async function research(companyName, website) {
  console.log(`[companyResearcher] Researching: ${companyName} — ${website || 'no website'}`);

  const websiteText = await fetchWebsiteText(website);

  const result = await aiService.researchCompany(companyName, website || '', websiteText || '');

  return {
    description:     result.description     || '',
    industry:        result.industry        || '',
    products:        result.products        || '',
    recent_activity: result.recent_activity || '',
    hiring_signals:  result.hiring_signals  || '',
  };
}

module.exports = { research, fetchWebsiteText };