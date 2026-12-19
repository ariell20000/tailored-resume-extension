const AT = self.ApplicationTracker;
const PROVIDER_LABELS = { local: "the local model", claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" };

let applications = [];
let masterResume = "";
let skillsText = "";
let providerLabel = "Claude";
let isLocalProvider = false;
let currentView = "board";
let currentDetailId = null; // null while the dialog is in "create" mode
let searchQuery = "";

const boardViewEl = document.getElementById("boardView");
const upcomingViewEl = document.getElementById("upcomingView");
const filesViewEl = document.getElementById("filesView");
const statsStripEl = document.getElementById("statsStrip");
const quotaWarningEl = document.getElementById("quotaWarning");
const searchInputEl = document.getElementById("searchInput");
const clearSearchEl = document.getElementById("clearSearch");

const dialogEl = document.getElementById("detailDialog");
const dialogTitleEl = document.getElementById("dialogTitle");
const fCompany = document.getElementById("fCompany");
const fPosition = document.getElementById("fPosition");
const fLocation = document.getElementById("fLocation");
const fSalary = document.getElementById("fSalary");
const fJobUrl = document.getElementById("fJobUrl");
const fJobCode = document.getElementById("fJobCode");
const fPriority = document.getElementById("fPriority");
const fReferral = document.getElementById("fReferral");
const fStatus = document.getElementById("fStatus");
const fDateSubmitted = document.getElementById("fDateSubmitted");
const fDateInterview = document.getElementById("fDateInterview");
const fDateFollowUp = document.getElementById("fDateFollowUp");
const fDateDeadline = document.getElementById("fDateDeadline");
const fJobDescription = document.getElementById("fJobDescription");
const fNotes = document.getElementById("fNotes");
const stageHistoryListEl = document.getElementById("stageHistoryList");
const cvStatusEl = document.getElementById("cvStatus");
const cvManualLinkWrap = document.getElementById("cvManualLinkWrap");
const cvManualLinkSelect = document.getElementById("cvManualLink");
const aiStatusEl = document.getElementById("aiStatus");
const companyResearchResultEl = document.getElementById("companyResearchResult");
const interviewPrepResultEl = document.getElementById("interviewPrepResult");

// ---- Load / persist ----

function load() {
  chrome.storage.local.get(["applications", "masterResume", "skillsText", "aiProvider"], (data) => {
    applications = Array.isArray(data.applications) ? data.applications : [];
    masterResume = data.masterResume || "";
    skillsText = data.skillsText || "";
    const provider = data.aiProvider || "claude";
    providerLabel = PROVIDER_LABELS[provider] || "Claude";
    isLocalProvider = provider === "local";
    renderAll();

    const hashMatch = location.hash.match(/#app=(.+)/);
    if (hashMatch) {
      const id = decodeURIComponent(hashMatch[1]);
      if (applications.some((a) => a.id === id)) openDetail(id);
    }
  });
}

function persist() {
  return new Promise((resolve) => chrome.storage.local.set({ applications }, resolve));
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.applications) return;
  applications = Array.isArray(changes.applications.newValue) ? changes.applications.newValue : [];
  renderAll();
});

// ---- View switching ----

document.querySelectorAll(".view-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".view-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    currentView = tab.dataset.view;
    [boardViewEl, upcomingViewEl, filesViewEl].forEach((v) => (v.hidden = true));
    ({ board: boardViewEl, upcoming: upcomingViewEl, files: filesViewEl }[currentView]).hidden = false;
    renderAll();
  });
});

// ---- Search ----
// Filters by company/position/location so you can jump straight to one
// application (e.g. to change its status or edit a field) instead of
// hunting across board columns - stats stay computed off the full list so
// the counts don't lie while you're mid-search.
searchInputEl.addEventListener("input", () => {
  searchQuery = searchInputEl.value.trim().toLowerCase();
  clearSearchEl.hidden = !searchQuery;
  renderAll();
});
clearSearchEl.addEventListener("click", () => {
  searchQuery = "";
  searchInputEl.value = "";
  clearSearchEl.hidden = true;
  renderAll();
  searchInputEl.focus();
});

