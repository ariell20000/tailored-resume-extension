// Lays out a tailored-resume JSON object into a one-page PDF. The visual
// template (colors, sizes, margins, section order) is configurable via a
// "format" object — see DEFAULT_FORMAT — so it can be tuned from the
// options page without editing this file.

const PAGE_WIDTH = 612; // US Letter, points
const PAGE_HEIGHT = 792;

const DEFAULT_FORMAT = {
  headingColor: [0.106, 0.478, 0.478], // name + section headings + rule lines
  linkColor: [0.145, 0.318, 0.729],
  textColor: [0.06, 0.06, 0.06], // body text
  metaColor: [0.35, 0.35, 0.35], // right-aligned dates
  margin: 42,
  nameSize: 20,
  contactSize: 9.5,
  headingSize: 11,
  bodySize: 10,
  lineSpacing: 1.28, // line-height multiplier within a paragraph/bullet
  sectionGap: 13, // vertical space before each section heading
  entryGap: 6, // vertical space between entries within a section
  bulletIndent: 14, // how far bullets are indented from the margin
  ruleThickness: 1, // section-heading underline thickness
  sectionOrder: ["EDUCATION", "SKILLS", "PROJECTS", "TRAITS", "WORK EXPERIENCE", "VOLUNTEERING & LEADERSHIP"]
};

function mergeFormat(overrides) {
  const f = Object.assign({}, DEFAULT_FORMAT, overrides || {});
  f.headingColor = (overrides && overrides.headingColor) || DEFAULT_FORMAT.headingColor;
  f.linkColor = (overrides && overrides.linkColor) || DEFAULT_FORMAT.linkColor;
  f.textColor = (overrides && overrides.textColor) || DEFAULT_FORMAT.textColor;
  f.metaColor = (overrides && overrides.metaColor) || DEFAULT_FORMAT.metaColor;
  f.sectionOrder =
    overrides && Array.isArray(overrides.sectionOrder) && overrides.sectionOrder.length
      ? overrides.sectionOrder
      : DEFAULT_FORMAT.sectionOrder;
  return f;
}

// For PM/managerial roles, WORK EXPERIENCE reads better right after PROJECTS
// (leadership/impact first) rather than after TRAITS.
function isManagementPosition(position) {
  return /product\s*(manager|owner)|\bmanager\b|\bmanaging\b|\bmanagement\b/i.test(position || "");
}

function reorderForManagement(sectionOrder) {
  const order = sectionOrder.slice();
  const norm = (s) => (s || "").trim().toUpperCase();
  const weIdx = order.findIndex((s) => norm(s) === "WORK EXPERIENCE");
  const traitsIdx = order.findIndex((s) => norm(s) === "TRAITS");
  if (weIdx === -1 || traitsIdx === -1 || weIdx < traitsIdx) return order;
  const [we] = order.splice(weIdx, 1);
  const newTraitsIdx = order.findIndex((s) => norm(s) === "TRAITS");
  order.splice(newTraitsIdx, 0, we);
  return order;
}

function orderSections(sections, sectionOrder) {
  const order = sectionOrder.map((s) => s.trim().toUpperCase());
  const withIndex = sections.map((s, i) => ({ s, i }));
  withIndex.sort((a, b) => {
    const ai = order.indexOf((a.s.heading || "").trim().toUpperCase());
    const bi = order.indexOf((b.s.heading || "").trim().toUpperCase());
    const aRank = ai === -1 ? order.length + a.i : ai;
    const bRank = bi === -1 ? order.length + b.i : bi;
    return aRank - bRank;
  });
  return withIndex.map((x) => x.s);
}

// PDF URI actions need an absolute URL; add a scheme if Claude (or the
// source resume text) omitted one.
function absoluteUrl(url) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

// Shows the actual URL as the link text (e.g. "https://github.com/...")
// rather than a "GitHub"/"LinkedIn" label.
function buildContactParts(header, linkColor) {
  const parts = [];
  if (header.phone) parts.push({ text: header.phone });
  if (header.email) parts.push({ text: header.email });
  if (header.linkedinUrl) {
    const url = absoluteUrl(header.linkedinUrl);
    parts.push({ text: url, url, color: linkColor });
  }
  if (header.githubUrl) {
    const url = absoluteUrl(header.githubUrl);
    parts.push({ text: url, url, color: linkColor });
  }
  if (Array.isArray(header.links)) {
    for (const l of header.links) {
      if (l && l.label && l.url) parts.push({ text: l.label, url: absoluteUrl(l.url), color: linkColor });
    }
  }
  return parts;
}

