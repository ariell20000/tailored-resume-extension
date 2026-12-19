// Shared light/dark mode support for popup.html, tracker.html, and
// options.html. Applies the saved theme as early as possible (before most
// of the page's own script runs, to minimize the flash of the wrong theme),
// and exposes self.ThemeToggle.init(buttonEl) for each page to wire up its
// own toggle button - one shared source of truth for "what theme is active"
// and "how to flip it," rather than three separate copies that could drift.

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
}

function toggleButtonLabel(theme) {
  return theme === "dark" ? "☀️ Light" : "🌙 Dark";
}

chrome.storage.local.get(["theme"], (data) => {
  applyTheme(data.theme || "light");
});

if (typeof self !== "undefined") {
  self.ThemeToggle = {
    init(buttonEl) {
      if (!buttonEl) return;
      chrome.storage.local.get(["theme"], (data) => {
        buttonEl.textContent = toggleButtonLabel(data.theme || "light");
      });
      buttonEl.addEventListener("click", () => {
        chrome.storage.local.get(["theme"], (data) => {
          const next = (data.theme || "light") === "dark" ? "light" : "dark";
          chrome.storage.local.set({ theme: next }, () => {
            applyTheme(next);
            buttonEl.textContent = toggleButtonLabel(next);
          });
        });
      });
    }
  };
}
