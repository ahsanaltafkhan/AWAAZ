// Small helper layer over the `docx` package so section files stay readable.
// Every figure/table caption uses a Word SEQ field, so Word numbers them itself.
const fs = require('fs');
const path = require('path');
const d = require('docx');

const FONT = 'Calibri';
const PAGE_W = 11906 - 2 * 1440; // A4 width minus 1" margins (DXA)

// Numbered headings (1, 1.1, 1.1.1). References/appendices are un-numbered: h1(t, false).
const num = (level, on) => (on ? { numbering: { reference: 'headings', level } } : {});
const h1 = (t, numbered = true) => new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, text: t, pageBreakBefore: true, ...num(0, numbered) });
const h2 = (t, numbered = true) => new d.Paragraph({ heading: d.HeadingLevel.HEADING_2, text: t, ...num(1, numbered) });
const h3 = (t, numbered = true) => new d.Paragraph({ heading: d.HeadingLevel.HEADING_3, text: t, ...num(2, numbered) });

// p('plain') or p(['text ', {b:'bold'}, {i:'italic'}, {code:'x()'}])
function runs(parts) {
  const arr = Array.isArray(parts) ? parts : [parts];
  return arr.map((x) => {
    if (typeof x === 'string') return new d.TextRun(x);
    if (x.b) return new d.TextRun({ text: x.b, bold: true });
    if (x.i) return new d.TextRun({ text: x.i, italics: true });
    if (x.code) return new d.TextRun({ text: x.code, font: 'Consolas', size: 20 });
    return new d.TextRun(String(x));
  });
}
const p = (parts, opts = {}) => new d.Paragraph({ children: runs(parts), spacing: { after: 120 }, ...opts });
const bullet = (parts, level = 0) => new d.Paragraph({ children: runs(parts), numbering: { reference: 'bullets', level } });
const numbered = (parts) => new d.Paragraph({ children: runs(parts), numbering: { reference: 'numbers', level: 0 } });

// Clearly-marked placeholder: never presented as a finished claim.
const pending = (what) => new d.Paragraph({
  children: [new d.TextRun({ text: `[PENDING — ${what}]`, italics: true, color: 'B86E00' })],
  spacing: { after: 120 },
});

function caption(kind, text) {
  return new d.Paragraph({
    style: 'Caption',
    alignment: d.AlignmentType.CENTER,
    children: [new d.TextRun(`${kind} `), new d.SequentialIdentifier(kind), new d.TextRun(`: ${text}`)],
  });
}

// table(['Col A','Col B'], [['a','b'], ...], [w1, w2] in relative units)
function table(headers, rows, rel, captionText) {
  const total = rel ? rel.reduce((a, b) => a + b, 0) : headers.length;
  const widths = (rel || headers.map(() => 1)).map((w) => Math.floor((w / total) * PAGE_W));
  widths[widths.length - 1] += PAGE_W - widths.reduce((a, b) => a + b, 0);
  const border = { style: d.BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
  const borders = { top: border, bottom: border, left: border, right: border };
  const cell = (txt, i, head) => new d.TableCell({
    width: { size: widths[i], type: d.WidthType.DXA },
    borders,
    shading: head ? { type: d.ShadingType.CLEAR, fill: 'F2F3F5', color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new d.Paragraph({ children: [new d.TextRun({ text: String(txt), bold: head, size: 19 })] })],
  });
  const out = [];
  if (captionText) out.push(caption('Table', captionText));
  out.push(new d.Table({
    width: { size: PAGE_W, type: d.WidthType.DXA },
    columnWidths: widths,
    rows: [
      new d.TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true)) }),
      ...rows.map((r) => new d.TableRow({ children: r.map((c, i) => cell(c, i, false)) })),
    ],
  }));
  out.push(new d.Paragraph({ text: '', spacing: { after: 120 } }));
  return out;
}

// figure('screenshots/x.png', 'Caption', widthInches). Missing file => visible pending marker, never a fake image.
function figure(relPath, captionText, widthIn = 6) {
  const abs = path.join(__dirname, '..', relPath);
  if (!fs.existsSync(abs)) return [pending(`figure not yet captured: ${relPath} — ${captionText}`)];
  const buf = fs.readFileSync(abs);
  const { w, h } = pngSize(buf);
  const wpx = widthIn * 96;
  const ext = path.extname(abs).slice(1).toLowerCase();
  return [
    new d.Paragraph({
      alignment: d.AlignmentType.CENTER,
      keepNext: true,
      children: [new d.ImageRun({ type: ext === 'jpg' ? 'jpg' : ext, data: buf, transformation: { width: wpx, height: Math.round((wpx * h) / w) } })],
    }),
    caption('Figure', captionText),
  ];
}
function pngSize(buf) {
  if (buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  // JPEG: scan for SOF marker
  let i = 2;
  while (i < buf.length) {
    const m = buf[i + 1]; const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return { w: 4, h: 3 };
}

function code(lines) {
  return (Array.isArray(lines) ? lines : lines.split('\n')).map((l, idx, all) => new d.Paragraph({
    shading: { type: d.ShadingType.CLEAR, fill: 'F7F7F8', color: 'auto' },
    spacing: { after: idx === all.length - 1 ? 160 : 0 },
    children: [new d.TextRun({ text: l || ' ', font: 'Consolas', size: 18 })],
  }));
}

module.exports = { d, FONT, h1, h2, h3, p, bullet, numbered, pending, caption, table, figure, code };
