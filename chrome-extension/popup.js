const jdEl = document.getElementById("jd");
const jdSourceEl = document.getElementById("jdSource");
const resumeStatusEl = document.getElementById("resumeStatus");
const onboardingCardEl = document.getElementById("onboardingCard");
const onboardingOpenBtn = document.getElementById("onboardingOpenSettings");
const genStatusEl = document.getElementById("genStatus");
const generateBtn = document.getElementById("generate");

let masterResume = "";
let skillsText = "";
let lastTabTitle = "";
let tailoringRules = self.DEFAULT_TAILORING_RULES;

const PROVIDER_LABELS = { local: "the local model", claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" };
let providerLabel = "Claude";
let isLocalProvider = false;
chrome.storage.local.get(["aiProvider", "tailoringRules", "skillsText"], (data) => {
  const provider = data.aiProvider || "claude";
  providerLabel = PROVIDER_LABELS[provider] || "Claude";
  isLocalProvider = provider === "local";
  if (data.tailoringRules && data.tailoringRules.trim()) tailoringRules = data.tailoringRules;
  skillsText = data.skillsText || "";
});

// buildPrompt/buildRelevancePrompt live in prompt-builders.js now (shared
// with background.js's keyboard-shortcut handlers, which can't reach into
// this file's closures since they run without the popup open).
function buildPrompt(resume, jobDescription, skills) {
  return self.PromptBuilders.buildPrompt(resume, jobDescription, skills, tailoringRules);
}

function buildSkillsRankingPrompt(resume, skills, jobDescription) {
  return `Based on my master resume${skills && skills.trim() ? " and the separate skills list below" : ""} and the job description below, give me a simple ordered list of my skills — most relevant to this specific job first.

Rules:
- Only include skills that actually appear in my master resume${skills && skills.trim() ? " or skills list" : ""} below — don't invent or add anything that isn't there.
- Order strictly by relevance to this job description, most relevant first.
- Reply with ONLY a plain numbered list of skill names, one per line — no categories, no commentary, no explanation, no code block, no JSON.

=== MASTER RESUME ===
${resume}
${skills && skills.trim() ? `\n=== SKILLS ===\n${skills}\n` : ""}
=== JOB DESCRIPTION ===
${jobDescription}
`;
}

function buildRelevancePrompt(resume, skills, positions) {
  return self.PromptBuilders.buildRelevancePrompt(resume, skills, positions);
}

function buildOpenQuestionsPrompt(resume, skills, jobDescription, questions) {
  const skillsBlock = skills && skills.trim() ? `\n\n=== SKILLS ===\n${skills}` : "";
  const jdBlock = jobDescription && jobDescription.trim() ? `\n\n=== JOB DESCRIPTION ===\n${jobDescription}` : "";
  return `You are helping me answer open-ended questions on a job application, using my master resume as the source of truth.

I will give you my MASTER RESUME${skills && skills.trim() ? ", a separate SKILLS list," : ""}${jobDescription && jobDescription.trim() ? ", the JOB DESCRIPTION I'm applying to," : ""} and a JSON array of open-ended text questions from the application form (each has an "id", a "label" — the exact question/prompt text — and optionally a "maxLength" character limit).

For each question, write a natural, first-person answer as if I'm writing it myself:
- Ground every claim in my master resume — don't invent specific accomplishments, employers, numbers, or skills that aren't there. General enthusiasm/motivation framing is fine even if not literally in the resume, but don't fabricate facts.
- If a job description is given, tailor the answer to it (what draws me to this role/company, which of my real experience is most relevant) without being generic filler.
- Match the tone and length to the question — a "why do you want to work here" answer should read like a short, genuine paragraph; a one-line factual question should get a short, direct answer. Don't pad for length.
- Respect "maxLength" strictly if given — stay under that character count.
- Write in plain first-person prose, no bullet points, no markdown, no surrounding quotation marks.

Reply with ONLY a single fenced code block containing a valid JSON object mapping question "id" -> answer string, nothing before or after it. Omit any question you can't reasonably answer from the resume rather than inventing content.

Example shape:
\`\`\`json
{ "q0": "Answer text for q0", "q1": "Answer text for q1" }
\`\`\`

=== MASTER RESUME ===
${resume}${skillsBlock}${jdBlock}

=== QUESTIONS ===
${JSON.stringify(questions, null, 2)}
`;
}

function setResumeStatus() {
  chrome.storage.local.get(["masterResume"], (data) => {
    masterResume = data.masterResume || "";
    if (!masterResume.trim()) {
      resumeStatusEl.textContent = "";
      resumeStatusEl.classList.remove("warn");
      if (onboardingCardEl) onboardingCardEl.hidden = false;
      generateBtn.disabled = true;
    } else {
      if (onboardingCardEl) onboardingCardEl.hidden = true;
      resumeStatusEl.textContent = `Master resume loaded (${masterResume.length.toLocaleString()} characters).`;
      resumeStatusEl.classList.remove("warn");
      generateBtn.disabled = false;
    }
  });
}

async function extractFromActiveTab() {
  jdEl.value = "";
  jdSourceEl.textContent = "Extracting...";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      jdSourceEl.textContent = "No active tab found. Paste the job description manually.";
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_JD" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        jdSourceEl.textContent =
          "Couldn't read this page (unsupported page). Paste the job description manually.";
        return;
      }
      jdEl.value = response.text || "";
      lastTabTitle = tab.title || "";
      jdSourceEl.textContent = response.text
        ? `Extracted from ${response.source} (${tab.title || tab.url})`
        : "No text found on this page. Paste the job description manually.";
    });
  } catch (err) {
    jdSourceEl.textContent = "Extraction failed. Paste the job description manually.";
  }
}