function matchesSearch(app) {
  if (!searchQuery) return true;
  return [app.company, app.position, app.location].some((v) => (v || "").toLowerCase().includes(searchQuery));
}

function visibleApplications() {
  return searchQuery ? applications.filter(matchesSearch) : applications;
}

function renderAll() {
  renderStats();
  renderQuotaWarning();
  if (currentView === "board") renderBoard();
  else if (currentView === "upcoming") renderUpcoming();
  else renderFiles();
}

function renderStats() {
  const counts = {};
  AT.STATUSES.forEach((s) => (counts[s] = 0));
  applications.forEach((a) => {
    if (counts[a.status] != null) counts[a.status]++;
  });
  statsStripEl.textContent = "";
  AT.STATUSES.forEach((s) => {
    const chip = document.createElement("span");
    chip.className = "stat-chip";
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = AT.STATUS_COLORS[s] || "#999";
    const b = document.createElement("b");
    b.textContent = String(counts[s]);
    chip.appendChild(dot);
    chip.appendChild(b);
    chip.appendChild(document.createTextNode(" " + AT.STATUS_LABELS[s]));
    statsStripEl.appendChild(chip);
  });
}

function renderQuotaWarning() {
  if (!chrome.storage.local.getBytesInUse) return;
  chrome.storage.local.getBytesInUse(null, (bytes) => {
    const QUOTA = 10 * 1024 * 1024;
    if (bytes > QUOTA * 0.8) {
      quotaWarningEl.hidden = false;
      quotaWarningEl.textContent = `Extension storage is ${Math.round(
        (bytes / QUOTA) * 100
      )}% full. Consider deleting old rejected/withdrawn applications to free up space.`;
    } else {
      quotaWarningEl.hidden = true;
    }
  });
}

// ---- Board view ----

function renderBoard() {
  boardViewEl.textContent = "";
  AT.STATUSES.forEach((status) => {
    const color = AT.STATUS_COLORS[status] || "#999";
    const col = document.createElement("div");
    col.className = "board-column";
    col.style.setProperty("--status-color", color);

    const head = document.createElement("div");
    head.className = "board-column-head";
    const list = visibleApplications()
      .filter((a) => a.status === status)
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    head.innerHTML = `<span><span class="dot"></span>${AT.STATUS_LABELS[status]}</span><span class="count">${list.length}</span>`;
    col.appendChild(head);

    const cardsWrap = document.createElement("div");
    cardsWrap.className = "board-column-cards";

    if (!list.length) {
      const hint = document.createElement("div");
      hint.className = "empty-hint";
      hint.textContent = searchQuery ? "No matches here." : "No applications.";
      cardsWrap.appendChild(hint);
    }

    list.forEach((app) => cardsWrap.appendChild(buildCard(app)));
    col.appendChild(cardsWrap);
    boardViewEl.appendChild(col);

    // Drag-and-drop: dropping a card on a column moves it to that status -
    // the per-card <select> (below) stays as the keyboard/accessible/mobile
    // way to do the same thing, this is just a faster shortcut for mouse use.
    col.addEventListener("dragover", (e) => {
      e.preventDefault();
      col.classList.add("drag-over");
    });
    col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
    col.addEventListener("drop", (e) => {
      e.preventDefault();
      col.classList.remove("drag-over");
      const appId = e.dataTransfer.getData("text/plain");
      if (appId) changeStatus(appId, status);
    });
  });
}

