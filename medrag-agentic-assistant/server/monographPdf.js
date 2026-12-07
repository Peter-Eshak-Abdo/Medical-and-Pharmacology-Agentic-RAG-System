// PDF generation (pdfkit) for drug monographs and clinical reference documents.
// Section headings are written as "== Title ==" on their own line so that ingestion can
// recover exact section metadata after text extraction (see ingestion.detectSections).
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const COLORS = { ink: '#111827', muted: '#4b5563', accent: '#0f766e', warn: '#b91c1c', rule: '#d1d5db' };

function createDoc(title, subject) {
  return new PDFDocument({
    size: 'A4',
    margins: { top: 56, bottom: 64, left: 56, right: 56 },
    bufferPages: true,
    info: { Title: title, Subject: subject, Author: 'MedRAG Agentic Assistant (generated from public sources)', Creator: 'pdfkit' },
  });
}

function addFooters(doc, label) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const y = doc.page.height - 40;
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fontSize(7.5).fillColor(COLORS.muted).font('Helvetica');
    doc.text(`${label} - page ${i + 1} of ${range.count}`, doc.page.margins.left, y, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      align: 'center',
      lineBreak: false,
    });
    doc.page.margins.bottom = bottom;
  }
}

function heading(doc, title, color = COLORS.accent) {
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fontSize(12).fillColor(color).text(`== ${title} ==`);
  doc.moveDown(0.25);
}

function body(doc, text) {
  doc.font('Helvetica').fontSize(9.5).fillColor(COLORS.ink);
  for (const para of String(text).split(/\n{2,}/)) {
    doc.text(para.replace(/\n/g, ' '), { align: 'left', lineGap: 1.5 });
    doc.moveDown(0.35);
  }
}

function keyValue(doc, key, value) {
  if (!value || (Array.isArray(value) && value.length === 0)) return;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(COLORS.ink).text(`${key}: `, { continued: true });
  doc.font('Helvetica').fillColor(COLORS.muted).text(Array.isArray(value) ? value.join(', ') : String(value));
}

function finish(doc, filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(filePath);
    out.on('finish', () => resolve(fs.statSync(filePath).size));
    out.on('error', reject);
    doc.pipe(out);
    doc.end();
  });
}

/** Render a monograph JSON (schema medrag.monograph.v1) to a PDF file. Returns the byte size. */
export async function writeMonographPdf(monograph, filePath) {
  const doc = createDoc(`${monograph.drugName} - FDA Drug Label Monograph`, monograph.category);
  doc.font('Helvetica-Bold').fontSize(20).fillColor(COLORS.ink).text(`${monograph.drugName}`);
  doc.font('Helvetica').fontSize(10).fillColor(COLORS.accent).text(`FDA Drug Label Monograph - ${monograph.category}`);
  doc.moveDown(0.6);
  keyValue(doc, 'Drug', monograph.drugName);
  keyValue(doc, 'Generic name', monograph.genericName);
  keyValue(doc, 'Brand names', monograph.brandNames);
  keyValue(doc, 'Therapeutic category', monograph.category);
  keyValue(doc, 'Pharmacologic class', monograph.pharmClass);
  keyValue(doc, 'Manufacturer (label holder)', monograph.manufacturer);
  keyValue(doc, 'Routes', monograph.routes);
  keyValue(doc, 'Product type', monograph.productType);

  heading(doc, 'Source and Provenance', COLORS.muted);
  const p = monograph.provenance;
  keyValue(doc, 'Source', p.source);
  keyValue(doc, 'SPL set_id', p.setId);
  keyValue(doc, 'Label version', p.version);
  keyValue(doc, 'Effective date', p.effectiveTime);
  keyValue(doc, 'Retrieved at', p.retrievedAt);
  keyValue(doc, 'Query URL', p.queryUrl);
  doc.moveDown(0.3);
  doc.font('Helvetica-Oblique').fontSize(8).fillColor(COLORS.muted).text(p.disclaimer);

  for (const section of monograph.sections) {
    heading(doc, section.title, section.key === 'boxed_warning' ? COLORS.warn : COLORS.accent);
    body(doc, section.text);
  }
  addFooters(doc, `${monograph.drugName} | openFDA set_id ${p.setId ?? 'n/a'}`);
  return finish(doc, filePath);
}

/** Render a clinical reference document ({title, subtitle, sections:[{title,text}], references:[]}) to PDF. */
export async function writeReferencePdf(reference, filePath) {
  const doc = createDoc(reference.title, 'Clinical Reference');
  doc.font('Helvetica-Bold').fontSize(18).fillColor(COLORS.ink).text(reference.title);
  if (reference.subtitle) doc.font('Helvetica').fontSize(10).fillColor(COLORS.accent).text(reference.subtitle);
  for (const section of reference.sections) {
    heading(doc, section.title);
    body(doc, section.text);
  }
  if (reference.references?.length) {
    heading(doc, 'References', COLORS.muted);
    body(doc, reference.references.map((r, i) => `${i + 1}. ${r}`).join('\n\n'));
  }
  addFooters(doc, reference.title);
  return finish(doc, filePath);
}

/** Plain-text rendering using the same "== Title ==" convention (for .txt reference files). */
export function referenceToText(reference) {
  const parts = [reference.title];
  if (reference.subtitle) parts.push(reference.subtitle);
  for (const s of reference.sections) parts.push(`== ${s.title} ==\n${s.text}`);
  if (reference.references?.length) parts.push(`== References ==\n${reference.references.map((r, i) => `${i + 1}. ${r}`).join('\n')}`);
  return parts.join('\n\n') + '\n';
}
