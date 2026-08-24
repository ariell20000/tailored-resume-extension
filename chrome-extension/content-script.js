// Extracts job description text from the active page.
// Tuned for LinkedIn and common job boards, with a generic fallback.

function textOf(selector) {
  const el = document.querySelector(selector);
  if (!el) return "";
  return el.innerText.trim();
}

function firstNonEmpty(selectors) {
  for (const sel of selectors) {
    const text = textOf(sel);
    if (text && text.length > 100) return text;
  }
  return "";
}

function extractLinkedIn() {
  return firstNonEmpty([
    ".jobs-description__content",
    ".jobs-box__html-content",
    "#job-details",
    ".jobs-description-content__text",
    ".show-more-less-html__markup"
  ]);
}

function extractIndeed() {
  return firstNonEmpty(["#jobDescriptionText", ".jobsearch-jobDescriptionText"]);
}

function extractGlassdoor() {
  return firstNonEmpty([".JobDetails_jobDescription__uW_fK", ".jobDescriptionContent"]);
}

function extractGreenhouse() {
  return firstNonEmpty(["#content", ".job__description"]);
}

function extractLever() {
  return firstNonEmpty([".posting-page", ".section-wrapper.page-full-width"]);
}

function extractGeneric() {
  // Prefer <main> or <article>, fall back to largest text block, then body.
  const candidates = Array.from(document.querySelectorAll("main, article, [role=main]"));
  let best = "";
  for (const el of candidates) {
    const text = el.innerText.trim();
    if (text.length > best.length) best = text;
  }
  if (best.length > 200) return best;
  return document.body.innerText.trim();
}

function extractJobDescription() {
  const host = location.hostname;
  let text = "";
  let source = "generic";

  if (host.includes("linkedin.com")) {
    text = extractLinkedIn();
    source = "linkedin";
  } else if (host.includes("indeed.com")) {
    text = extractIndeed();
    source = "indeed";
  } else if (host.includes("glassdoor.com")) {
    text = extractGlassdoor();
    source = "glassdoor";
  } else if (host.includes("greenhouse.io")) {
    text = extractGreenhouse();
    source = "greenhouse";
  } else if (host.includes("lever.co")) {
    text = extractLever();
    source = "lever";
  }

  if (!text) {
    text = extractGeneric();
    source = "generic";
  }

  // Trim excessive whitespace and cap length to keep the prompt manageable.
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  const MAX_LEN = 12000;
  if (text.length > MAX_LEN) text = text.slice(0, MAX_LEN) + "\n\n[...truncated...]";

  return { text, source, url: location.href, title: document.title };
}

// ---- Application form auto-fill ----
// Entirely local keyword matching against the master resume — no AI call.
// The resume text is already fully known (parsed with the same heuristic
// parser resume-parser.js uses for the PDF-format preview), so filling
// "what school", "what years", "what company" etc. is just recognizing which
// question a field is asking and looking up the matching part of the resume.
// Runs synchronously in one pass over the page: scan a field, match it,
// write the value in immediately. Nothing leaves the page.

function humanize(str) {
  return (str || "")
    .replace(/[_\-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

function isVisible(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

// labelForIdMap is an optional precomputed id -> <label> lookup (built once
// per autofillNow() run) — on real application forms with hundreds of
// fields, calling document.querySelector(`label[for="..."]`) per field made
// the whole scan O(n²) and was the main cause of autofill feeling hung on
// complex ATS pages (Workday, Greenhouse, etc).
function labelForField(el, labelForIdMap) {
  const ariaLabel = el.getAttribute("aria-label");
  if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => {
        const t = document.getElementById(id);
        return t ? t.innerText.trim() : "";
      })
      .filter(Boolean)
      .join(" ");
    if (text) return text;
  }

  if (el.id) {
    const lab = labelForIdMap ? labelForIdMap.get(el.id) : document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lab && lab.innerText.trim()) return lab.innerText.trim();
  }

  const wrapLabel = el.closest("label");
  if (wrapLabel) {
    const text = wrapLabel.innerText.replace(el.value || "", "").trim();
    if (text) return text;
  }

  if (el.placeholder && el.placeholder.trim()) return el.placeholder.trim();
  if (el.name) return humanize(el.name);
  if (el.id) return humanize(el.id);
  return "";
}

function labelForRadioGroup(el, name) {
  const fieldset = el.closest("fieldset");
  if (fieldset) {
    const legend = fieldset.querySelector("legend");
    if (legend && legend.innerText.trim()) return legend.innerText.trim();
  }
  const group = el.closest('[role="radiogroup"]');
  if (group && group.getAttribute("aria-label")) return group.getAttribute("aria-label").trim();
  return humanize(name);
}

// ---- Master resume -> flat profile ----
// Reduces resume-parser.js's section/entry JSON down to the specific values
// a form-filler needs: contact info, and education/experience as ordered
// lists (resume order == typical form order, both usually most-recent-first;
// see pickFromList below for how repeated fields on the page walk this list).

function splitName(fullName) {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || "",
    lastName: parts.length > 1 ? parts.slice(1).join(" ") : ""
  };
}

