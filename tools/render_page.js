// Renderiza páginas de un PDF a PNG para poder inspeccionarlas visualmente.
const fs = require('fs');
const { createCanvas } = require('canvas');

async function main() {
  const [, , inputPdf, pagesArg, outDir] = process.argv;
  const pages = pagesArg.split(',').map(Number);

  const path = require('path');
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(inputPdf));
  const standardFontDataUrl = path.join(__dirname, 'node_modules', 'pdfjs-dist', 'standard_fonts') + path.sep;
  const pdf = await pdfjsLib.getDocument({ data, standardFontDataUrl, disableFontFace: true }).promise;

  fs.mkdirSync(outDir, { recursive: true });

  for (const pageNum of pages) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2.0 });
    const canvas = createCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;
    const outPath = `${outDir}/page-${pageNum}.png`;
    fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
    console.log('rendered', outPath);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
