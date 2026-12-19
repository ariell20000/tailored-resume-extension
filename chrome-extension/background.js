importScripts("pdf.js", "render-resume.js", "application-tracker.js", "prompt-rules.js", "prompt-builders.js");

// Per-provider selectors/behavior. Claude's previously used a CSS class
// (.font-claude-response) and a "Stop generating" button selector for
// completion detection - both went stale after a claude.ai redeploy
// (confirmed live: .font-claude-response matches nothing, and no
// stop/cancel/generating-related aria-label or data-testid exists either).
// [data-testid="assistant-message"] is a stable replacement (verified live:
// finds the reply turn and its code block correctly), and completionMode is
// now "stabilize" like ChatGPT/Gemini rather than depending on a "Stop
// generating" button whose current selector isn't confirmed - avoids the
// same class of breakage recurring every time Claude.ai's UI changes.
const PROVIDER_CONFIGS = {
  claude: {
    label: "Claude",
    url: "https://claude.ai/new",
    responseContainerSelectors: ['[data-testid="assistant-message"]'],
    extractMode: "innerText",
    completionMode: "stabilize"
  },
  chatgpt: {
    label: "ChatGPT",
    url: "https://chatgpt.com/",
    responseContainerSelectors: ['[data-message-author-role="assistant"]'],
    extractMode: "textContent",
    completionMode: "stabilize"
  },
  gemini: {
    label: "Gemini",
    url: "https://gemini.google.com/app",
    responseContainerSelectors: ["model-response", ".response-content", ".markdown"],
    extractMode: "textContent",
    completionMode: "stabilize"
  }
};

// ---- Local model (Ollama) support ----
// An alternative to every provider above that needs no browser tab and no
// manual paste/send step: Ollama (https://ollama.com) runs entirely on the
// user's own machine as a small background service with a local HTTP API,
// so "download a model" is just `ollama pull <model>` once, and after that
// every AI-backed feature here can call it directly and get a result back
// in seconds - no tab open/close, no watching a page for a reply. Chosen
// over trying to run a model inside the extension itself (e.g. via WebGPU)
// because that would need bundling a multi-gigabyte runtime, depends on
// WebGPU being available at all, and fights Manifest V3's service-worker
// lifetime; shelling out to a local server the user already controls sidesteps
// all of that. Kept as an equal option alongside claude/chatgpt/gemini (not
// a replacement) via the same aiProvider setting - anyone who doesn't want
// to install anything keeps using exactly what already worked.
const DEFAULT_LOCAL_MODEL_URL = "http://localhost:11434";
const DEFAULT_LOCAL_MODEL_NAME = "llama3.2:1b";

// MV3 kills an idle service worker after ~30s with no active work - a plain
// `await fetch(...)` left running during a slow CPU-bound local-model
// generation (easily minutes for a large prompt) risks the whole worker
// being torn down mid-request, silently orphaning the fetch with no error
// and no notification ever firing (confirmed as the actual cause of a
// request that looked "stuck" for over an hour: Ollama itself had nothing
// running by then - `ollama ps` showed no loaded model - so the request had
// already died on the extension side, not Ollama's). Touching a trivial
// chrome.* API on an interval is the standard workaround: any pending
// extension-API callback counts as active work and resets the idle timer.
function withServiceWorkerKeepAlive(promiseFactory) {
  const keepAlive = setInterval(() => {
    chrome.storage.local.get(["__keepAlivePing"], () => {});
  }, 15000);
  return promiseFactory().finally(() => clearInterval(keepAlive));
}

// Local models (especially small/CPU-only ones) can genuinely take minutes
// on a long prompt, but "genuinely slow" and "silently hung forever" need to
// be distinguishable - this timeout turns the latter into a clear error
// instead of an indefinite wait with no feedback.
const LOCAL_MODEL_TIMEOUT_MS = 10 * 60 * 1000;

async function callLocalModel(prompt) {
  const { localModelUrl, localModelName } = await chrome.storage.local.get(["localModelUrl", "localModelName"]);
  const baseUrl = (localModelUrl || DEFAULT_LOCAL_MODEL_URL).replace(/\/+$/, "");
  const model = localModelName || DEFAULT_LOCAL_MODEL_NAME;

  let response;
  try {
    response = await withServiceWorkerKeepAlive(() =>
      fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          stream: false
        }),
        signal: AbortSignal.timeout(LOCAL_MODEL_TIMEOUT_MS)
      })
    );
  } catch (err) {
    if (err && err.name === "TimeoutError") {
      throw new Error(
        `The local model didn't reply within ${LOCAL_MODEL_TIMEOUT_MS / 60000} minutes - it may be stuck, or your computer/model is too slow for this prompt size. Try a smaller model, or switch the AI provider back to Claude/ChatGPT/Gemini in Settings.`
      );
    }
    throw new Error(
      `Couldn't reach the local model server at ${baseUrl} (${(err && err.message) || err}). Make sure Ollama is installed and running ("ollama serve"), or switch the AI provider back to Claude/ChatGPT/Gemini in Settings.`
    );
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    if (response.status === 403) {
      // Ollama rejects requests whose Origin header isn't on its allowlist -
      // a browser extension's "chrome-extension://..." origin isn't there by
      // default (confirmed live: identical request succeeds with no Origin
      // header, 403s with one). This is an Ollama server setting, not
      // something fixable from the request itself.
      throw new Error(
        `The local model server refused this request (403) - Ollama is blocking requests from this extension. Fix: set the OLLAMA_ORIGINS environment variable to "chrome-extension://*" (Windows: run [Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*", "User") in PowerShell) and restart Ollama. See the README's "Local model (Ollama)" section.`
      );
    }
    throw new Error(
      `Local model server returned an error (${response.status}). Make sure the model is pulled ("ollama pull ${model}"). ${bodyText.slice(0, 200)}`
    );
  }

  const data = await response.json().catch(() => null);
  const text = data && data.message && data.message.content;
  if (!text || !text.trim()) throw new Error("The local model returned an empty reply.");
  return text;
}

