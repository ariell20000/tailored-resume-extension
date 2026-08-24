// Minimal single-page PDF writer (no external libraries).
// Supports Times-Roman / Times-Bold text, solid-color fills, and thin rule lines.
// Good enough for a one-page text resume; not a general-purpose PDF library.

const TIMES_ROMAN_WIDTHS = {
  " ": 250, "!": 333, "\"": 408, "#": 500, "$": 500, "%": 833, "&": 778, "'": 180,
  "(": 333, ")": 333, "*": 500, "+": 564, ",": 250, "-": 333, ".": 250, "/": 278,
  "0": 500, "1": 500, "2": 500, "3": 500, "4": 500, "5": 500, "6": 500, "7": 500, "8": 500, "9": 500,
  ":": 278, ";": 278, "<": 564, "=": 564, ">": 564, "?": 444, "@": 921,
  "A": 722, "B": 667, "C": 667, "D": 722, "E": 611, "F": 556, "G": 722, "H": 722, "I": 333, "J": 389,
  "K": 722, "L": 611, "M": 889, "N": 722, "O": 722, "P": 556, "Q": 722, "R": 667, "S": 556, "T": 611,
  "U": 722, "V": 722, "W": 944, "X": 722, "Y": 722, "Z": 611,
  "[": 333, "\\": 278, "]": 333, "^": 469, "_": 500, "`": 333,
  "a": 444, "b": 500, "c": 444, "d": 500, "e": 444, "f": 333, "g": 500, "h": 500, "i": 278, "j": 278,
  "k": 500, "l": 278, "m": 778, "n": 500, "o": 500, "p": 500, "q": 500, "r": 333, "s": 389, "t": 278,
  "u": 500, "v": 500, "w": 722, "x": 500, "y": 500, "z": 444,
  "{": 480, "|": 200, "}": 480, "~": 541
};

const TIMES_BOLD_WIDTHS = {
  " ": 250, "!": 333, "\"": 555, "#": 500, "$": 500, "%": 1000, "&": 833, "'": 278,
  "(": 333, ")": 333, "*": 500, "+": 570, ",": 250, "-": 333, ".": 250, "/": 278,
  "0": 500, "1": 500, "2": 500, "3": 500, "4": 500, "5": 500, "6": 500, "7": 500, "8": 500, "9": 500,
  ":": 333, ";": 333, "<": 570, "=": 570, ">": 570, "?": 500, "@": 930,
  "A": 722, "B": 667, "C": 722, "D": 722, "E": 667, "F": 611, "G": 778, "H": 778, "I": 389, "J": 500,
  "K": 778, "L": 667, "M": 944, "N": 722, "O": 778, "P": 611, "Q": 778, "R": 722, "S": 556, "T": 667,
  "U": 722, "V": 722, "W": 1000, "X": 722, "Y": 722, "Z": 667,
  "[": 333, "\\": 278, "]": 333, "^": 581, "_": 500, "`": 333,
  "a": 500, "b": 556, "c": 444, "d": 556, "e": 444, "f": 333, "g": 500, "h": 556, "i": 278, "j": 333,
  "k": 556, "l": 278, "m": 833, "n": 556, "o": 500, "p": 556, "q": 556, "r": 444, "s": 389, "t": 333,
  "u": 556, "v": 500, "w": 722, "x": 500, "y": 500, "z": 444,
  "{": 394, "|": 220, "}": 394, "~": 520
};

function textWidth(text, font, size) {
  const table = font === "bold" ? TIMES_BOLD_WIDTHS : TIMES_ROMAN_WIDTHS;
  let units = 0;
  for (const ch of text) units += table[ch] || 500;
  return (units / 1000) * size;
}

