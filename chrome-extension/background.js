importScripts("pdf.js", "render-resume.js");

// Per-provider selectors/behavior. Claude's are battle-tested; ChatGPT's were
// verified live; Gemini's are best-effort (multiple fallback selectors) since
// it couldn't be reached during testing — completionMode "stabilize" (wait
// for the reply's text to stop changing) is used for both ChatGPT and Gemini
// since a reliable "stop generating" button selector wasn't confirmed for
// either; Claude keeps its proven stop-button detection.
const PROVIDER_CONFIGS = {
  claude: {
    label: "Claude",
    url: "https://claude.ai/new",
    responseContainerSelectors: [".font-claude-response"],
    extractMode: "innerText",
    completionMode: "stopButton",
    stopButtonSelectors: ['button[aria-label*="Stop" i]']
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

  const port = chrome.runtime.connect({ name: "claude-bridge" });
  const keepAlive = setInterval(() => {
    try {
      port.postMessage({ type: "PING" });
    } catch (e) {
      clearInterval(keepAlive);
    }
  }, 20000);

  (async () => {
    try {
      if (providerConfig.completionMode === "stopButton") {
        // Stop button appears once the user sends (streaming starts), then
        // disappears once the reply finishes.
        await waitFor(() => queryFirst(providerConfig.stopButtonSelectors), 300000);
        await waitFor(() => !queryFirst(providerConfig.stopButtonSelectors), 180000);
      } else {
        // No reliable stop-button selector: wait for a new reply to appear,
        // then for its text to stop changing for ~3s (2 consecutive polls).
        const initialCount = queryAll(providerConfig.responseContainerSelectors).length;
        await waitFor(() => queryAll(providerConfig.responseContainerSelectors).length > initialCount, 300000);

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
          return stableCount >= 2 && !!text;
        }, 180000, 1500);
      }

      const turns = queryAll(providerConfig.responseContainerSelectors);
      const last = turns[turns.length - 1];
      const codeBlocks = last ? Array.from(last.querySelectorAll("pre code")) : [];
      const lastCode = codeBlocks[codeBlocks.length - 1];
      if (!lastCode) throw new Error("No JSON code block found in the reply");

      const rawText = providerConfig.extractMode === "textContent" ? lastCode.textContent : lastCode.innerText;
      const data = JSON.parse(rawText);
      port.postMessage({ type: "CLAUDE_RESULT", ok: true, data, extra });
    } catch (err) {
      port.postMessage({ type: "CLAUDE_RESULT", ok: false, error: String((err && err.message) || err), extra });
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

function saveViaNativeHost(pdfBytes, company, position) {
  return callNativeHost({ action: "save_pdf", pdfBase64: bytesToBase64(pdfBytes), company, position });
}

// Writes the master resume text to a git-tracked file and commits it —
// automatic version history with no manual git step from the user. Silently
// no-ops (via git_commit's diff --cached --quiet check on the host side) if
// the text hasn't actually changed since the last save.
function saveMasterResumeViaNativeHost(text) {
  return callNativeHost({ action: "save_master_resume", text });
}

async function finishGeneration(tabId, resumeData, filenameHint, closeTabWhenDone) {
  const { pdfFormat } = await chrome.storage.local.get(["pdfFormat"]);
  const pdfBytes = renderResumeToPdfBytes(resumeData, pdfFormat);
  const company = (resumeData.company || "").trim();
  const position = (resumeData.position || "").trim();

  try {
    const result = await saveViaNativeHost(pdfBytes, company, position);
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "Tailored resume ready",
      message: `Saved to ${result.path}`
    });
  } catch (err) {
    // Local save helper unreachable (not installed/registered, etc.) — fall
    // back to a normal download so the resume isn't lost.
    const dataUrl = "data:application/pdf;base64," + bytesToBase64(pdfBytes);
    const filenameBase = safeFilename(filenameHint || (resumeData.header && resumeData.header.name));
    await chrome.downloads.download({
      url: dataUrl,
      filename: `${filenameBase} - Tailored Resume.pdf`,
      saveAs: false
    });
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "Saved to Downloads instead",
      message: `Couldn't reach the local save helper (${err.message}), so the PDF went to your Downloads folder instead.`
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

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "claude-bridge") return;
  const tabId = port.sender && port.sender.tab && port.sender.tab.id;

  const timeoutTimer = setTimeout(() => {
    failGeneration("Timed out waiting for Claude's reply.");
  }, 480000);

  port.onMessage.addListener((msg) => {
    if (!msg || msg.type === "PING") return; // keepalive, no action needed
    if (msg.type !== "CLAUDE_RESULT") return;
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
      } else {
        finishGeneration(tabId, msg.data, msg.extra && msg.extra.filenameHint, msg.extra && msg.extra.closeTabWhenDone).catch(
          (err) => {
            failGeneration(String((err && err.message) || err));
          }
        );
      }
    } else if (mode === "relevance") {
      failRelevance(msg.error || "The AI did not return a usable answer.");
    } else if (mode === "questions") {
      failAnswers(msg.error || "The AI did not return a usable answer.");
    } else {
      failGeneration(msg.error || "Claude did not return usable content.");
    }
  });

  port.onDisconnect.addListener(() => {
    clearTimeout(timeoutTimer);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === "GENERATE_RESUME") {
    (async () => {
      try {
        const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);
        const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;

        const tab = await chrome.tabs.create({ url: providerConfig.url, active: true });
        const tabId = tab.id;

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
          // executeScript args must be JSON-serializable — undefined isn't, so
          // normalize to null (message.closeTabWhenDone is routinely undefined
          // since popup.js never sets it).
          args: [
            providerConfig,
            {
              mode: "resume",
              filenameHint: message.filenameHint ?? null,
              closeTabWhenDone: message.closeTabWhenDone === false ? false : null
            }
          ]
        });

        // The rest (waiting for the reply, building the PDF, saving it,
        // closing the tab) happens in the onConnect handler above, decoupled
        // from this call so it isn't affected by this handler returning.
        sendResponse({ ok: true, started: true });
      } catch (err) {
        failGeneration(String((err && err.message) || err));
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
    return true; // keep the message channel open for the async response
  }

  // For the "Check relevance" button. sourceTabId is the actual job page
  // (captured by popup.js before this opens a *new* tab for the AI site) —
  // the reply comes back through the same onConnect bridge as
  // GENERATE_RESUME, tagged extra.mode = "relevance" so it's routed to
  // finishRelevance instead of finishGeneration.
  if (message && message.type === "CHECK_RELEVANCE") {
    (async () => {
      try {
        const { aiProvider } = await chrome.storage.local.get(["aiProvider"]);
        const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;

        const tab = await chrome.tabs.create({ url: providerConfig.url, active: true });
        const tabId = tab.id;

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
          args: [
            providerConfig,
            { mode: "relevance", sourceTabId: message.sourceTabId, positionsMode: message.mode }
          ]
        });

        sendResponse({ ok: true, started: true });
      } catch (err) {
        failRelevance(String((err && err.message) || err));
        sendResponse({ ok: false, error: String((err && err.message) || err) });
      }
    })();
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
        const providerConfig = PROVIDER_CONFIGS[aiProvider] || PROVIDER_CONFIGS.claude;

        const tab = await chrome.tabs.create({ url: providerConfig.url, active: true });
        const tabId = tab.id;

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
});
