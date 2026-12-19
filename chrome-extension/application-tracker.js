// Shared data-model helpers for the Application Tracker feature. Loaded in
// three different JS contexts - content scripts (isolated world), the
// background service worker (via importScripts), and tracker.html (a plain
// extension page) - so it only does a self.X assignment (no ES modules) and
// avoids document/window-only APIs, matching the pattern already used by
// company-translations.js/autofill-rules.js for cross-context sharing.

// Ordered as a real pipeline (not alphabetically/arbitrarily) - this order
// drives the kanban board's column order: you save a posting, apply, wait to
// hear back, get to interview, then land an offer (or the application ends
// at rejected/withdrawn, parked at the end since they're terminal states).
const APPLICATION_STATUSES = ["saved", "applied", "waiting", "interviewing", "offer", "rejected", "withdrawn"];

const APPLICATION_STATUS_LABELS = {
  saved: "Saved",
  applied: "Applied",
  waiting: "Waiting",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn"
};

// One accent color per status, shared by the board's column headers/card
// borders and the stats strip - keeps the color coding consistent wherever
// a status is shown instead of redefining it per view.
const APPLICATION_STATUS_COLORS = {
  saved: "#64748b",
  applied: "#2563eb",
  waiting: "#d97706",
  interviewing: "#8b5cf6",
  offer: "#16a34a",
  rejected: "#dc2626",
  withdrawn: "#6b7280"
};

// Job descriptions are already capped at 12,000 chars by
// content-script.js's extractJobDescription() for the resume-tailoring flow.
// Tracker records use a smaller cap since this copy is just for human
// re-reading / AI-prep context, not tailoring fidelity - keeps
// chrome.storage.local usage far under its ~10MB quota even at hundreds of
// applications.
const JOB_DESCRIPTION_MAX_LEN = 4000;