document.getElementById("editResume").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

if (onboardingOpenBtn) {
  onboardingOpenBtn.addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });
}

document.getElementById("reextract").addEventListener("click", extractFromActiveTab);

generateBtn.addEventListener("click", async () => {
  const jobDescription = jdEl.value.trim();
  if (!masterResume.trim()) {
    genStatusEl.textContent = "Add your master resume first.";
    genStatusEl.classList.add("warn");
    return;
  }
  if (!jobDescription) {
    genStatusEl.textContent = "Job description is empty — paste one in the box above.";
    genStatusEl.classList.add("warn");
    return;
  }

  const prompt = buildPrompt(masterResume, jobDescription, skillsText);

  if (!isLocalProvider) {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch (err) {
      // Non-essential backup copy; ignore failures.
    }
  }

  generateBtn.disabled = true;
  genStatusEl.textContent = isLocalProvider
    ? "Generating with the local model..."
    : `Prompt copied. Opening ${providerLabel} — paste (Ctrl+V / Cmd+V) and press Enter.`;
  genStatusEl.classList.remove("warn");
  genStatusEl.classList.add("ok");

  chrome.runtime.sendMessage(
    { type: "GENERATE_RESUME", prompt, filenameHint: lastTabTitle },
    (response) => {
      generateBtn.disabled = false;
      if (chrome.runtime.lastError || !response || !response.ok) {
        const errMsg = (response && response.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
        genStatusEl.textContent = errMsg ? `Failed to start: ${errMsg}` : "Failed to start.";
        genStatusEl.classList.add("warn");
        return;
      }
      // This only confirms generation started — the actual work (waiting for
      // your paste+send and a reply, or the local model's response) happens
      // after this and finishes with a notification, not a response here.
      genStatusEl.textContent = response.local
        ? "Running in the background — a notification will confirm when the PDF is ready."
        : `${providerLabel} is open — paste (Ctrl+V / Cmd+V) and press Enter there. A notification will confirm when the PDF is ready.`;
    }
  );
});

const listSkillsBtn = document.getElementById("listSkills");
const skillsListStatusEl = document.getElementById("skillsListStatus");

listSkillsBtn.addEventListener("click", async () => {
  const jobDescription = jdEl.value.trim();
  if (!masterResume.trim()) {
    skillsListStatusEl.textContent = "Add your master resume first.";
    skillsListStatusEl.classList.add("warn");
    return;
  }
  if (!jobDescription) {
    skillsListStatusEl.textContent = "Job description is empty — paste one in the box above.";
    skillsListStatusEl.classList.add("warn");
    return;
  }

  const prompt = buildSkillsRankingPrompt(masterResume, skillsText, jobDescription);

  listSkillsBtn.disabled = true;
  skillsListStatusEl.classList.remove("warn");
  skillsListStatusEl.classList.add("ok");

  if (isLocalProvider) {
    skillsListStatusEl.textContent = "Asking the local model...";
    chrome.runtime.sendMessage({ type: "LOCAL_TEXT_PROMPT", prompt }, (response) => {
      listSkillsBtn.disabled = false;
      if (chrome.runtime.lastError || !response || !response.ok) {
        const errMsg = (response && response.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
        skillsListStatusEl.textContent = errMsg || "Failed to reach the local model.";
        skillsListStatusEl.classList.add("warn");
        return;
      }
      skillsListStatusEl.textContent = "Done — see the list below.";
      alert(response.text);
    });
    return;
  }

  try {
    await navigator.clipboard.writeText(prompt);
  } catch (err) {
    // Non-essential backup copy; ignore failures.
  }

  skillsListStatusEl.textContent = `Prompt copied. Opening ${providerLabel} — paste (Ctrl+V) and press Enter there to see your ranked skills.`;

  chrome.runtime.sendMessage({ type: "OPEN_AI_TAB" }, (response) => {
    listSkillsBtn.disabled = false;
    if (chrome.runtime.lastError || !response || !response.ok) {
      const errMsg = (response && response.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
      skillsListStatusEl.textContent = errMsg ? `Failed to open ${providerLabel}: ${errMsg}` : `Failed to open ${providerLabel}.`;
      skillsListStatusEl.classList.add("warn");
    }
  });
});

const autofillBtn = document.getElementById("autofillForm");
const autofillStatusEl = document.getElementById("autofillStatus");

autofillBtn.addEventListener("click", async () => {
  if (!masterResume.trim()) {
    autofillStatusEl.textContent = "Add your master resume first.";
    autofillStatusEl.classList.add("warn");
    return;
  }

  autofillBtn.disabled = true;
  autofillStatusEl.classList.remove("warn", "ok");
  autofillStatusEl.textContent = "Filling in the form...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("No active tab found.");

    // Scanning is synchronous in the content script, so a real reply should
    // land almost instantly — bound the wait so a pathological page (huge
    // DOM, or a content script that never got injected) fails fast with a
    // clear message instead of leaving the button stuck on "Filling in...".
    const response = await Promise.race([
      new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, { type: "AUTOFILL_NOW", masterResume, skillsText }, (r) => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(r);
        });
      }),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: "timeout" }), 15000))
    ]);

    if (response && response.error === "timeout") {
      throw new Error(
        "Timed out after 15s — this page may have an unusually large/complex form, or the extension needs to be reloaded (chrome://extensions) after this update."
      );
    }
    if (!response || !response.ok) {
      throw new Error((response && response.error) || "Couldn't read this page (unsupported page).");
    }

    autofillBtn.disabled = false;
    if (response.filled > 0) {
      autofillStatusEl.classList.add("ok");
      autofillStatusEl.textContent = `Filled ${response.filled} of ${response.scanned} empty field(s) from your master resume.`;
    } else {
      autofillStatusEl.textContent = `No fields could be confidently matched (scanned ${response.scanned}).`;
    }
  } catch (err) {
    autofillBtn.disabled = false;
    autofillStatusEl.textContent = String((err && err.message) || err);
    autofillStatusEl.classList.add("warn");
  }
});

