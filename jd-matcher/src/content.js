// content.js — Injected into job listing pages

let floatingWidget = null;
let extensionEnabled = false;
let isAnalyzing = false;
let autoScanTriggered = false;

// Safe wrapper for all chrome.runtime calls — handles "Extension context invalidated"
function safeMessage(msg, callback) {
  try {
    if (!chrome.runtime?.id) {
      // Extension was reloaded — remove stale widget and stop
      removeWidget();
      return;
    }
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) {
        // Swallow the error silently — stale context
        return;
      }
      if (callback) callback(response);
    });
  } catch (e) {
    // Context invalidated — clean up widget
    removeWidget();
  }
}

// Safe storage access
function safeStorageGet(keys, callback) {
  try {
    if (!chrome.runtime?.id) { removeWidget(); return; }
    chrome.storage.local.get(keys, callback);
  } catch (e) {
    removeWidget();
  }
}

// Init: check if extension is enabled
safeMessage({ type: 'GET_EXTENSION_ENABLED' }, (response) => {
  extensionEnabled = response?.enabled || false;
  if (extensionEnabled) {
    initWidget();
    checkAutoScan();
  }
});

// Listen for state changes from background
chrome.runtime.onMessage.addListener((message) => {
  try {
    if (!chrome.runtime?.id) return;

    if (message.type === 'EXTENSION_STATE_CHANGED') {
      extensionEnabled = message.enabled;
      if (extensionEnabled) {
        initWidget();
        checkAutoScan();
      } else {
        removeWidget();
        autoScanTriggered = false;
      }
    }

    if (message.type === 'PAGE_LOADED') {
      extensionEnabled = message.enabled;
      if (extensionEnabled) {
        autoScanTriggered = false;
        setTimeout(() => {
          initWidget();
          checkAutoScan();
        }, 1500);
      }
    }

    if (message.type === 'TRIGGER_ANALYSIS') {
      triggerAnalysis();
    }
  } catch (e) {
    removeWidget();
  }
});

function initWidget() {
  if (floatingWidget) return;

  floatingWidget = document.createElement('div');
  floatingWidget.id = 'jdmatch-widget';
  floatingWidget.innerHTML = `
    <div class="jdm-inner">
      <div class="jdm-header">
        <span class="jdm-logo">⚡</span>
        <span class="jdm-title">JD Match</span>
        <button class="jdm-close" title="Hide widget">×</button>
      </div>
      <div class="jdm-body">
        <p class="jdm-hint">Check if this job suits your profile?</p>
        <button class="jdm-analyze-btn" id="jdm-analyze">Analyze This Job</button>
      </div>
      <div class="jdm-result" style="display:none;"></div>
    </div>
  `;

  document.body.appendChild(floatingWidget);

  document.getElementById('jdm-analyze').addEventListener('click', () => triggerAnalysis());
  floatingWidget.querySelector('.jdm-close').addEventListener('click', () => {
    floatingWidget.style.display = 'none';
  });

  makeDraggable(floatingWidget);
}

function removeWidget() {
  if (floatingWidget) {
    floatingWidget.remove();
    floatingWidget = null;
  }
}

function checkAutoScan() {
  if (autoScanTriggered) return;
  safeStorageGet(['autoScan'], (result) => {
    if (result?.autoScan) {
      autoScanTriggered = true;
      setTimeout(() => triggerAnalysis(true), 2000);
    }
  });
}

async function triggerAnalysis(isAuto = false) {
  if (isAnalyzing) return;

  // Check context is still valid before doing anything
  if (!chrome.runtime?.id) {
    removeWidget();
    return;
  }

  isAnalyzing = true;

  const resultEl = floatingWidget?.querySelector('.jdm-result');
  const bodyEl = floatingWidget?.querySelector('.jdm-body');

  if (floatingWidget) {
    floatingWidget.style.display = 'block';
    if (resultEl) {
      resultEl.style.display = 'block';
      resultEl.innerHTML = `
        <div class="jdm-loading">
          <div class="jdm-spinner"></div>
          <span>Reading job description...</span>
        </div>
      `;
    }
    if (bodyEl) bodyEl.style.display = 'none';
  }

  const pageContent = extractJobContent();

  safeMessage(
    { type: 'ANALYZE_PAGE', content: pageContent },
    (response) => {
      isAnalyzing = false;

      if (!response) {
        showError('Extension was reloaded. Please refresh this page and try again.');
        return;
      }

      if (response.error) {
        handleError(response.error, response.message);
        return;
      }

      if (response.result) {
        showResult(response.result);
      }
    }
  );
}

