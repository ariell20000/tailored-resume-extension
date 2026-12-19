const textarea = document.getElementById("resume");
const status = document.getElementById("status");
const charcount = document.getElementById("charcount");
const saveBtn = document.getElementById("save");
const loadSampleBtn = document.getElementById("loadSampleResume");

function updateCharCount() {
  charcount.textContent = `${textarea.value.length.toLocaleString()} characters`;
}

chrome.storage.local.get(["masterResume"], (data) => {
  textarea.value = data.masterResume || "";
  updateCharCount();
});

textarea.addEventListener("input", updateCharCount);

if (loadSampleBtn) {
  loadSampleBtn.addEventListener("click", async () => {
    if (textarea.value.trim() && !confirm("Replace the current text in the editor with the sample resume?")) {
      return;
    }
    try {
      const res = await fetch(chrome.runtime.getURL("sample-master-resume.txt"));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      textarea.value = await res.text();
      updateCharCount();
      status.textContent = "Sample resume loaded — click Save (or Preview sample PDF below) to try it.";
      setTimeout(() => (status.textContent = ""), 4500);
    } catch (err) {
      status.textContent = `Could not load sample resume: ${err.message}`;
    }
  });
}

saveBtn.addEventListener("click", () => {
  chrome.storage.local.set({ masterResume: textarea.value }, () => {
    status.textContent = "Saved.";
    // Also push to the local git-tracked history file — automatic, no
    // manual git step. Best-effort: the storage save above already
    // succeeded, so a history-sync failure just gets surfaced, not retried.
    chrome.runtime.sendMessage({ type: "SAVE_MASTER_RESUME", text: textarea.value }, (response) => {
      if (response && response.ok) {
        status.textContent = response.committed ? "Saved (history updated)." : "Saved.";
      } else if (response && response.error && !/not found|forbidden/i.test(response.error)) {
        status.textContent = `Saved (history sync failed: ${response.error})`;
      } else {
        status.textContent = "Saved.";
      }
      setTimeout(() => (status.textContent = ""), 3000);
    });
  });
});

// ---- Skills ----

const skillsEl = document.getElementById("skills");
const skillsStatusEl = document.getElementById("skillsStatus");

chrome.storage.local.get(["skillsText"], (data) => {
  skillsEl.value = data.skillsText || "";
});

document.getElementById("saveSkills").addEventListener("click", () => {
  chrome.storage.local.set({ skillsText: skillsEl.value }, () => {
    skillsStatusEl.textContent = "Saved.";
    setTimeout(() => (skillsStatusEl.textContent = ""), 2000);
  });
});

// ---- Address (autofill only, never part of the resume text/PDF) ----

const addressEl = document.getElementById("address");
const addressStatusEl = document.getElementById("addressStatus");

chrome.storage.local.get(["autofillAddress"], (data) => {
  addressEl.value = data.autofillAddress || "";
});

document.getElementById("saveAddress").addEventListener("click", () => {
  chrome.storage.local.set({ autofillAddress: addressEl.value }, () => {
    addressStatusEl.textContent = "Saved.";
    setTimeout(() => (addressStatusEl.textContent = ""), 2000);
  });
});

// ---- Company Name Translations ----
// Plain object { "Hebrew name": "English name" }. Merged over
// self.DEFAULT_COMPANY_TRANSLATIONS (company-translations.js), same
// "defaults + user additions" pattern as autofill rules. Used below when
// adding a referral, and by content-script.js when matching referrals
// against the current page.

const translationListEl = document.getElementById("translationList");
const newTranslationHebrewEl = document.getElementById("newTranslationHebrew");
const newTranslationEnglishEl = document.getElementById("newTranslationEnglish");
const translationsStatusEl = document.getElementById("translationsStatus");

let companyTranslations = { ...self.DEFAULT_COMPANY_TRANSLATIONS };

function renderTranslationList() {
  translationListEl.innerHTML = "";
  Object.entries(companyTranslations).forEach(([heb, eng]) => {
    const li = document.createElement("li");

    const hebSpan = document.createElement("span");
    hebSpan.className = "hebrew";
    hebSpan.textContent = heb;
    li.appendChild(hebSpan);

    const arrowSpan = document.createElement("span");
    arrowSpan.className = "arrow";
    arrowSpan.textContent = "→";
    li.appendChild(arrowSpan);

    const engSpan = document.createElement("span");
    engSpan.className = "english";
    engSpan.textContent = eng;
    li.appendChild(engSpan);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", () => {
      delete companyTranslations[heb];
      renderTranslationList();
    });
    li.appendChild(removeBtn);

    translationListEl.appendChild(li);
  });
}