function buildCard(app) {
  const card = document.createElement("div");
  card.className = "app-card";
  card.style.setProperty("--status-color", AT.STATUS_COLORS[app.status] || "#999");
  card.draggable = true;

  const company = document.createElement("div");
  company.className = "company";
  company.textContent = app.company || "(No company)";
  const position = document.createElement("div");
  position.className = "position";
  position.textContent = app.position || "(No position)";

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.innerHTML = `<span>${app.location || ""}</span><span>${(app.dates && app.dates.submitted) || ""}</span>`;

  const select = document.createElement("select");
  select.className = "status-select";
  AT.STATUSES.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = AT.STATUS_LABELS[s];
    if (s === app.status) opt.selected = true;
    select.appendChild(opt);
  });
  select.addEventListener("click", (e) => e.stopPropagation());
  select.addEventListener("change", () => changeStatus(app.id, select.value));

  card.appendChild(company);
  card.appendChild(position);
  card.appendChild(meta);
  card.appendChild(select);
  card.addEventListener("click", () => openDetail(app.id));

  card.addEventListener("dragstart", (e) => {
    card.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", app.id);
  });
  card.addEventListener("dragend", () => card.classList.remove("dragging"));

  return card;
}

async function changeStatus(id, newStatus) {
  const app = applications.find((a) => a.id === id);
  if (!app || app.status === newStatus) return;
  app.status = newStatus;
  app.updatedAt = new Date().toISOString();
  app.stageHistory = app.stageHistory || [];
  app.stageHistory.push({ status: newStatus, at: app.updatedAt, note: "" });
  await persist();
  renderAll();
}

// ---- Upcoming view ----

function renderUpcoming() {
  upcomingViewEl.textContent = "";
  const today = new Date().toISOString().slice(0, 10);
  const weekAhead = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const events = [];
  visibleApplications().forEach((app) => {
    const dates = app.dates || {};
    [
      ["interview", "Interview"],
      ["followUp", "Follow-up"],
      ["responseDeadline", "Response deadline"]
    ].forEach(([key, label]) => {
      if (dates[key] && dates[key] >= today) {
        events.push({ appId: app.id, company: app.company, position: app.position, label, date: dates[key] });
      }
    });
  });
  events.sort((a, b) => a.date.localeCompare(b.date));

  const groups = [
    { title: "Today", items: events.filter((e) => e.date === today) },
    { title: "This week", items: events.filter((e) => e.date > today && e.date <= weekAhead) },
    { title: "Later", items: events.filter((e) => e.date > weekAhead) }
  ];

  if (!events.length) {
    const hint = document.createElement("div");
    hint.className = "empty-hint";
    hint.textContent = searchQuery
      ? "No matching applications with upcoming dates."
      : "No upcoming interviews, follow-ups, or deadlines tracked.";
    upcomingViewEl.appendChild(hint);
    return;
  }

  groups.forEach((group) => {
    if (!group.items.length) return;
    const wrap = document.createElement("div");
    wrap.className = "upcoming-group";
    const h = document.createElement("h3");
    h.textContent = group.title;
    wrap.appendChild(h);
    group.items.forEach((e) => {
      const item = document.createElement("div");
      item.className = "upcoming-item";
      item.innerHTML = `<span>${e.label} - ${e.company} (${e.position})</span><span class="date">${e.date}</span>`;
      item.addEventListener("click", () => openDetail(e.appId));
      wrap.appendChild(item);
    });
    upcomingViewEl.appendChild(wrap);
  });
}

// ---- Files view ----