// Same contract as every tab-based flow: the model is asked to reply with
// only a fenced JSON code block. Local models are less reliable about
// sticking to that than the hosted chat UIs, so this also tolerates a bare
// (unfenced) JSON object/array, or stray text wrapped around the fence.
function extractJsonFromText(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  try {
    return JSON.parse(candidate.trim());
  } catch (err) {
    const bracketMatch = candidate.match(/[[{][\s\S]*[\]}]/);
    if (bracketMatch) return JSON.parse(bracketMatch[0]);
    throw new Error("The local model's reply didn't contain valid JSON.");
  }
}

// Runs any of the AI-backed features against the local model instead of
// opening a provider tab - mirrors exactly what the onConnect bridge below
// does once a tab-based reply comes back, just without a tab or port
// involved, so finish*/fail* functions don't need to know which path ran.
async function runLocalAi(prompt, mode, extra) {
  try {
    const text = await callLocalModel(prompt);
    const data = extractJsonFromText(text);
    if (mode === "relevance") {
      await finishRelevance(null, data, extra.sourceTabId, extra.positionsMode);
    } else if (mode === "questions") {
      await finishAnswers(null, data, extra.sourceTabId);
    } else if (mode === "companyResearch") {
      await finishCompanyResearch(null, data, extra.applicationId);
    } else if (mode === "interviewPrep") {
      await finishInterviewPrep(null, data, extra.applicationId);
    } else {
      await finishGeneration(null, data, extra.filenameHint, false, extra.applicationId);
    }
  } catch (err) {
    const message = String((err && err.message) || err);
    if (mode === "relevance") failRelevance(message);
    else if (mode === "questions") failAnswers(message);
    else if (mode === "companyResearch") failCompanyResearch(message);
    else if (mode === "interviewPrep") failInterviewPrep(message);
    else failGeneration(message);
  }
}