document.getElementById("addTranslationBtn").addEventListener("click", () => {
  const heb = newTranslationHebrewEl.value.trim();
  const eng = newTranslationEnglishEl.value.trim();
  if (!heb || !eng) return;
  companyTranslations[heb] = eng;
  renderTranslationList();
  newTranslationHebrewEl.value = "";
  newTranslationEnglishEl.value = "";
  newTranslationHebrewEl.focus();
});

chrome.storage.local.get(["companyTranslations"], (data) => {
  if (data.companyTranslations && typeof data.companyTranslations === "object") {
    companyTranslations = { ...self.DEFAULT_COMPANY_TRANSLATIONS, ...data.companyTranslations };
  }
  renderTranslationList();
});

document.getElementById("saveTranslations").addEventListener("click", () => {
  chrome.storage.local.set({ companyTranslations }, () => {
    translationsStatusEl.textContent = "Saved.";
    setTimeout(() => (translationsStatusEl.textContent = ""), 2000);
  });
});

document.getElementById("resetTranslations").addEventListener("click", () => {
  companyTranslations = { ...self.DEFAULT_COMPANY_TRANSLATIONS };
  renderTranslationList();
  chrome.storage.local.set({ companyTranslations }, () => {
    translationsStatusEl.textContent = "Reset to default and saved.";
    setTimeout(() => (translationsStatusEl.textContent = ""), 2500);
  });
});

// ---- Referrals ----
// Array of { company, companyEn?, name, phone? }. Matching against the
// current page's company (case-insensitive) happens locally in
// content-script.js — this is just the editable list, same add/remove list
// pattern as sectionOrderList above. If the typed company name is Hebrew and
// a translation is known (built-in or added above), the English form is
// stored alongside it automatically, since job postings are almost always
// in English and matching needs that form to hit.

const referralListEl = document.getElementById("referralList");
const newReferralCompanyEl = document.getElementById("newReferralCompany");
const newReferralNameEl = document.getElementById("newReferralName");
const newReferralPhoneEl = document.getElementById("newReferralPhone");
const referralsStatusEl = document.getElementById("referralsStatus");

let referrals = [];

// Re-derives companyEn from the (possibly just-edited) company field, same
// Hebrew-detection logic used when adding a referral.
function retranslateReferral(ref) {
  if (self.containsHebrew(ref.company)) {
    const translated = self.translateHebrewCompanyName(ref.company, companyTranslations);
    if (translated) ref.companyEn = translated;
    else delete ref.companyEn;
  } else {
    delete ref.companyEn;
  }
}

function renderReferralList() {
  referralListEl.innerHTML = "";
  referrals.forEach((ref, i) => {
    const li = document.createElement("li");
    li.className = "referral-row";

    const companyInput = document.createElement("input");
    companyInput.type = "text";
    companyInput.className = "company";
    companyInput.value = ref.company;
    companyInput.title = "Company name";
    companyInput.addEventListener("input", () => {
      ref.company = companyInput.value.trim();
      retranslateReferral(ref);
      translatedHint.textContent = ref.companyEn && ref.companyEn !== ref.company ? `→ ${ref.companyEn}` : "";
    });
    li.appendChild(companyInput);

    const translatedHint = document.createElement("span");
    translatedHint.className = "translated-hint";
    translatedHint.textContent = ref.companyEn && ref.companyEn !== ref.company ? `→ ${ref.companyEn}` : "";
    li.appendChild(translatedHint);

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "name";
    nameInput.value = ref.name;
    nameInput.title = "Referrer's name";
    nameInput.addEventListener("input", () => {
      ref.name = nameInput.value.trim();
    });
    li.appendChild(nameInput);

    const phoneInput = document.createElement("input");
    phoneInput.type = "text";
    phoneInput.className = "phone";
    phoneInput.value = ref.phone || "";
    phoneInput.title = "Phone (optional)";
    phoneInput.placeholder = "Phone";
    phoneInput.addEventListener("input", () => {
      const v = phoneInput.value.trim();
      if (v) ref.phone = v;
      else delete ref.phone;
    });
    li.appendChild(phoneInput);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", () => {
      referrals.splice(i, 1);
      renderReferralList();
    });
    li.appendChild(removeBtn);

    referralListEl.appendChild(li);
  });
}