// Same suffix-stripping approach content-script.js's referral matching uses
// for company names - duplicated here (not shared by reference) since this
// file, not content-script.js, is the one loaded in all three contexts that
// need it (content scripts, background.js, tracker.js).
function normalizeCompanyName(s) {
  return (s || "")
    .toLowerCase()
    .replace(/[.,]/g, "")
    .replace(/\b(inc|ltd|llc|corp|corporation|co|gmbh|plc|group|technologies|technology|software|systems)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Position titles come from different sources depending on where a record
// was created - scraped verbatim from a page's <title> for tracker records,
// vs. however the AI chose to format it when generating a resume - and those
// two routinely differ only in punctuation spacing (e.g. "Engineer- Program"
// scraped vs. "Engineer - Program" AI-written for the literal same job,
// confirmed against a real mismatched CV match). Normalizing dash/slash
// punctuation to plain spaces before comparing avoids that false mismatch
// without needing a fuzzy/substring match (which would risk conflating two
// actually-different roles).
function normalizePositionName(s) {
  return (s || "")
    .toLowerCase()
    .replace(/[-–—/|,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function generateApplicationId() {
  return `app_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
}

function truncateJobDescription(text) {
  const str = text || "";
  if (str.length <= JOB_DESCRIPTION_MAX_LEN) return { text: str, truncated: false };
  return { text: str.slice(0, JOB_DESCRIPTION_MAX_LEN) + "\n\n[...truncated...]", truncated: true };
}

// snapshot: { company, position, jobUrl, jobDescription, source, location }
function buildApplicationRecord(snapshot) {
  const now = new Date().toISOString();
  const id = generateApplicationId();
  const { text: jobDescription, truncated } = truncateJobDescription(snapshot.jobDescription);
  return {
    id,
    createdAt: now,
    updatedAt: now,
    company: (snapshot.company || "").trim(),
    companyNormalized: normalizeCompanyName(snapshot.company),
    position: (snapshot.position || "").trim(),
    location: (snapshot.location || "").trim(),
    jobUrl: (snapshot.jobUrl || "").trim(),
    jobCode: "",
    source: snapshot.source || "generic",
    jobDescription,
    jobDescriptionTruncated: truncated,
    salaryRange: "",
    referral: false,
    priority: "normal",
    status: "applied",
    stageHistory: [{ status: "applied", at: now, note: "" }],
    dates: { submitted: now.slice(0, 10), interview: null, followUp: null, responseDeadline: null },
    notes: "",
    cv: { applicationId: id, matchedFile: null, matchType: null, linkedManually: null },
    aiPrep: { companyResearch: null, interviewPrep: null, generatedAt: null }
  };
}

// Loose match used both for popup dedupe and CV fuzzy-matching: company
// comparison is strict (suffix-stripped), position comparison is
// deliberately loose (case/whitespace only) since job titles as scraped from
// a posting vary more between sources than company names do.
function applicationsMatch(a, b) {
  if (!a || !b) return false;
  const companyA = normalizeCompanyName(a.company);
  const companyB = normalizeCompanyName(b.company);
  if (!companyA || !companyB || companyA !== companyB) return false;
  return normalizePositionName(a.position) === normalizePositionName(b.position);
}

function findMatchingApplication(applications, snapshot) {
  const list = Array.isArray(applications) ? applications : [];
  return list.find((app) => applicationsMatch(app, snapshot)) || null;
}

// CV-linking match: looser than applicationsMatch on purpose. applicationsMatch
// (above) is used for dedupe, where a false merge of two different real
// applications would be a real problem - strict exact-string equality is
// correct there. Linking a saved CV to a tracker entry is lower-stakes (worst
// case the user re-links manually via the dropdown), and job titles scraped
// from a posting at two different visits routinely differ by a word or two
// (an added "(Contractor)", a trailing location, punctuation) even though
// it's clearly the same role - confirmed against a real case where a same-day
// Mobileye CV went completely unlinked because the position text didn't come
// back byte-identical. Scoring by word overlap instead of exact equality
// tolerates that while still requiring a real majority of the words to match,
// so two genuinely different roles at the same company don't get conflated.
function cvPositionTokens(s) {
  return new Set(normalizePositionName(s).split(" ").filter(Boolean));
}

function cvPositionOverlapScore(posA, posB) {
  const setA = cvPositionTokens(posA);
  const setB = cvPositionTokens(posB);
  if (!setA.size || !setB.size) return 0;
  let shared = 0;
  for (const token of setA) if (setB.has(token)) shared++;
  if (shared < 2) return 0;
  return shared / Math.min(setA.size, setB.size);
}

// entries: index.json rows ({ company, position, file, generatedAt, ... }).
// Returns the best entry plus whether it was an exact-position match, or null
// if nothing at this company clears the overlap threshold.
function findBestCvMatch(entries, app) {
  const companyNorm = normalizeCompanyName(app && app.company);
  if (!companyNorm) return null;
  let best = null;
  let bestScore = -1;
  let bestExact = false;
  for (const entry of entries) {
    if (normalizeCompanyName(entry.company) !== companyNorm) continue;
    const exact = normalizePositionName(entry.position) === normalizePositionName(app.position);
    const score = exact ? 1 : cvPositionOverlapScore(entry.position, app.position);
    if (score <= 0 && !exact) continue;
    const better =
      score > bestScore ||
      (score === bestScore && (entry.generatedAt || "").localeCompare(best ? best.generatedAt || "" : "") > 0);
    if (better) {
      best = entry;
      bestScore = score;
      bestExact = exact;
    }
  }
  if (!best || bestScore < 0.6) return null;
  return { entry: best, exact: bestExact };
}

if (typeof self !== "undefined") {
  self.ApplicationTracker = {
    STATUSES: APPLICATION_STATUSES,
    STATUS_LABELS: APPLICATION_STATUS_LABELS,
    STATUS_COLORS: APPLICATION_STATUS_COLORS,
    JOB_DESCRIPTION_MAX_LEN,
    normalizeCompanyName,
    normalizePositionName,
    generateApplicationId,
    truncateJobDescription,
    buildApplicationRecord,
    applicationsMatch,
    findMatchingApplication,
    findBestCvMatch
  };
}