function buildCommands(resume, scale, format) {
  const cmds = [];
  let y = 0; // distance from top of the printable area
  const MARGIN = format.margin;
  const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
  const TEAL = format.headingColor;
  const LINK_COLOR = format.linkColor;
  const BLACK = format.textColor;
  const GRAY = format.metaColor;

  const sizes = {
    name: format.nameSize * scale,
    contact: format.contactSize * scale,
    heading: format.headingSize * scale,
    body: format.bodySize * scale,
    entryGap: format.entryGap * scale,
    sectionGapBefore: format.sectionGap * scale,
    lineGap: format.lineSpacing
  };

  function lineHeight(size) {
    return size * sizes.lineGap;
  }

  function centerText(text, size, font, color) {
    const w = self.pdfTextWidth(text, font, size);
    const x = (PAGE_WIDTH - w) / 2;
    cmds.push({ type: "text", x, y: y + size * 0.8, text, font, size, color });
    y += lineHeight(size);
  }

  function contactLine(parts, size) {
    const font = "regular";
    const sep = " • ";
    const sepWidth = self.pdfTextWidth(sep, font, size);
    const widths = parts.map((p) => self.pdfTextWidth(p.text, font, size));
    const total = widths.reduce((a, b) => a + b, 0) + sepWidth * (parts.length - 1);
    let x = (PAGE_WIDTH - total) / 2;
    parts.forEach((p, i) => {
      const w = widths[i];
      cmds.push({ type: "text", x, y: y + size * 0.8, text: p.text, font, size, color: p.color || BLACK });
      if (p.url) {
        cmds.push({ type: "link", x, y, w, h: size * 1.05, url: p.url });
      }
      x += w;
      if (i < parts.length - 1) {
        cmds.push({ type: "text", x, y: y + size * 0.8, text: sep, font, size, color: BLACK });
        x += sepWidth;
      }
    });
    y += lineHeight(size);
  }

  function paragraph(text, { x = MARGIN, width = CONTENT_WIDTH, size = sizes.body, font = "regular", color = BLACK } = {}) {
    const lines = self.pdfWrapText(text, font, size, width);
    for (const line of lines) {
      cmds.push({ type: "text", x, y: y + size * 0.8, text: line, font, size, color });
      y += lineHeight(size);
    }
  }

  function bulletLine(text, { indent = format.bulletIndent } = {}) {
    const size = sizes.body;
    const bulletX = MARGIN + indent;
    const textX = bulletX + 10;
    const width = CONTENT_WIDTH - indent - 10;
    const lines = self.pdfWrapText(text, "regular", size, width);
    lines.forEach((line, i) => {
      if (i === 0) {
        cmds.push({ type: "text", x: bulletX, y: y + size * 0.8, text: "•", font: "regular", size, color: BLACK });
      }
      cmds.push({ type: "text", x: textX, y: y + size * 0.8, text: line, font: "regular", size, color: BLACK });
      y += lineHeight(size);
    });
  }

  function rowTwoSide(left, right, { font = "bold", size = sizes.body, color = BLACK } = {}) {
    cmds.push({ type: "text", x: MARGIN, y: y + size * 0.8, text: left, font, size, color });
    if (right) {
      const w = self.pdfTextWidth(right, "regular", size);
      cmds.push({ type: "text", x: PAGE_WIDTH - MARGIN - w, y: y + size * 0.8, text: right, font: "regular", size, color: GRAY });
    }
    y += lineHeight(size);
  }

  function sectionHeading(title) {
    y += sizes.sectionGapBefore;
    cmds.push({ type: "text", x: MARGIN, y: y + sizes.heading * 0.8, text: title.toUpperCase(), font: "bold", size: sizes.heading, color: TEAL });
    y += lineHeight(sizes.heading) * 0.9; // clear descenders before drawing the rule
    cmds.push({ type: "rect", x: MARGIN, y: y, w: CONTENT_WIDTH, h: format.ruleThickness * scale, color: TEAL });
    y += lineHeight(sizes.heading) * 0.35;
  }

  // Header
  if (resume.header && resume.header.name) {
    centerText(resume.header.name, sizes.name, "bold", TEAL);
    y += 2 * scale;
  }
  if (resume.header) {
    const contactParts = buildContactParts(resume.header, LINK_COLOR);
    if (contactParts.length) contactLine(contactParts, sizes.contact);
  }

  const orderedSections = orderSections(resume.sections || [], format.sectionOrder);

  for (const section of orderedSections) {
    if (!section || !section.heading) continue;
    const hasContent =
      (section.entries && section.entries.length) ||
      (section.lines && section.lines.length) ||
      (section.bullets && section.bullets.length);
    if (!hasContent) continue;

    sectionHeading(section.heading);

    if (section.type === "bullets" && section.bullets) {
      for (const b of section.bullets) bulletLine(b);
    } else if (section.type === "lines" && section.lines) {
      for (const line of section.lines) {
        const text = line.label ? `${line.label} ${line.text}` : line.text;
        const lines = self.pdfWrapText(text, "regular", sizes.body, CONTENT_WIDTH);
        lines.forEach((ln, i) => {
          if (i === 0 && line.label) {
            const labelText = line.label + " ";
            cmds.push({ type: "text", x: MARGIN, y: y + sizes.body * 0.8, text: line.label, font: "bold", size: sizes.body, color: BLACK });
            const labelWidth = self.pdfTextWidth(labelText, "bold", sizes.body);
            const rest = ln.slice(line.label.length).trim();
            cmds.push({ type: "text", x: MARGIN + labelWidth, y: y + sizes.body * 0.8, text: rest, font: "regular", size: sizes.body, color: BLACK });
          } else {
            cmds.push({ type: "text", x: MARGIN, y: y + sizes.body * 0.8, text: ln, font: "regular", size: sizes.body, color: BLACK });
          }
          y += lineHeight(sizes.body);
        });
        y += 2 * scale;
      }
    } else if (section.entries) {
      section.entries.forEach((entry, idx) => {
        if (entry.title) {
          rowTwoSide(entry.title, entry.meta || "", { font: "bold" });
        }
        if (entry.subtitle) {
          cmds.push({ type: "text", x: MARGIN, y: y + sizes.body * 0.8, text: entry.subtitle, font: "bold", size: sizes.body, color: BLACK });
          y += lineHeight(sizes.body);
        }
        if (entry.description) {
          paragraph(entry.description, { size: sizes.body });
        }
        if (entry.bullets) {
          for (const b of entry.bullets) bulletLine(b);
        }
        if (idx < section.entries.length - 1) y += sizes.entryGap;
      });
    }
  }

  if (resume.languages) {
    y += sizes.sectionGapBefore * 0.8;
    cmds.push({ type: "text", x: MARGIN, y: y + sizes.body * 0.8, text: `Languages: ${resume.languages}`, font: "bold", size: sizes.body, color: BLACK });
    y += lineHeight(sizes.body);
  }

  return { commands: cmds, height: y };
}