document.getElementById("addReferralBtn").addEventListener("click", () => {
  const company = newReferralCompanyEl.value.trim();
  const name = newReferralNameEl.value.trim();
  const phone = newReferralPhoneEl.value.trim();
  if (!company || !name) return;

  const entry = { company, name };
  if (phone) entry.phone = phone;
  if (self.containsHebrew(company)) {
    const translated = self.translateHebrewCompanyName(company, companyTranslations);
    if (translated) entry.companyEn = translated;
  }

  referrals.push(entry);
  renderReferralList();
  newReferralCompanyEl.value = "";
  newReferralNameEl.value = "";
  newReferralPhoneEl.value = "";
  newReferralCompanyEl.focus();
});

chrome.storage.local.get(["referrals"], (data) => {
  referrals = Array.isArray(data.referrals) ? data.referrals : [];
  renderReferralList();
});

document.getElementById("saveReferrals").addEventListener("click", () => {
  chrome.storage.local.set({ referrals }, () => {
    referralsStatusEl.textContent = "Saved.";
    setTimeout(() => (referralsStatusEl.textContent = ""), 2000);
  });
});

// ---- Tailoring rules ----

const rulesEl = document.getElementById("rules");
const rulesStatusEl = document.getElementById("rulesStatus");

chrome.storage.local.get(["tailoringRules"], (data) => {
  rulesEl.value = data.tailoringRules && data.tailoringRules.trim() ? data.tailoringRules : self.DEFAULT_TAILORING_RULES;
});

document.getElementById("saveRules").addEventListener("click", () => {
  chrome.storage.local.set({ tailoringRules: rulesEl.value }, () => {
    rulesStatusEl.textContent = "Saved.";
    setTimeout(() => (rulesStatusEl.textContent = ""), 2000);
  });
});

document.getElementById("resetRules").addEventListener("click", () => {
  rulesEl.value = self.DEFAULT_TAILORING_RULES;
  chrome.storage.local.set({ tailoringRules: self.DEFAULT_TAILORING_RULES }, () => {
    rulesStatusEl.textContent = "Reset to default and saved.";
    setTimeout(() => (rulesStatusEl.textContent = ""), 2500);
  });
});

// ---- Autofill field matching ----
// Same shape as self.DEFAULT_AUTOFILL_RULES (autofill-rules.js): `single`/
// `education`/`work` are arrays of { getter, bucket?, label, keys }, plus a
// flat `dateKeys` array. Only `keys` is edited here — `getter`/`bucket`
// select which part of the parsed resume a rule reads from and stay fixed
// (they have to match the lookup tables in content-script.js).

const AUTOFILL_DEFAULTS = self.DEFAULT_AUTOFILL_RULES;
let autofillRules = JSON.parse(JSON.stringify(AUTOFILL_DEFAULTS));

const autofillSingleRowsEl = document.getElementById("autofillSingleRows");
const autofillEduRowsEl = document.getElementById("autofillEduRows");
const autofillWorkRowsEl = document.getElementById("autofillWorkRows");
const autofillDateKeysEl = document.getElementById("autofillDateKeys");
const autofillRulesStatusEl = document.getElementById("autofillRulesStatus");

function renderRuleRows(container, rules) {
  container.innerHTML = "";
  rules.forEach((rule) => {
    const row = document.createElement("div");
    row.className = "rule-row";

    const label = document.createElement("label");
    label.textContent = rule.label;
    row.appendChild(label);

    const input = document.createElement("input");
    input.type = "text";
    input.value = rule.keys.join(", ");
    row.appendChild(input);

    container.appendChild(row);
  });
}

function renderAutofillRules(rules) {
  renderRuleRows(autofillSingleRowsEl, rules.single);
  renderRuleRows(autofillEduRowsEl, rules.education);
  renderRuleRows(autofillWorkRowsEl, rules.work);
  autofillDateKeysEl.value = rules.dateKeys.join(", ");
}