function renderFiles() {
  filesViewEl.textContent = "";
  const table = document.createElement("table");
  table.className = "files-table";
  table.innerHTML = "<thead><tr><th>Company</th><th>Position</th><th>Status</th><th>CV file</th></tr></thead>";
  const tbody = document.createElement("tbody");
  visibleApplications().forEach((app) => {
    const tr = document.createElement("tr");
    const cvLabel = (app.cv && (app.cv.linkedManually || app.cv.matchedFile)) || "Not linked yet";
    tr.innerHTML = `<td>${app.company || ""}</td><td>${app.position || ""}</td><td>${AT.STATUS_LABELS[app.status] || app.status}</td><td>${cvLabel}</td>`;
    tr.style.cursor = "pointer";
    tr.addEventListener("click", () => openDetail(app.id));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  filesViewEl.appendChild(table);
}

// ---- Detail / create dialog ----

AT.STATUSES.forEach((s) => {
  const opt = document.createElement("option");
  opt.value = s;
  opt.textContent = AT.STATUS_LABELS[s];
  fStatus.appendChild(opt);
});

function openDetail(id) {
  currentDetailId = id || null;
  const app = id ? applications.find((a) => a.id === id) : null;

  dialogTitleEl.textContent = app ? `${app.company} - ${app.position}` : "New application";

  fCompany.value = (app && app.company) || "";
  fPosition.value = (app && app.position) || "";
  fLocation.value = (app && app.location) || "";
  fSalary.value = (app && app.salaryRange) || "";
  fJobUrl.value = (app && app.jobUrl) || "";
  fJobCode.value = (app && app.jobCode) || "";
  fPriority.value = (app && app.priority) || "normal";
  fReferral.checked = !!(app && app.referral);
  fStatus.value = (app && app.status) || "saved";
  const dates = (app && app.dates) || {};
  fDateSubmitted.value = dates.submitted || "";
  fDateInterview.value = dates.interview || "";
  fDateFollowUp.value = dates.followUp || "";
  fDateDeadline.value = dates.responseDeadline || "";
  fJobDescription.value = (app && app.jobDescription) || "";
  fNotes.value = (app && app.notes) || "";

  stageHistoryListEl.textContent = "";
  ((app && app.stageHistory) || []).forEach((entry) => {
    const li = document.createElement("li");
    li.textContent = `${AT.STATUS_LABELS[entry.status] || entry.status} - ${new Date(entry.at).toLocaleString()}`;
    stageHistoryListEl.appendChild(li);
  });

  cvStatusEl.textContent = app
    ? describeCvStatus(app)
    : "Save the application first, then link its CV.";
  cvManualLinkWrap.hidden = true;
  cvManualLinkSelect.textContent = "";

  aiStatusEl.textContent = "";
  renderAiResults(app);

  document.getElementById("deleteApplication").hidden = !app;
  document.getElementById("refreshCvLink").disabled = !app;
  document.getElementById("researchCompanyBtn").disabled = !app;
  document.getElementById("prepInterviewBtn").disabled = !app;

  dialogEl.showModal();

  // Look up a CV match automatically on open rather than making the user
  // know to click "Refresh" first - cheap (one local native-host round
  // trip), and never overwrites a manual link (refreshCvForApplication only
  // ever touches matchedFile/matchType).
  if (app) refreshCvForApplication(app);
}

document.getElementById("newApplication").addEventListener("click", () => openDetail(null));

// ---- Import (e.g. a one-time migration from a previous tracker) ----
// Expects a JSON file containing an array of application-record-shaped
// objects (see application-tracker.js's buildApplicationRecord for the
// shape) - deliberately NOT prescriptive about where it came from, so this
// also works as a plain backup/restore mechanism later. Records that match
// (company + position, same rule as popup dedupe/CV matching) an application
// already being tracked are skipped rather than overwritten, so re-running
// an import - or importing after manually adding a few of the same
// applications - never clobbers newer local edits/CV links. Records whose
// id already exists are skipped too, making a repeat import of the same
// file a safe no-op.
const importFileInput = document.getElementById("importFileInput");
const importStatusEl = document.getElementById("importStatus");

document.getElementById("importApplications").addEventListener("click", () => importFileInput.click());

importFileInput.addEventListener("change", async () => {
  const file = importFileInput.files[0];
  importFileInput.value = "";
  if (!file) return;

  importStatusEl.textContent = "Importing...";
  try {
    const text = await file.text();
    const incoming = JSON.parse(text);
    if (!Array.isArray(incoming)) throw new Error("File must contain a JSON array of applications.");

    const existingIds = new Set(applications.map((a) => a.id));
    let imported = 0;
    let skipped = 0;

    for (const record of incoming) {
      if (!record || typeof record !== "object" || !record.company || !record.position) {
        skipped++;
        continue;
      }
      if (existingIds.has(record.id) || AT.findMatchingApplication(applications, record)) {
        skipped++;
        continue;
      }
      applications.push(record);
      existingIds.add(record.id);
      imported++;
    }

    await persist();
    renderAll();
    importStatusEl.textContent = `Imported ${imported} application(s)${skipped ? `, skipped ${skipped} already tracked or invalid` : ""}.`;
  } catch (err) {
    importStatusEl.textContent = `Import failed: ${(err && err.message) || err}`;
  }
});
document.getElementById("closeDialog").addEventListener("click", () => dialogEl.close());
document.getElementById("cancelDialog").addEventListener("click", () => dialogEl.close());

// Click-outside-to-close: a native <dialog>'s own element covers the content
// box (the backdrop is a separate pseudo-element), so a click that lands on
// dialogEl itself but outside its rendered content rect is a backdrop click -
// standard way to detect this without a separate full-screen overlay div.
dialogEl.addEventListener("click", (e) => {
  if (e.target !== dialogEl) return; // click landed on content inside the dialog, not the backdrop
  const rect = dialogEl.getBoundingClientRect();
  const inside =
    e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
  if (!inside) dialogEl.close();
});
dialogEl.addEventListener("close", () => {
  history.replaceState(null, "", location.pathname);
});

document.getElementById("saveApplication").addEventListener("click", async () => {
  if (!fCompany.value.trim() || !fPosition.value.trim()) {
    alert("Company and position are required.");
    return;
  }

  const now = new Date().toISOString();
  let app = currentDetailId ? applications.find((a) => a.id === currentDetailId) : null;
  const statusChanged = app ? app.status !== fStatus.value : false;

  if (!app) {
    app = AT.buildApplicationRecord({
      company: fCompany.value,
      position: fPosition.value,
      jobUrl: fJobUrl.value,
      jobDescription: fJobDescription.value,
      source: "manual",
      location: fLocation.value
    });
    app.status = fStatus.value;
    app.stageHistory = [{ status: fStatus.value, at: now, note: "" }];
    applications.push(app);
  } else {
    app.company = fCompany.value.trim();
    app.companyNormalized = AT.normalizeCompanyName(app.company);
    app.position = fPosition.value.trim();
    app.location = fLocation.value.trim();
    const { text: jobDescription, truncated } = AT.truncateJobDescription(fJobDescription.value);
    app.jobDescription = jobDescription;
    app.jobDescriptionTruncated = truncated;
    if (statusChanged) {
      app.status = fStatus.value;
      app.stageHistory = app.stageHistory || [];
      app.stageHistory.push({ status: fStatus.value, at: now, note: "" });
    }
  }

  app.salaryRange = fSalary.value.trim();
  app.jobUrl = fJobUrl.value.trim();
  app.jobCode = fJobCode.value.trim();
  app.priority = fPriority.value;
  app.referral = fReferral.checked;
  app.notes = fNotes.value;
  app.dates = {
    submitted: fDateSubmitted.value || null,
    interview: fDateInterview.value || null,
    followUp: fDateFollowUp.value || null,
    responseDeadline: fDateDeadline.value || null
  };
  app.updatedAt = now;

  await persist();
  renderAll();
  dialogEl.close();
});

document.getElementById("deleteApplication").addEventListener("click", async () => {
  if (!currentDetailId) return;
  if (!confirm("Delete this application? This can't be undone.")) return;
  applications = applications.filter((a) => a.id !== currentDetailId);
  await persist();
  renderAll();
  dialogEl.close();
});

// ---- CV linkage ----

function describeCvStatus(app) {
  if (app.cv && app.cv.linkedManually) return `Linked manually: ${app.cv.linkedManually}`;
  if (app.cv && app.cv.matchedFile) {
    return `${app.cv.matchType === "exact" ? "Matched" : "Best guess match"}: ${app.cv.matchedFile} (open it from your CVs folder)`;
  }
  return "Not linked yet - click Refresh to look for a matching saved CV.";
}

// Looks up and applies the best CV match for an application against the
// native host's index.json, updating the record and the detail panel's CV
// section. Shared by the manual "Refresh" button and the automatic
// lookup openDetail() runs whenever the panel opens (see below) - a user
// shouldn't have to know to click a button just to see whether a CV is
// already linked.
async function refreshCvForApplication(app) {
  cvStatusEl.textContent = "Checking your local CVs folder...";
  const response = await new Promise((resolve) => chrome.runtime.sendMessage({ type: "LIST_CV_INDEX" }, resolve));

  if (!response || !response.ok) {
    app.cv = app.cv || {};
    app.cv.matchType = "unavailable";
    await persist();
    cvStatusEl.textContent =
      "Automatic folder CV linking is off (the optional Windows save helper isn't set up). You can still track applications, dates, and notes normally.";
    return;
  }

  const entries = response.entries || [];
  let match = entries.find((e) => e.applicationId === app.id);
  let matchType = match ? "exact" : null;
  if (!match) {
    const best = AT.findBestCvMatch(entries, app);
    match = best ? best.entry : null;
    matchType = best ? (best.exact ? "exact" : "fuzzy") : null;
  }

  app.cv = app.cv || {};
  app.cv.matchedFile = match ? match.file : null;
  app.cv.matchType = matchType;
  await persist();
  cvStatusEl.textContent = describeCvStatus(app);

  cvManualLinkWrap.hidden = entries.length === 0;
  cvManualLinkSelect.textContent = "";
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.textContent = "(auto-matched result above)";
  cvManualLinkSelect.appendChild(noneOpt);
  entries.forEach((e) => {
    const opt = document.createElement("option");
    opt.value = e.file;
    opt.textContent = `${e.company} - ${e.position} (${e.date})`;
    if (app.cv.linkedManually === e.file) opt.selected = true;
    cvManualLinkSelect.appendChild(opt);
  });
}

document.getElementById("refreshCvLink").addEventListener("click", () => {
  if (!currentDetailId) return;
  const app = applications.find((a) => a.id === currentDetailId);
  if (app) refreshCvForApplication(app);
});

cvManualLinkSelect.addEventListener("change", async () => {
  if (!currentDetailId) return;
  const app = applications.find((a) => a.id === currentDetailId);
  if (!app) return;
  app.cv = app.cv || {};
  app.cv.linkedManually = cvManualLinkSelect.value || null;
  await persist();
  cvStatusEl.textContent = describeCvStatus(app);
});

// ---- AI company research / interview prep ----

function buildCompanyResearchPrompt(app) {
  return `You are helping me quickly get up to speed on a company before applying or interviewing there. You do not have live internet access in this conversation - answer from your general knowledge only, and clearly flag anything you're unsure about rather than inventing specifics.

Company: ${app.company}
Position: ${app.position}
${app.jobDescription ? `\n=== JOB DESCRIPTION ===\n${app.jobDescription}\n` : ""}
Reply with ONLY a single fenced code block containing valid JSON, nothing before or after it, in this exact shape:
\`\`\`json
{ "summary": "2-3 sentence overview of what the company does", "cultureNotes": "known culture/values, or 'not confidently known'", "recentNews": "any notable recent developments you're aware of, or 'not confidently known'", "sourcesNote": "a short reminder that this is general knowledge, not live research - verify independently" }
\`\`\`
`;
}

function buildInterviewPrepPrompt(app, resume, skills) {
  const skillsBlock = skills && skills.trim() ? `\n\n=== SKILLS ===\n${skills}` : "";
  return `You are helping me prepare for an interview, using my master resume as the source of truth about my own background.

Company: ${app.company}
Position: ${app.position}
${app.jobDescription ? `\n=== JOB DESCRIPTION ===\n${app.jobDescription}\n` : ""}
=== MASTER RESUME ===
${resume}${skillsBlock}

Reply with ONLY a single fenced code block containing valid JSON, nothing before or after it, in this exact shape:
\`\`\`json
{ "roleExpectations": "what this role likely expects day to day", "likelyQuestions": ["question 1", "question 2", "question 3"], "prepTips": "how to use my actual background from the resume above to prepare strong, specific answers" }
\`\`\`
`;
}

function renderAiResults(app) {
  companyResearchResultEl.textContent = "";
  interviewPrepResultEl.textContent = "";
  const prep = app && app.aiPrep;
  if (prep && prep.companyResearch) {
    const r = prep.companyResearch;
    companyResearchResultEl.textContent = `Company research:\n${r.summary || ""}\n\nCulture: ${r.cultureNotes || ""}\n\nRecent news: ${r.recentNews || ""}\n\n${r.sourcesNote || ""}`;
  }
  if (prep && prep.interviewPrep) {
    const r = prep.interviewPrep;
    const questions = Array.isArray(r.likelyQuestions) ? r.likelyQuestions.map((q) => `- ${q}`).join("\n") : "";
    interviewPrepResultEl.textContent = `Interview prep:\nRole expectations: ${r.roleExpectations || ""}\n\nLikely questions:\n${questions}\n\nPrep tips: ${r.prepTips || ""}`;
  }
}

document.getElementById("researchCompanyBtn").addEventListener("click", async () => {
  if (!currentDetailId) return;
  const app = applications.find((a) => a.id === currentDetailId);
  if (!app) return;

  const prompt = buildCompanyResearchPrompt(app);
  if (!isLocalProvider) {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch (err) {
      // Non-essential backup copy; ignore failures.
    }
  }
  aiStatusEl.textContent = isLocalProvider
    ? "Asking the local model..."
    : `Prompt copied. Opening ${providerLabel} - paste (Ctrl+V) and press Enter there.`;

  chrome.runtime.sendMessage({ type: "RESEARCH_COMPANY", prompt, applicationId: app.id }, (response) => {
    if (chrome.runtime.lastError || !response || !response.ok) {
      const errMsg = (response && response.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
      aiStatusEl.textContent = errMsg ? `Failed to start: ${errMsg}` : "Failed to start.";
      return;
    }
    aiStatusEl.textContent = response.local
      ? "Running in the background - a notification will confirm when research is ready."
      : `${providerLabel} is open - paste (Ctrl+V) and press Enter there. A notification will confirm when research is ready.`;
  });
});

document.getElementById("prepInterviewBtn").addEventListener("click", async () => {
  if (!currentDetailId) return;
  const app = applications.find((a) => a.id === currentDetailId);
  if (!app) return;

  const prompt = buildInterviewPrepPrompt(app, masterResume, skillsText);
  if (!isLocalProvider) {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch (err) {
      // Non-essential backup copy; ignore failures.
    }
  }
  aiStatusEl.textContent = isLocalProvider
    ? "Asking the local model..."
    : `Prompt copied. Opening ${providerLabel} - paste (Ctrl+V) and press Enter there.`;

  chrome.runtime.sendMessage({ type: "PREP_INTERVIEW", prompt, applicationId: app.id }, (response) => {
    if (chrome.runtime.lastError || !response || !response.ok) {
      const errMsg = (response && response.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
      aiStatusEl.textContent = errMsg ? `Failed to start: ${errMsg}` : "Failed to start.";
      return;
    }
    aiStatusEl.textContent = response.local
      ? "Running in the background - a notification will confirm when prep is ready."
      : `${providerLabel} is open - paste (Ctrl+V) and press Enter there. A notification will confirm when prep is ready.`;
  });
});

self.ThemeToggle.init(document.getElementById("themeToggle"));

load();
