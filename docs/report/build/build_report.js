// Builds docs/report/Awaaz_AWT_Project_Report.docx. Run: node build_report.js
const fs = require('fs');
const path = require('path');
const { d, FONT, p } = require('./lib');

const META = {
  title: 'Awaaz Business',
  subtitle: 'A Voice-First, Multi-Tenant Business Assistant for Small Businesses in Pakistan',
  course: 'CSC337 Advanced Web Technologies — Semester Project',
  student: '[Student name]',          // filled in by the student
  regNo: '[Registration number]',
  instructor: '[Instructor name]',
  date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
};

const center = (text, size, opts = {}) => new d.Paragraph({
  alignment: d.AlignmentType.CENTER, spacing: { after: 160 },
  children: [new d.TextRun({ text, size, font: FONT, ...opts })],
});

const titlePage = [
  center('COMSATS University Islamabad', 32, { bold: true }),
  center('Department of Computer Science', 26),
  new d.Paragraph({ text: '', spacing: { after: 1600 } }),
  center(META.title, 64, { bold: true }),
  center(META.subtitle, 28, { color: '4B4F57' }),
  new d.Paragraph({ text: '', spacing: { after: 1200 } }),
  center(META.course, 24),
  center(`Submitted by: ${META.student} (${META.regNo})`, 24),
  center(`Submitted to: ${META.instructor}`, 24),
  center(META.date, 24),
];

const tocPage = [
  new d.Paragraph({ pageBreakBefore: true, children: [new d.TextRun({ text: 'Table of Contents', bold: true, size: 32, font: FONT })], spacing: { after: 240 } }),
  new d.TableOfContents('Table of Contents', { hyperlink: true, headingStyleRange: '1-3' }),
  p([{ i: 'If page numbers do not show, right-click the table and choose Update Field.' }]),
];

// .flat(Infinity): a helper that returns an array (table, figure, code) can never nest by mistake.
const body = [
  ...require('./sections/ch1_introduction')(),
  ...require('./sections/ch2_to_end')(),
].flat(Infinity);

const heading = (size, before, after) => ({
  run: { font: FONT, size, bold: true, color: '111111' },
  paragraph: { spacing: { before, after }, keepNext: true, keepLines: true },
});

const doc = new d.Document({
  creator: 'Awaaz Business project',
  title: 'Awaaz Business — AWT Project Report',
  features: { updateFields: true },
  styles: {
    default: {
      document: { run: { font: FONT, size: 22 }, paragraph: { spacing: { line: 276 } } },
      heading1: heading(32, 0, 240),
      heading2: heading(26, 280, 120),
      heading3: heading(23, 200, 100),
    },
    paragraphStyles: [
      { id: 'Caption', name: 'Caption', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 18, italics: true, color: '4B4F57' }, paragraph: { spacing: { before: 80, after: 200 } } },
    ],
  },
  numbering: {
    config: [
      { reference: 'bullets', levels: [0, 1].map((level) => ({ level, format: d.LevelFormat.BULLET, text: level ? '–' : '•', alignment: d.AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) },
      { reference: 'numbers', levels: [{ level: 0, format: d.LevelFormat.DECIMAL, text: '%1.', alignment: d.AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
      // Heading numbering: 1, 1.1, 1.1.1
      { reference: 'headings', levels: [
        { level: 0, format: d.LevelFormat.DECIMAL, text: '%1', alignment: d.AlignmentType.LEFT },
        { level: 1, format: d.LevelFormat.DECIMAL, text: '%1.%2', alignment: d.AlignmentType.LEFT },
        { level: 2, format: d.LevelFormat.DECIMAL, text: '%1.%2.%3', alignment: d.AlignmentType.LEFT },
      ] },
    ],
  },
  sections: [
    { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children: titlePage },
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 }, pageNumbers: { start: 1 } } },
      headers: { default: new d.Header({ children: [new d.Paragraph({ alignment: d.AlignmentType.RIGHT, children: [new d.TextRun({ text: 'Awaaz Business — CSC337 Project Report', size: 18, color: '8A8F98' })] })] }) },
      footers: { default: new d.Footer({ children: [new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ children: ['Page ', d.PageNumber.CURRENT, ' of ', d.PageNumber.TOTAL_PAGES], size: 18 })] })] }) },
      children: [...tocPage, ...body],
    },
  ],
});

const out = path.join(__dirname, '..', 'Awaaz_AWT_Project_Report.docx');
d.Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(out, buf); console.log('Wrote', out, buf.length, 'bytes'); });
