// Para cada campo de un PDF, encuentra el texto impreso más cercano (label
// visible) usando la posición real de página, no solo el nombre interno del
// campo. Sirve para desambiguar campos como los "CountryofBirth" duplicados
// en I-130A Part 1 (padre vs madre) con certeza en vez de adivinar.
const fs = require('fs');

function distance(tx, ty, fx, fy) {
  return Math.hypot(tx - fx, ty - fy);
}

async function main() {
  const [, , inputPdf, pageArg] = process.argv;
  const targetPages = pageArg ? pageArg.split(',').map(Number) : null;

  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(inputPdf));
  const pdf = await pdfjsLib.getDocument({ data }).promise;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    if (targetPages && !targetPages.includes(pageNum)) continue;
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const annotations = await page.getAnnotations({ intent: 'display' });

    const textItems = textContent.items
      .filter((it) => it.str && it.str.trim())
      .map((it) => ({
        str: it.str.trim(),
        x: it.transform[4],
        y: viewport.height - it.transform[5],
      }));

    console.log(`\n=== Página ${pageNum} ===`);
    for (const ann of annotations) {
      if (!ann.fieldName || !['Tx', 'Btn', 'Ch'].includes(ann.fieldType)) continue;
      const [x0, y0, x1, y1] = ann.rect;
      const fieldX = x0;
      const fieldY = viewport.height - y1;

      // candidatos: texto en la misma línea a la izquierda, o inmediatamente arriba
      const sameLine = textItems.filter((t) => Math.abs(t.y - fieldY) < 8 && t.x < fieldX + 5);
      const above = textItems.filter((t) => t.y < fieldY && fieldY - t.y < 20);

      let label = '';
      if (sameLine.length) {
        sameLine.sort((a, b) => distance(a.x, a.y, fieldX, fieldY) - distance(b.x, b.y, fieldX, fieldY));
        label = sameLine.slice(0, 3).map((t) => t.str).join(' ');
      } else if (above.length) {
        above.sort((a, b) => distance(a.x, a.y, fieldX, fieldY) - distance(b.x, b.y, fieldX, fieldY));
        label = above.slice(0, 3).map((t) => t.str).join(' ');
      }

      const shortName = ann.fieldName.split('.').pop();
      console.log(`${shortName.padEnd(45)} <- "${label}"`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
