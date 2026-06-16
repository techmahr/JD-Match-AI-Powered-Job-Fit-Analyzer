# ⚡ JD Match — Career Fit Analyzer

A Chrome extension that reads job descriptions and tells you if a role suits your profile — powered by Gemini AI.

---

## Installation (One-time setup, ~2 minutes)

### Step 1 — Load the extension in Chrome

1. Open Chrome and go to: `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the `jd-matcher` folder (this folder)
5. The ⚡ JD Match icon will appear in your Chrome toolbar

---

### Step 2 — Get your Gemini API Key (free)

1. Go to [https://aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)
2. Sign in with your Google account
3. Click **Create API key**
4. Copy the key

---

### Step 3 — Configure the extension

1. Click the ⚡ icon in Chrome toolbar
2. Go to **Settings** tab
3. Paste your Gemini API key → **Save Key**
4. Go to **Resume** tab
5. Paste your full CV text → **Save Resume**
6. (Optional) Add custom instructions in Settings → Custom Analysis Instructions

---

## How to Use

### Manual Mode
1. Toggle the extension **ON** using the switch in the popup
2. Open any job listing (LinkedIn, Naukri, Indeed, etc.)
3. A small **JD Match widget** will appear at the bottom-right of the page
4. Click **"Analyze This Job"**
5. Get your match score, strengths, gaps, and apply/skip recommendation

### Auto-Scan Mode
1. Go to Settings tab → Enable **Auto-scan Job Pages**
2. Now whenever you open a job listing, it auto-analyzes in the background
3. The result appears in the widget and in the popup — no click needed

### From the Popup
- Click the ⚡ icon anytime while on a job page
- Dashboard tab shows your latest result for that tab
- Click **Analyze Current Page** or **Re-analyze** as needed

---

## Score Guide

| Score | Verdict | Recommendation |
|-------|---------|---------------|
| 80–100 | STRONG FIT | Definitely apply |
| 60–79 | GOOD FIT | Apply with confidence |
| 40–59 | PARTIAL FIT | Apply selectively |
| 0–39 | LOW FIT | Consider skipping |

---

## Supported Job Sites

- LinkedIn Jobs
- Naukri.com
- Indeed
- Glassdoor
- Instahyre
- Foundit (Monster)
- Shine.com
- Wellfound (AngelList)
- Lever, Greenhouse, Workday, Workable
- Google Careers, Amazon Jobs

---

## Privacy

- Your resume and API key are stored **locally in Chrome** only
- Nothing is sent to any server except the Gemini API (Google) for analysis
- No tracking, no accounts, no data collection

---

## Troubleshooting

**Widget not appearing?**
→ Make sure the extension toggle is ON in the popup

**"Add your Gemini key" error?**
→ Go to Settings tab and save your API key

**"Add your resume" error?**
→ Go to Resume tab and paste your CV text

**Analysis seems wrong?**
→ Add custom instructions in Settings to guide the AI (e.g. "Focus on Program Manager roles")

**Page not recognized as a job listing?**
→ Use the popup → Dashboard → "Analyze Current Page" button manually
