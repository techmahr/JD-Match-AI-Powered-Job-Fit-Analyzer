// background.js — Service worker for JD Match extension

// Track extension enabled state and per-tab results
let extensionEnabled = false;
let tabResults = {};

// Initialize state from storage on startup
chrome.storage.local.get(['extensionEnabled'], (result) => {
  extensionEnabled = result.extensionEnabled || false;
  updateAllIcons();
});

// Listen for messages from popup and content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  if (message.type === 'GET_STATE') {
    sendResponse({ enabled: extensionEnabled });
    return true;
  }

  if (message.type === 'TOGGLE_EXTENSION') {
    extensionEnabled = message.enabled;
    chrome.storage.local.set({ extensionEnabled });
    updateAllIcons();

    // Notify all matching tabs
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, {
          type: 'EXTENSION_STATE_CHANGED',
          enabled: extensionEnabled
        }).catch(() => {}); // Ignore tabs that don't have content script
      });
    });
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'ANALYZE_PAGE') {
    // Triggered from content script (auto-scan) or popup
    const tabId = sender.tab ? sender.tab.id : message.tabId;
    analyzeJD(tabId, message.content, sendResponse);
    return true; // Keep channel open for async
  }

  if (message.type === 'GET_TAB_RESULT') {
    sendResponse({ result: tabResults[message.tabId] || null });
    return true;
  }

  if (message.type === 'CLEAR_TAB_RESULT') {
    delete tabResults[message.tabId];
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'GET_EXTENSION_ENABLED') {
    sendResponse({ enabled: extensionEnabled });
    return true;
  }
});

// When tab updates (navigation), handle auto-scan
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && extensionEnabled && tab.url) {
    // Notify content script that page loaded
    chrome.tabs.sendMessage(tabId, {
      type: 'PAGE_LOADED',
      enabled: extensionEnabled
    }).catch(() => {});
  }
});

// Clean up results when tab closes
chrome.tabs.onRemoved.addListener((tabId) => {
  delete tabResults[tabId];
});

async function analyzeJD(tabId, pageContent, sendResponse) {
  try {
    const stored = await chrome.storage.local.get(['apiKey', 'resumeText', 'customPrompt']);

    if (!stored.apiKey) {
      sendResponse({ error: 'NO_API_KEY' });
      return;
    }
    if (!stored.resumeText) {
      sendResponse({ error: 'NO_RESUME' });
      return;
    }

    const customPrompt = stored.customPrompt || '';

    // Trim inputs to avoid MAX_TOKENS cutoff.
    // Your resume was using ~5957 tokens leaving only ~71 for the response.
    // We cap resume at 3000 chars and JD at 3000 chars (~750 tokens each).
    // This leaves 6000+ tokens for Gemini to write the full JSON response.
    const resumeTrimmed = stored.resumeText.substring(0, 3000);
    const jdTrimmed = pageContent.substring(0, 3000);

    const systemPrompt = buildPrompt(resumeTrimmed, jdTrimmed, customPrompt);
    console.log('[JDMatch] Prompt chars:', systemPrompt.length);

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${stored.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: systemPrompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 8192,
            responseMimeType: 'application/json'
          }
        })
      }
    );

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const errMsg = errData?.error?.message || `HTTP ${response.status}`;
      console.error('[JDMatch] API HTTP error:', response.status, errMsg);
      sendResponse({ error: 'API_ERROR', message: errMsg });
      return;
    }

    const data = await response.json();
    console.log('[JDMatch] Full API response:', JSON.stringify(data).substring(0, 500));

    if (data.error) {
      console.error('[JDMatch] API returned error:', data.error);
      sendResponse({ error: 'API_ERROR', message: data.error.message });
      return;
    }

    const finishReason = data.candidates?.[0]?.finishReason;
    console.log('[JDMatch] Finish reason:', finishReason);

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!rawText) {
      if (finishReason && finishReason !== 'STOP') {
        sendResponse({ error: 'API_ERROR', message: `Blocked by Gemini: ${finishReason}` });
        return;
      }
      sendResponse({ error: 'API_ERROR', message: 'Empty response from Gemini. Try again.' });
      return;
    }

    const result = parseGeminiResponse(rawText);

    // Cache result for this tab
    if (tabId) {
      tabResults[tabId] = result;
      // Update icon badge with score
      updateTabBadge(tabId, result.score);
    }

    sendResponse({ result });
  } catch (err) {
    sendResponse({ error: 'NETWORK_ERROR', message: err.message });
  }
}

