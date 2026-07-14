// Fallback: extrae campos AcroForm usando pdfjs-dist (parser más tolerante a
// PDFs con xref/streams atípicos, como suelen venir los formularios de USCIS).
const fs = require('fs');
const path = require('path');

async function main() {
  const [, , inputPdf, formCode, outputCsv] = process.argv;
  if (!inputPdf || !formCode || !outputCsv) {
    console.error('Uso: node extract_catalog_pdfjs.js <archivo.pdf> <form_code> <salida.csv>');
    process.exit(1);
  }

  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(inputPdf));
  const loadingTask = pdfjsLib.getDocument({ data, useSystemFonts: true });
  const pdf = await loadingTask.promise;

  const rows = [];
  const seen = new Set();

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const annotations = await page.getAnnotations({ intent: 'display' });
    for (const ann of annotations) {
      if (!ann.fieldName) continue;
      if (!['Tx', 'Btn', 'Ch'].includes(ann.fieldType)) continue;

      const fieldId = ann.fieldName;
      const key = fieldId + '|' + pageNum;
      if (seen.has(key)) continue;
      seen.add(key);

      let type = 'text';
      if (ann.fieldType === 'Btn') {
        type = ann.radioButton ? 'radio_group' : (ann.checkBox ? 'checkbox' : 'button');
      } else if (ann.fieldType === 'Ch') {
        type = 'choice';
      }

      const partLine = fieldId.match(/Pt(\d+)Line(\d+[a-zA-Z]?)/i) || fieldId.match(/Line(\d+[a-zA-Z]?)/i);
      let part = '', line = '';
      if (partLine) {
        if (partLine.length === 3) { part = partLine[1]; line = partLine[2]; }
        else { line = partLine[1]; }
      }

      const segments = fieldId.split('.');
      const last = segments[segments.length - 1];
      const noIndex = last.replace(/\[\d+\]$/, '');
      const afterLine = noIndex.replace(/^Pt\d+Line\d+[a-zA-Z]?_?/i, '').replace(/^Line\d+[a-zA-Z]?_?/i, '');
      const rawName = afterLine || noIndex;
      const semantic = rawName
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .toLowerCase()
        .replace(/^_+|_+$/g, '');

      let checkedValue = '';
      if (type === 'checkbox' || type === 'radio_group') {
        checkedValue = ann.exportValue ? '/' + String(ann.exportValue).replace(/^\//, '') : (ann.buttonValue ? '/' + String(ann.buttonValue).replace(/^\//,'') : '');
      }

      rows.push({
        page: pageNum,
        part,
        line,
        semantic_name: semantic,
        type,
        field_id: fieldId,
        checked_value: checkedValue,
      });
    }
  }

  const header = 'page,part,line,semantic_name,type,field_id,checked_value';
  const csvEscape = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header, ...rows.map(r =>
    [r.page, r.part, r.line, r.semantic_name, r.type, r.field_id, r.checked_value].map(csvEscape).join(',')
  )];

  fs.writeFileSync(outputCsv, lines.join('\n'), 'utf8');
  console.log(`${formCode}: ${rows.length} campos -> ${outputCsv}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
