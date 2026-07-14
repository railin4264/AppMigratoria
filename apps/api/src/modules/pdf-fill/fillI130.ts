// Motor determinístico: dato canónico -> field_id (via form_field_catalog) -> PDF.
// Ningún valor se decide aquí; solo se traslada lo que ya está en las tablas
// canónicas a los campos exactos del formulario oficial.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { PrismaClient } from '@prisma/client';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..');

type FieldPlanItem = {
  part: number;
  line: string;
  semantic: string;
  kind: 'text' | 'checkbox';
  value: string | boolean;
};

function formatDate(d: Date | null): string {
  if (!d) return '';
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

async function loadCaseData(prisma: PrismaClient, caseId: number) {
  const cse = await prisma.cases.findUniqueOrThrow({ where: { id: caseId } });

  const participants = await prisma.case_participants.findMany({
    where: { case_id: caseId },
    include: { persons: { include: { addresses: true } } },
  });

  const petitioner = participants.find((p) => p.role === 'petitioner')?.persons ?? null;
  const beneficiary = participants.find((p) => p.role === 'beneficiary')?.persons ?? null;

  const petitionerAddress = petitioner?.addresses.find((a) => a.is_current) ?? petitioner?.addresses[0] ?? null;
  const beneficiaryAddress = beneficiary?.addresses.find((a) => a.is_current) ?? beneficiary?.addresses[0] ?? null;

  return { cse, petitioner, petitionerAddress, beneficiary, beneficiaryAddress };
}

function buildFieldPlan(data: Awaited<ReturnType<typeof loadCaseData>>): FieldPlanItem[] {
  const { cse, petitioner, petitionerAddress, beneficiary, beneficiaryAddress } = data;
  const plan: FieldPlanItem[] = [];

  if (cse.relationship_type) {
    plan.push({ part: 1, line: '1', semantic: cse.relationship_type, kind: 'checkbox', value: true });
  }

  if (petitioner) {
    plan.push(
      { part: 2, line: '4a', semantic: 'family_name', kind: 'text', value: petitioner.family_name },
      { part: 2, line: '4b', semantic: 'given_name', kind: 'text', value: petitioner.given_name },
      { part: 2, line: '4c', semantic: 'middle_name', kind: 'text', value: petitioner.middle_name ?? '' },
      { part: 2, line: '7', semantic: 'countryof_birth', kind: 'text', value: petitioner.country_of_birth ?? '' },
      { part: 2, line: '8', semantic: 'dateof_birth', kind: 'text', value: formatDate(petitioner.date_of_birth) },
      { part: 2, line: '9', semantic: 'male', kind: 'checkbox', value: petitioner.sex === 'M' },
      { part: 2, line: '9', semantic: 'female', kind: 'checkbox', value: petitioner.sex === 'F' },
    );
    if (petitionerAddress) {
      plan.push(
        { part: 2, line: '10', semantic: 'street_number_name', kind: 'text', value: petitionerAddress.street_number_name },
        { part: 2, line: '10', semantic: 'city_or_town', kind: 'text', value: petitionerAddress.city_or_town },
        { part: 2, line: '10', semantic: 'zip_code', kind: 'text', value: petitionerAddress.zip_code ?? '' },
      );
    }
  }

  if (beneficiary) {
    plan.push(
      { part: 4, line: '4a', semantic: 'family_name', kind: 'text', value: beneficiary.family_name },
      { part: 4, line: '4b', semantic: 'given_name', kind: 'text', value: beneficiary.given_name },
      { part: 4, line: '4c', semantic: 'middle_name', kind: 'text', value: beneficiary.middle_name ?? '' },
      { part: 4, line: '8', semantic: 'country_of_birth', kind: 'text', value: beneficiary.country_of_birth ?? '' },
      { part: 4, line: '9', semantic: 'date_of_birth', kind: 'text', value: formatDate(beneficiary.date_of_birth) },
      { part: 4, line: '9', semantic: 'male', kind: 'checkbox', value: beneficiary.sex === 'M' },
      { part: 4, line: '9', semantic: 'female', kind: 'checkbox', value: beneficiary.sex === 'F' },
    );
    if (beneficiaryAddress) {
      plan.push(
        { part: 4, line: '11', semantic: 'street_number_name', kind: 'text', value: beneficiaryAddress.street_number_name },
        { part: 4, line: '11', semantic: 'city_or_town', kind: 'text', value: beneficiaryAddress.city_or_town },
        { part: 4, line: '11', semantic: 'zip_code', kind: 'text', value: beneficiaryAddress.zip_code ?? '' },
      );
    }
  }

  return plan;
}

export async function fillI130(prisma: PrismaClient, caseId: number): Promise<{ filePath: string; bytes: Uint8Array }> {
  const data = await loadCaseData(prisma, caseId);
  const plan = buildFieldPlan(data);

  const edition = await prisma.form_editions.findFirstOrThrow({
    where: { form_code: 'I-130', is_active: true },
  });
  const catalog = await prisma.form_field_catalog.findMany({ where: { form_edition_id: edition.id } });
  const catalogIndex = new Map(catalog.map((c) => [`${c.part_number}|${c.line_number}|${c.semantic_path}`, c.field_id]));

  const pdfBytes = fs.readFileSync(path.join(REPO_ROOT, 'forms', 'i-130.pdf'));
  const pdfDoc = await PDFDocument.load(pdfBytes, { password: '' });
  const form = pdfDoc.getForm();

  const skipped: string[] = [];
  for (const item of plan) {
    const fieldId = catalogIndex.get(`${item.part}|${item.line}|${item.semantic}`);
    if (!fieldId) {
      skipped.push(`Part${item.part} Line${item.line} (${item.semantic})`);
      continue;
    }
    if (item.kind === 'text') {
      form.getTextField(fieldId).setText(String(item.value ?? ''));
    } else if (item.value) {
      form.getCheckBox(fieldId).check();
    }
  }
  if (skipped.length > 0) {
    console.warn('Campos no encontrados en el catalogo:', skipped);
  }

  const outDir = path.join(REPO_ROOT, 'generated');
  fs.mkdirSync(outDir, { recursive: true });
  const filePath = path.join(outDir, `i-130_case-${caseId}.pdf`);
  const bytes = await pdfDoc.save();
  fs.writeFileSync(filePath, bytes);

  await prisma.generated_documents.create({
    data: {
      case_id: caseId,
      form_edition_id: edition.id,
      file_path: path.relative(REPO_ROOT, filePath),
    },
  });

  return { filePath, bytes };
}