// Runs inside the AI site's tab (isolated world -> has chrome.runtime access).
// These sites deliberately ignore script-driven text/send (only trust real
// keystrokes), so the user pastes and sends manually. This script waits for
// that reply to finish, then extracts the JSON code block it was asked for.
//
// It reports back over a long-lived Port (chrome.runtime.connect), not a
// one-shot sendMessage. This matters: the wait here can take minutes (time
// for the user to paste+send, plus reply time), and a Manifest V3 service
// worker gets killed by Chrome after ~30s of inactivity. An open Port is one
// of the few things that reliably keeps it alive for that whole span — a
// one-shot message sent minutes later has nowhere to land if the worker
// already died, and silently vanishes.
//
// `extra` is passed in as an arg (not looked up from background.js state by
// tabId) so the result is self-contained — nothing is lost even if the
// service worker did briefly restart during the wait. It's opaque here and
// just echoed back in the result message; the onConnect handler below uses
// extra.mode ("resume" vs "relevance") to decide what to do with the reply.
function waitAndExtract(providerConfig, extra) {
  function waitFor(check, timeoutMs, intervalMs = 300) {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        let val;
        try {
          val = check();
        } catch (e) {
          val = null;
        }
        if (val) {
          clearInterval(timer);
          resolve(val);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          reject(new Error("timeout"));
        }
      }, intervalMs);
    });
  }

  function queryFirst(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function queryAll(selectors) {
    for (const sel of selectors) {
      const els = document.querySelectorAll(sel);
      if (els.length) return Array.from(els);
    }
    return [];
  }

  let port = chrome.runtime.connect({ name: "claude-bridge" });
  let portAlive = true;
  port.onDisconnect.addListener(() => {
    portAlive = false;
  });

  // Manifest V3 can still recycle the extension's service worker mid-wait
  // (this wait routinely runs for minutes) even with the keepalive pings
  // below - when that happens the open port dies with it, silently, from
  // this side too: a message sent on a dead port just throws. That was
  // confirmed to still be the cause of generations that finish on the page
  // but never close/save - nothing ever arrives to act on the result. A
  // fresh chrome.runtime.connect() call is itself an event that wakes a dead
  // service worker back up, and the receiving side doesn't need any state
  // from the old connection (mode/applicationId/etc. all travel inside the
  // message itself) - so every send here goes through this wrapper, which
  // transparently reconnects first if the current port has gone stale.
  function send(msg) {
    if (!portAlive) {
      try {
        port = chrome.runtime.connect({ name: "claude-bridge" });
        portAlive = true;
        port.onDisconnect.addListener(() => {
          portAlive = false;
        });
      } catch (e) {
        return;
      }
    }
    try {
      port.postMessage(msg);
    } catch (e) {
      portAlive = false;
    }
  }

  const keepAlive = setInterval(() => {
    send({ type: "PING" });
  }, 20000);

  (async () => {
    try {
      if (providerConfig.completionMode === "stopButton") {
        // Stop button appears once the user sends (streaming starts), then
        // disappears once the reply finishes.
        await waitFor(() => queryFirst(providerConfig.stopButtonSelectors), 300000);
        // The user had to focus this tab to paste+send for real (these sites
        // block script-driven send), but there's no reason to make them sit
        // and watch a raw JSON reply stream in once that's done - switch the
        // browser back to wherever they started from the moment sending is
        // confirmed, and let this tab keep working unattended in the
        // background until it closes itself on completion.
        if (extra && extra.sourceTabId != null) send({ type: "REPLY_STARTED", extra });
        await waitFor(() => !queryFirst(providerConfig.stopButtonSelectors), 180000);
      } else {
        // No reliable stop-button selector: wait for a new reply to appear,
        // then for its text to stop changing for a genuinely quiet stretch.
        // Needs more margin than a short reply would: for a long multi-section
        // JSON reply (the resume prompt especially), token streaming can have
        // multi-second pauses between sections that a short stability window
        // misreads as "done," truncating the JSON mid-stream and failing the
        // whole generation - requiring several consecutive stable polls over
        // ~8s rather than ~3s trades a little latency (every generation, not
        // just the flaky ones) for not silently truncating long replies.
        const initialCount = queryAll(providerConfig.responseContainerSelectors).length;
        await waitFor(() => queryAll(providerConfig.responseContainerSelectors).length > initialCount, 300000);
        if (extra && extra.sourceTabId != null) send({ type: "REPLY_STARTED", extra });

        let lastText = null;
        let stableCount = 0;
        await waitFor(() => {
          const turns = queryAll(providerConfig.responseContainerSelectors);
          const last = turns[turns.length - 1];
          const text = last ? last.textContent : "";
          if (text && text === lastText) {
            stableCount++;
          } else {
            stableCount = 0;
            lastText = text;
          }
          return stableCount >= 4 && !!text;
        }, 180000, 2000);
      }

      // Belt-and-suspenders on top of the stability wait above: if the reply
      // still doesn't parse right when "stable" fired, give it a few more
      // seconds rather than failing outright - cheap insurance against the
      // exact edge case the longer stability window above is meant to avoid
      // (a brief mid-stream pause read as "done" a beat too early).
      let data;
      let lastParseError;
      for (let attempt = 0; attempt < 5; attempt++) {
        const turns = queryAll(providerConfig.responseContainerSelectors);
        const last = turns[turns.length - 1];
        const codeBlocks = last ? Array.from(last.querySelectorAll("pre code")) : [];
        const lastCode = codeBlocks[codeBlocks.length - 1];
        if (lastCode) {
          const rawText = providerConfig.extractMode === "textContent" ? lastCode.textContent : lastCode.innerText;
          try {
            data = JSON.parse(rawText);
            break;
          } catch (err) {
            lastParseError = err;
          }
        } else {
          lastParseError = new Error("No JSON code block found in the reply");
        }
        if (attempt < 4) await new Promise((r) => setTimeout(r, 2000));
      }
      if (data === undefined) throw lastParseError || new Error("No JSON code block found in the reply");

      send({ type: "CLAUDE_RESULT", ok: true, data, extra });
    } catch (err) {
      send({ type: "CLAUDE_RESULT", ok: false, error: String((err && err.message) || err), extra });
    } finally {
      clearInterval(keepAlive);
    }
  })();
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function safeFilename(str) {
  return (str || "Resume").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

const NATIVE_HOST_NAME = "com.arielresume.cvsaver";

// Hands the PDF to a local Python helper (registered as a native messaging
// host) which writes it directly to a CompanyName_PositionName subfolder in a
// fixed local directory — something the sandboxed downloads API can't do on
// its own (it can only write inside Chrome's configured downloads folder).
// Shared by both native-host actions below: connects, sends one message,
// resolves/rejects on the one reply, then disconnects. The native host
// (native_host.py) exits after replying, matching this one-shot pattern.
function callNativeHost(payload) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    } catch (e) {
      reject(e);
      return;
    }
    let settled = false;
    port.onMessage.addListener((response) => {
      settled = true;
      if (response && response.ok) resolve(response);
      else reject(new Error((response && response.error) || "Native host reported failure."));
      port.disconnect();
    });
    port.onDisconnect.addListener(() => {
      if (settled) return;
      const err = chrome.runtime.lastError;
      reject(new Error((err && err.message) || "Native host disconnected unexpectedly."));
    });
    port.postMessage(payload);
  });
}

function saveViaNativeHost(pdfBytes, company, position, applicationId) {
  return callNativeHost({
    action: "save_pdf",
    pdfBase64: bytesToBase64(pdfBytes),
    company,
    position,
    applicationId: applicationId || null
  });
}

// Reads back the native host's on-disk index.json (list of every PDF it has
// ever saved) so the tracker can match a saved CV to an application record
// without duplicating the file into chrome.storage.
function listCvIndexViaNativeHost() {
  return callNativeHost({ action: "list_index" });
}

