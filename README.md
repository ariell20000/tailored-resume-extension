# Tailored Resume Builder

A free Chrome extension that tailors your resume to any job posting and builds a clean, consistent **1-page PDF** — using your existing **Claude, ChatGPT, or Gemini** account (no paid subscription or API key needed), or a **local Ollama model**.

> **Works on Windows, Mac, and Linux!**
> The extension works on any computer with Google Chrome — tailored PDFs download straight to your Downloads folder automatically. *(Windows users also have an optional 1-click helper to auto-sort PDFs into company folders with version history.)*

![Tailored Resume Builder demo](docs/demo.gif)

---

## Why people use it

- **No API keys or subscriptions:** Uses the free Claude, ChatGPT, or Gemini account you already have (or runs 100% offline with Ollama).
- **Consistent layout, zero hallucinations:** The AI only picks and reorders *your real bullets and skills* — the extension builds the PDF itself locally so the formatting stays crisp every time.
- **Built-in job-hunt toolkit:** Includes a full **Application Tracker** kanban board, instant **local form Auto-Fill**, **✓ / ✗ job relevance badges**, AI-drafted answers for open questions, a **referral checker**, and keyboard shortcuts.

---

## How it works

```mermaid
flowchart LR
    A["1. Job Posting<br/>(LinkedIn, Indeed, etc.)"] --> B["2. Extension Popup<br/>Extracts job description"]
    B --> C["3. Your AI<br/>Claude / ChatGPT / Gemini<br/>or Local Ollama"]
    C -->|"Selects & reorders<br/>your real bullets"| D["4. Local PDF Builder<br/>Consistent 1-page layout"]
    D --> E["5a. Downloads Folder<br/>(Windows, Mac & Linux)"]
    D -.->|"Optional Windows<br/>1-click helper"| F["5b. Organized Folder<br/>+ Git Version History"]
```

1. **Open any job posting** in Chrome and click the extension icon.
2. It grabs your **Master Resume** (saved once in Settings) and the **job description** on the page.
3. It asks your chosen AI to pick and reorder the most relevant bullets and skills for *that specific role* — never inventing fake experience.
4. *(For Claude / ChatGPT / Gemini)* A tab opens with the prompt ready on your clipboard — you press **Ctrl+V** (**Cmd+V** on Mac) and **Enter** once. *(AI sites block scripts from typing into their chat box automatically.)*
5. The extension reads the reply, **builds the 1-page PDF locally**, and saves it cleanly.

---

## Screenshots

| Extension Popup on a Job Posting | Tailored 1-Page PDF Output |
| :---: | :---: |
| ![Extension popup on a job posting](docs/popup-preview.png) | ![Sample generated 1-page resume PDF](docs/sample-pdf-preview.png) |

| Job Search Relevance Badges (`Ctrl+Shift+4`) | Application Tracker Kanban Board |
| :---: | :---: |
| ![Job search relevance check badges](docs/relevance-badges.png) | ![Application Tracker kanban board](docs/tracker-board.png) |

---

## Quick Start (2–3 minutes — Windows, Mac & Linux)

**No terminal, no Python, no Git, and no coding knowledge required.**
Make sure you're logged into a free **[claude.ai](https://claude.ai)** account in Chrome *(or switch to ChatGPT / Gemini / local Ollama anytime in Settings)*.

