// popup.js — JD Match popup controller

let extensionEnabled = false;
let currentTab = null;

// ─── Init ───────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  await loadStoredSettings();
  await loadExtensionState();
  await checkForExistingResult();
  setupEventListeners();
});

async function loadStoredSettings() {
  const data = await chrome.storage.local.get([
    'resumeText', 'apiKey', 'customPrompt', 'autoScan'
  ]);

  if (data.resumeText) {
    document.getElementById('resume-input').value = data.resumeText;
  }
  if (data.apiKey) {
    document.getElementById('api-key-input').value = data.apiKey;
  }
  if (data.customPrompt) {
    document.getElementById('prompt-input').value = data.customPrompt;
  }

  document.getElementById('autoscan-toggle').checked = data.autoScan || false;
}

async function loadExtensionState() {
  const data = await chrome.storage.local.get(['extensionEnabled']);
  extensionEnabled = data.extensionEnabled || false;
  applyExtensionState(extensionEnabled, false);
}

async function checkForExistingResult() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  currentTab = tab;

  chrome.runtime.sendMessage(
    { type: 'GET_TAB_RESULT', tabId: tab.id },
    (response) => {
      if (response?.result && extensionEnabled) {
        showResult(response.result);
      }
    }
  );
}

// ─── Event Listeners ─────────────────────────────────────────────────────────

