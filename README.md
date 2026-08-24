# Tailored Resume Chrome Extension

A Chrome extension that tailors your resume to a specific job posting and turns it into a
polished PDF — using your existing Claude, ChatGPT, or Gemini account (a paid subscription is
**not** required; the free tier of any of these works). No API key, no per-use billing, nothing
sent anywhere except the AI chat site you already use.

It also includes a few extra tools for the job-hunt grind: instant local auto-fill for
application forms, an AI relevance check for job listings, AI-drafted answers for open-ended
application questions, and a referral tracker.

This guide assumes **zero prior experience** with Chrome extensions, Python, or Git. Follow it
top to bottom and you'll have it running.

> **Platform note:** this currently only works on **Windows**. The "save PDF straight to a
> folder with version history" feature relies on a small Windows-specific helper script; without
> it, PDF generation still works, it just falls back to a normal browser download instead.

---

## What it actually does (in plain terms)

1. You open a job posting in Chrome and click the extension's icon.
2. It grabs your resume (which you'll paste in once, up front) and the job description from the
   page, and builds a prompt asking an AI to pick the most relevant bullets/skills/projects for
   *this specific job* — not to invent anything new.
3. It opens a tab to Claude/ChatGPT/Gemini (whichever you choose) with that prompt copied to your
   clipboard. You paste it in and hit Enter — this one step is manual because these sites
   deliberately block scripts from typing into their chat box for you.
4. Once the AI replies, the extension reads the reply and builds the actual PDF **itself**, using
   a consistent layout it controls (so it doesn't come out looking different every time). No
   PDF-building happens on the AI's side.
5. The finished PDF is saved to a folder on your computer, organized by company and job title,
   with automatic version history (via git) so nothing is ever overwritten and lost.

Everything about your resume content stays local, except for the one prompt you choose to send
to the AI chat site — same as if you'd typed/pasted it there yourself.

---

## What you'll need

- **Windows 10 or 11**
- **Google Chrome**
- **Python** (3.10 or newer) — only used to run the small local helper script that saves your
  PDFs to disk. If you don't already have it, see step 2 below.
- **Git** — used both to download this project and (automatically, by the tool itself) to keep
  version history of your resume and generated PDFs. See step 1 below if you don't have it.
- A free account on **[claude.ai](https://claude.ai)**, **[chatgpt.com](https://chatgpt.com)**,
  or **[gemini.google.com](https://gemini.google.com)** — whichever you already use is fine.

---

## Setup

### 1. Get the code onto your computer

If you already have Git installed, open a terminal (PowerShell) anywhere and run:

```powershell
git clone https://github.com/ariell20000/tailored-resume-extension.git
cd tailored-resume-extension
```

If you don't have Git, download it from [git-scm.com](https://git-scm.com/download/win),
install it with the default options, then run the commands above (open a new PowerShell window
after installing so it picks up the change).

Alternatively, you can skip Git entirely: click the green **Code** button on the GitHub repo
page → **Download ZIP** → extract it somewhere. You'll just lose the ability to easily pull
future updates with `git pull`.

### 2. Install Python (skip if you already have it)

Check first — open PowerShell and run:

```powershell
python --version
```

If that prints a version number (3.10+), skip to step 3. If it errors or says "not recognized":

1. Go to [python.org/downloads](https://www.python.org/downloads/) and download the latest
   Python for Windows.
2. Run the installer. **Important:** check the box at the bottom that says **"Add python.exe to
   PATH"** before clicking Install.
3. Open a **new** PowerShell window and re-run `python --version` to confirm it worked.

### 3. Load the extension into Chrome

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** — it's a toggle in the top-right corner.
3. Click **Load unpacked**, and select the `chrome-extension` folder inside wherever you put this
   project.
4. You'll see it appear as "Tailored Resume via Claude" with an ID like
   `ihfphemnoblolinhnjggcdfjkfchpcnl` underneath its name — **copy that ID**, you'll need it in
   step 5.
5. Pin it for easy access: click the puzzle-piece icon in Chrome's toolbar, then the pin icon
   next to this extension.

At this point the extension works for generating resumes, but PDFs will just download normally
through Chrome instead of being organized into folders with version history. Continue to step 4
if you want that.

### 4. Set up the local save helper (optional but recommended)

This step lets the extension save PDFs directly into an organized folder structure with full
version history, instead of using Chrome's normal Downloads folder.

**4a. Create your personal config file**

Inside `chrome-extension/native-host/`, copy `config.example.json` to a new file named
`config.json` in the same folder, then edit it:

```json
{
  "cvsDir": "C:\\Users\\YOUR_USERNAME\\Documents\\cvs",
  "gitUserName": "Your Full Name",
  "gitUserEmail": "you@example.com",
  "cvFilename": "Your Name - CV.pdf"
}
```

- `cvsDir` — where you want your generated resume PDFs to live. The folder doesn't need to exist
  yet; it'll be created automatically. Use double backslashes (`\\`) as shown.
- `gitUserName` / `gitUserEmail` — used only for the automatic local git commits this tool makes;
  doesn't need to match your real GitHub account.
- `cvFilename` — the filename every generated resume PDF will be saved as (e.g.
  `"Jane Smith - CV.pdf"`).

**4b. Create your native messaging manifest**

Copy `chrome-extension/native-host/native-host-manifest.example.json` to a new file (also inside
`native-host/`) — name doesn't matter, e.g. `native-host-manifest.json` — then edit it:

- `path` — the full absolute path to `native_host.bat` on your machine, e.g.
  `C:\\Users\\you\\tailored-resume-extension\\chrome-extension\\native-host\\native_host.bat`
- `allowed_origins` — replace `YOUR_EXTENSION_ID_HERE` with the extension ID you copied in step
  3, keeping the `chrome-extension://` prefix and trailing `/`.

**4c. Register it with Chrome**

Chrome finds native helper scripts through a registry entry. Open PowerShell and run (replacing
the path with the full path to the manifest file you just made):

```powershell
New-Item -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.arielresume.cvsaver" -Force
Set-ItemProperty -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.arielresume.cvsaver" -Name "(Default)" -Value "C:\full\path\to\native-host-manifest.json"
```

That's it — no restart needed. If you ever move this project folder, redo steps 4b (the `path`
field) and 4c.

### 5. Add your resume

1. Click the extension icon in Chrome's toolbar, then **Edit master resume**.
2. Paste in your **entire** resume as plain text — every role, bullet, project, and skill you
   have, even ones you don't use every time. The AI only ever *selects and reorders* from what
   you give it here; it never invents content, so give it everything to choose from.
3. Click **Save**.
4. Optionally, fill in the **Skills**, **Current address**, and **Referrals** sections further
   down the same page — see [chrome-extension/README.md](chrome-extension/README.md) for what
   each does.

You're set up. Open any job posting and click the extension icon to try it.

---

## Using it

Click the extension icon on any job posting page. You'll see:

- **Generate tailored resume PDF** — the main feature described above.
- **List my skills by relevance** — asks the AI to rank your skills by relevance to this job.
- **Auto-fill this application** — instantly fills in application form fields (name, email,
  school, work history, etc.) from your resume. Entirely local, no AI involved, and never
  guesses at fields it can't confidently match.
- **Check relevance to my resume** — asks the AI whether this job (or, on a search-results page,
  each listing) is worth applying to, and marks each one with a ✓/✗ and a reason.
- **Answer open questions with AI** — drafts answers for free-text prompts like "Why should we
  hire you?" that auto-fill correctly leaves blank. Review before submitting — these are drafts.
- **Check for referral** — instantly (no AI) checks the current page's company against a
  referral list you maintain in the options page, and tells you who your contact is there if you
  have one.

For the full technical breakdown of exactly how each feature works internally, see
[chrome-extension/README.md](chrome-extension/README.md).

---

## Troubleshooting

- **"Failed to open Claude/ChatGPT/Gemini"** — make sure you're logged into that site in Chrome.
- **PDF downloads normally instead of saving to your CVs folder** — the native host isn't set up
  or isn't registered correctly. Re-check step 4 above, especially that the extension ID in the
  manifest's `allowed_origins` matches the ID shown on `chrome://extensions` (it changes if you
  reload the extension from a different folder location).
- **"Resume generation failed" notification** — usually means the AI site's page layout changed
  and the extension couldn't detect the reply finishing. See the "AI Provider" section in
  [chrome-extension/README.md](chrome-extension/README.md).
- **Auto-fill doesn't fill a field you expected** — it only fills fields it can confidently match
  by label keywords, on purpose (never guesses). You can add more keywords for a field from the
  options page's autofill matching section.

---

## Customizing

Everything is meant to be tweaked without touching code, from the options page:

- **PDF Format** — fonts, colors, spacing, section order, with a live preview.
- **Tailoring Rules** — the plain-English instructions the AI follows when selecting content.
- **Autofill Field Matching** — which label keywords map to which resume field.

See [chrome-extension/README.md](chrome-extension/README.md) for details on each, plus how the
code is organized if you want to go deeper.

## License

MIT — see [LICENSE](LICENSE).
