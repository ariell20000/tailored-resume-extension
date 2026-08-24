// Default field-matching rules for the local (no-AI) "Auto-fill this
// application" feature — which keywords in a form field's label make it
// match a specific part of the parsed master resume. Editable from the
// options page (Autofill Field Matching section) without touching code;
// this file only holds the shape/defaults. `getter`/`bucket` select which
// piece of the parsed resume profile a rule reads from (fixed, not user-
// editable — see SINGLE_GETTERS/EDU_GETTERS/WORK_GETTERS in
// content-script.js); only `keys` (and `label`, for display) are meant to be
// changed from the options page.

const DEFAULT_AUTOFILL_RULES = {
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
      // "employer" alone is too broad — it also appears in genuinely
      // open-ended prompts like "Message to the employer", which would
      // otherwise get misfilled with a company name instead of left for the
      // "Answer open questions" feature.
      keys: ["company name", "current employer", "employer name", "your employer", "organization name", "company"]
    },
    { bucket: "title", getter: "title", label: "Job title", keys: ["job title", "position held", "role title", "current title"] },
    { bucket: "location", getter: "location", label: "Location", keys: ["location"] }
  ],
  // Date-ish fields are the one place education and experience actually
  // collide on the same keywords ("start date" fits both) — which one a
  // match resolves to is decided at match time by nearby heading/fieldset
  // text (see fieldSectionContext in content-script.js), not by this list.
  dateKeys: ["start date", "end date", "from date", "to date", "graduation", "completion date", "dates"]
};

if (typeof self !== "undefined") {
  self.DEFAULT_AUTOFILL_RULES = DEFAULT_AUTOFILL_RULES;
}