// Writes the master resume text to a git-tracked file and commits it —
// automatic version history with no manual git step from the user. Silently
// no-ops (via git_commit's diff --cached --quiet check on the host side) if
// the text hasn't actually changed since the last save.
function saveMasterResumeViaNativeHost(text) {
  return callNativeHost({ action: "save_master_resume", text });
}

async function finishGeneration(tabId, resumeData, filenameHint, closeTabWhenDone, applicationId) {
  const { pdfFormat } = await chrome.storage.local.get(["pdfFormat"]);
  const pdfBytes = renderResumeToPdfBytes(resumeData, pdfFormat);
  const company = (resumeData.company || "").trim();
  const position = (resumeData.position || "").trim();

  try {
    const result = await saveViaNativeHost(pdfBytes, company, position, applicationId);
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "Tailored resume ready",
      message: `Saved to ${result.path}`
    });
  } catch (err) {
    // Local save helper is optional (not installed/registered, or Mac/Linux) —
    // fall back to a clean browser download named with company & position.
    const dataUrl = "data:application/pdf;base64," + bytesToBase64(pdfBytes);
    const headerName = resumeData && resumeData.header && resumeData.header.name;
    const filenameBase = safeFilename(headerName || filenameHint);
    const roleTag = [company, position].filter(Boolean).map(safeFilename).join(" - ");
    const downloadFilename = roleTag ? `${filenameBase} - ${roleTag}.pdf` : `${filenameBase} - Tailored Resume.pdf`;
    await chrome.downloads.download({
      url: dataUrl,
      filename: downloadFilename,
      saveAs: false
    });
    const hostNotInstalled = /not found|forbidden/i.test(err && err.message || "");
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: hostNotInstalled ? "Tailored resume ready" : "Saved to Downloads instead",
      message: hostNotInstalled
        ? `Saved "${downloadFilename}" to your Downloads folder.`
        : `Saved "${downloadFilename}" to your Downloads folder (local save helper error: ${err.message}).`
    });
  }

  if (closeTabWhenDone !== false && tabId != null) {
    chrome.tabs.remove(tabId).catch(() => {});
  }
}

function failGeneration(errorMessage) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Resume generation failed",
    message: errorMessage
  });
}

// Hands the AI's relevance verdicts back to the content script on the actual
// job-page tab (not the AI tab the reply came from) so it can paint badges
// (list mode) or a banner (single-position mode) onto the real page.
async function finishRelevance(aiTabId, results, sourceTabId, mode) {
  const list = Array.isArray(results) ? results : [];
  let marked = 0;
  try {
    const response = await chrome.tabs.sendMessage(sourceTabId, { type: "MARK_POSITIONS", mode, results: list });
    marked = (response && response.marked) || 0;
  } catch (err) {
    throw new Error(
      `Couldn't reach the job page to mark it up (${(err && err.message) || err}). It may have been closed or navigated away.`
    );
  }

  const relevantCount = list.filter((r) => r && r.relevant).length;
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Relevance check done",
    message:
      mode === "list"
        ? `Marked ${marked} of ${list.length} position(s) — ${relevantCount} look like a good fit.`
        : list[0]
          ? `${list[0].relevant ? "Good fit" : "Less relevant"}: ${list[0].reason || ""}`
          : "The AI didn't return a usable verdict."
  });

  if (aiTabId != null) chrome.tabs.remove(aiTabId).catch(() => {});
}

function failRelevance(errorMessage) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Relevance check failed",
    message: errorMessage
  });
}

// Hands the AI's {questionId: answer} map back to the content script on the
// actual job-application tab (not the AI tab the reply came from) so it can
// write the answers into the real open-ended question fields.
async function finishAnswers(aiTabId, mapping, sourceTabId) {
  let filled = 0;
  try {
    const response = await chrome.tabs.sendMessage(sourceTabId, { type: "FILL_OPEN_QUESTIONS", mapping });
    filled = (response && response.filled) || 0;
  } catch (err) {
    throw new Error(
      `Couldn't reach the application page to fill it in (${(err && err.message) || err}). It may have been closed or navigated away.`
    );
  }

  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Open questions answered",
    message: filled > 0 ? `Filled in ${filled} answer(s). Review before submitting.` : "No answers could be filled in."
  });

  if (aiTabId != null) chrome.tabs.remove(aiTabId).catch(() => {});
}

function failAnswers(errorMessage) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Answering questions failed",
    message: errorMessage
  });
}

// Unlike relevance/answers, company research and interview prep write the
// AI's reply straight into the matching application record in
// chrome.storage.local rather than relaying it back to a content-script tab
// - closer to how finishGeneration saves a file directly.
async function finishCompanyResearch(aiTabId, data, applicationId) {
  const { applications } = await chrome.storage.local.get(["applications"]);
  const list = Array.isArray(applications) ? applications : [];
  const app = list.find((a) => a.id === applicationId);
  if (app) {
    app.aiPrep = app.aiPrep || {};
    app.aiPrep.companyResearch = data;
    app.aiPrep.generatedAt = new Date().toISOString();
    app.updatedAt = new Date().toISOString();
    await chrome.storage.local.set({ applications: list });
  }
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Company research ready",
    message: app
      ? `Open the Tracker to view research for ${app.company}.`
      : "Couldn't find the matching application to save this to - it may have been deleted."
  });
  if (aiTabId != null) chrome.tabs.remove(aiTabId).catch(() => {});
}