const relevanceBtn = document.getElementById("checkRelevance");
const relevanceStatusEl = document.getElementById("relevanceStatus");

relevanceBtn.addEventListener("click", async () => {
  if (!masterResume.trim()) {
    relevanceStatusEl.textContent = "Add your master resume first.";
    relevanceStatusEl.classList.add("warn");
    return;
  }

  relevanceBtn.disabled = true;
  relevanceStatusEl.classList.remove("warn", "ok");
  relevanceStatusEl.textContent = "Scanning the page for position(s)...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("No active tab found.");

    const extractResponse = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_POSITIONS" }, (r) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(r);
      });
    });

    if (!extractResponse || !extractResponse.ok) {
      throw new Error((extractResponse && extractResponse.error) || "Couldn't read this page (unsupported page).");
    }
    if (!extractResponse.positions || !extractResponse.positions.length) {
      relevanceStatusEl.textContent = "No positions found on this page.";
      relevanceBtn.disabled = false;
      return;
    }

    const prompt = buildRelevancePrompt(masterResume, skillsText, extractResponse.positions);
    if (!isLocalProvider) {
      try {
        await navigator.clipboard.writeText(prompt);
      } catch (err) {
        // Non-essential backup copy; ignore failures.
      }
    }

    relevanceStatusEl.classList.add("ok");
    relevanceStatusEl.textContent = isLocalProvider
      ? `Found ${extractResponse.positions.length} position(s). Checking with the local model...`
      : `Found ${extractResponse.positions.length} position(s). Prompt copied — opening ${providerLabel}, paste (Ctrl+V) and press Enter there.`;

    chrome.runtime.sendMessage(
      { type: "CHECK_RELEVANCE", prompt, sourceTabId: tab.id, mode: extractResponse.mode },
      (response) => {
        relevanceBtn.disabled = false;
        if (chrome.runtime.lastError || !response || !response.ok) {
          const errMsg = (response && response.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
          relevanceStatusEl.textContent = errMsg ? `Failed to start: ${errMsg}` : "Failed to start.";
          relevanceStatusEl.classList.add("warn");
          return;
        }
        relevanceStatusEl.textContent = response.local
          ? "Running in the background — a notification will confirm when positions are marked."
          : `${providerLabel} is open — paste (Ctrl+V) and press Enter there. A notification will confirm when positions are marked.`;
      }
    );
  } catch (err) {
    relevanceBtn.disabled = false;
    relevanceStatusEl.textContent = String((err && err.message) || err);
    relevanceStatusEl.classList.add("warn");
  }
});