### 1. Download the extension
- [**Click here to download the extension (ZIP)**](https://github.com/ariell20000/tailored-resume-extension/releases/latest/download/tailored-resume-builder.zip) *(from [Releases](https://github.com/ariell20000/tailored-resume-extension/releases) — or click the green **Code** button → **Download ZIP**)*.
- **Unzip** the downloaded file into a folder you won't delete (for example, `Documents\tailored-resume-builder`) — Chrome reads the extension from this folder, so keep it there.

### 2. Add it to Google Chrome
1. Open Chrome, type `chrome://extensions` in the address bar, and press **Enter**.
2. Turn on **Developer mode** (the toggle in the **top-right** corner).
3. Click **Load unpacked** (top-left) and select the **`chrome-extension`** folder inside the folder you just unzipped.
4. You'll see **Tailored Resume Builder** appear.
5. Click the **puzzle-piece icon** in Chrome's toolbar (top-right) and click the **Pin** icon next to **Tailored Resume Builder** so it stays visible.

### 3. Try it immediately with the sample resume (or paste your own)
1. Click the pinned extension icon → **Settings**.
2. **Want to test it in 30 seconds?** Click **Load sample resume**, then click **Save** (you can also scroll down to **PDF Format** and click **Preview sample PDF** to see the layout immediately, or view [sample-master-resume.txt](chrome-extension/sample-master-resume.txt)).
3. **Ready to use your own resume?** Paste your full resume as plain text — include *every* role, project, and skill you have so the AI has everything to choose from — and click **Save**.
   > **Tip for best PDF results:** Use ALL-CAPS section headings (like `EDUCATION`, `SKILLS`, `WORK EXPERIENCE`, `PROJECTS`), `•` for bullets, and `Title • 2023 - Present` for role dates (see [sample-master-resume.txt](chrome-extension/sample-master-resume.txt)).

### 4. Generate your first tailored resume
1. Open any job posting (LinkedIn, Indeed, Greenhouse, Lever, or any company career page) and click the extension icon.
2. Click **Generate tailored resume PDF**.
3. Your AI tab opens with the prompt copied to your clipboard — press **Ctrl+V** (**Cmd+V** on Mac) and **Enter**.
4. Wait a few seconds: the extension generates your tailored PDF and saves it to your Downloads folder!

---

## All Features Included

Click the extension icon on any job page to access:

- **Generate tailored resume PDF** — Tailors your content and builds a consistent 1-page PDF locally.
- **List my skills by relevance** — Ranks your skills for the current job.
- **Auto-fill this application** — Instantly fills form fields (name, email, phone, school, degree, work history, address) locally with zero AI. Never guesses eligibility, visa, or salary questions.
- **Check relevance to my resume** — Marks search-result listings (or a single posting) with **✓ Good fit** / **✗ Less relevant** badges and a one-line reason.
- **Answer open questions with AI** — Drafts answers for free-text prompts like *"Why should we hire you?"* (always review drafts before submitting).
- **Check for referral** — Checks the hiring company against your personal referral list in Settings (with built-in Hebrew → English company-name matching).
- **Add to Tracker** — Saves the posting into the **Application Tracker** dashboard (drag-and-drop kanban board, company research, interview prep, upcoming dates, and linked CVs). Open it via **Tracker** in the popup.
- **Dark mode & custom PDF styling** — Toggle dark mode anytime; customize PDF colors, fonts, margins, and section order in **Settings → PDF Format**.

### Keyboard Shortcuts

Run the top 4 actions straight from any job page without opening the popup:

| Shortcut (Windows / Linux) | Shortcut (Mac) | Action |
| --- | --- | --- |
| `Ctrl+Shift+1` | `Cmd+Shift+1` | Generate tailored resume PDF |
| `Ctrl+Shift+2` | `Cmd+Shift+2` | Add posting to Application Tracker |
| `Ctrl+Shift+3` | `Cmd+Shift+3` | Auto-fill application form |
| `Ctrl+Shift+4` | `Cmd+Shift+4` | Check relevance to my resume |

Customize shortcuts anytime at `chrome://extensions/shortcuts`.

---

## Optional Upgrade (Windows): Auto-Organize Folders & Version History

> **Skip this unless you want it!** The extension already downloads PDFs normally through Chrome without this step.

If you're on Windows and want every tailored PDF saved straight into `Documents\cvs\Company_Position\Your Name - CV.pdf` with automatic local version history (and automatic CV linking inside the Application Tracker):

1. Install **[Python 3.10+](https://www.python.org/downloads/)** *(on the first installer screen, check **"Add python.exe to PATH"**)* and **[Git for Windows](https://git-scm.com/download/win)** *(default options)*.
2. Open the `chrome-extension\native-host\` folder inside your unzipped project and **double-click `install.bat`**.
3. Follow the 3 quick prompts (paste your Extension ID from `chrome://extensions`, pick your save folder, enter your name). No JSON editing or terminal commands needed!

<details>
<summary>Prefer to configure the Windows helper manually? (Advanced)</summary>

1. Inside `chrome-extension/native-host/`, copy `config.example.json` to `config.json` and fill in `cvsDir` (use `\\` in Windows paths), `gitUserName`, `gitUserEmail`, and `cvFilename`.
2. Copy `native-host-manifest.example.json` to `native-host-manifest.json` in the same folder, setting `path` to your full path to `native_host.bat` and `allowed_origins` to `["chrome-extension://YOUR_EXTENSION_ID/"]`.
3. Register the manifest in PowerShell:
   ```powershell
   New-Item -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.arielresume.cvsaver" -Force
   Set-ItemProperty -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.arielresume.cvsaver" -Name "(Default)" -Value "C:\full\path\to\native-host-manifest.json"
   ```

</details>

---

## Choosing an AI Provider (or Local Ollama)

Open **Settings → AI Provider** to switch anytime:
- **Claude (`claude.ai`)** — Default and most thoroughly tested. Free account works.
- **ChatGPT (`chatgpt.com`)** — Verified working. Free account works.
- **Gemini (`gemini.google.com`)** — Supported (best-effort DOM selectors).
- **Local model (Ollama)** — Runs 100% locally in the background with no browser tab or copy-paste, though small models (<7B) can struggle with long JSON tailoring prompts. See [chrome-extension/README.md](chrome-extension/README.md#local-model-ollama) for setup details.

---

## FAQ & Troubleshooting

- **Do I need to pay for Claude, ChatGPT, or Gemini?**
  No — the free tier of any of them works. No API key or billing setup is needed.
- **Does this work on Mac or Linux?**
  Yes! Everything in the extension (resume tailoring, PDF download, auto-fill, relevance badges, and tracker) works on Windows, Mac, and Linux. Only the optional `install.bat` folder-organizer helper is Windows-only.
- **Why do I have to press Ctrl+V and Enter once?**
  Claude, ChatGPT, and Gemini intentionally block browser extensions from typing and submitting prompts automatically. Copying to your clipboard and letting you press Paste + Enter once keeps your account safe and avoids breaking site rules.
- **PDF downloads normally instead of saving to my CVs folder (Windows)**
  Re-run `chrome-extension\native-host\install.bat` and double-check that the Extension ID matches `chrome://extensions` (Chrome changes the ID if you move the folder and reload unpacked).
- **LinkedIn job description shows up empty**
  Scroll down slightly on the LinkedIn job posting so LinkedIn renders the description, then click **Re-extract from page** in the popup.

---

## Technical Documentation

For developers or anyone curious about how parsing, extraction, PDF byte generation, native messaging, and prompt rules work internally, see [chrome-extension/README.md](chrome-extension/README.md).

## License

MIT — see [LICENSE](LICENSE).