function failCompanyResearch(errorMessage) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Company research failed",
    message: errorMessage
  });
}

async function finishInterviewPrep(aiTabId, data, applicationId) {
  const { applications } = await chrome.storage.local.get(["applications"]);
  const list = Array.isArray(applications) ? applications : [];
  const app = list.find((a) => a.id === applicationId);
  if (app) {
    app.aiPrep = app.aiPrep || {};
    app.aiPrep.interviewPrep = data;
    app.aiPrep.generatedAt = new Date().toISOString();
    app.updatedAt = new Date().toISOString();
    await chrome.storage.local.set({ applications: list });
  }
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Interview prep ready",
    message: app
      ? `Open the Tracker to view interview prep for ${app.company}.`
      : "Couldn't find the matching application to save this to - it may have been deleted."
  });
  if (aiTabId != null) chrome.tabs.remove(aiTabId).catch(() => {});
}

function failInterviewPrep(errorMessage) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Interview prep failed",
    message: errorMessage
  });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "claude-bridge") return;
  const tabId = port.sender && port.sender.tab && port.sender.tab.id;
  let resultReceived = false;
  let lastMode = null;

  const timeoutTimer = setTimeout(() => {
    failGeneration("Timed out waiting for the AI's reply.");
  }, 480000);

  port.onMessage.addListener((msg) => {
    if (!msg || msg.type === "PING") return; // keepalive, no action needed
    if (msg.type === "REPLY_STARTED") {
      lastMode = msg.extra && msg.extra.mode;
      const sourceTabId = msg.extra && msg.extra.sourceTabId;
      if (sourceTabId != null) chrome.tabs.update(sourceTabId, { active: true }).catch(() => {});
      return;
    }
    if (msg.type !== "CLAUDE_RESULT") return;
    resultReceived = true;
    clearTimeout(timeoutTimer);

    const mode = msg.extra && msg.extra.mode;

    if (msg.ok) {
      if (mode === "relevance") {
        finishRelevance(tabId, msg.data, msg.extra.sourceTabId, msg.extra.positionsMode).catch((err) => {
          failRelevance(String((err && err.message) || err));
        });
      } else if (mode === "questions") {
        finishAnswers(tabId, msg.data, msg.extra.sourceTabId).catch((err) => {
          failAnswers(String((err && err.message) || err));
        });
      } else if (mode === "companyResearch") {
        finishCompanyResearch(tabId, msg.data, msg.extra.applicationId).catch((err) => {
          failCompanyResearch(String((err && err.message) || err));
        });
      } else if (mode === "interviewPrep") {
        finishInterviewPrep(tabId, msg.data, msg.extra.applicationId).catch((err) => {
          failInterviewPrep(String((err && err.message) || err));
        });
      } else {
        finishGeneration(
          tabId,
          msg.data,
          msg.extra && msg.extra.filenameHint,
          msg.extra && msg.extra.closeTabWhenDone,
          msg.extra && msg.extra.applicationId
        ).catch((err) => {
          failGeneration(String((err && err.message) || err));
        });
      }
    } else if (mode === "relevance") {
      failRelevance(msg.error || "The AI did not return a usable answer.");
    } else if (mode === "questions") {
      failAnswers(msg.error || "The AI did not return a usable answer.");
    } else if (mode === "companyResearch") {
      failCompanyResearch(msg.error || "The AI did not return a usable answer.");
    } else if (mode === "interviewPrep") {
      failInterviewPrep(msg.error || "The AI did not return a usable answer.");
    } else {
      failGeneration(msg.error || "The AI did not return usable content.");
    }
  });

  port.onDisconnect.addListener(() => {
    clearTimeout(timeoutTimer);
    if (resultReceived) return;
    // The AI tab's script context died - closed, crashed, navigated away, or
    // discarded by Chrome - before it ever reported a result. Without this,
    // that's a completely silent failure: no notification, nothing saved,
    // no clue why. This is the other half of the "sometimes it doesn't close
    // and save" symptom - the 8-minute timeout above only fires if the port
    // is still alive to receive it; a dead tab kills the port immediately,
    // skipping that timeout entirely.
    const message =
      "The AI tab closed, crashed, or was discarded before it finished replying, so nothing was generated. Try again, and avoid letting the tab sit in the background for several minutes.";
    if (lastMode === "relevance") failRelevance(message);
    else if (lastMode === "questions") failAnswers(message);
    else if (lastMode === "companyResearch") failCompanyResearch(message);
    else if (lastMode === "interviewPrep") failInterviewPrep(message);
    else failGeneration(message);
  });
});

// Shared between onMessage (popup) and chrome.commands.onCommand (shortcuts),
// since MV3 service workers cannot sendMessage to their own onMessage listener.
async function openAiTabAndWait(providerConfig, extra) {
  const tab = await chrome.tabs.create({ url: providerConfig.url, active: true });
  const tabId = tab.id;
  // Chrome's Memory Saver can discard a backgrounded tab to free RAM,
  // which silently kills this tab's whole JS context - including the
  // in-progress waitAndExtract poll - mid-wait with no error.
  chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});

  await new Promise((resolve) => {
    function onUpdated(updatedTabId, changeInfo) {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
  });

  await chrome.scripting.executeScript({
    target: { tabId },
    func: waitAndExtract,
    args: [providerConfig, extra]
  });
}

