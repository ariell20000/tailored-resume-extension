// Small built-in Hebrew -> English company-name dictionary for the Referrals
// feature. People naturally type company names in Hebrew ("מובילאיי"), but
// job posting pages are almost always in English ("Mobileye") — the
// referral-matching in content-script.js needs the English form to actually
// find a hit. Extendable (not just editable) from the options page, same
// "merge over defaults" pattern as autofill-rules.js.

const DEFAULT_COMPANY_TRANSLATIONS = {
  // ---- Israeli tech / unicorns / well-known startups ----
  "מובילאיי": "Mobileye",
  "וויקס": "Wix",
  "ויקס": "Wix",
  "וויז": "Wiz",
  "ויז": "Wiz",
  "וייז": "Waze",
  "ווייז": "Waze",
  "צ'ק פוינט": "Check Point",
  "צקפוינט": "Check Point",
  "נייס": "NICE",
  "מאנדיי": "monday.com",
  "מאנדיי.קום": "monday.com",
  "פייבר": "Fiverr",
  "פלייטיקה": "Playtika",
  "פלריום": "Plarium",
  "סייברארק": "CyberArk",
  "סייבר ארק": "CyberArk",
  "סימילרווב": "SimilarWeb",
  "ריסקיפייד": "Riskified",
  "פיוניר": "Payoneer",
  "וואלה": "Walla",
  "וולה": "Walla",
  "טאבולה": "Taboola",
  "אאוטבריין": "Outbrain",
  "אאוט בריין": "Outbrain",
  "איירונסורס": "ironSource",
  "איירון סורס": "ironSource",
  "לייטריקס": "Lightricks",
  "פאגאיה": "Pagaya",
  "גלובל אי": "Global-e",
  "גלובל-אי": "Global-e",
  "ג'יי פרוג": "JFrog",
  "ג׳יי פרוג": "JFrog",
  "סניק": "Snyk",
  "ארמיס": "Armis",
  "אקסוניוס": "Axonius",
  "קאטו נטוורקס": "Cato Networks",
  "סייברריזן": "Cybereason",
  "סייבר ריזן": "Cybereason",
  "ורביט": "Verbit",
  "מליו": "Melio",
  "פפאיה גלובל": "Papaya Global",
  "גסטי": "Guesty",
  "אינוביד": "Innovid",
  "רפיד": "Rapyd",
  "נקסט אינשורנס": "Next Insurance",
  "היפו אינשורנס": "Hippo Insurance",
  "פורטר": "Forter",
  "אפספלייר": "AppsFlyer",
  "אפסבלייר": "AppsFlyer",
  "אופטימוב": "Optimove",
  "יוטפו": "Yotpo",
  "גונג": "Gong",
  "ביזאבו": "Bizzabo",
  "נמוגו": "Namogoo",
  "מון אקטיב": "Moon Active",
  "קלטורה": "Kaltura",
  "אמדוקס": "Amdocs",
  "רדוור": "Radware",
  "אלוט": "Allot",
  "אימפרבה": "Imperva",

  // ---- Global tech giants ----
  "גוגל": "Google",
  "מיקרוסופט": "Microsoft",
  "אפל": "Apple",
  "אמזון": "Amazon",
  "פייסבוק": "Meta",
  "מטא": "Meta",
  "אינסטגרם": "Instagram",
  "וואטסאפ": "WhatsApp",
  "טוויטר": "X (Twitter)",
  "איקס": "X (Twitter)",
  "נטפליקס": "Netflix",
  "אובר": "Uber",
  "אירבנב": "Airbnb",
  "אייר בי אנד בי": "Airbnb",
  "לינקדאין": "LinkedIn",
  "אינטל": "Intel",
  "אנבידיה": "NVIDIA",
  "אנבידיא": "NVIDIA",
  "קוואלקום": "Qualcomm",
  "סמסונג": "Samsung",
  "סוני": "Sony",
  "אורקל": "Oracle",
  "סאפ": "SAP",
  "סיילספורס": "Salesforce",
  "אדובי": "Adobe",
  "סיסקו": "Cisco",
  "דל": "Dell",
  "לנובו": "Lenovo",
  "טסלה": "Tesla",
  "ספייסאקס": "SpaceX",
  "פייפאל": "PayPal",
  "איביי": "eBay",
  "ספוטיפיי": "Spotify",
  "דיסני": "Disney",
  "יאהו": "Yahoo",
  "טיקטוק": "TikTok",
  "בייטדאנס": "ByteDance",
  "סנאפצ'ט": "Snapchat",
  "פינטרסט": "Pinterest",
  "רדיט": "Reddit",
  "דיסקורד": "Discord",
  "זום": "Zoom",
  "דרופבוקס": "Dropbox",
  "בוקינג": "Booking.com",
  "אקספדיה": "Expedia",
  "עליבאבא": "Alibaba",
  "טנסנט": "Tencent",
  "וואווי": "Huawei",
  "הוואווי": "Huawei",
  "שיאומי": "Xiaomi",
  "פנסוניק": "Panasonic",
  "גיטהאב": "GitHub",
  "גיטלאב": "GitLab",
  "סלאק": "Slack",
  "אטלסיאן": "Atlassian",
  "זנדסק": "Zendesk",
  "הבספוט": "HubSpot",
  "דוקר": "Docker",
  "דאטהדוג": "Datadog",
  "מונגו די בי": "MongoDB",
  "מונגודיבי": "MongoDB",
  "רדיס": "Redis",
  "אלסטיק": "Elastic",
  "סנואופלייק": "Snowflake",
  "דטהבריקס": "Databricks",
  "פאלו אלטו נטוורקס": "Palo Alto Networks",
  "פלנטיר": "Palantir",
  "בלקרוק": "BlackRock",
  "גולדמן זאקס": "Goldman Sachs",
  "מורגן סטנלי": "Morgan Stanley",
  "ג'יי פי מורגן": "JPMorgan",
  "ויזה": "Visa",
  "מאסטרקארד": "Mastercard",
  "אמריקן אקספרס": "American Express",

  // ---- Israeli banks, insurance, telecom, retail ----
  "בזק": "Bezeq",
  "בזק בינלאומי": "Bezeq International",
  "פרטנר": "Partner Communications",
  "סלקום": "Cellcom",
  "הוט": "HOT",
  "פלאפון": "Pelephone",
  "בנק הפועלים": "Bank Hapoalim",
  "בנק לאומי": "Bank Leumi",
  "בנק דיסקונט": "Israel Discount Bank",
  "בנק מזרחי טפחות": "Mizrahi Tefahot Bank",
  "הבינלאומי": "First International Bank of Israel",
  "כלל ביטוח": "Clal Insurance",
  "הראל ביטוח": "Harel Insurance",
  "מגדל ביטוח": "Migdal Insurance",
  "הפניקס": "The Phoenix Holdings",
  "מנורה מבטחים": "Menora Mivtachim",
  "שופרסל": "Shufersal",
  "רמי לוי": "Rami Levy",
  "שטראוס": "Strauss Group",
  "טבע": "Teva Pharmaceutical",
  "פריגו": "Perrigo",
  "אל על": "El Al",

  // ---- Israeli defense / aerospace ----
  "אלביט מערכות": "Elbit Systems",
  "אלביט": "Elbit Systems",
  "רפאל": "Rafael Advanced Defense Systems",
  "התעשייה האווירית": "Israel Aerospace Industries",
  "תעשייה אווירית": "Israel Aerospace Industries"
};

