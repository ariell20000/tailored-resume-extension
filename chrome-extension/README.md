# Tailored Resume Builder

Chrome extension that builds a tailored-resume PDF from your master resume + the job description
on your current tab — using your existing Claude/ChatGPT/Gemini subscription (no API key, no API
billing).

How it works: the extension sends your master resume and the job description to your chosen AI
chat site in a tab and asks for only the tailored *content* (which bullets/skills/projects to
use, plus the company/position, JSON-formatted) — not a PDF. The extension then renders that
content into a PDF **itself**, using a fixed layout modeled on your actual resume (serif font,
teal section headers with rule lines, bold role/date lines, bullets, clickable contact links).
That keeps the output format consistent every time instead of the AI redesigning it from scratch
in each conversation. The finished PDF is handed to a small local Python script (registered as a
Chrome "native messaging host"), which saves it directly into your CVs directory and keeps an
index + git history of everything generated — Chrome's extension sandbox can't write to an
arbitrary folder on disk on its own, so this local helper is what makes that possible. See
[Master resume & CV history](#master-resume--cv-history) below.

## Install (unpacked)

For a beginner-friendly quick start (works on Windows, Mac, and Linux with no terminal or Python required) plus the 1-click Windows `install.bat` setup, see the [repo-root README](../README.md). Short developer summary once that's done:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this `chrome-extension` folder.
4. Click the extension icon, then **Settings**, and paste in the full text of your
   resume (or click **Load sample resume** to test with `sample-master-resume.txt`). Save.
5. Optional one-time native host setup on Windows (run `native-host/install.bat`, or configure `native-host/` manually — needed once per machine, and again if you move the extension folder or reinstall):
   - `native-host/native_host.py` — the script that writes the PDF to disk. Reads its
     personal settings (your CVs folder, git commit name/email, CV filename) from
     `native-host/config.json`, which you create yourself from `config.example.json` — this
     keeps personal info out of the code and out of git.
   - `native-host/native_host.bat` — Windows wrapper Chrome actually launches (finds `python` or
     `py` on your PATH).
   - Native messaging host manifest (copy `native-host/native-host-manifest.example.json` to a
     real `.json` file next to it): its `path` must point at the absolute path of
     `native_host.bat` on your machine, and `allowed_origins` must contain
     `chrome-extension://<this extension's ID>/` (find the ID on the `chrome://extensions` card
     after loading the extension).
   - Register it in the Windows registry — run this yourself in PowerShell, filling in the
     absolute path to your manifest file:
     ```powershell
     New-Item -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.arielresume.cvsaver" -Force
     Set-ItemProperty -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.arielresume.cvsaver" -Name "(Default)" -Value "C:\full\path\to\native-host-manifest.json"
     ```
   - If the extension's ID ever changes (e.g. reloaded from a different folder path), update
     `allowed_origins` in the manifest JSON to match.
   - If this step is skipped or misconfigured, resume generation still works — it just falls back
     to a normal Chrome download instead of the organized CVs folder + git history.

## Use it

1. Open a job posting (LinkedIn, Indeed, Glassdoor, Greenhouse, Lever, or any page with a
   job description).
2. Click the extension icon. It auto-extracts the job description from the page — edit it if
   needed, or click **Re-extract from page**.
3. Click **Generate tailored resume PDF**. A tab opens automatically to whichever AI site is
   selected in **Settings → AI Provider** (Claude, ChatGPT, or Gemini) — press
   **Ctrl+V** then **Enter** there to send the prompt (these sites block scripted input/send, so
   that one step stays manual). Everything after that is automatic:
   - Waits for the reply and extracts the structured content (no PDF-building on the AI's side).
   - Renders that content into a PDF locally, in your resume's format.
   - Hands the PDF to the local native host, which saves it to
     `...\cvs\Company_Position\Your Name - CV.pdf`, logs the generation in
     `...\cvs\index.json`, and commits both to a git repo covering the whole `cvs\` folder. See
     [Master resume & CV history](#master-resume--cv-history).
   - Closes the tab and shows a notification with the save path.
   - If the native host can't be reached (not registered, etc.), it falls back to a normal
     Chrome download instead, so the resume is never lost.

## Auto-fill an application form

On a job application page, click **Auto-fill this application**. This is entirely local and
instant — no AI call, no tab-switching, nothing leaves the page:
1. `content-script.js` parses your master resume with the same local heuristic parser used for
   the PDF-format preview (`resume-parser.js`, shared between `options.js` and the content
   script) into a flat profile: name/email/phone/links/current-address, an ordered list of
   education entries (school/degree/dates/GPA), an ordered list of work-experience entries
   (company/title/dates/location), and skills.

   Your current address comes from its own **Current address** field in the options page —
   separate from the master resume text and stored under its own `autofillAddress` key in
   `chrome.storage.local`, read directly by `content-script.js` — so it fills "current
   location"/"city"/"address"/"based in" fields on application forms but is never parsed into, or
   printed on, the generated resume PDF. This is deliberately a different field from a work
   entry's own `location` (e.g. "Location" inside a job's fieldset on the page still resolves to
   that job's city via `fieldSectionContext`, not to this one).
2. It scans the page for empty, fillable fields (text/email/tel/etc. inputs, textareas, selects,
   radio-button groups) — skipping already-filled fields, hidden/disabled fields, password/file
   inputs, and checkboxes (checkboxes are skipped deliberately, to never auto-check a
   consent/terms box).
3. Each field's label (from its `<label>`, aria attributes, placeholder, or name) is matched
   against a fixed set of keyword rules (`matchField` in `content-script.js`) — "first name",
   "school"/"university", "degree", "company"/"employer", "gpa", "linkedin", etc. Repeated fields
   (e.g. two "School" fields for two education entries) walk the resume's entries in order, one
   per occurrence. Ambiguous keywords like "start date"/"end date" only get filled when nearby
   heading/fieldset text makes it clear whether it's an education or experience field
   (`fieldSectionContext`) — otherwise they're left alone.
4. For `select`/radio fields, the matched value is only used if it lines up with one of that
   field's actual options (exact match, then substring, then degree-level equivalence e.g.
   "B.Sc." → an option literally titled "Bachelor's") — never freeform-typed in.
5. Values are written in with the native input-value setter plus `input`/`change` events, so
   React/Vue-controlled fields pick them up, and the popup reports how many fields got filled.

Nothing is ever guessed: a field is only filled when a keyword match points at resume data that
actually exists, so eligibility/visa/salary-type questions (which the resume can't answer) are
always left blank.

## Check relevance to my resume

Click **Check relevance to my resume** on a job listing page. Unlike auto-fill, judging whether a
role is actually worth applying to is a real semantic call, not a lookup — so this one does use
the AI, through the same paste-and-send bridge as resume generation:
1. `content-script.js`'s `extractPositions()` looks for a listing of multiple postings using
   known selectors for LinkedIn/Indeed/Greenhouse/Lever search-results pages. If it finds 2+, each
   gets tagged with a `data-arx-pos-id` and the page is treated as a list. Otherwise (a single job
   posting's own page, or an unrecognized site) it falls back to single-position mode, reusing
   `extractJobDescription()` to treat the whole page as one posting.
2. `popup.js` builds a prompt with your master resume + the position(s) (title/snippet) and an
   explicit instruction to be **optimistic** — default to "relevant" unless the mismatch is clear,
   since skipping a decent opportunity costs more than tailoring a resume for a mediocre one — then
   opens your AI provider tab (same manual Ctrl+V/Enter step as the other buttons).
3. Once the AI replies with a JSON array of `{id, relevant, reason}`, `background.js`'s
   `CHECK_RELEVANCE` handler (reusing the same reply-watching bridge as resume generation,
   distinguished by `extra.mode`) sends it back to the *original* job-page tab.
4. `markPositions()` paints a ✓/✗ badge (with the reason as a tooltip) next to each listing in list
   mode, or a small dismissible banner in the corner of the page in single-position mode.

A notification reports how many positions were marked and how many looked like a good fit.

## Answer open questions with AI

Click **Answer open questions with AI** on an application page. Auto-fill (above) only ever
writes in values it can confidently match against your resume — free-text prompts like "Why
should we hire you?" or "Message to the employer" are deliberately left blank. This button picks
those up and drafts answers for them:
1. `content-script.js`'s `extractOpenQuestions()` scans the same empty/visible fields auto-fill
   would, but keeps only the ones auto-fill's `matchField()` *couldn't* resolve, and that either
   are a `<textarea>` or whose label looks like a genuine question (`isQuestionLikeLabel` —
   contains a "?", starts with "why/what/how/describe/explain...", or matches phrases like "cover
   letter"/"message to the employer"/"why should we hire you").
2. `popup.js` builds a prompt from your master resume, skills, the job description already shown
   in the popup, and the list of questions, and opens your AI provider tab (same manual
   Ctrl+V/Enter step as the other buttons).
3. The AI replies with a JSON object mapping each question's id to an answer string;
   `background.js`'s `ANSWER_QUESTIONS` handler (same reply-watching bridge, `extra.mode:
   "questions"`) sends it back to the original application tab, and `fillOpenQuestions()` writes
   each answer into its field.

These are drafts grounded in your resume, not final copy — review them before submitting.

## Check for referral

Click **Check for referral** on a job posting page. This is entirely local and instant — no AI
call:
1. `content-script.js`'s `extractCompanyName()` guesses the hiring company's name from the page
   using site-specific selectors (LinkedIn/Indeed/Glassdoor/Greenhouse/Lever), falling back to the
   page's `og:site_name` meta tag.
2. `checkReferral()` compares that guess (case-insensitive, with common legal suffixes like "Inc"/
   "Ltd"/"LLC" stripped so "Acme Inc." matches "Acme") against your referral list from the options
   page — checking both a referral's `company` and, if set, its `companyEn` (see below). If
   nothing matches, it falls back to a plain case-insensitive substring search for each of those
   names across the page title and extracted job description text, in case the selector-based
   guess missed.
3. The popup reports whether a match was found and, if so, who your referral contact is there
   (and their phone number, if you saved one).

Manage your referral list from the options page (**Settings** → Referrals): add a
company name, the referrer's name, and optionally a phone number, saved to `chrome.storage.local`
under `referrals` — same add/remove list pattern as the PDF section-order editor.

**Hebrew company names:** since job postings are almost always in English, a referral saved under
a Hebrew company name (e.g. "מובילאיי") wouldn't otherwise match. When you add one, `options.js`
detects the Hebrew text (`containsHebrew` in `company-translations.js`) and looks it up in a
Hebrew → English dictionary — a useful built-in set (`DEFAULT_COMPANY_TRANSLATIONS`) plus whatever
you've added yourself in the **Company Name Translations** section below Referrals. If found, the
English form is stored alongside as `companyEn` and checked too (e.g. "מובילאיי" → "Mobileye").
Add any company not already covered from that same section — merged over the defaults and saved
under `chrome.storage.local`'s `companyTranslations` key, the same "defaults + your additions"
pattern the autofill field-matching rules use.

## Application Tracker

Click **Tracker** in the popup header to open the dashboard (`tracker.html`) in its own tab — a
kanban board of every application you're tracking, an upcoming-dates list, and a file-repository
view.

**Adding an application:** on any job posting page, click **Add to Tracker** in the popup. It
reuses the same page-extraction functions as the rest of the extension
(`extractJobDescription`/`extractCompanyName` in `content-script.js`) to capture company,
position, location, job URL, and description in one click. Clicking it again on the same
company+position (normalized the same way referral-matching does) never silently creates a
duplicate — it offers to update the existing record instead. You can also add or edit applications
directly from the dashboard's **New application** button or by clicking any card.

**Extraction reliability:** none of this depends on any one site's exact page structure. Company,
position, location, and description all prefer a page's embedded schema.org `JobPosting` JSON-LD
(the structured data most ATS platforms — Workday, Greenhouse, Lever, iCIMS, SmartRecruiters, and
most custom "apply on our own site" career pages — publish for Google for Jobs SEO, regardless of
domain) over scraping CSS selectors, since selectors are the first thing to break whenever a site
redeploys. LinkedIn is a deliberate exception: it doesn't publish that JSON-LD on its logged-in job
view, and its CSS classes are hashed/build-generated (meaningless, regenerated every deploy), so it
gets its own durable anchors instead — a stable `id="JobDetails_AboutTheJob_<jobId>"` prefix for
the description, the page's first `/company/`-profile link for company, and a
`"<location> · N days ago · N applicants"` text pattern for location — verified against a live
posting. One known LinkedIn-specific edge case: it lazy-renders the description section only once
a real (trusted, not script-dispatched) scroll event fires on the page, so extracting *immediately*
on a freshly-loaded, never-scrolled tab can come up empty — scrolling the posting at all (which
anyone actually reading it before applying does naturally) resolves it; the popup's existing
**Re-extract from page** button recovers it if not.

**Data model:** application records live in `chrome.storage.local` under the `applications` key
(schema in `application-tracker.js`, shared by content scripts, `background.js`, and `tracker.js`
so the same status enum/normalization logic is used everywhere). Job descriptions are truncated to
4,000 characters when saved into a tracker record (separate from the 12,000-character cap used for
actual resume tailoring, which doesn't persist the JD at all) to keep storage usage well under
`chrome.storage.local`'s ~10MB quota even with hundreds of applications tracked. The dashboard
shows a warning banner if usage gets close to that limit.

**CV linkage — requires the native host:** CVs themselves are never duplicated into extension
storage; they stay exactly where `native_host.py` already saves them. When you generate a resume,
its `applicationId` (if known) is written into `...\cvs\index.json` alongside the existing
company/position/file fields. From an application's detail panel, **Refresh** calls a new
`list_index` native-host action to read that file back and match it to the current application —
first by exact `applicationId`, falling back to the same normalized company+position match used
for popup dedupe if no exact id is found (picking the most recent match if there are several). When
the native host is installed and the automatic match is wrong, use **Link a different file** to
pick manually from everything `index.json` has recorded. Without the native host installed, CV
linking shows an informational notice rather than an error — resumes generated through the
`chrome.downloads` fallback path have no on-disk index to match against.

**AI company research & interview prep:** the two buttons in an application's detail panel reuse
the exact same manual paste-tab flow as resume generation — no API key, no direct API calls. Each
builds a prompt (`buildCompanyResearchPrompt`/`buildInterviewPrepPrompt` in `tracker.js`), copies
it to the clipboard, and opens your chosen AI provider's tab; paste and send it there as usual.
`background.js`'s `RESEARCH_COMPANY`/`PREP_INTERVIEW` handlers watch for the reply through the same
bridge resume generation uses, but write the parsed JSON straight into the application's `aiPrep`
field instead of relaying it back to a page — a notification tells you when it's ready to view in
the dashboard. The company-research prompt explicitly tells the AI it has no live browsing here and
should flag uncertainty rather than invent specifics.

**Upcoming view:** a plain sorted list (Today / This week / Later) derived from every
application's interview/follow-up/response-deadline dates — no calendar widget, no background
alarms or reminder notifications yet.

## Master resume & CV history

Two things are automatically git-tracked by the native host, no manual steps required:

- **Master resume** — every time you click **Save** in the options page's master-resume editor,
  the full text is also written to `...\master-resume\master-resume.txt` (a sibling folder of your
  CVs directory) and committed to a git repo there (`action_save_master_resume` in
  `native_host.py`). If the text hasn't changed since the last save, no empty commit is made. Use
  normal git tooling (`git log`, `git diff`, `git checkout <commit> -- master-resume.txt`) in that
  folder to see or roll back past versions of your resume as it evolves.
- **Generated CV PDFs** — each application gets its own subfolder in `...\cvs\` named
  `Company_Position`, containing a single file always named exactly **`Your Name - CV.pdf`**
  (`CV_FILENAME` in `native_host.py`). Regenerating for the same company/position overwrites that
  same file rather than creating a new one — the whole `cvs\` folder is one git repo, committed on
  every save (`action_save_pdf`), so past versions of that specific resume are recovered from git
  history (`git log -- "Company_Position/Your Name - CV.pdf"`), not from extra files piling
  up on disk. `...\cvs\index.json` still gets one entry per generation (date, company, position,
  relative file path), so it doubles as a simple application log/tracker you can open directly or
  script against.

Both repos are initialized lazily on first use (`ensure_git_repo`) — nothing to set up by hand.

## AI Provider

Pick Claude, ChatGPT, Gemini, or a **local model (Ollama)** in the options page. Claude is the
default — most tested, and reliable regardless of local hardware. ChatGPT is verified end-to-end;
Gemini's selectors are best-effort (couldn't be tested live) — if generation silently fails when
using Gemini, that's the likely reason; the fix is updating the selectors in `PROVIDER_CONFIGS`
(`background.js`) after inspecting Gemini's current DOM. The local-model option is available for
anyone who wants it, just not the default — see below for why.

Provider behavior for the chat-site options — completion detection and code-block extraction — is
defined in `PROVIDER_CONFIGS` in `background.js`:
- `responseContainerSelectors` — where replies show up (`[data-testid="assistant-message"]` for
  Claude — a stable test-id attribute, chosen over a CSS class after claude.ai's actual class
  names turned out to be hashed/build-generated and churn on every deploy).
- `extractMode` — `"innerText"` (Claude) vs `"textContent"` (ChatGPT/Gemini — ChatGPT's code
  blocks are token-span-based and `innerText` mangles them; `textContent` doesn't).
- `completionMode` — `"stabilize"` for all three: waits for a new reply to appear, then for its
  text to stop changing across ~3s of polling, rather than depending on a "Stop generating"
  button's selector (confirmed unreliable — it's exactly the kind of thing that breaks silently
  whenever a chat site redeploys its UI).

### Local model (Ollama)

Runs entirely on your own computer — no browser tab, no copy/paste, no account. **Not the
default** — tested end-to-end with `llama3.2:1b` (chosen specifically because it's small enough
to download/run on modest hardware) and it reliably fails the resume-generation prompt
specifically: given the *actual* prompt length (full master resume + skills + job description),
it ignores the "reply with ONLY JSON" instruction entirely and just chats instead, with no JSON
anywhere in the reply, every time. A bigger model (7B+) would likely do much better, but at that
point the download/hardware requirement stops being the convenience this option is meant to be —
hence Claude staying the default. Still available for anyone with the hardware for a larger model,
or who's fine with the smaller one for lighter features (e.g. relevance checks, which worked fine
in testing) even if not resume generation. Three one-time setup steps:

1. Install [Ollama](https://ollama.com).
2. Pull a model: `ollama pull llama3.2:1b` (small, ~1.3GB, a safe first download — or any other
   instruction-tuned model you prefer; bigger models give better results but need more RAM/VRAM
   and are slower, and a model under ~1B parameters can struggle to reliably produce valid JSON
   for the resume-generation prompt specifically).
3. **Allow the extension to reach Ollama.** Ollama rejects requests from origins it doesn't
   recognize (confirmed live: it 403s a request with a `chrome-extension://...` Origin header,
   and accepts the identical request with no Origin header) — a browser extension isn't on its
   default allowlist. Fix it once, in PowerShell:
   ```powershell
   [Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*", "User")
   ```
   then restart Ollama (quit it from the system tray and reopen, or sign out/in) so it picks up
   the new environment variable. Skipping this step is the #1 way local-model requests fail with
   a 403 — the extension's own error message for a 403 repeats these exact instructions.

After that, Ollama runs as a background service and just works. Every AI-backed feature (resume
generation, relevance check, answering open questions, "list my skills," company research,
interview prep) calls `http://localhost:11434` directly instead of opening a tab — same prompts,
same expected JSON-reply shape, just no manual send step.

Configure the server URL and model name in the options page's AI Provider section if you're not
using the defaults (`http://localhost:11434`, `llama3.2:1b`). If Ollama isn't reachable when a
local-model request is made, you get a clear failure notification explaining that, rather than a
silent hang — switching the provider back to Claude/ChatGPT/Gemini always keeps working
regardless of whether Ollama is installed.

Implementation-wise, `callLocalModel`/`runLocalAi` in `background.js` POST to Ollama's
`/api/chat` endpoint and feed the reply through the exact same `finishGeneration`/
`finishRelevance`/etc. functions the tab-based flow uses — the only thing that differs is how the
reply arrives, not what happens with it afterward.

## Keyboard Shortcuts

The four most-used actions work straight from a job page without opening the popup first, via
Chrome's native commands API:

| Shortcut (default) | Action |
| --- | --- |
| `Ctrl+Shift+1` | Generate tailored resume PDF |
| `Ctrl+Shift+2` | Add this page to the Application Tracker |
| `Ctrl+Shift+3` | Auto-fill this application form |
| `Ctrl+Shift+4` | Check relevance to my resume |

Reassign them at `chrome://extensions/shortcuts`. Each one runs via a
`chrome.commands.onCommand` listener in `background.js` that gathers what it needs from the active
tab's content script and storage, then dispatches through the exact same message types
(`GENERATE_RESUME`, `ADD_APPLICATION`, `AUTOFILL_NOW`, `CHECK_RELEVANCE`) the popup's buttons use
— including the local-model path above — so there's no separate logic to keep in sync. Results
and failures are reported via `chrome.notifications` rather than popup status text, since the
popup isn't necessarily open. The prompt-building functions themselves (`buildPrompt`,
`buildRelevancePrompt`) live in `prompt-builders.js`, shared between `popup.js` and
`background.js`, specifically so a keyboard shortcut builds byte-identical prompts to clicking
the matching popup button.