const answerQuestionsBtn = document.getElementById("answerQuestions");
const answerQuestionsStatusEl = document.getElementById("answerQuestionsStatus");

answerQuestionsBtn.addEventListener("click", async () => {
  if (!masterResume.trim()) {
    answerQuestionsStatusEl.textContent = "Add your master resume first.";
    answerQuestionsStatusEl.classList.add("warn");
    return;
  }

  answerQuestionsBtn.disabled = true;
  answerQuestionsStatusEl.classList.remove("warn", "ok");
  answerQuestionsStatusEl.textContent = "Scanning the page for open-ended questions...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("No active tab found.");

    const extractResponse = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_OPEN_QUESTIONS", masterResume, skillsText }, (r) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(r);
      });
    });

    if (!extractResponse || !extractResponse.ok) {
      throw new Error((extractResponse && extractResponse.error) || "Couldn't read this page (unsupported page).");
    }
    if (!extractResponse.questions || !extractResponse.questions.length) {
      answerQuestionsStatusEl.textContent = "No open-ended questions found on this page.";
      answerQuestionsBtn.disabled = false;
      return;
    }

    const prompt = buildOpenQuestionsPrompt(masterResume, skillsText, jdEl.value, extractResponse.questions);
    if (!isLocalProvider) {
      try {
        await navigator.clipboard.writeText(prompt);
      } catch (err) {
        // Non-essential backup copy; ignore failures.
      }
    }

    answerQuestionsStatusEl.classList.add("ok");
    answerQuestionsStatusEl.textContent = isLocalProvider
      ? `Found ${extractResponse.questions.length} question(s). Asking the local model...`
      : `Found ${extractResponse.questions.length} question(s). Prompt copied — opening ${providerLabel}, paste (Ctrl+V) and press Enter there.`;

    chrome.runtime.sendMessage({ type: "ANSWER_QUESTIONS", prompt, sourceTabId: tab.id }, (response) => {
      answerQuestionsBtn.disabled = false;
      if (chrome.runtime.lastError || !response || !response.ok) {
        const errMsg = (response && response.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
        answerQuestionsStatusEl.textContent = errMsg ? `Failed to start: ${errMsg}` : "Failed to start.";
        answerQuestionsStatusEl.classList.add("warn");
        return;
      }
      answerQuestionsStatusEl.textContent = response.local
        ? "Running in the background — a notification will confirm when the answers are filled in."
        : `${providerLabel} is open — paste (Ctrl+V) and press Enter there. A notification will confirm when the answers are filled in.`;
    });
  } catch (err) {
    answerQuestionsBtn.disabled = false;
    answerQuestionsStatusEl.textContent = String((err && err.message) || err);
    answerQuestionsStatusEl.classList.add("warn");
  }
});