function renderResumeToPdfBytes(resume, formatOverrides) {
  const format = mergeFormat(formatOverrides);
  if (isManagementPosition(resume.position)) {
    format.sectionOrder = reorderForManagement(format.sectionOrder);
  }
  const availableHeight = PAGE_HEIGHT - format.margin * 2;
  const scales = [1.0, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7];
  let chosen = buildCommands(resume, scales[scales.length - 1], format);
  for (const s of scales) {
    const result = buildCommands(resume, s, format);
    if (result.height <= availableHeight) {
      chosen = result;
      break;
    }
    chosen = result; // fall back to the smallest scale tried
  }

  const doc = new self.PdfDoc({ width: PAGE_WIDTH, height: PAGE_HEIGHT });
  const top = PAGE_HEIGHT - format.margin;
  for (const cmd of chosen.commands) {
    const actualY = top - cmd.y;
    if (cmd.type === "text") {
      doc.text(cmd.x, actualY, cmd.text, { font: cmd.font, size: cmd.size, color: cmd.color });
    } else if (cmd.type === "rect") {
      doc.rect(cmd.x, actualY - cmd.h, cmd.w, cmd.h, cmd.color);
    } else if (cmd.type === "link") {
      doc.link(cmd.x, actualY - cmd.h, cmd.w, cmd.h, cmd.url);
    }
  }
  return doc.build();
}

if (typeof self !== "undefined") {
  self.renderResumeToPdfBytes = renderResumeToPdfBytes;
  self.DEFAULT_PDF_FORMAT = DEFAULT_FORMAT;
}
