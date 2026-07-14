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

      // El sufijo de línea (4a, 12b) siempre es minúscula en los formularios USCIS;
      // usar [A-Z]? aquí se comía la primera letra de palabras en PascalCase como
      // "...Line1Checkbox" (lo leía como línea "1C").
      const partLine = fieldId.match(/Pt(\d+)Line(\d+[a-z]?)/) || fieldId.match(/Line(\d+[a-z]?)/);
      let part = '', line = '';
      if (partLine) {
        if (partLine.length === 3) { part = partLine[1]; line = partLine[2]; }
        else { line = partLine[1]; }
      }

      const segments = fieldId.split('.');
      const last = segments[segments.length - 1];
      const noIndex = last.replace(/\[\d+\]$/, '');
      const afterLine = noIndex.replace(/^Pt\d+Line\d+[a-z]?_?/, '').replace(/^Line\d+[a-z]?_?/, '');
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

  // Desambigua campos de texto que se repiten dentro del mismo (part,line,semantic_name):
  // puede ser una fila realmente distinta de un bloque repetible (cónyuge 1 vs 2,
  // hijo 1 vs 2) o el espejo de identidad en la página de firma. En ambos casos
  // necesitan un semantic_name único para poder direccionarse por separado;
  // los checkboxes/radio (unit, eye_color, marital_status...) no se tocan porque
  // esos se distinguen por checked_value, no por repetición de fila.
  const dupGroups = new Map();
  for (const r of rows) {
    if (r.type !== 'text' || r.semantic_name.includes('bar_code')) continue;
    const key = `${r.part}|${r.line}|${r.semantic_name}`;
    if (!dupGroups.has(key)) dupGroups.set(key, []);
    dupGroups.get(key).push(r);
  }
  for (const group of dupGroups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => (Number(a.page) - Number(b.page)) || a.field_id.localeCompare(b.field_id));
    group.forEach((r, i) => {
      if (i > 0) r.semantic_name = `${r.semantic_name}_${i + 1}`;
    });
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