function splitKeys(text) {
  return text
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function readAutofillRulesFromForm() {
  const readGroup = (container, defaults) =>
    Array.from(container.querySelectorAll(".rule-row")).map((row, i) => ({
      ...defaults[i],
      keys: splitKeys(row.querySelector("input").value)
    }));

  return {
    single: readGroup(autofillSingleRowsEl, autofillRules.single),
    education: readGroup(autofillEduRowsEl, autofillRules.education),
    work: readGroup(autofillWorkRowsEl, autofillRules.work),
    dateKeys: splitKeys(autofillDateKeysEl.value)
  };
}

chrome.storage.local.get(["autofillRules"], (data) => {
  if (data.autofillRules && typeof data.autofillRules === "object") {
    autofillRules = {
      single: data.autofillRules.single || AUTOFILL_DEFAULTS.single,
      education: data.autofillRules.education || AUTOFILL_DEFAULTS.education,
      work: data.autofillRules.work || AUTOFILL_DEFAULTS.work,
      dateKeys: data.autofillRules.dateKeys || AUTOFILL_DEFAULTS.dateKeys
    };
  }
  renderAutofillRules(autofillRules);
});

document.getElementById("saveAutofillRules").addEventListener("click", () => {
  autofillRules = readAutofillRulesFromForm();
  chrome.storage.local.set({ autofillRules }, () => {
    autofillRulesStatusEl.textContent = "Saved.";
    setTimeout(() => (autofillRulesStatusEl.textContent = ""), 2000);
  });
});

document.getElementById("resetAutofillRules").addEventListener("click", () => {
  autofillRules = JSON.parse(JSON.stringify(AUTOFILL_DEFAULTS));
  renderAutofillRules(autofillRules);
  chrome.storage.local.set({ autofillRules }, () => {
    autofillRulesStatusEl.textContent = "Reset to default and saved.";
    setTimeout(() => (autofillRulesStatusEl.textContent = ""), 2500);
  });
});

// ---- AI provider ----

const providerStatusEl = document.getElementById("providerStatus");
const localModelFieldsEl = document.getElementById("localModelFields");
const localModelUrlEl = document.getElementById("localModelUrl");
const localModelNameEl = document.getElementById("localModelName");

function updateLocalFieldsVisibility() {
  const selected = document.querySelector('input[name="aiProvider"]:checked');
  localModelFieldsEl.classList.toggle("hidden", !selected || selected.value !== "local");
}

document.querySelectorAll('input[name="aiProvider"]').forEach((input) => {
  input.addEventListener("change", updateLocalFieldsVisibility);
});

chrome.storage.local.get(["aiProvider", "localModelUrl", "localModelName"], (data) => {
  // Claude is the default for anyone who hasn't picked a provider yet - the
  // most tested of the chat-site options, and reliable regardless of local
  // hardware. Local model (Ollama) is still available for anyone who wants
  // it, just not pushed as the default - a small enough model to run on
  // modest hardware isn't reliable at the resume-generation prompt's length
  // and strictness (confirmed: it ignores the "JSON only" instruction
  // entirely at that prompt size), and a model big enough to do better is a
  // multi-gigabyte download not everyone wants or can run.
  const current = data.aiProvider || "claude";
  const match = document.querySelector(`input[name="aiProvider"][value="${current}"]`);
  if (match) match.checked = true;
  localModelUrlEl.value = data.localModelUrl || "";
  localModelNameEl.value = data.localModelName || "";
  updateLocalFieldsVisibility();
});

document.getElementById("saveProvider").addEventListener("click", () => {
  const selected = document.querySelector('input[name="aiProvider"]:checked');
  const aiProvider = selected ? selected.value : "claude";
  const localModelUrl = localModelUrlEl.value.trim();
  const localModelName = localModelNameEl.value.trim();
  chrome.storage.local.set({ aiProvider, localModelUrl, localModelName }, () => {
    providerStatusEl.textContent = "Saved.";
    setTimeout(() => (providerStatusEl.textContent = ""), 2000);
  });
});

// ---- PDF format ----

const DEFAULTS = self.DEFAULT_PDF_FORMAT;

const headingColorEl = document.getElementById("headingColor");
const linkColorEl = document.getElementById("linkColor");
const textColorEl = document.getElementById("textColor");
const metaColorEl = document.getElementById("metaColor");
const marginEl = document.getElementById("margin");
const nameSizeEl = document.getElementById("nameSize");
const headingSizeEl = document.getElementById("headingSize");
const bodySizeEl = document.getElementById("bodySize");
const contactSizeEl = document.getElementById("contactSize");
const lineSpacingEl = document.getElementById("lineSpacing");
const sectionGapEl = document.getElementById("sectionGap");
const entryGapEl = document.getElementById("entryGap");
const bulletIndentEl = document.getElementById("bulletIndent");
const ruleThicknessEl = document.getElementById("ruleThickness");
const sectionOrderListEl = document.getElementById("sectionOrderList");
const newSectionNameEl = document.getElementById("newSectionName");
const formatStatusEl = document.getElementById("formatStatus");

let sectionOrder = DEFAULTS.sectionOrder.slice();

function rgb01ToHex(rgb) {
  const toHex = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

function hexToRgb01(hex) {
  const m = hex.replace("#", "");
  const r = parseInt(m.slice(0, 2), 16) / 255;
  const g = parseInt(m.slice(2, 4), 16) / 255;
  const b = parseInt(m.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function renderSectionOrderList() {
  sectionOrderListEl.innerHTML = "";
  sectionOrder.forEach((name, i) => {
    const li = document.createElement("li");

    const span = document.createElement("span");
    span.className = "name";
    span.textContent = name;
    li.appendChild(span);

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.textContent = "↑";
    upBtn.disabled = i === 0;
    upBtn.addEventListener("click", () => {
      [sectionOrder[i - 1], sectionOrder[i]] = [sectionOrder[i], sectionOrder[i - 1]];
      renderSectionOrderList();
    });
    li.appendChild(upBtn);

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.textContent = "↓";
    downBtn.disabled = i === sectionOrder.length - 1;
    downBtn.addEventListener("click", () => {
      [sectionOrder[i + 1], sectionOrder[i]] = [sectionOrder[i], sectionOrder[i + 1]];
      renderSectionOrderList();
    });
    li.appendChild(downBtn);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", () => {
      sectionOrder.splice(i, 1);
      renderSectionOrderList();
    });
    li.appendChild(removeBtn);

    sectionOrderListEl.appendChild(li);
  });
}

document.getElementById("addSectionBtn").addEventListener("click", () => {
  const name = newSectionNameEl.value.trim().toUpperCase();
  if (!name) return;
  if (!sectionOrder.includes(name)) {
    sectionOrder.push(name);
    renderSectionOrderList();
  }
  newSectionNameEl.value = "";
});

function applyFormatToForm(format) {
  headingColorEl.value = rgb01ToHex(format.headingColor);
  linkColorEl.value = rgb01ToHex(format.linkColor);
  textColorEl.value = rgb01ToHex(format.textColor);
  metaColorEl.value = rgb01ToHex(format.metaColor);
  marginEl.value = format.margin;
  nameSizeEl.value = format.nameSize;
  headingSizeEl.value = format.headingSize;
  bodySizeEl.value = format.bodySize;
  contactSizeEl.value = format.contactSize;
  lineSpacingEl.value = format.lineSpacing;
  sectionGapEl.value = format.sectionGap;
  entryGapEl.value = format.entryGap;
  bulletIndentEl.value = format.bulletIndent;
  ruleThicknessEl.value = format.ruleThickness;
  sectionOrder = format.sectionOrder.slice();
  renderSectionOrderList();
}

function readFormatFromForm() {
  return {
    headingColor: hexToRgb01(headingColorEl.value),
    linkColor: hexToRgb01(linkColorEl.value),
    textColor: hexToRgb01(textColorEl.value),
    metaColor: hexToRgb01(metaColorEl.value),
    margin: Number(marginEl.value) || DEFAULTS.margin,
    nameSize: Number(nameSizeEl.value) || DEFAULTS.nameSize,
    headingSize: Number(headingSizeEl.value) || DEFAULTS.headingSize,
    bodySize: Number(bodySizeEl.value) || DEFAULTS.bodySize,
    contactSize: Number(contactSizeEl.value) || DEFAULTS.contactSize,
    lineSpacing: Number(lineSpacingEl.value) || DEFAULTS.lineSpacing,
    sectionGap: Number(sectionGapEl.value) || DEFAULTS.sectionGap,
    entryGap: entryGapEl.value === "" ? DEFAULTS.entryGap : Number(entryGapEl.value),
    bulletIndent: bulletIndentEl.value === "" ? DEFAULTS.bulletIndent : Number(bulletIndentEl.value),
    ruleThickness: Number(ruleThicknessEl.value) || DEFAULTS.ruleThickness,
    sectionOrder: sectionOrder.slice()
  };
}

chrome.storage.local.get(["pdfFormat"], (data) => {
  applyFormatToForm(Object.assign({}, DEFAULTS, data.pdfFormat || {}));
});

document.getElementById("saveFormat").addEventListener("click", () => {
  const format = readFormatFromForm();
  chrome.storage.local.set({ pdfFormat: format }, () => {
    formatStatusEl.textContent = "Saved.";
    setTimeout(() => (formatStatusEl.textContent = ""), 2000);
  });
});

document.getElementById("resetFormat").addEventListener("click", () => {
  applyFormatToForm(DEFAULTS);
  chrome.storage.local.set({ pdfFormat: DEFAULTS }, () => {
    formatStatusEl.textContent = "Reset to default and saved.";
    setTimeout(() => (formatStatusEl.textContent = ""), 2500);
  });
});

// ---- Best-effort master-resume text -> structured JSON, for preview only ----
// The actual parsing lives in resume-parser.js (shared with content-script.js,
// which uses it for form auto-fill matching) — this is a local heuristic (no
// AI call), so it won't be as smart as the real tailoring prompt; it exists
// purely so you can eyeball PDF format changes quickly.

const MILITARY_KEYWORDS = /\b(idf|israel defense forces|military service|reservist|reserve duty|צבא|מילואים)\b/i;

function parseMasterResumeForPreview(text, knownHeadings) {
  return self.ResumeParser.parseMasterResume(text, knownHeadings || DEFAULTS.sectionOrder);
}

// Drop military/IDF content surgically — the real tailoring prompt only
// includes it for defense-sector employers, so the generic preview should
// default to the same "safe" view. This only removes what actually matches:
// a single bullet/award line stays scoped to that line, not its whole entry
// or section, unless the entry's own identity (title/subtitle) is military.
function stripMilitaryContent(resume) {
  const matches = (s) => !!s && MILITARY_KEYWORDS.test(s);
  const sections = resume.sections
    .filter((sec) => !matches(sec.heading))
    .map((sec) => {
      if (sec.type === "entries") {
        const entries = sec.entries
          .filter((e) => !matches(e.title) && !matches(e.subtitle) && !matches(e.meta))
          .map((e) => {
            const next = { ...e };
            if (matches(next.description)) delete next.description;
            if (next.bullets) next.bullets = next.bullets.filter((b) => !matches(b));
            return next;
          });
        return { ...sec, entries };
      }
      if (sec.type === "lines") {
        const lines = sec.lines.filter((l) => !matches(`${l.label || ""} ${l.text || ""}`));
        return { ...sec, lines };
      }
      return sec;
    })
    .filter((sec) => (sec.entries && sec.entries.length) || (sec.lines && sec.lines.length));
  return { ...resume, sections };
}

document.getElementById("previewFormat").addEventListener("click", () => {
  const masterText = textarea.value.trim();
  if (!masterText) {
    formatStatusEl.textContent = "Add your master resume above first.";
    formatStatusEl.classList.add("warn");
    setTimeout(() => formatStatusEl.classList.remove("warn"), 2500);
    return;
  }
  const format = readFormatFromForm();
  const parsed = parseMasterResumeForPreview(masterText, format.sectionOrder);
  const resume = stripMilitaryContent(parsed);
  const bytes = self.renderResumeToPdfBytes(resume, format);
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank");
});

// ---- Sidebar nav scroll-spy ----
// Highlights whichever settings section is currently in view as the user
// scrolls, so the sidebar always reflects where they are on this long page.
(() => {
  const navLinks = Array.from(document.querySelectorAll(".settings-nav a"));
  const sections = navLinks
    .map((link) => document.querySelector(link.getAttribute("href")))
    .filter(Boolean);
  if (!sections.length) return;

  const setActive = (id) => {
    navLinks.forEach((link) => link.classList.toggle("active", link.getAttribute("href") === `#${id}`));
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (visible.length) setActive(visible[0].target.id);
    },
    { rootMargin: "-10% 0px -70% 0px", threshold: [0, 0.25, 0.5, 1] }
  );
  sections.forEach((s) => observer.observe(s));
  setActive(sections[0].id);
})();

self.ThemeToggle.init(document.getElementById("themeToggle"));