## Customizing the PDF template

The layout lives in `render-resume.js` (spacing, section order, colors) and `pdf.js` (the
low-level PDF writer — fonts, text wrapping, page size). Colors, font sizes, margins, and
section order are all editable from the options page's **PDF Format** section (with a live
preview) — no code changes needed for those. `DEFAULT_FORMAT` at the top of `render-resume.js`
holds the underlying defaults if you want to change them directly.

One built-in content rule: for PM/managerial positions (title matches "product manager,"
"product owner," "manager," "managing," or "management"), WORK EXPERIENCE is automatically moved
to right after PROJECTS (before TRAITS) regardless of the configured section order — see
`isManagementPosition`/`reorderForManagement` in `render-resume.js`.

## Notes

- An AI chat tab is required — using your subscription instead of the paid API is the whole
  point, and that only works through the chat UI.
- The content script can't read job descriptions from `chrome://` pages or other
  extension-protected pages — paste manually in that case.
- Your master resume is stored locally via `chrome.storage.local` and never leaves your machine
  except as part of the prompt sent to whichever AI site you're using.
- If the AI site's page structure changes and the automation breaks (e.g. the reply never
  finishes or no JSON code block is found), you'll get a "Resume generation failed" notification
  with the error instead of a silent hang.
- The save location (`BASE_DIR`/`MASTER_DIR` in `native_host.py`, derived from `cvsDir` in
  `native-host/config.json`) is fixed per-machine, set once during setup; the subfolder name is
  derived from the `company`/`position` fields in the JSON the AI returns (see the prompt in
  `prompt-builders.js` and `prompt-rules.js`), while the PDF itself is always saved under the filename you set as `cvFilename` in
  `config.json`.
