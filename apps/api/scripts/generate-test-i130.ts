// Fase 1, paso 4: prueba de aceptación.
// Inserta un caso de prueba en las tablas canónicas, resuelve los field_id
// reales a través de form_field_catalog, y genera un I-130 lleno con
// @cantoo/pdf-lib — sin tocar nunca el PDF fuera de sus campos existentes.
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PDFDocument } from '@cantoo/pdf-lib';

const prisma = new PrismaClient();
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

async function buildTestCase() {
  const cse = await prisma.cases.create({
    data: { case_type: 'I-130', relationship_type: 'spouse', status: 'draft' },
  });

  const petitioner = await prisma.persons.create({
    data: {
      family_name: 'GARCIA',
      given_name: 'JUAN',
      middle_name: 'CARLOS',
      date_of_birth: new Date('1985-03-15'),
      country_of_birth: 'MEXICO',
      sex: 'M',
    },
  });

  await prisma.case_participants.create({
    data: { case_id: cse.id, person_id: petitioner.id, role: 'petitioner' },
  });

  await prisma.addresses.create({
    data: {
      person_id: petitioner.id,
      address_kind: 'mailing',
      street_number_name: '123 MAIN ST',
      city_or_town: 'HOUSTON',
      state: 'TX',
      zip_code: '77002',
      country: 'UNITED STATES',
      is_current: true,
      sequence: 1,
    },
  });

  return { case: cse, petitioner };
}

// (part_number, line_number, semantic_path) -> cómo tomar el valor del caso canónico
const FIELD_PLAN = (petitioner: Awaited<ReturnType<typeof buildTestCase>>['petitioner'], address: { street_number_name: string; city_or_town: string; zip_code: string | null }) => [
  { part: 2, line: '4a', semantic: 'family_name', kind: 'text' as const, value: petitioner.family_name },
  { part: 2, line: '4b', semantic: 'given_name', kind: 'text' as const, value: petitioner.given_name },
  { part: 2, line: '4c', semantic: 'middle_name', kind: 'text' as const, value: petitioner.middle_name ?? '' },
  { part: 2, line: '7', semantic: 'countryof_birth', kind: 'text' as const, value: petitioner.country_of_birth ?? '' },
  { part: 2, line: '8', semantic: 'dateof_birth', kind: 'text' as const, value: formatDate(petitioner.date_of_birth) },
  { part: 2, line: '10', semantic: 'street_number_name', kind: 'text' as const, value: address.street_number_name },
  { part: 2, line: '10', semantic: 'city_or_town', kind: 'text' as const, value: address.city_or_town },
  { part: 2, line: '10', semantic: 'zip_code', kind: 'text' as const, value: address.zip_code ?? '' },
  { part: 1, line: '1', semantic: 'spouse', kind: 'checkbox' as const, value: true },
  { part: 2, line: '9', semantic: 'male', kind: 'checkbox' as const, value: petitioner.sex === 'M' },
];

function formatDate(d: Date | null): string {
  if (!d) return '';
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

async function main() {
  const { case: cse, petitioner } = await buildTestCase();
  const address = await prisma.addresses.findFirstOrThrow({ where: { person_id: petitioner.id } });

  const edition = await prisma.form_editions.findFirstOrThrow({
    where: { form_code: 'I-130', is_active: true },
  });

  const plan = FIELD_PLAN(petitioner, address);
  const pdfBytes = fs.readFileSync(path.join(REPO_ROOT, 'forms', 'i-130.pdf'));
  const pdfDoc = await PDFDocument.load(pdfBytes, { password: '' });
  const form = pdfDoc.getForm();

  for (const item of plan) {
    const catalogEntry = await prisma.form_field_catalog.findFirst({
      where: {
        form_edition_id: edition.id,
        part_number: item.part,
        line_number: item.line,
        semantic_path: item.semantic,
      },
    });
    if (!catalogEntry) {
      console.warn(`No se encontró en el catálogo: Part${item.part} Line${item.line} (${item.semantic})`);
      continue;
    }

    if (item.kind === 'text') {
      form.getTextField(catalogEntry.field_id).setText(String(item.value));
    } else if (item.value) {
      form.getCheckBox(catalogEntry.field_id).check();
    }
  }

  const outDir = path.join(REPO_ROOT, 'generated');
  fs.mkdirSync(outDir, { recursive: true });
  const outputPath = path.join(outDir, `i-130_case-${cse.id}.pdf`);
  const out = await pdfDoc.save();
  fs.writeFileSync(outputPath, out);

  await prisma.generated_documents.create({
    data: {
      case_id: cse.id,
      form_edition_id: edition.id,
      file_path: path.relative(REPO_ROOT, outputPath),
    },
  });

  console.log(`Caso de prueba ${cse.id} -> ${outputPath}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
