// Shared, local (no AI call) heuristic parser: turns the plain-text master
// resume into structured JSON. Used by options.js (PDF format preview) and
// content-script.js (form auto-fill matching). It expects roughly the same
// shape as the source resume: an ALL-CAPS line per section, blank-line-
// separated entries, "•"-prefixed bullets, and "Label: text" lines under
// SKILLS. Exposed as `self.ResumeParser` so it works both as a background/
// options page script (importScripts/`<script>`) and as a content script.

const RESUME_PARSER_DEFAULT_HEADINGS = [
  "EDUCATION",
  "SKILLS",
  "PROJECTS",
  "TRAITS",
  "WORK EXPERIENCE",
  "VOLUNTEERING & LEADERSHIP"
];

function isSectionHeading(line) {
  const t = line.trim();
  if (t.length < 3 || t.length > 45) return false;
  if (/^languages\s*:/i.test(t)) return false;
  if (!/^[A-Z0-9][A-Z0-9 &\/,\-]*$/.test(t)) return false;
  return /[A-Z]{2,}/.test(t); // needs at least one real word, not just symbols/numbers
}

function isBulletLine(line) {
  return /^[•\-*]\s+/.test(line.trim());
}

function parseHeaderBlock(lines) {
  const text = lines.join(" ");
  const name = (lines.find((l) => l.trim()) || "").trim();
  const phoneMatch = text.match(/(\+?\d[\d\-\s]{7,}\d)/);
  const emailMatch = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  const linkedinMatch = text.match(/(https?:\/\/)?(www\.)?linkedin\.com\/\S*/i);
  const githubMatch = text.match(/(https?:\/\/)?(www\.)?github\.com\/\S*/i);
  return {
    name,
    phone: phoneMatch ? phoneMatch[1].trim() : undefined,
    email: emailMatch ? emailMatch[0] : undefined,
    linkedinUrl: linkedinMatch ? linkedinMatch[0].replace(/[.,;]+$/, "") : undefined,
    githubUrl: githubMatch ? githubMatch[0].replace(/[.,;]+$/, "") : undefined
  };
}

const RESUME_PARSER_DATE_RANGE_RE = /\b((19|20)\d{2}\s*-\s*((19|20)\d{2}|present))\b/i;

function parseEntryBlock(blockLines) {
  const bullets = blockLines.filter(isBulletLine).map((l) => l.trim().replace(/^[•\-*]\s+/, ""));
  const nonBullets = blockLines.filter((l) => !isBulletLine(l) && l.trim());
  if (!nonBullets.length) return null;

  const [titleLine, ...rest] = nonBullets;
  let title = titleLine;
  let meta = "";
  const parts = titleLine.split(" • ");
  if (parts.length > 1) {
    title = parts[0].trim();
    meta = parts.slice(1).join(" • ").trim();
  }

  // If a subtitle/description got glued onto the same line as the date range
  // (e.g. "2025 - 2026 Vice President of Development" with no line break),
  // split it off the tail of `meta` instead of leaving it stuck there unwrapped.
  let gluedTail = "";
  const dateMatch = meta.match(RESUME_PARSER_DATE_RANGE_RE);
  if (dateMatch) {
    const cut = dateMatch.index + dateMatch[0].length;
    gluedTail = meta.slice(cut).trim();
    meta = meta.slice(0, cut).trim();
  }

  const entry = { title, meta, bullets };
  const restLines = gluedTail ? [gluedTail, ...rest] : rest;
  if (restLines.length) {
    if (restLines[0].length < 60 && !/[.!?]$/.test(restLines[0].trim())) {
      entry.subtitle = restLines[0].trim();
      if (restLines.length > 1) entry.description = restLines.slice(1).join(" ").trim();
    } else {
      entry.description = restLines.join(" ").trim();
    }
  }
  return entry;
}

function parseSkillsLines(blockLines) {
  const lines = [];
  for (const raw of blockLines) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([^:]{2,40}:)\s*(.+)$/);
    if (m) lines.push({ label: m[1].trim(), text: m[2].trim() });
    else lines.push({ text: line });
  }
  return lines;
}

// A line like "Company - Team • 2022 - 2024" or "Role • 2020 - Present" almost
// always starts a new entry — treat it as a split point even without a blank
// line before it, so entries that run together don't get merged into one block.
function looksLikeEntryTitle(line) {
  return !isBulletLine(line) && /\b(19|20)\d{2}\s*-\s*((19|20)\d{2}|present)\b/i.test(line);
}

function splitIntoBlocks(lines) {
  const blocks = [];
  let current = [];
  for (const line of lines) {
    if (!line.trim()) {
      if (current.length) blocks.push(current);
      current = [];
      continue;
    }
    if (current.length && looksLikeEntryTitle(line)) {
      blocks.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length) blocks.push(current);
  return blocks;
}

// Copying text out of a rendered PDF sometimes drops the newline before a
// heading that happened to start a new visual line only because of word-wrap
// (e.g. "...student services VOLUNTEERING & LEADERSHIP" on one line). Force a
// line break around any known heading so it isn't silently absorbed into the
// previous section.
function normalizeHeadingLineBreaks(text, knownHeadings) {
  const escaped = knownHeadings.map((h) => h.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean);
  if (!escaped.length) return text;
  const re = new RegExp(`\\b(${escaped.join("|")})\\b`, "gi");
  return text.replace(re, (match, _p1, offset, full) => {
    const before = offset > 0 ? full[offset - 1] : "\n";
    const after = full[offset + match.length];
    let out = match;
    if (before !== "\n") out = "\n" + out;
    if (after !== undefined && after !== "\n") out = out + "\n";
    return out;
  });
}

function parseMasterResume(text, knownHeadings) {
  const normalized = normalizeHeadingLineBreaks(text, knownHeadings || RESUME_PARSER_DEFAULT_HEADINGS);
  const allLines = normalized.replace(/\r\n/g, "\n").split("\n");

  let languages = "";
  const langIdx = allLines.findIndex((l) => /^languages\s*:/i.test(l.trim()));
  if (langIdx !== -1) {
    languages = allLines[langIdx].trim().replace(/^languages\s*:\s*/i, "");
    allLines.splice(langIdx, 1);
  }

  const headingIdxs = [];
  allLines.forEach((line, i) => {
    if (isSectionHeading(line)) headingIdxs.push(i);
  });

  const headerLines = allLines.slice(0, headingIdxs.length ? headingIdxs[0] : allLines.length);
  const header = parseHeaderBlock(headerLines);

  const sections = [];
  for (let s = 0; s < headingIdxs.length; s++) {
    const heading = allLines[headingIdxs[s]].trim();
    const start = headingIdxs[s] + 1;
    const end = s + 1 < headingIdxs.length ? headingIdxs[s + 1] : allLines.length;
    const bodyLines = allLines.slice(start, end);
    const blocks = splitIntoBlocks(bodyLines);

    if (/^skills$/i.test(heading)) {
      sections.push({ heading, type: "lines", lines: blocks.flatMap(parseSkillsLines) });
    } else {
      const entries = blocks.map(parseEntryBlock).filter(Boolean);
      sections.push({ heading, type: "entries", entries });
    }
  }

  return { header, sections, languages };
}

self.ResumeParser = {
  DEFAULT_HEADINGS: RESUME_PARSER_DEFAULT_HEADINGS,
  DATE_RANGE_RE: RESUME_PARSER_DATE_RANGE_RE,
  parseMasterResume
};