function parseEducationEntry(entry) {
  const metaParts = (entry.meta || "").split(" • ").map((s) => s.trim()).filter(Boolean);
  const dateMatch = (entry.meta || "").match(self.ResumeParser.DATE_RANGE_RE);
  const gpaMatch = (entry.meta || "").match(/\bgpa[:\s]*\d(\.\d{1,2})?(\s*\/\s*\d(\.\d)?)?\b/i);
  const dates = dateMatch ? dateMatch[0] : "";
  const gpa = gpaMatch ? gpaMatch[0].replace(/gpa[:\s]*/i, "").trim() : "";
  const school = metaParts.find((p) => p !== dates && !(gpa && p.includes(gpa))) || metaParts[0] || "";
  return { degree: entry.title || "", school, dates, gpa };
}

function parseExperienceEntry(entry) {
  const titleParts = (entry.title || "").split(" - ").map((s) => s.trim());
  return {
    company: titleParts[0] || entry.title || "",
    location: titleParts.length > 1 ? titleParts.slice(1).join(" - ") : "",
    title: entry.subtitle || "",
    dates: entry.meta || ""
  };
}

function buildProfile(masterResumeText, skillsText, address) {
  const parsed = self.ResumeParser.parseMasterResume(masterResumeText);
  const header = parsed.header || {};
  const { firstName, lastName } = splitName(header.name);

  const eduSection = parsed.sections.find((s) => /educat/i.test(s.heading));
  const workSection = parsed.sections.find((s) => /experience|employment/i.test(s.heading));
  const skillsSection = parsed.sections.find((s) => /^skills$/i.test(s.heading.trim()));

  const parsedSkills = skillsSection
    ? (skillsSection.lines || []).map((l) => (l.label ? `${l.label} ${l.text}` : l.text)).join(", ")
    : "";

  return {
    fullName: header.name || "",
    firstName,
    lastName,
    email: header.email || "",
    phone: header.phone || "",
    linkedinUrl: header.linkedinUrl || "",
    githubUrl: header.githubUrl || "",
    education: ((eduSection && eduSection.entries) || []).map(parseEducationEntry),
    experience: ((workSection && workSection.entries) || []).map(parseExperienceEntry),
    skillsFlat: [skillsText, parsedSkills].filter((s) => s && s.trim()).join(", "),
    languages: parsed.languages || "",
    // Not part of the master resume text - kept as its own storage field
    // (options.js "Current address") so it's used for autofill only and
    // never printed on the generated resume PDF.
    location: address || ""
  };
}

// ---- Field <-> profile matching ----

function normalizeLabel(s) {
  return (s || "").toLowerCase();
}

// Getters are fixed (they read a specific field off the parsed resume
// profile) and NOT user-editable. What IS editable from the options page —
// via chrome.storage.local "autofillRules", falling back to
// self.DEFAULT_AUTOFILL_RULES (autofill-rules.js) — is which label keywords
// route to which getter. This is how e.g. "personal website" gets treated as
// a GitHub-URL field without a code change.
const SINGLE_GETTERS = {
  firstName: (p) => p.firstName,
  lastName: (p) => p.lastName,
  fullName: (p) => p.fullName,
  email: (p) => p.email,
  phone: (p) => p.phone,
  linkedinUrl: (p) => p.linkedinUrl,
  githubUrl: (p) => p.githubUrl,
  skillsFlat: (p) => p.skillsFlat,
  languages: (p) => p.languages,
  location: (p) => p.location
};
const EDU_GETTERS = {
  school: (e) => e.school,
  degree: (e) => e.degree,
  gpa: (e) => e.gpa
};
const WORK_GETTERS = {
  company: (e) => e.company,
  title: (e) => e.title,
  location: (e) => e.location
};