async function handleGenerateResume(message) {
  try {
    const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);

    if (aiProvider === "local") {
      runLocalAi(message.prompt, "resume", {
        filenameHint: message.filenameHint ?? null,
        applicationId: message.applicationId ?? null
      });
      return { ok: true, started: true, local: true };
    }

    const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;
    await openAiTabAndWait(providerConfig, {
      mode: "resume",
      filenameHint: message.filenameHint ?? null,
      closeTabWhenDone: message.closeTabWhenDone === false ? false : null,
      applicationId: message.applicationId ?? null
    });
    return { ok: true, started: true };
  } catch (err) {
    const msg = String((err && err.message) || err);
    failGeneration(msg);
    return { ok: false, error: msg };
  }
}

async function handleCheckRelevance(message) {
  try {
    const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);

    if (aiProvider === "local") {
      runLocalAi(message.prompt, "relevance", { sourceTabId: message.sourceTabId, positionsMode: message.mode });
      return { ok: true, started: true, local: true };
    }

    const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;
    await openAiTabAndWait(providerConfig, {
      mode: "relevance",
      sourceTabId: message.sourceTabId,
      positionsMode: message.mode
    });
    return { ok: true, started: true };
  } catch (err) {
    const msg = String((err && err.message) || err);
    failRelevance(msg);
    return { ok: false, error: msg };
  }
}