function extractJobContent() {
  const selectors = [
    // LinkedIn
    '.job-view-layout', '.jobs-description', '.job-details-jobs-unified-top-card',
    '.jobs-search__job-details--wrapper', '.jobs-description-content',
    // Naukri
    '.job-desc', '.jd-desc', '.styles_job-desc-container__txpYf',
    // Indeed
    '.jobsearch-JobComponent', '#jobDescriptionText', '.jobsearch-jobDescriptionText',
    // Glassdoor
    '.JobDetails', '[data-test="jobDescriptionContent"]',
    // Generic
    'main', 'article', '[role="main"]', '.job-description', '#job-description'
  ];

  for (const sel of selectors) {
    try {
      const el = document.querySelector(sel);
      if (el && el.innerText.trim().length > 200) {
        return cleanText(el.innerText);
      }
    } catch {}
  }

  return cleanText(document.body.innerText);
}

function cleanText(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .substring(0, 6000)
    .trim();
}

function showResult(result) {
  if (!floatingWidget) return;

  const resultEl = floatingWidget.querySelector('.jdm-result');
  const score = result.score || 0;
  const verdict = result.verdict || 'UNKNOWN';
  const apply = result.apply;

  const scoreColor = score >= 80 ? '#22c55e' : score >= 60 ? '#f59e0b' : '#ef4444';
  const applyBadge = apply
    ? `<span class="jdm-badge jdm-badge-yes">✓ Apply</span>`
    : `<span class="jdm-badge jdm-badge-no">✗ Skip</span>`;

  const strengthsHtml = (result.strengths || [])
    .map(s => `<li class="jdm-strength">✓ ${s}</li>`).join('');
  const gapsHtml = (result.gaps || [])
    .map(g => `<li class="jdm-gap">✗ ${g}</li>`).join('');

  resultEl.innerHTML = `
    <div class="jdm-score-row">
      <div class="jdm-score-ring" style="--score-color: ${scoreColor}">
        <span class="jdm-score-num">${score}</span>
        <span class="jdm-score-label">/ 100</span>
      </div>
      <div class="jdm-verdict-col">
        <div class="jdm-verdict">${verdict}</div>
        ${applyBadge}
      </div>
    </div>
    ${result.highlights ? `<p class="jdm-highlights">${result.highlights}</p>` : ''}
    <div class="jdm-lists">
      ${strengthsHtml ? `<ul class="jdm-list">${strengthsHtml}</ul>` : ''}
      ${gapsHtml ? `<ul class="jdm-list">${gapsHtml}</ul>` : ''}
    </div>
    <button class="jdm-reanalyze" id="jdm-reanalyze">↺ Re-analyze</button>
  `;

  resultEl.style.display = 'block';

  document.getElementById('jdm-reanalyze')?.addEventListener('click', () => {
    const bodyEl = floatingWidget?.querySelector('.jdm-body');
    if (bodyEl) bodyEl.style.display = 'none';
    triggerAnalysis();
  });
}

function showError(msg) {
  const resultEl = floatingWidget?.querySelector('.jdm-result');
  if (resultEl) {
    resultEl.style.display = 'block';
    resultEl.innerHTML = `
      <p class="jdm-error">⚠ ${msg}</p>
      <button class="jdm-reanalyze" id="jdm-retry">↺ Try Again</button>
    `;
    document.getElementById('jdm-retry')?.addEventListener('click', () => {
      const bodyEl = floatingWidget?.querySelector('.jdm-body');
      if (bodyEl) bodyEl.style.display = 'none';
      triggerAnalysis();
    });
  }
}

function handleError(errorCode, message) {
  const msgs = {
    'NO_API_KEY': '⚙ Add your Gemini API key in Settings.',
    'NO_RESUME': '📄 Add your resume in the Resume tab.',
    'API_ERROR': `🔑 API error: ${message || 'Check your key in Settings.'}`,
    'NETWORK_ERROR': '🌐 Network error. Check connection.'
  };
  showError(msgs[errorCode] || 'Something went wrong. Try again.');
}

function makeDraggable(el) {
  let startX, startY, startLeft, startTop, dragging = false;

  const header = el.querySelector('.jdm-header');
  if (!header) return;

  header.style.cursor = 'grab';

  header.addEventListener('mousedown', (e) => {
    if (e.target.classList.contains('jdm-close')) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    const rect = el.getBoundingClientRect();
    startLeft = rect.left;
    startTop = rect.top;
    header.style.cursor = 'grabbing';
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    el.style.left = `${startLeft + dx}px`;
    el.style.top = `${startTop + dy}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
  });

  document.addEventListener('mouseup', () => {
    dragging = false;
    header.style.cursor = 'grab';
  });
}