// Strips niqud (vowel points), quote marks used in Hebrew abbreviations
// (גרשיים), the "בע\"מ"/"בעמ" (Ltd.) business suffix, and normalizes
// whitespace/case so lookups aren't thrown off by minor formatting
// differences.
function normalizeHebrewCompanyKey(s) {
  return (s || "")
    .trim()
    .replace(/[֑-ׇ]/g, "") // niqud (vowel points)
    .replace(/["'׳״]/g, "") // ASCII quotes + Hebrew geresh/gershayim
    .replace(/\s*בע\s*מ\s*$/, "") // trailing בע מ ("Ltd.")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const HEBREW_CHARS_RE = /[֐-׿]/;

function containsHebrew(s) {
  return HEBREW_CHARS_RE.test(s || "");
}

// Looks up a Hebrew company name against the (merged) translation table.
// Returns the English name, or "" if there's no known translation.
function translateHebrewCompanyName(name, translations) {
  const key = normalizeHebrewCompanyKey(name);
  if (!key) return "";
  const table = translations || DEFAULT_COMPANY_TRANSLATIONS;
  for (const [heb, eng] of Object.entries(table)) {
    if (normalizeHebrewCompanyKey(heb) === key) return eng;
  }
  return "";
}

if (typeof self !== "undefined") {
  self.DEFAULT_COMPANY_TRANSLATIONS = DEFAULT_COMPANY_TRANSLATIONS;
  self.containsHebrew = containsHebrew;
  self.translateHebrewCompanyName = translateHebrewCompanyName;
}