function fieldSectionContext(el) {
  let node = el;
  for (let depth = 0; depth < 6 && node; depth++) {
    const container = node.closest ? node.closest("fieldset, section, [class*='section' i], [class*='group' i]") : null;
    if (container) {
      const heading = container.querySelector("legend, h1, h2, h3, h4, h5, h6, [class*='heading' i], [class*='title' i]");
      const text = heading ? heading.innerText.toLowerCase() : "";
      if (/education|school|academic/.test(text)) return "education";
      if (/experience|employment|work history|job/.test(text)) return "experience";
      node = container.parentElement;
    } else {
      node = node.parentElement;
    }
  }
  return null;
}

function pickFromList(list, counters, counterKey, get) {
  const idx = counters[counterKey] || 0;
  counters[counterKey] = idx + 1;
  const entry = list[idx];
  if (!entry) return null;
  const val = get(entry);
  return val && String(val).trim() ? String(val).trim() : null;
}

// Returns the value to fill, or null if nothing in the resume confidently
// answers this field — nulls are always left alone, never guessed. `rules`
// is the (possibly user-edited) DEFAULT_AUTOFILL_RULES-shaped object.
function matchField(field, profile, counters, rules) {
  const label = normalizeLabel(field.label);
  if (!label) return null;

  for (const rule of rules.single) {
    if (rule.keys.some((k) => label.includes(k))) {
      const getter = SINGLE_GETTERS[rule.getter];
      const v = getter ? getter(profile) : null;
      return v && String(v).trim() ? String(v).trim() : null;
    }
  }
  if (label.trim() === "name" && profile.fullName) return profile.fullName;

  for (const rule of rules.education) {
    if (rule.keys.some((k) => label.includes(k))) {
      return pickFromList(profile.education, counters, "education:" + rule.bucket, EDU_GETTERS[rule.getter]);
    }
  }
  for (const rule of rules.work) {
    if (rule.keys.some((k) => label.includes(k))) {
      return pickFromList(profile.experience, counters, "experience:" + rule.bucket, WORK_GETTERS[rule.getter]);
    }
  }

  if (rules.dateKeys.some((k) => label.includes(k))) {
    const context = fieldSectionContext(field.el);
    if (context === "education") return pickFromList(profile.education, counters, "education:dates", (e) => e.dates);
    if (context === "experience") return pickFromList(profile.experience, counters, "experience:dates", (e) => e.dates);
    return null;
  }

  return null;
}

function degreeLevel(text) {
  const t = (text || "").toLowerCase();
  if (/\bph\.?d\b|doctor/.test(t)) return "phd";
  if (/\bmaster|m\.?sc\.?|m\.?a\.?|m\.?eng\.?|mba\b/.test(t)) return "master";
  if (/\bbachelor|b\.?sc\.?|b\.?a\.?|b\.?eng\.?/.test(t)) return "bachelor";
  if (/\bassociate/.test(t)) return "associate";
  if (/\bhigh school|diploma/.test(t)) return "highschool";
  return null;
}

// For <select>/radio-group options, matches the resolved value against the
// field's actual allowed options (never freeform-fills these) — exact match
// first, then substring, then (for degree-type fields) level equivalence
// like "B.Sc. Computer Science" -> an option literally titled "Bachelor's".
function pickOption(options, value) {
  const v = value.toLowerCase().trim();
  let opt = options.find((o) => o.text.toLowerCase().trim() === v || o.value.toLowerCase().trim() === v);
  if (opt) return opt;
  opt = options.find((o) => o.text.toLowerCase().includes(v) || (v.length > 3 && v.includes(o.text.toLowerCase())));
  if (opt) return opt;
  const level = degreeLevel(v);
  if (level) {
    opt = options.find((o) => degreeLevel(o.text) === level);
    if (opt) return opt;
  }
  return null;
}