async function handleAddApplication(message) {
  try {
    const { applications } = await chrome.storage.local.get(["applications"]);
    const list = Array.isArray(applications) ? applications : [];
    const snapshot = {
      company: message.company || "",
      position: message.position || "",
      jobUrl: message.jobUrl || "",
      jobDescription: message.jobDescription || "",
      source: message.source || "generic",
      location: message.location || ""
    };
    const existing = self.ApplicationTracker.findMatchingApplication(list, snapshot);

    if (existing && !message.forceUpdate) {
      return { ok: true, existing: true, id: existing.id };
    }

    if (existing && message.forceUpdate) {
      const { text: jobDescription, truncated } = self.ApplicationTracker.truncateJobDescription(snapshot.jobDescription);
      existing.jobDescription = jobDescription;
      existing.jobDescriptionTruncated = truncated;
      existing.jobUrl = snapshot.jobUrl || existing.jobUrl;
      existing.location = snapshot.location || existing.location;
      existing.updatedAt = new Date().toISOString();
      await chrome.storage.local.set({ applications: list });
      return { ok: true, existing: true, updated: true, id: existing.id };
    }

    const record = self.ApplicationTracker.buildApplicationRecord(snapshot);
    list.push(record);
    await chrome.storage.local.set({ applications: list });
    return { ok: true, existing: false, id: record.id };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === "GENERATE_RESUME") {
    handleGenerateResume(message).then(sendResponse);
    return true; // keep the message channel open for the async response
  }

  // For the "Check relevance" button. sourceTabId is the actual job page
  // (captured by popup.js before this opens a *new* tab for the AI site) —
  // the reply comes back through the same onConnect bridge as
  // GENERATE_RESUME, tagged extra.mode = "relevance" so it's routed to
  // finishRelevance instead of finishGeneration.
  if (message && message.type === "CHECK_RELEVANCE") {
    handleCheckRelevance(message).then(sendResponse);
    return true;
  }

  // For the "Answer open questions" button. sourceTabId is the actual
  // job-application tab (captured by popup.js before this opens a *new* tab
  // for the AI site) — the reply comes back through the same onConnect
  // bridge as GENERATE_RESUME, tagged extra.mode = "questions" so it's
  // routed to finishAnswers instead of finishGeneration.
  if (message && message.type === "ANSWER_QUESTIONS") {
    (async () => {
      try {
        const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);

        if (aiProvider === "local") {
          runLocalAi(message.prompt, "questions", { sourceTabId: message.sourceTabId });
          sendResponse({ ok: true, started: true, local: true });
          return;
        }

        const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;

        const tab = await chrome.tabs.create({ url: providerConfig.url, active: true });
        const tabId = tab.id;
        // Chrome's Memory Saver can discard a backgrounded tab to free RAM,
        // which silently kills this tab's whole JS context - including the
        // in-progress waitAndExtract poll - mid-wait with no error, no
        // Port.onDisconnect reason, nothing. Generation then just never
        // finishes with no explanation, which matches the intermittent
        // "sometimes it doesn't close/save" reports: it correlates with
        // whether the user switched away from this tab long enough for
        // Chrome to discard it. Opting this specific tab out of discarding
        // removes that failure mode outright instead of just detecting it.
        chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});

        await new Promise((resolve) => {
          function onUpdated(updatedTabId, changeInfo) {
            if (updatedTabId === tabId && changeInfo.status === "complete") {
              chrome.tabs.onUpdated.removeListener(onUpdated);
              resolve();
            }
          }
          chrome.tabs.onUpdated.addListener(onUpdated);
        });

        await chrome.scripting.executeScript({
          target: { tabId },
          func: waitAndExtract,
          args: [providerConfig, { mode: "questions", sourceTabId: message.sourceTabId }]
        });

        sendResponse({ ok: true, started: true });
      } catch (err) {
        failAnswers(String((err && err.message) || err));
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true;
  }

  // Fired whenever the master resume is saved from the options page — pushes
  // it to the local git-tracked history file. Best-effort: chrome.storage
  // already has the text, so a failure here (host not installed, git
  // missing, etc.) shouldn't block the save the user actually asked for.
  if (message && message.type === "SAVE_MASTER_RESUME") {
    (async () => {
      try {
        const result = await saveMasterResumeViaNativeHost(message.text || "");
        sendResponse({ ok: true, path: result.path, committed: result.committed });
      } catch (err) {
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true;
  }

  // For the "list my skills" button — just opens the chosen AI site so the
  // user can paste+send and read the reply themselves. No PDF, no extraction,
  // no auto-close: unlike GENERATE_RESUME, nothing here needs to be parsed or
  // saved, so there's nothing for the extension to watch for.
  if (message && message.type === "OPEN_AI_TAB") {
    (async () => {
      try {
        const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);
        const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;
        await chrome.tabs.create({ url: providerConfig.url, active: true });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true;
  }

  // For plain freeform (non-JSON) prompts against the local model - "list my
  // skills" just wants readable ranked text back, not something to parse and
  // save, so this is a simpler request/response than runLocalAi's dispatch.
  if (message && message.type === "LOCAL_TEXT_PROMPT") {
    (async () => {
      try {
        const text = await callLocalModel(message.prompt);
        sendResponse({ ok: true, text });
      } catch (err) {
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true;
  }

  // Popup's "Add to Tracker" 1-click button. Purely local/synchronous
  // (no AI tab involved) - looks for an existing record with the same
  // normalized company + position and, unless forceUpdate is set, never
  // silently overwrites it.
  if (message && message.type === "ADD_APPLICATION") {
    handleAddApplication(message).then(sendResponse);
    return true;
  }

  // Tracker dashboard's CV-linkage lookup - reads the native host's on-disk
  // index.json of every PDF it has ever saved. A failure here (host not
  // installed) is expected/normal, not an error condition for the caller.
  if (message && message.type === "LIST_CV_INDEX") {
    (async () => {
      try {
        const result = await listCvIndexViaNativeHost();
        sendResponse({ ok: true, entries: result.entries || [], baseDir: result.baseDir || null });
      } catch (err) {
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true;
  }

  // Tracker dashboard's "Research this company" button - same
  // open-tab/inject/wait/scrape machinery as CHECK_RELEVANCE/ANSWER_QUESTIONS,
  // but the reply is written straight into the application record (see
  // finishCompanyResearch) instead of relayed to a source tab.
  if (message && message.type === "RESEARCH_COMPANY") {
    (async () => {
      try {
        const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);

        if (aiProvider === "local") {
          runLocalAi(message.prompt, "companyResearch", { applicationId: message.applicationId });
          sendResponse({ ok: true, started: true, local: true });
          return;
        }

        const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;
        const sourceTabId = sender.tab && sender.tab.id;

        const tab = await chrome.tabs.create({ url: providerConfig.url, active: true });
        const tabId = tab.id;
        // Chrome's Memory Saver can discard a backgrounded tab to free RAM,
        // which silently kills this tab's whole JS context - including the
        // in-progress waitAndExtract poll - mid-wait with no error, no
        // Port.onDisconnect reason, nothing. Generation then just never
        // finishes with no explanation, which matches the intermittent
        // "sometimes it doesn't close/save" reports: it correlates with
        // whether the user switched away from this tab long enough for
        // Chrome to discard it. Opting this specific tab out of discarding
        // removes that failure mode outright instead of just detecting it.
        chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});

        await new Promise((resolve) => {
          function onUpdated(updatedTabId, changeInfo) {
            if (updatedTabId === tabId && changeInfo.status === "complete") {
              chrome.tabs.onUpdated.removeListener(onUpdated);
              resolve();
            }
          }
          chrome.tabs.onUpdated.addListener(onUpdated);
        });

        await chrome.scripting.executeScript({
          target: { tabId },
          func: waitAndExtract,
          args: [providerConfig, { mode: "companyResearch", applicationId: message.applicationId, sourceTabId }]
        });

        sendResponse({ ok: true, started: true });
      } catch (err) {
        failCompanyResearch(String((err && err.message) || err));
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true;
  }

  // Tracker dashboard's "Prep for interview" button - mirrors RESEARCH_COMPANY.
  if (message && message.type === "PREP_INTERVIEW") {
    (async () => {
      try {
        const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);

        if (aiProvider === "local") {
          runLocalAi(message.prompt, "interviewPrep", { applicationId: message.applicationId });
          sendResponse({ ok: true, started: true, local: true });
          return;
        }

        const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;
        const sourceTabId = sender.tab && sender.tab.id;

        const tab = await chrome.tabs.create({ url: providerConfig.url, active: true });
        const tabId = tab.id;
        // Chrome's Memory Saver can discard a backgrounded tab to free RAM,
        // which silently kills this tab's whole JS context - including the
        // in-progress waitAndExtract poll - mid-wait with no error, no
        // Port.onDisconnect reason, nothing. Generation then just never
        // finishes with no explanation, which matches the intermittent
        // "sometimes it doesn't close/save" reports: it correlates with
        // whether the user switched away from this tab long enough for
        // Chrome to discard it. Opting this specific tab out of discarding
        // removes that failure mode outright instead of just detecting it.
        chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});

        await new Promise((resolve) => {
          function onUpdated(updatedTabId, changeInfo) {
            if (updatedTabId === tabId && changeInfo.status === "complete") {
              chrome.tabs.onUpdated.removeListener(onUpdated);
              resolve();
            }
          }
          chrome.tabs.onUpdated.addListener(onUpdated);
        });

        await chrome.scripting.executeScript({
          target: { tabId },
          func: waitAndExtract,
          args: [providerConfig, { mode: "interviewPrep", applicationId: message.applicationId, sourceTabId }]
        });

        sendResponse({ ok: true, started: true });
      } catch (err) {
        failInterviewPrep(String((err && err.message) || err));
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true;
  }
});

// ---- Keyboard shortcuts (chrome://extensions/shortcuts) ----
// Let the 4 most-used actions run straight from a job page without opening
// the popup first. Calls the shared handlers directly (MV3 service workers
// cannot sendMessage to their own onMessage listener).
async function copyPromptOnTab(tabId, text) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (value) => navigator.clipboard.writeText(value),
      args: [text]
    });
  } catch {
    // Best-effort: local Ollama doesn't need clipboard anyway.
  }
}

async function handleCommand(command) {
  const notifyError = (title, message) => {
    chrome.notifications.create({ type: "basic", iconUrl: "icons/icon128.png", title, message });
  };

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      notifyError("Shortcut failed", "No active tab found.");
      return;
    }

    if (command === "generate-resume") {
      const { masterResume, skillsText, tailoringRules, aiProvider } = await chrome.storage.local.get([
        "masterResume",
        "skillsText",
        "tailoringRules",
        "aiProvider"
      ]);
      if (!masterResume || !masterResume.trim()) {
        notifyError("Add your master resume first", "Open the extension popup → Settings before using this shortcut.");
        return;
      }
      const jd = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_JD" }).catch(() => null);
      const jobDescription = (jd && jd.text) || "";
      if (!jobDescription) {
        notifyError("No job description found", "Couldn't read a job description from this page.");
        return;
      }
      const rules = (tailoringRules && tailoringRules.trim()) || self.DEFAULT_TAILORING_RULES;
      const prompt = self.PromptBuilders.buildPrompt(masterResume, jobDescription, skillsText || "", rules);
      if (aiProvider !== "local") await copyPromptOnTab(tab.id, prompt);
      await handleGenerateResume({ prompt, filenameHint: tab.title || "" });
    } else if (command === "add-to-tracker") {
      const snapshot = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_APPLICATION_SNAPSHOT" }).catch(() => null);
      if (!snapshot || !snapshot.ok) {
        notifyError("Couldn't add to tracker", "Couldn't read this page (unsupported page).");
        return;
      }
      const response = await handleAddApplication(snapshot);
      if (response && response.ok) {
        chrome.notifications.create({
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: response.existing ? "Already tracked" : "Added to Application Tracker",
          message: `${snapshot.company || "This application"} - ${snapshot.position || ""}`
        });
      } else {
        notifyError("Couldn't add to tracker", (response && response.error) || "Unknown error.");
      }
    } else if (command === "autofill-application") {
      const { masterResume, skillsText } = await chrome.storage.local.get(["masterResume", "skillsText"]);
      if (!masterResume || !masterResume.trim()) {
        notifyError("Add your master resume first", "Open the extension popup → Settings before using this shortcut.");
        return;
      }
      const result = await chrome.tabs
        .sendMessage(tab.id, { type: "AUTOFILL_NOW", masterResume, skillsText })
        .catch((err) => ({ ok: false, error: String((err && err.message) || err) }));
      if (result && result.ok) {
        chrome.notifications.create({
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: "Auto-fill done",
          message: result.filled > 0 ? `Filled ${result.filled} of ${result.scanned} empty field(s).` : `No fields could be confidently matched (scanned ${result.scanned}).`
        });
      } else {
        notifyError("Auto-fill failed", (result && result.error) || "Couldn't read this page (unsupported page).");
      }
    } else if (command === "check-relevance") {
      const { masterResume, skillsText, aiProvider } = await chrome.storage.local.get([
        "masterResume",
        "skillsText",
        "aiProvider"
      ]);
      if (!masterResume || !masterResume.trim()) {
        notifyError("Add your master resume first", "Open the extension popup → Settings before using this shortcut.");
        return;
      }
      const extractResponse = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_POSITIONS" }).catch(() => null);
      if (!extractResponse || !extractResponse.ok || !extractResponse.positions || !extractResponse.positions.length) {
        notifyError("No positions found", "Couldn't find any job posting(s) on this page.");
        return;
      }
      const prompt = self.PromptBuilders.buildRelevancePrompt(masterResume, skillsText || "", extractResponse.positions);
      if (aiProvider !== "local") await copyPromptOnTab(tab.id, prompt);
      await handleCheckRelevance({ prompt, sourceTabId: tab.id, mode: extractResponse.mode });
    }
  } catch (err) {
    notifyError("Shortcut failed", String((err && err.message) || err));
  }
}

chrome.commands.onCommand.addListener(handleCommand);