// Greedy word wrap. Returns an array of lines, each <= maxWidth.
function wrapText(text, font, size, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? current + " " + word : word;
    if (textWidth(candidate, font, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// WinAnsiEncoding byte for a bullet character (see font dict's /Encoding below).
const BULLET_BYTE = "\x95";

function escapePdfText(str) {
  // Base14 fonts only support WinAnsi/Latin-1; strip anything else, but keep
  // the bullet char by mapping it to its WinAnsiEncoding byte first.
  return str
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, "\"")
    .replace(/[–—]/g, "-")
    .replace(/•/g, BULLET_BYTE)
    .replace(/[^\x20-\x7E\x95]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

// PDF content streams are raw bytes, not UTF-8 text — encode 1 char = 1 byte
// (Latin-1 style) so bytes like BULLET_BYTE survive intact.
function latin1Encode(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
  return bytes;
}

function escapePdfLiteral(str) {
  return str.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

class PdfDoc {
  constructor({ width = 612, height = 792 } = {}) {
    this.width = width;
    this.height = height;
    this.ops = [];
    this.links = [];
  }

  // Clickable rectangle over (x, y)-(x+w, y+h) in PDF user space (y up from bottom).
  link(x, y, w, h, url) {
    this.links.push({ x, y, w, h, url });
  }

  text(x, y, str, { font = "regular", size = 10, color = [0, 0, 0] } = {}) {
    const clean = escapePdfText(str);
    if (!clean) return;
    const fontKey = font === "bold" ? "/F2" : "/F1";
    this.ops.push(
      `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg`,
      "BT",
      `${fontKey} ${size} Tf`,
      `${x.toFixed(2)} ${y.toFixed(2)} Td`,
      `(${clean}) Tj`,
      "ET"
    );
  }

  rect(x, y, w, h, color = [0, 0, 0]) {
    this.ops.push(
      `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg`,
      `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`
    );
  }

  build() {
    const content = this.ops.join("\n");
    const objects = [];
    // Fixed object numbers 1-6: Catalog, Pages, Page, F1, F2, Contents.
    // Link annotations (if any) follow starting at object 7.
    const annotIds = this.links.map((_, i) => 7 + i);
    const annotsRef = annotIds.length ? `/Annots[${annotIds.map((id) => `${id} 0 R`).join(" ")}]` : "";

    objects.push("<</Type/Catalog/Pages 2 0 R>>");
    objects.push("<</Type/Pages/Kids[3 0 R]/Count 1>>");
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${this.width} ${this.height}]` +
        `/Resources<</Font<</F1 4 0 R/F2 5 0 R>>>>/Contents 6 0 R${annotsRef}>>`
    );
    objects.push("<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>");
    objects.push("<</Type/Font/Subtype/Type1/BaseFont/Times-Bold/Encoding/WinAnsiEncoding>>");

    const contentBytes = latin1Encode(content);
    objects.push({ stream: contentBytes });

    for (const link of this.links) {
      const x2 = link.x + link.w;
      const y2 = link.y + link.h;
      const uri = escapePdfLiteral(link.url);
      objects.push(
        `<</Type/Annot/Subtype/Link/Rect[${link.x.toFixed(2)} ${link.y.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}]` +
          `/Border[0 0 0]/A<</Type/Action/S/URI/URI(${uri})>>>>`
      );
    }

    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    const encoder = new TextEncoder();
    const chunks = [encoder.encode(pdf)];
    let offset = chunks[0].length;

    objects.forEach((obj, i) => {
      offsets.push(offset);
      const num = i + 1;
      if (obj && obj.stream) {
        const header = `${num} 0 obj\n<</Length ${obj.stream.length}>>\nstream\n`;
        const footer = "\nendstream\nendobj\n";
        const headerBytes = encoder.encode(header);
        const footerBytes = encoder.encode(footer);
        chunks.push(headerBytes, obj.stream, footerBytes);
        offset += headerBytes.length + obj.stream.length + footerBytes.length;
      } else {
        const text = `${num} 0 obj\n${obj}\nendobj\n`;
        const bytes = encoder.encode(text);
        chunks.push(bytes);
        offset += bytes.length;
      }
    });

    const xrefStart = offset;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    const trailer =
      `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\n` +
      `startxref\n${xrefStart}\n%%EOF`;
    chunks.push(encoder.encode(xref + trailer));

    const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }
}

if (typeof self !== "undefined") {
  self.PdfDoc = PdfDoc;
  self.pdfTextWidth = textWidth;
  self.pdfWrapText = wrapText;
}
