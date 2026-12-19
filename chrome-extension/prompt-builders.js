// Shared resume-tailoring / relevance prompt builders - used by both
// popup.js (user-initiated buttons) and background.js (keyboard-shortcut
// commands, which run without the popup open and so can't reach into its
// in-page closures/state). Loaded via <script> in popup.html and
// importScripts in background.js, exposed as self.PromptBuilders like the
// other shared modules in this extension (self.ResumeParser etc).

const JSON_SCHEMA_EXAMPLE = `{
  "company": "Company Name, exactly as it appears in the job description",
  "position": "Position/Job Title, exactly as it appears in the job description",
  "header": {
    "name": "Full Name",
    "phone": "phone number",
    "email": "email address",
    "linkedinUrl": "full https:// LinkedIn URL, or omit if none",
    "githubUrl": "full https:// GitHub URL, or omit if none"
  },
  "sections": [
    { "heading": "EDUCATION", "type": "entries", "entries": [
      { "title": "Degree name", "meta": "School • GPA • years", "bullets": ["optional extra line"] }
    ]},
    { "heading": "SKILLS", "type": "lines", "lines": [
      { "label": "Extensive knowledge in:", "text": "comma-separated skills" },
      { "label": "Experienced in:", "text": "comma-separated tools" }
    ]},
    { "heading": "PROJECTS", "type": "entries", "entries": [
      { "title": "Project name", "meta": "", "description": "one or two sentence description" }
    ]},
    { "heading": "TRAITS", "type": "bullets", "bullets": ["4-5 short trait phrases — see TRAITS rule below; omit this whole section if it doesn't apply"] },
    { "heading": "WORK EXPERIENCE", "type": "entries", "entries": [
      { "title": "Company - Location", "meta": "start - end", "subtitle": "Role title", "bullets": ["bullet 1", "bullet 2"] }
    ]},
    { "heading": "VOLUNTEERING & LEADERSHIP", "type": "entries", "entries": [] }
  ],
  "languages": "Hebrew (native level), English (native level)"
}`;

function buildPrompt(resume, jobDescription, skills, tailoringRules) {
  const skillsBlock = skills && skills.trim()
    ? `\n\n=== SKILLS (separate, organized reference — treat as the authoritative/most up to date source for my skills, in addition to whatever's mentioned in the master resume above) ===\n${skills}`
    : "";
  return `You are an expert resume writer helping me tailor my resume for a specific job application.

I will give you my MASTER RESUME (every role, bullet, skill, and project I have — this is the complete, truthful source of record)${skills && skills.trim() ? ", a separate organized SKILLS list," : ""} and a JOB DESCRIPTION I'm applying to.

Your task — apply DIFFERENT levels of trimming to different sections:

${tailoringRules}

IMPORTANT — output format:
Reply with ONLY a single fenced code block containing valid JSON, nothing before or after it. Do not add commentary, explanation, or a preamble. Do not attempt to design or generate a PDF yourself — I only need the structured JSON content. Match this exact shape (omit sections/fields that don't apply, but keep the structure):

\`\`\`json
${JSON_SCHEMA_EXAMPLE}
\`\`\`

=== MASTER RESUME ===
${resume}${skillsBlock}

=== JOB DESCRIPTION ===
${jobDescription}
`;
}

function buildRelevancePrompt(resume, skills, positions) {
  const skillsBlock = skills && skills.trim() ? `\n\n=== SKILLS ===\n${skills}` : "";
  const multiple = positions.length > 1;
  return `You are helping me quickly triage job posting(s) against my master resume.

I will give you my MASTER RESUME${skills && skills.trim() ? ", a separate SKILLS list," : ""} and a JSON array of ${multiple ? "job postings" : "one job posting"} (each has an "id", a "title", and a "snippet" of its description).

For EACH one, decide whether it's a plausible, worthwhile match for me to tailor and submit my resume to.

Be OPTIMISTIC: default to "relevant": true unless the role is clearly a mismatch (wrong field/discipline entirely, a seniority level far outside my experience, etc). When in doubt or the snippet is thin, lean toward true — the cost of me skipping a decent opportunity is worse than spending a few minutes tailoring a resume for one that turns out mediocre.

Reply with ONLY a single fenced code block containing a valid JSON array, nothing before or after it — one object per input id, in this exact shape:
\`\`\`json
[{ "id": "p0", "relevant": true, "reason": "one short sentence why" }]
\`\`\`

=== MASTER RESUME ===
${resume}${skillsBlock}

=== ${multiple ? "JOB POSTINGS" : "JOB POSTING"} ===
${JSON.stringify(positions, null, 2)}
`;
}

if (typeof self !== "undefined") {
  self.PromptBuilders = { buildPrompt, buildRelevancePrompt };
}