function setupEventListeners() {
  // Main toggle
  document.getElementById('main-toggle').addEventListener('change', (e) => {
    extensionEnabled = e.target.checked;
    chrome.storage.local.set({ extensionEnabled });
    chrome.runtime.sendMessage({ type: 'TOGGLE_EXTENSION', enabled: extensionEnabled });
    applyExtensionState(extensionEnabled, true);
  });

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${tab}`).classList.add('active');
    });
  });

  // Analyze from popup
  document.getElementById('btn-analyze-now')?.addEventListener('click', triggerAnalysis);
  document.getElementById('btn-reanalyze')?.addEventListener('click', triggerAnalysis);
  document.getElementById('btn-retry')?.addEventListener('click', triggerAnalysis);

  // Save resume
  document.getElementById('btn-save-resume').addEventListener('click', () => {
    const text = document.getElementById('resume-input').value.trim();
    chrome.storage.local.set({ resumeText: text }, () => {
      showSaveStatus('resume-save-status', '✓ Saved');
    });
  });

  // Save API key
  document.getElementById('btn-save-key').addEventListener('click', () => {
    const key = document.getElementById('api-key-input').value.trim();
    chrome.storage.local.set({ apiKey: key }, () => {
      showSaveStatus('key-save-status', '✓ Key saved');
    });
  });

  // Toggle key visibility
  document.getElementById('btn-toggle-key').addEventListener('click', () => {
    const input = document.getElementById('api-key-input');
    const btn = document.getElementById('btn-toggle-key');
    input.type = input.type === 'password' ? 'text' : 'password';
    btn.textContent = input.type === 'password' ? '👁' : '🙈';
  });

  // Auto-scan toggle
  document.getElementById('autoscan-toggle').addEventListener('change', (e) => {
    chrome.storage.local.set({ autoScan: e.target.checked });
  });

  // Save custom prompt
  document.getElementById('btn-save-prompt').addEventListener('click', () => {
    const prompt = document.getElementById('prompt-input').value.trim();
    chrome.storage.local.set({ customPrompt: prompt }, () => {
      showSaveStatus('prompt-save-status', '✓ Saved');
    });
  });
}

// ─── Extension State ──────────────────────────────────────────────────────────

function applyExtensionState(enabled, switchToDashboard) {
  const toggle = document.getElementById('main-toggle');
  const label = document.getElementById('toggle-label');

  toggle.checked = enabled;
  label.textContent = enabled ? 'On' : 'Off';
  label.style.color = enabled ? '#a5b4fc' : '';

  if (switchToDashboard) {
    // Switch to dashboard tab
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.querySelector('[data-tab="dashboard"]').classList.add('active');
    document.getElementById('tab-dashboard').classList.add('active');
  }

  if (!enabled) {
    showState('off');
  } else {
    showState('idle');
  }
}

// ─── Analysis ─────────────────────────────────────────────────────────────────

async function triggerAnalysis() {
  if (!extensionEnabled) return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) {
    showError('Could not access current tab.');
    return;
  }

  showState('loading');

  // Inject content script dynamically if needed, then extract content
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageContent
    });

    const content = results?.[0]?.result;
    if (!content || content.length < 100) {
      showError('Could not read this page. Make sure you\'re on a job listing.');
      return;
    }

    chrome.runtime.sendMessage(
      { type: 'ANALYZE_PAGE', content, tabId: tab.id },
      (response) => {
        if (chrome.runtime.lastError || !response) {
          showError('Connection error. Please try again.');
          return;
        }

        if (response.error) {
          handleApiError(response.error, response.message);
          return;
        }

        if (response.result) {
          showResult(response.result);
        }
      }
    );
  } catch (err) {
    showError('Cannot access this page. Try on a job listing site.');
  }
}

// Runs in page context to extract job text
function extractPageContent() {
  const selectors = [
    '.job-view-layout', '.jobs-description', '.job-details-jobs-unified-top-card',
    '.job-desc', '.jd-desc', '.styles_job-desc-container__txpYf',
    '.jobsearch-JobComponent', '#jobDescriptionText', '.jobsearch-jobDescriptionText',
    '.JobDetails', '[data-test="jobDescriptionContent"]',
    'main', 'article', '[role="main"]', '.job-description', '#job-description'
  ];

  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.innerText && el.innerText.trim().length > 200) {
      return el.innerText.replace(/\s+/g, ' ').substring(0, 6000).trim();
    }
  }
  return document.body.innerText.replace(/\s+/g, ' ').substring(0, 6000).trim();
}

// ─── UI States ────────────────────────────────────────────────────────────────

function showState(state) {
  const states = ['off', 'idle', 'result', 'loading', 'error'];
  states.forEach(s => {
    const el = document.getElementById(`state-${s}`);
    if (el) el.style.display = 'none';
  });

  const target = document.getElementById(`state-${state}`);
  if (target) target.style.display = 'flex';
}

function showResult(result) {
  showState('result');

  const score = result.score || 0;
  const scoreColor = score >= 80 ? '#22c55e' : score >= 60 ? '#f59e0b' : '#ef4444';

  // Score ring
  const ring = document.getElementById('score-ring');
  const num = document.getElementById('score-num');
  ring.style.borderColor = scoreColor;
  ring.style.background = `${scoreColor}12`;
  num.textContent = score;
  num.style.color = scoreColor;

  // Verdict
  document.getElementById('verdict-text').textContent = result.verdict || '--';

  // Apply badge
  const badge = document.getElementById('apply-badge');
  if (result.apply) {
    badge.className = 'apply-badge apply-yes';
    badge.textContent = '✓ Apply for this role';
  } else {
    badge.className = 'apply-badge apply-no';
    badge.textContent = '✗ Consider skipping';
  }

  // Job info
  const jobInfo = document.getElementById('job-info');
  const parts = [result.title, result.company].filter(Boolean);
  jobInfo.textContent = parts.join(' · ');

  // Highlights
  const hl = document.getElementById('highlights-text');
  hl.textContent = result.highlights || '';
  hl.style.display = result.highlights ? 'block' : 'none';

  // Strengths
  const strengthsList = document.getElementById('strengths-list');
  strengthsList.innerHTML = (result.strengths || [])
    .map(s => `<li>✓ ${s}</li>`).join('');

  // Gaps
  const gapsList = document.getElementById('gaps-list');
  gapsList.innerHTML = (result.gaps || [])
    .map(g => `<li>✗ ${g}</li>`).join('');
}

function showError(msg) {
  showState('error');
  document.getElementById('error-msg').textContent = msg;
}

function handleApiError(errorCode, message) {
  const msgs = {
    'NO_API_KEY': '⚙ No API key found. Add your Gemini key in Settings tab.',
    'NO_RESUME': '📄 No resume found. Add your CV text in the Resume tab.',
    'API_ERROR': `🔑 Gemini API error: ${message || 'Check your API key in Settings.'}`,
    'NETWORK_ERROR': '🌐 Network error. Check your internet connection.'
  };
  showError(msgs[errorCode] || 'Something went wrong. Try again.');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function showSaveStatus(elementId, message) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = message;
  el.style.opacity = '1';
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => { el.textContent = ''; }, 300);
  }, 2000);
}