const checkReferralBtn = document.getElementById("checkReferral");
const referralStatusEl = document.getElementById("referralStatus");

checkReferralBtn.addEventListener("click", async () => {
  checkReferralBtn.disabled = true;
  referralStatusEl.classList.remove("warn", "ok");
  referralStatusEl.textContent = "Checking...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("No active tab found.");

    const { referrals } = await new Promise((resolve) => chrome.storage.local.get(["referrals"], resolve));

    const response = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { type: "CHECK_REFERRAL", referrals: referrals || [] }, (r) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(r);
      });
    });

    if (!response || !response.ok) {
      throw new Error((response && response.error) || "Couldn't read this page (unsupported page).");
    }

    checkReferralBtn.disabled = false;
    if (response.found) {
      referralStatusEl.classList.add("ok");
      const phoneSuffix = response.referrerPhone ? ` (${response.referrerPhone})` : "";
      referralStatusEl.textContent = `Yes — you have a referral at ${response.matchedCompany}: ${response.referrerName}${phoneSuffix}.`;
    } else {
      referralStatusEl.textContent = response.companyGuess
        ? `No referral found for "${response.companyGuess}".`
        : "No referral found (couldn't detect a company name on this page).";
    }
  } catch (err) {
    checkReferralBtn.disabled = false;
    referralStatusEl.textContent = String((err && err.message) || err);
    referralStatusEl.classList.add("warn");
  }
});

document.getElementById("openTracker").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("tracker.html") });
});

const addToTrackerBtn = document.getElementById("addToTracker");
const addToTrackerStatusEl = document.getElementById("addToTrackerStatus");

function renderTrackerLink(id, label) {
  addToTrackerStatusEl.textContent = "";
  const span = document.createElement("span");
  span.textContent = label + " ";
  const link = document.createElement("a");
  link.href = "#";
  link.textContent = "View in Tracker";
  link.addEventListener("click", (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: chrome.runtime.getURL("tracker.html") + "#app=" + encodeURIComponent(id) });
  });
  addToTrackerStatusEl.appendChild(span);
  addToTrackerStatusEl.appendChild(link);
  return link;
}

addToTrackerBtn.addEventListener("click", async () => {
  addToTrackerBtn.disabled = true;
  addToTrackerStatusEl.classList.remove("warn", "ok");
  addToTrackerStatusEl.textContent = "Reading this page...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("No active tab found.");

    const snapshot = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_APPLICATION_SNAPSHOT" }, (r) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(r);
      });
    });

    if (!snapshot || !snapshot.ok) {
      throw new Error((snapshot && snapshot.error) || "Couldn't read this page (unsupported page).");
    }

    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "ADD_APPLICATION", ...snapshot }, resolve);
    });

    addToTrackerBtn.disabled = false;
    if (!response || !response.ok) {
      throw new Error((response && response.error) || "Couldn't add this application.");
    }

    addToTrackerStatusEl.classList.add("ok");
    if (response.existing) {
      renderTrackerLink(response.id, "Already tracked -");
      const updateLink = document.createElement("a");
      updateLink.href = "#";
      updateLink.textContent = " Update with this page's info";
      updateLink.style.marginLeft = "6px";
      updateLink.addEventListener("click", async (e) => {
        e.preventDefault();
        const updateResponse = await new Promise((resolve) => {
          chrome.runtime.sendMessage({ type: "ADD_APPLICATION", ...snapshot, forceUpdate: true }, resolve);
        });
        if (updateResponse && updateResponse.ok) renderTrackerLink(updateResponse.id, "Updated.");
      });
      addToTrackerStatusEl.appendChild(updateLink);
    } else {
      renderTrackerLink(response.id, "Added to Application Tracker.");
    }
  } catch (err) {
    addToTrackerBtn.disabled = false;
    addToTrackerStatusEl.textContent = String((err && err.message) || err);
    addToTrackerStatusEl.classList.add("warn");
  }
});

self.ThemeToggle.init(document.getElementById("themeToggle"));

setResumeStatus();
extractFromActiveTab();