function buildPrompt(resume, jd, customInstructions) {
  return `You are a career coach and ATS specialist. Analyze this job description against the candidate's resume.

RESUME:
${resume}

JOB DESCRIPTION:
${jd}

${customInstructions ? `SPECIAL INSTRUCTIONS FROM CANDIDATE:\n${customInstructions}\n` : ''}

IMPORTANT: Respond with ONLY a raw JSON object. No markdown. No code fences. No explanation. Just the JSON.

{
  "score": <integer 0-100>,
  "verdict": "<exactly one of: STRONG FIT | GOOD FIT | PARTIAL FIT | LOW FIT>",
  "title": "<job title from JD>",
  "company": "<company name from JD>",
  "strengths": ["<specific strength from resume matching JD>", "<strength 2>", "<strength 3>"],
  "gaps": ["<specific gap or missing skill>", "<gap 2>"],
  "highlights": "<one sentence: the single most important reason to apply or skip>",
  "apply": <true or false>
}

Score guide: 80-100 = strong match, 60-79 = good match, 40-59 = partial, 0-39 = low fit.
Be specific and honest. Reference actual skills, years, and titles from the resume.`;
}

function parseGeminiResponse(text) {
  console.log('[JDMatch] Raw Gemini response length:', text?.length);
  console.log('[JDMatch] Raw Gemini response:', text);
  try {
    // 1. Strip markdown fences
    let cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

    // 2. Try direct parse first
    try {
      const r = JSON.parse(cleaned);
      console.log('[JDMatch] Direct parse OK');
      return r;
    } catch (e1) {
      console.log('[JDMatch] Direct parse failed:', e1.message);
    }

    // 3. Extract JSON object using regex — find outermost { ... } block
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const r = JSON.parse(match[0]);
        console.log('[JDMatch] Regex parse OK');
        return r;
      } catch (e2) {
        console.log('[JDMatch] Regex parse failed:', e2.message, match[0].substring(0, 200));
      }
    }

    // 4. Last resort: try to fix truncated JSON by closing open structures
    let attempt = cleaned;
    const openBraces = (attempt.match(/\{/g) || []).length;
    const closeBraces = (attempt.match(/\}/g) || []).length;
    const missing = openBraces - closeBraces;
    if (missing > 0) {
      attempt = attempt + '}'.repeat(missing);
      try {
        const r = JSON.parse(attempt);
        console.log('[JDMatch] Repaired JSON parse OK');
        return r;
      } catch (e3) {
        console.log('[JDMatch] Repair attempt failed:', e3.message);
      }
    }

    throw new Error('No valid JSON found in response');
  } catch (e) {
    console.error('[JDMatch] All parse attempts failed:', e.message);
    console.error('[JDMatch] Full raw text:', JSON.stringify(text));
    return {
      score: 0,
      verdict: 'PARSE ERROR',
      title: 'Unknown',
      company: 'Unknown',
      strengths: [],
      gaps: ['Could not parse AI response. Check browser console for [JDMatch] logs.'],
      highlights: 'Analysis failed. Try re-analyzing.',
      apply: false
    };
  }
}

function updateAllIcons() {
  const path = extensionEnabled
    ? { 16: 'icons/icon16.png', 48: 'icons/icon48.png' }
    : { 16: 'icons/icon16_off.png', 48: 'icons/icon48_off.png' };

  chrome.action.setIcon({ path }).catch(() => {});

  if (!extensionEnabled) {
    chrome.action.setBadgeText({ text: '' });
  }
}

function updateTabBadge(tabId, score) {
  const color = score >= 80 ? '#22c55e' : score >= 60 ? '#f59e0b' : '#ef4444';
  chrome.action.setBadgeBackgroundColor({ color, tabId });
  chrome.action.setBadgeText({ text: `${score}`, tabId });
}