function nativeSetValue(el, value) {
  const proto = Object.getPrototypeOf(el);
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  if (desc && desc.set) desc.set.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const SKIP_INPUT_TYPES = new Set(["hidden", "password", "file", "submit", "button", "image", "reset", "checkbox"]);

// Bounds worst-case pages (some ATS forms — Workday in particular — render
// thousands of DOM nodes, including many hidden/duplicate inputs behind
// custom comboboxes) so a single autofill run can't run away scanning them.
const HARD_ELEMENT_CAP = 1500;

// Mirrors autofill-rules.js's DEFAULT_AUTOFILL_RULES. Duplicated here (not
// just `self.DEFAULT_AUTOFILL_RULES`, which autofill-rules.js sets) so that
// if that sibling content-script file ever fails to load — e.g. an unpacked
// extension that was updated to add it but not yet reloaded in
// chrome://extensions — autofill degrades to these built-in keywords instead
// of throwing and failing the whole feature outright.
const FALLBACK_AUTOFILL_RULES = {
  single: [
    { getter: "firstName", label: "First name", keys: ["first name", "given name"] },
    { getter: "lastName", label: "Last name", keys: ["last name", "surname", "family name"] },
    { getter: "fullName", label: "Full name", keys: ["full name", "your name", "applicant name", "candidate name"] },
    { getter: "email", label: "Email", keys: ["email"] },
    { getter: "phone", label: "Phone", keys: ["phone", "mobile", "telephone", "cell number"] },
    { getter: "linkedinUrl", label: "LinkedIn", keys: ["linkedin"] },
    {
      getter: "githubUrl",
      label: "GitHub / personal website",
      keys: ["github", "personal website", "personal site", "portfolio", "portfolio url", "website"]
    },
    { getter: "skillsFlat", label: "Skills", keys: ["skill"] },
    { getter: "languages", label: "Languages", keys: ["language"] },
    {
      getter: "location",
      label: "Current location / address",
      // Deliberately not the bare word "location" - that would shadow the
      // per-job "location" field on work-history entries (rules.work),
      // which must stay matched to WORK_GETTERS instead.
      keys: [
        "current location", "current city", "city of residence", "country of residence", "based in",
        "current address", "home address", "mailing address", "residential address", "street address", "address"
      ]
    }
  ],
  education: [
    { bucket: "school", getter: "school", label: "School / university", keys: ["school", "university", "college", "institution"] },
    { bucket: "degree", getter: "degree", label: "Degree", keys: ["degree"] },
    { bucket: "major", getter: "degree", label: "Major / field of study", keys: ["major", "field of study", "concentration"] },
    { bucket: "gpa", getter: "gpa", label: "GPA", keys: ["gpa", "grade point average"] }
  ],
  work: [
    {
      bucket: "company",
      getter: "company",
      label: "Company / employer",
      keys: ["company name", "current employer", "employer name", "your employer", "organization name", "company"]
    },
    { bucket: "title", getter: "title", label: "Job title", keys: ["job title", "position held", "role title", "current title"] },
    { bucket: "location", getter: "location", label: "Location", keys: ["location"] }
  ],
  dateKeys: ["start date", "end date", "from date", "to date", "graduation", "completion date", "dates"]
};

function normalizeAutofillRules(saved) {
  const base = self.DEFAULT_AUTOFILL_RULES || FALLBACK_AUTOFILL_RULES;
  if (!saved || typeof saved !== "object") return base;
  return {
    single: Array.isArray(saved.single) && saved.single.length ? saved.single : base.single,
    education: Array.isArray(saved.education) && saved.education.length ? saved.education : base.education,
    work: Array.isArray(saved.work) && saved.work.length ? saved.work : base.work,
    dateKeys: Array.isArray(saved.dateKeys) && saved.dateKeys.length ? saved.dateKeys : base.dateKeys
  };
}

function autofillNow(masterResumeText, skillsText, rules, address) {
  const profile = buildProfile(masterResumeText, skillsText, address);
  const activeRules = normalizeAutofillRules(rules);
  const counters = {};
  let scanned = 0;
  let filled = 0;

  // Both maps below are built with a single querySelectorAll pass each and
  // then looked up in O(1) per field, instead of the old per-field
  // querySelector/querySelectorAll calls — on a form with hundreds of fields
  // that was O(n²) and made autofill feel hung on real application pages.
  const labelForIdMap = new Map();
  document.querySelectorAll("label[for]").forEach((l) => {
    const forId = l.getAttribute("for");
    if (forId && !labelForIdMap.has(forId)) labelForIdMap.set(forId, l);
  });

  const radioGroups = new Map();
  document.querySelectorAll('input[type="radio"]').forEach((r) => {
    const name = r.name || r.id;
    if (!name) return;
    if (!radioGroups.has(name)) radioGroups.set(name, []);
    radioGroups.get(name).push(r);
  });
  const checkedRadioNames = new Set();
  radioGroups.forEach((radios, name) => {
    if (radios.some((r) => r.checked)) checkedRadioNames.add(name);
  });
  const handledRadioNames = new Set();

  // Bounded only by HARD_ELEMENT_CAP (elements actually looked at) — there is
  // no separate "stop after N matched/scanned fields" cap. That used to
  // exist and caused a real bug: a page with 200+ fields before the ones
  // that actually matter (common on long applications with lots of EEO/
  // pre-screening questions) would exit the loop before ever reaching them,
  // silently leaving obviously-fillable fields untouched.
  const elements = Array.from(document.querySelectorAll("input, textarea, select")).slice(0, HARD_ELEMENT_CAP);
  for (const el of elements) {
    if (el.disabled || el.readOnly) continue;

    const tag = el.tagName.toLowerCase();
    const type = (el.type || "text").toLowerCase();
    if (tag === "input" && SKIP_INPUT_TYPES.has(type)) continue;

    if (tag === "input" && type === "radio") {
      const name = el.name || el.id;
      if (!name || checkedRadioNames.has(name) || handledRadioNames.has(name)) continue;
      handledRadioNames.add(name);
      if (!isVisible(el)) continue; // layout-forcing check last, after the cheap ones above
      scanned++;

      const group = radioGroups.get(name) || [el];
      const options = group.map((r) => ({ value: r.value, text: labelForField(r, labelForIdMap), el: r }));
      const field = { label: labelForRadioGroup(el, name), el };
      const value = matchField(field, profile, counters, activeRules);
      if (!value) continue;
      const opt = pickOption(options, value);
      if (opt) {
        opt.el.checked = true;
        opt.el.dispatchEvent(new Event("change", { bubbles: true }));
        filled++;
      }
      continue;
    }

    if (el.value && String(el.value).trim()) continue; // don't overwrite fields the user already filled in — cheap, checked before isVisible
    if (!isVisible(el)) continue; // layout-forcing check last, after the cheap ones above
    scanned++;

    const field = { label: labelForField(el, labelForIdMap), el };
    const value = matchField(field, profile, counters, activeRules);
    if (!value) continue;

    if (tag === "select") {
      const options = Array.from(el.options)
        .map((o) => ({ value: o.value, text: o.textContent.trim() }))
        .filter((o) => o.value !== "");
      const opt = pickOption(options, value);
      if (opt) {
        el.value = opt.value;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        filled++;
      }
    } else {
      nativeSetValue(el, value);
      filled++;
    }
  }

  return { scanned, filled };
}

// ---- Open-ended question answering ----
// Things like "Why should we hire you?" or "Message to the employer" can't
// be answered by keyword matching — they need actual writing, so (like the
// relevance scan) this one goes through the AI via background.js
// ANSWER_QUESTIONS, the same paste-and-send bridge as the other AI-backed
// buttons. This module only finds candidate open-ended fields and, once the
// AI replies, writes the answers into those same fields.

const MAX_OPEN_QUESTIONS = 20;

function isQuestionLikeLabel(label) {
  const l = (label || "").toLowerCase();
  if (!l) return false;
  if (l.includes("?")) return true;
  if (/^(why|what|how|describe|explain|tell us|tell me)\b/.test(l)) return true;
  if (
    /message to the (employer|hiring|recruiter|company)|cover letter|why (should|do) (we|you)|why are you interested|what makes you|additional information|anything else|in your own words/.test(
      l
    )
  ) {
    return true;
  }
  return false;
}

// Only textareas and freeform text inputs — never select/radio/checkbox,
// this feature writes prose, not picks options.
function extractOpenQuestions(masterResumeText, skillsText, rules) {
  const profile = buildProfile(masterResumeText, skillsText);
  const activeRules = normalizeAutofillRules(rules);
  const counters = {};

  const labelForIdMap = new Map();
  document.querySelectorAll("label[for]").forEach((l) => {
    const forId = l.getAttribute("for");
    if (forId && !labelForIdMap.has(forId)) labelForIdMap.set(forId, l);
  });

  const questions = [];
  let counter = 0;

  const elements = Array.from(document.querySelectorAll("textarea, input[type='text'], input:not([type])"));
  for (const el of elements) {
    if (questions.length >= MAX_OPEN_QUESTIONS) break;
    if (el.disabled || el.readOnly) continue;
    if (el.value && String(el.value).trim()) continue; // don't overwrite fields the user already filled in
    if (!isVisible(el)) continue;

    const label = labelForField(el, labelForIdMap);
    if (!label) continue;

    // Skip anything the deterministic autofill would already answer (name,
    // email, school, etc.) — this feature is only for genuinely open-ended
    // prompts a keyword match can't cover. Probing with the real matcher
    // (rather than a separate keyword list) keeps the two features from
    // disagreeing about what counts as "already answered".
    if (matchField({ label, el }, profile, counters, activeRules)) continue;

    const isTextarea = el.tagName.toLowerCase() === "textarea";
    if (!isTextarea && !isQuestionLikeLabel(label)) continue;

    const id = `q${counter++}`;
    el.dataset.arxQId = id;
    const field = { id, label };
    if (el.maxLength && el.maxLength > 0) field.maxLength = el.maxLength;
    questions.push(field);
  }

  return questions;
}

function fillOpenQuestions(mapping) {
  let filled = 0;
  for (const [id, rawValue] of Object.entries(mapping || {})) {
    if (rawValue === null || rawValue === undefined) continue;
    const value = String(rawValue).trim();
    if (!value) continue;
    const el = document.querySelector(`[data-arx-q-id="${CSS.escape(id)}"]`);
    if (!el) continue;
    nativeSetValue(el, value);
    filled++;
  }
  return filled;
}

// ---- Position relevance scan ----
// Unlike auto-fill, judging "is this role worth applying to" is a real
// semantic judgment call, not keyword lookup — so this one does go through
// the AI (background.js CHECK_RELEVANCE), the same paste-and-send bridge
// resume generation already uses. This module only extracts candidate
// positions from the page and, once the AI replies, paints the verdicts back
// onto those same elements (or a banner, in single-position mode).

const MAX_POSITIONS = 40;

function extractLinkedInListings() {
  const items = Array.from(
    document.querySelectorAll("li.jobs-search-results__list-item, li.scaffold-layout__list-item, div.job-card-container")
  );
  return items
    .map((el) => {
      const titleEl = el.querySelector(
        ".job-card-list__title, .job-card-container__link, a[data-control-name='job_card_title'], strong"
      );
      const snippetEl = el.querySelector(".job-card-container__metadata-wrapper, .job-card-list__footer-wrapper");
      return {
        el: titleEl || el,
        title: titleEl ? titleEl.innerText.trim() : "",
        snippet: snippetEl ? snippetEl.innerText.trim() : ""
      };
    })
    .filter((p) => p.title);
}

function extractIndeedListings() {
  const items = Array.from(document.querySelectorAll(".job_seen_beacon, .jobsearch-SerpJobCard"));
  return items
    .map((el) => {
      const titleEl = el.querySelector(".jobTitle, h2.jobTitle a");
      const snippetEl = el.querySelector(".job-snippet");
      return {
        el: titleEl || el,
        title: titleEl ? titleEl.innerText.trim() : "",
        snippet: snippetEl ? snippetEl.innerText.trim() : ""
      };
    })
    .filter((p) => p.title);
}

function extractGreenhouseListings() {
  const items = Array.from(document.querySelectorAll(".opening"));
  return items
    .map((el) => {
      const titleEl = el.querySelector("a");
      return { el: titleEl || el, title: (titleEl || el).innerText.trim(), snippet: "" };
    })
    .filter((p) => p.title);
}

function extractLeverListings() {
  const items = Array.from(document.querySelectorAll(".posting"));
  return items
    .map((el) => {
      const titleEl = el.querySelector(".posting-title h5, h5");
      const snippetEl = el.querySelector(".posting-categories");
      return {
        el: titleEl || el,
        title: titleEl ? titleEl.innerText.trim() : "",
        snippet: snippetEl ? snippetEl.innerText.trim() : ""
      };
    })
    .filter((p) => p.title);
}

// Multi-position detection is best-effort and only tuned for known job
// boards — anywhere else (or if fewer than 2 items are found), this falls
// back to single-position mode: treat the whole page as one job posting,
// reusing the same extraction extractJobDescription() already does for the
// resume-tailoring flow.
function extractPositions() {
  const host = location.hostname;
  let items = [];
  if (host.includes("linkedin.com")) items = extractLinkedInListings();
  else if (host.includes("indeed.com")) items = extractIndeedListings();
  else if (host.includes("greenhouse.io")) items = extractGreenhouseListings();
  else if (host.includes("lever.co")) items = extractLeverListings();

  const seenTitles = new Set();
  items = items.filter((p) => {
    if (seenTitles.has(p.title)) return false;
    seenTitles.add(p.title);
    return true;
  });
  items = items.slice(0, MAX_POSITIONS);

  if (items.length >= 2) {
    let counter = 0;
    const positions = items.map((p) => {
      const id = `p${counter++}`;
      p.el.dataset.arxPosId = id;
      return { id, title: p.title, snippet: p.snippet.slice(0, 300) };
    });
    return { mode: "list", positions };
  }

  const jd = extractJobDescription();
  return { mode: "single", positions: [{ id: "p0", title: document.title, snippet: jd.text.slice(0, 4000) }] };
}

function markPositions(mode, results) {
  const list = Array.isArray(results) ? results : [];
  let marked = 0;

  if (mode === "list") {
    for (const r of list) {
      if (!r || !r.id) continue;
      const el = document.querySelector(`[data-arx-pos-id="${CSS.escape(r.id)}"]`);
      if (!el || el.querySelector(".arx-relevance-badge")) continue;
      const badge = document.createElement("span");
      badge.className = "arx-relevance-badge";
      badge.textContent = r.relevant ? "✓ Good fit" : "✗ Less relevant";
      if (r.reason) badge.title = r.reason;
      badge.style.cssText = [
        "display:inline-block",
        "margin-left:8px",
        "padding:2px 8px",
        "border-radius:10px",
        "font-size:11px",
        "font-weight:600",
        "vertical-align:middle",
        `background:${r.relevant ? "#e3f6e8" : "#fbe9e7"}`,
        `color:${r.relevant ? "#2e7d47" : "#b5573a"}`,
        `border:1px solid ${r.relevant ? "#a8dab5" : "#f0b8ab"}`
      ].join(";");
      el.appendChild(badge);
      marked++;
    }
    return marked;
  }

  const r = list[0];
  if (!r) return 0;
  const existing = document.getElementById("arx-relevance-banner");
  if (existing) existing.remove();
  const banner = document.createElement("div");
  banner.id = "arx-relevance-banner";
  banner.style.cssText = [
    "position:fixed",
    "top:12px",
    "right:12px",
    "z-index:2147483647",
    "max-width:320px",
    `background:${r.relevant ? "#e3f6e8" : "#fbe9e7"}`,
    `color:${r.relevant ? "#2e7d47" : "#b5573a"}`,
    `border:1px solid ${r.relevant ? "#a8dab5" : "#f0b8ab"}`,
    "border-radius:8px",
    "padding:10px 14px",
    "font:13px -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif",
    "box-shadow:0 2px 10px rgba(0,0,0,.15)"
  ].join(";");

  const strong = document.createElement("b");
  strong.textContent = r.relevant ? "✓ Good fit" : "✗ Less relevant";
  const reasonText = document.createElement("div");
  reasonText.style.marginTop = "4px";
  reasonText.textContent = r.reason || "";
  const closeBtn = document.createElement("span");
  closeBtn.textContent = "✕";
  closeBtn.style.cssText = "float:right;cursor:pointer;margin-left:8px";
  closeBtn.addEventListener("click", () => banner.remove());

  banner.appendChild(closeBtn);
  banner.appendChild(strong);
  banner.appendChild(reasonText);
  document.body.appendChild(banner);
  return 1;
}

// ---- Referral lookup ----
// Entirely local (no AI call): best-effort guess of the current page's
// company name via site-specific selectors, checked case-insensitively
// against the user's own referral list (options page). A wrong/empty guess
// just means "no match found" here - it never produces a false positive
// claim of a referral that doesn't exist - so this stays a plain heuristic
// rather than needing to be perfect.

function textOfFirst(selectors) {
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const text = (el.getAttribute("content") || el.getAttribute("alt") || el.innerText || "").trim();
    if (text) return text;
  }
  return "";
}

