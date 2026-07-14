// Motor común de llenado: ejecuta un "plan de campos" (part, line, semantic,
// valor) contra el catálogo versionado y el AcroForm del PDF oficial.
// Compartido por fillI130 y fillI130A.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFForm } from '@cantoo/pdf-lib';
import { PrismaClient } from '@prisma/client';

export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..');

export type FieldPlanItem = {
  // part null = campos cuyo nombre interno en el PDF no incluye el número de
  // parte (errores de nomenclatura de USCIS, ej. PtLine20a_FamilyName).
  part: number | null;
  line: string;
  semantic: string;
  kind: 'text' | 'checkbox' | 'choice' | 'checkbox_value';
  value: string | boolean;
};

export function formatDate(d: Date | null | undefined): string {
  if (!d) return '';
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

export type CatalogGroups = Map<string, { field_id: string; checked_value: string | null }[]>;

export async function loadCatalogGroups(prisma: PrismaClient, formCode: string) {
  const edition = await prisma.form_editions.findFirstOrThrow({
    where: { form_code: formCode, is_active: true },
  });
  const catalog = await prisma.form_field_catalog.findMany({ where: { form_edition_id: edition.id } });
  const groups: CatalogGroups = new Map();
  for (const c of catalog) {
    const key = `${c.part_number ?? ''}|${c.line_number ?? ''}|${c.semantic_path}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push({ field_id: c.field_id, checked_value: c.checked_value });
  }
  return { edition, groups };
}

export function applyPlan(form: PDFForm, groups: CatalogGroups, plan: FieldPlanItem[]): string[] {
  const skipped: string[] = [];
  for (const item of plan) {
    if ((item.kind === 'text' || item.kind === 'choice') && (item.value == null || item.value === '')) continue;
    const key = `${item.part ?? ''}|${item.line}|${item.semantic}`;
    const group = groups.get(key);
    if (!group || group.length === 0) {
      skipped.push(`Part${item.part ?? '?'} Line${item.line} (${item.semantic})`);
      continue;
    }

    let fieldId: string | undefined;
    if (item.kind === 'checkbox_value') {
      const target = String(item.value).toLowerCase();
      fieldId = group.find((g) => g.checked_value?.replace(/^\//, '').trim().toLowerCase() === target)?.field_id;
    } else {
      fieldId = group[0]?.field_id;
    }
    if (!fieldId) {
      skipped.push(`Part${item.part ?? '?'} Line${item.line} (${item.semantic}) -> sin checked_value "${item.value}"`);
      continue;
    }

    try {
      if (item.kind === 'text') {
        form.getTextField(fieldId).setText(String(item.value ?? ''));
      } else if (item.kind === 'choice') {
        form.getDropdown(fieldId).select(String(item.value));
      } else if (item.kind === 'checkbox_value') {
        form.getCheckBox(fieldId).check();
      } else if (item.value) {
        form.getCheckBox(fieldId).check();
      }
    } catch (e) {
      skipped.push(`Part${item.part ?? '?'} Line${item.line} (${item.semantic}) -> ${fieldId}: ${(e as Error).message}`);
    }
  }
  return skipped;
}

export async function fillPdfFromPlan(
  prisma: PrismaClient,
  caseId: number,
  formCode: string,
  templateFile: string,
  outputName: string,
  plan: FieldPlanItem[],
): Promise<{ filePath: string; bytes: Uint8Array; skipped: string[] }> {
  const { edition, groups } = await loadCatalogGroups(prisma, formCode);

  const pdfBytes = fs.readFileSync(path.join(REPO_ROOT, 'forms', templateFile));
  const pdfDoc = await PDFDocument.load(pdfBytes, { password: '' });
  const form = pdfDoc.getForm();

  const skipped = applyPlan(form, groups, plan);
  if (skipped.length > 0) {
    console.warn(`[${formCode}] Campos no resueltos:`, skipped);
  }

  const outDir = path.join(REPO_ROOT, 'generated');
  fs.mkdirSync(outDir, { recursive: true });
  const filePath = path.join(outDir, outputName);
  const bytes = await pdfDoc.save();
  fs.writeFileSync(filePath, bytes);

  await prisma.generated_documents.create({
    data: {
      case_id: caseId,
      form_edition_id: edition.id,
      file_path: path.relative(REPO_ROOT, filePath),
    },
  });

  return { filePath, bytes, skipped };
}

// --- helpers de plan compartidos ---

export type AddressLike = {
  in_care_of_name?: string | null;
  street_number_name: string;
  unit_type?: string | null;
  unit_number?: string | null;
  city_or_town: string;
  state?: string | null;
  zip_code?: string | null;
  province?: string | null;
  country: string;
  postal_code?: string | null;
};

// Empuja un bloque de dirección donde cada sub-campo comparte el mismo line
// (patrón del I-130, ej. Line10/11/12/13/14/41/45).
export function pushAddressSameLine(plan: FieldPlanItem[], part: number | null, line: string, address: AddressLike | null) {
  if (!address) return;
  if (address.in_care_of_name) {
    // El semantic del catálogo es 'in_careof_name' (así viene el nombre interno del campo)
    plan.push({ part, line, semantic: 'in_careof_name', kind: 'text', value: address.in_care_of_name });
  }
  plan.push(
    { part, line, semantic: 'street_number_name', kind: 'text', value: address.street_number_name },
    { part, line, semantic: 'city_or_town', kind: 'text', value: address.city_or_town },
    { part, line, semantic: 'country', kind: 'text', value: address.country },
  );
  if (address.unit_type) plan.push({ part, line, semantic: 'unit', kind: 'checkbox_value', value: address.unit_type });
  if (address.unit_number) plan.push({ part, line, semantic: 'apt_ste_flr_number', kind: 'text', value: address.unit_number });
  if (address.state) plan.push({ part, line, semantic: 'state', kind: 'choice', value: address.state });
  if (address.zip_code) plan.push({ part, line, semantic: 'zip_code', kind: 'text', value: address.zip_code });
  if (address.province) plan.push({ part, line, semantic: 'province', kind: 'text', value: address.province });
  if (address.postal_code) plan.push({ part, line, semantic: 'postal_code', kind: 'text', value: address.postal_code });
}

// Empuja un bloque de dirección con sufijos por sub-campo (patrón I-130A y
// algunos bloques del I-130: 4a street, 4b apt, 4c city, 4d state, 4e zip,
// 4f province, 4g postal, 4h country).
export function pushAddressSuffixed(
  plan: FieldPlanItem[],
  part: number | null,
  base: string,
  address: AddressLike | null,
  suffixes: { street: string; unit?: string; city: string; state?: string; zip?: string; province?: string; postal?: string; country?: string },
) {
  if (!address) return;
  plan.push({ part, line: `${base}${suffixes.street}`, semantic: 'street_number_name', kind: 'text', value: address.street_number_name });
  if (suffixes.unit) {
    if (address.unit_type) plan.push({ part, line: `${base}${suffixes.unit}`, semantic: 'unit', kind: 'checkbox_value', value: address.unit_type });
    if (address.unit_number) plan.push({ part, line: `${base}${suffixes.unit}`, semantic: 'apt_ste_flr_number', kind: 'text', value: address.unit_number });
  }
  plan.push({ part, line: `${base}${suffixes.city}`, semantic: 'city_or_town', kind: 'text', value: address.city_or_town });
  if (suffixes.state && address.state) plan.push({ part, line: `${base}${suffixes.state}`, semantic: 'state', kind: 'choice', value: address.state });
  if (suffixes.zip && address.zip_code) plan.push({ part, line: `${base}${suffixes.zip}`, semantic: 'zip_code', kind: 'text', value: address.zip_code });
  if (suffixes.province && address.province) plan.push({ part, line: `${base}${suffixes.province}`, semantic: 'province', kind: 'text', value: address.province });
  if (suffixes.postal && address.postal_code) plan.push({ part, line: `${base}${suffixes.postal}`, semantic: 'postal_code', kind: 'text', value: address.postal_code });
  if (suffixes.country && address.country) plan.push({ part, line: `${base}${suffixes.country}`, semantic: 'country', kind: 'text', value: address.country });
}
