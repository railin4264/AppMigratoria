// Fase 1, paso 3: carga catalogs/i130_catalog.csv e i130a_catalog.csv
// (ya extraídos de los PDF oficiales) a form_editions + form_field_catalog.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

type CatalogRow = {
  page: string;
  part: string;
  line: string;
  semantic_name: string;
  type: string;
  field_id: string;
  checked_value: string;
};

const EDITIONS = [
  { formCode: 'I-130', csv: 'i130_catalog.csv', sourcePdf: 'forms/i-130.pdf' },
  { formCode: 'I-130A', csv: 'i130a_catalog.csv', sourcePdf: 'forms/i-130a.pdf' },
] as const;

async function seedEdition(formCode: string, csvFile: string, sourcePdf: string) {
  const csvPath = path.join(REPO_ROOT, 'catalogs', csvFile);
  const rows: CatalogRow[] = parse(fs.readFileSync(csvPath, 'utf8'), {
    columns: true,
    skip_empty_lines: true,
  });

  const edition = await prisma.form_editions.upsert({
    where: { form_code_edition_date: { form_code: formCode, edition_date: new Date('2024-04-01') } },
    update: { is_active: true, source_pdf_path: sourcePdf },
    create: {
      form_code: formCode,
      edition_date: new Date('2024-04-01'),
      is_active: true,
      source_pdf_path: sourcePdf,
    },
  });

  await prisma.form_field_catalog.deleteMany({ where: { form_edition_id: edition.id } });

  await prisma.form_field_catalog.createMany({
    data: rows.map((r) => ({
      form_edition_id: edition.id,
      field_id: r.field_id,
      page_number: Number(r.page),
      part_number: r.part ? Number(r.part) : null,
      line_number: r.line || null,
      field_type: r.type,
      checked_value: r.checked_value || null,
      semantic_path: r.semantic_name,
    })),
  });

  console.log(`${formCode}: ${rows.length} campos cargados (edition_id=${edition.id})`);
}

async function main() {
  for (const e of EDITIONS) {
    await seedEdition(e.formCode, e.csv, e.sourcePdf);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
