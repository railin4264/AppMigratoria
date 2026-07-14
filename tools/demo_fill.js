// Prueba de concepto: llena el I-130 oficial con datos de un caso ficticio,
// usando los field_id exactos del catálogo extraído. Sirve como el
// "i-130_DEMO_filled.pdf" de referencia que valida el enfoque end-to-end.
const fs = require('fs');
const { PDFDocument } = require('@cantoo/pdf-lib');

const DEMO_DATA = {
  // Peticionario (Part 2)
  'form1[0].#subform[0].Pt2Line4a_FamilyName[0]': 'GARCIA',
  'form1[0].#subform[0].Pt2Line4b_GivenName[0]': 'JUAN',
  'form1[0].#subform[0].Pt2Line4c_MiddleName[0]': 'CARLOS',
  'form1[0].#subform[1].Pt2Line7_CountryofBirth[0]': 'MEXICO',
  'form1[0].#subform[1].Pt2Line8_DateofBirth[0]': '03/15/1985',
  'form1[0].#subform[1].Pt2Line10_StreetNumberName[0]': '123 MAIN ST',
  'form1[0].#subform[1].Pt2Line10_CityOrTown[0]': 'HOUSTON',
  'form1[0].#subform[1].Pt2Line10_ZipCode[0]': '77002',
};

const DEMO_CHECKBOXES = {
  'form1[0].#subform[0].Pt1Line1_Spouse[0]': true,
  'form1[0].#subform[1].Pt2Line9_Male[0]': true,
};

async function main() {
  const [, , inputPdf, outputPdf] = process.argv;
  const bytes = fs.readFileSync(inputPdf);
  const pdfDoc = await PDFDocument.load(bytes, { password: '' });
  const form = pdfDoc.getForm();

  for (const [fieldId, value] of Object.entries(DEMO_DATA)) {
    try {
      form.getTextField(fieldId).setText(value);
    } catch (e) {
      console.warn('skip text field', fieldId, e.message);
    }
  }
  for (const [fieldId] of Object.entries(DEMO_CHECKBOXES)) {
    try {
      form.getCheckBox(fieldId).check();
    } catch (e) {
      console.warn('skip checkbox', fieldId, e.message);
    }
  }

  const out = await pdfDoc.save();
  fs.writeFileSync(outputPdf, out);
  console.log(`Demo lleno generado: ${outputPdf} (${out.length} bytes)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