function extractCompanyName() {
  const host = location.hostname;
  let name = "";
  if (host.includes("linkedin.com")) {
    name = textOfFirst([
      ".job-details-jobs-unified-top-card__company-name a",
      ".job-details-jobs-unified-top-card__company-name",
      ".jobs-unified-top-card__company-name a",
      ".jobs-unified-top-card__company-name",
      ".topcard__org-name-link",
      ".topcard__flavor a"
    ]);
  } else if (host.includes("indeed.com")) {
    name = textOfFirst([
      "[data-testid='inlineHeader-companyName']",
      ".jobsearch-InlineCompanyRating > div:first-child",
      ".icl-u-lg-mr--sm"
    ]);
  } else if (host.includes("glassdoor.com")) {
    name = textOfFirst(["[data-test='employer-name']", ".EmployerProfile_employerNameHeading__bXBYr"]);
  } else if (host.includes("greenhouse.io")) {
    name = textOfFirst([".company-name", "#header .company-name"]);
  } else if (host.includes("lever.co")) {
    name = textOfFirst([".main-header-logo img"]);
  }
  if (!name) name = textOfFirst(["meta[property='og:site_name']"]);
  return name.replace(/\s+/g, " ").trim();
}

// Strips common legal-entity suffixes so "Acme Inc." and "Acme" line up
// without needing an exact string match.
function normalizeCompanyName(s) {
  return (s || "")
    .toLowerCase()
    .replace(/[.,]/g, "")
    .replace(/\b(inc|ltd|llc|corp|corporation|co|gmbh|plc|group|technologies|technology|software|systems)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// A referral's company name(s) to check against the page — the as-typed
// name plus, if it was Hebrew and had a known translation (set in
// options.js when the referral was added), the English form too. Job
// postings are almost always in English, so that translated form is usually
// the one that actually matches.
function referralCompanyNames(ref) {
  return [ref.company, ref.companyEn].filter(Boolean);
}

// Returns { found, referrerName?, referrerPhone?, matchedCompany?,
// companyGuess, matchType? }. Tries the site-specific company-name guess
// first (normalized, fuzzy contains-match); if that doesn't hit anything,
// falls back to a plain case-insensitive substring search of each
// referral's company name(s) across the page title + extracted job
// description text, for pages the selectors above don't cover.
function checkReferral(referrals) {
  const list = Array.isArray(referrals) ? referrals : [];
  const guess = extractCompanyName();
  const normGuess = normalizeCompanyName(guess);

  if (normGuess) {
    for (const ref of list) {
      if (!ref || !ref.company) continue;
      for (const candidate of referralCompanyNames(ref)) {
        const normRef = normalizeCompanyName(candidate);
        if (!normRef) continue;
        if (normGuess === normRef || normGuess.includes(normRef) || normRef.includes(normGuess)) {
          return {
            found: true,
            referrerName: ref.name,
            referrerPhone: ref.phone || "",
            matchedCompany: candidate,
            companyGuess: guess,
            matchType: "company"
          };
        }
      }
    }
  }

  const jd = extractJobDescription();
  const haystack = [guess, jd.title, jd.text].filter(Boolean).join(" \n ").toLowerCase();
  for (const ref of list) {
    if (!ref || !ref.company) continue;
    for (const candidate of referralCompanyNames(ref)) {
      const needle = candidate.trim().toLowerCase();
      if (needle && haystack.includes(needle)) {
        return {
          found: true,
          referrerName: ref.name,
          referrerPhone: ref.phone || "",
          matchedCompany: candidate,
          companyGuess: guess,
          matchType: "text"
        };
      }
    }
  }

  return { found: false, companyGuess: guess };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === "EXTRACT_JD") {
    try {
      sendResponse(extractJobDescription());
    } catch (err) {
      sendResponse({ text: "", source: "error", error: String(err) });
    }
    return true;
  }

  if (message && message.type === "AUTOFILL_NOW") {
    chrome.storage.local.get(["autofillRules", "autofillAddress"], (data) => {
      try {
        const result = autofillNow(message.masterResume || "", message.skillsText || "", data.autofillRules, data.autofillAddress);
        sendResponse({ ok: true, scanned: result.scanned, filled: result.filled });
      } catch (err) {
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    });
    return true; // async sendResponse via the chrome.storage.local.get callback above
  }

  if (message && message.type === "EXTRACT_POSITIONS") {
    try {
      sendResponse({ ok: true, ...extractPositions() });
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
    return true;
  }

  if (message && message.type === "MARK_POSITIONS") {
    try {
      sendResponse({ ok: true, marked: markPositions(message.mode, message.results) });
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
    return true;
  }

  if (message && message.type === "EXTRACT_OPEN_QUESTIONS") {
    chrome.storage.local.get(["autofillRules"], (data) => {
      try {
        const questions = extractOpenQuestions(message.masterResume || "", message.skillsText || "", data.autofillRules);
        sendResponse({ ok: true, questions });
      } catch (err) {
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    });
    return true; // async sendResponse via the chrome.storage.local.get callback above
  }

  if (message && message.type === "FILL_OPEN_QUESTIONS") {
    try {
      sendResponse({ ok: true, filled: fillOpenQuestions(message.mapping) });
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
    return true;
  }

  if (message && message.type === "CHECK_REFERRAL") {
    try {
      sendResponse({ ok: true, ...checkReferral(message.referrals) });
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
    return true;
  }

  return true;
});
