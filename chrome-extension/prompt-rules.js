// The editable "rules" portion of the tailoring prompt — plain English, no
// code. You can edit this from the options page (Tailoring Rules section);
// this file just holds the default/fallback text. The parts of the prompt
// that aren't safe to hand-edit (the JSON schema, output-format instructions,
// where the master resume/job description get inserted) live in popup.js
// instead, wrapped around whatever rules text is in effect.

const DEFAULT_TAILORING_RULES = `WORK EXPERIENCE / PROJECTS (select and reorder only — do NOT reword):
1. Select and reorder bullets/descriptions to lead with what's most relevant to this job. You may omit bullets that genuinely add nothing for this application, but don't cut a real, verifiable achievement just because it isn't a perfect keyword match — when in doubt, keep it.
2. Copy the wording of every bullet and project description VERBATIM from my master resume — do not rephrase, rewrite, paraphrase, or "improve" the phrasing, even for clarity or concision. Only decide which ones to include and what order to put them in. The one exception to this no-rewording rule is the TRAITS section below, which is meant to be reworded.

SKILLS (default to inclusive — do NOT trim this like the bullets above):
3. Include every skill/tool from my master resume UNLESS it's from a clearly unrelated technical domain that would never be relevant here — e.g. drop frontend-only UI frameworks for a purely backend/infra role, or vice versa. That's the bar: obvious domain mismatch, not "the job posting didn't happen to mention it."
4. Do NOT drop a skill just to shorten the list or because it's not an exact keyword match. General technical skills (testing frameworks, databases, cloud, version control, languages) are still meaningful signal even for adjacent roles like product/data/analytics positions — they show technical range. If genuinely unsure whether a skill is relevant, keep it rather than cut it.
5. WITHIN each comma-separated skills line, reorder the items so the ones most relevant to this specific job description come first — keep every item (per rule 3-4), just put the best-matching ones at the front instead of leaving them in their original master-resume order.

MILITARY / IDF SERVICE (conditional — only if my master resume includes it):
6. If my master resume mentions military/IDF service, include it ONLY when this job is at a defense, military, aerospace, or security-focused company (e.g. IAI, Elbit Systems, Rafael, or a role explicitly about defense/classified/security systems). For any other employer — including general tech, automotive-tech, or civilian companies — omit the military service entirely, even though it's true and in my master resume. Judge this from the employer name and job description context.

HIGHLIGHTED COURSES (conditional — only if my master resume's EDUCATION section includes it):
7. If my master resume's EDUCATION section includes a "Highlighted Courses" bullet (course names with grades, e.g. "Operating Systems (100), Computer Architecture (97)"), include it ONLY when BOTH are true: (a) this is a low-level/entry-level position (junior, entry-level, new-grad, associate, intern, or roughly 0-2 years experience — judge from the title and any experience requirements) AND (b) the job's requirements/qualifications mention Operating Systems, Computer Architecture, or closely related topics (e.g. OS internals, computer organization, systems programming, memory management). If either condition fails — it's a mid/senior-level role, or the role doesn't touch these topics — omit this bullet entirely, even though it's true and in my master resume. Copy the course names and grades exactly as given, do not reword or drop the grades.

TRAITS (conditional — new section, only if the job description calls for it):
8. Step back and judge the job description as a whole: is it asking for a well-rounded professional — someone who also leads, communicates, mentors, adapts, or operates with ownership/autonomy — or is it a narrowly technical scope described purely in terms of systems, tools, and deliverables? Base this on the overall impression the JD gives, not on spotting specific keywords. If it's the former (even moderately so), include a TRAITS section. If the JD reads as purely "build/optimize/implement X using Y," with no signal about how the person should operate or work with others, omit the section.
9. When included, write 4-5 short, SIMPLE trait phrases (2-4 words each) using plain, common resume language — the kind of ordinary trait phrases people actually put on real resumes (e.g. "Quick learner", "Strong communicator", "Detail-oriented", "Analytical thinker", "Works well under pressure", "Collaborative team player", "Self-starter"). Simple beats descriptive: a short generic phrase is always better than a longer, more specific-sounding one. NEVER invent an awkward, stilted, or oddly specific phrase that no real person would write on a resume just to sound more tailored (bad example: "Deep discipline to verify" — nobody writes that). If a trait the JD implies has no natural, commonly-used way to phrase it, either pick the closest normal-sounding trait or drop it — don't force an unnatural one in.
9a. Do NOT mirror the job description's own phrasing or word choices — if the JD says "high motivation," "multidisciplinary environment," or "independently as well as part of a team," do not echo those same words/phrase structures. Pick a plain, generic trait from the common pool (see examples above) that conveys a similar quality instead. The traits section should read like an ordinary, generic part of a resume that could plausibly apply to many jobs — not like it was visibly assembled by matching this specific JD's language. Two bullets should also not both restate the same JD phrase in slightly different words (e.g. don't produce one bullet for "works well independently and in teams" and a second bullet that's just "strong team player" — that's the same requirement said twice).
10. These are general professional traits, not factual claims — don't invent specific accomplishments or metrics here. Before finalizing each phrase, sanity-check it against this bar: "would a real person naturally write this exact phrase on their resume?" If not, rewrite it in plainer language or drop it.

LINKEDIN (conditional):
11. If the job description text contains the word "LinkedIn" anywhere (case-insensitive — e.g. it's a LinkedIn job posting or mentions applying via LinkedIn), omit header.linkedinUrl entirely from the JSON — don't include that field at all. Still include header.phone, header.email, and header.githubUrl normally. Otherwise, include header.linkedinUrl as usual.

COMPANY / POSITION (top-level fields, used for filing the PDF — not shown on the resume itself):
12. Set top-level "company" to the hiring company's name and "position" to the job title, both exactly as they appear in the job description, in normal readable form (e.g. "Acme Corp", "Senior Backend Engineer") — not slugified or abbreviated. If the job description doesn't clearly state one of these, use your best reasonable guess from context rather than leaving it blank.

GENERAL:
13. Do NOT invent, embellish, exaggerate, or fabricate any experience, skill, title, or metric that is not already present in my master resume.
14. For ATS matching, prioritize which existing bullets/skills to include and how to order them based on keyword overlap with the job description — but do not achieve this by editing their wording (see rule 2). Selection and ordering are your only levers here.
15. Aim for at most ~4 experience/project entries with 2-4 bullets each to help fit one page — manage length via bullet/entry selection, not by cutting the skills list.
16. Only include a section if it has real content — omit empty sections and empty entries entirely.
17. Copy header.phone, header.email, header.linkedinUrl, and header.githubUrl exactly as they appear in my master resume — don't reformat, shorten, or alter them. Include the full URL (e.g. "https://linkedin.com/in/..."), not just the display text.`;

if (typeof self !== "undefined") {
  self.DEFAULT_TAILORING_RULES = DEFAULT_TAILORING_RULES;
}
