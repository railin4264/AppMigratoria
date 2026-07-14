// Motor determinístico: dato canónico -> field_id (via form_field_catalog) -> PDF.
// Ningún valor se decide aquí; solo se traslada lo que ya está en las tablas
// canónicas a los campos exactos del formulario oficial.
//
// NOTA DE COBERTURA (verificada campo por campo contra el texto real del
// PDF, no solo contra el nombre interno del campo -- varios difieren):
// - Los números de línea internos del PDF (Pt2Line37a, Pt4Line6a...) a veces
//   NO coinciden con el número impreso visible; se verificó cada bloque
//   contra el texto de la página antes de mapear.
// - Huecos conocidos, no mapeados aún:
//   * Teléfono/email propios del peticionario y beneficiario: NO EXISTEN
//     columnas para esto en schema_canonico.sql (persons no tiene phone/
//     email) -- es un hueco de modelo de datos, no de mapeo.
//   * spouses[0].family_name (Spouse 1 en Part 2): el campo no aparece en
//     el catálogo extraído (posible falla del extractor, no confirmado).
//   * petitioner_immigration_status.citizenship_acquired_through
//     (birth/naturalization/parents): checkboxes no encontrados en el
//     catálogo extraído.
//   * prior_petitions_filed: no se encontró un bloque de campos que
//     corresponda con confianza; falta verificar.
//   * I-130A: solo el bloque de padres (Part 1) está verificado; el resto
//     de I-130A (empleo, entrada, biográfico) no está mapeado todavía.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { PrismaClient } from '@prisma/client';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..');

type FieldPlanItem = {
  part: number;
  line: string;
  semantic: string;
  kind: 'text' | 'checkbox' | 'choice' | 'checkbox_value';
  // text/choice: valor a escribir/seleccionar. checkbox: boolean. checkbox_value:
  // código a buscar en checked_value dentro del grupo de checkboxes (part,line,semantic).
  value: string | boolean;
};

// Códigos reales del checked_value en el PDF para grupos de checkbox con
// varias opciones bajo el mismo semantic_path (verificado contra el catálogo).
const EYE_COLOR_CODE: Record<string, string> = {
  blue: 'BLU', brown: 'BRN', hazel: 'HZL', pink: 'PNK', maroon: 'MRN', green: 'GRN', gray: 'GRAY', black: 'BLK', unknown: 'OTH', other: 'OTH',
};
const HAIR_COLOR_CODE: Record<string, string> = {
  bald: 'BLD', black: 'BLK', blond: 'BND', brown: 'BRN', gray: 'GRY', red: 'RED', sandy: 'SDY', white: 'WHT', unknown: 'OTH', other: 'OTH',
};
const RACE_SEMANTIC: Record<string, string> = {
  black: 'race_black', african_american: 'race_black',
  white: 'race_white',
  asian: 'race_asian',
  american_indian: 'race_american_indian_alaska_native', alaska_native: 'race_american_indian_alaska_native',
  native_hawaiian: 'race_native_hawaiian_other_pacific_islander', pacific_islander: 'race_native_hawaiian_other_pacific_islander',
};

function formatDate(d: Date | null | undefined): string {
  if (!d) return '';
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

async function loadCaseData(prisma: PrismaClient, caseId: number) {
  const cse = await prisma.cases.findUniqueOrThrow({ where: { id: caseId } });

  const participants = await prisma.case_participants.findMany({
    where: { case_id: caseId },
    include: {
      persons: {
        include: {
          addresses: true,
          employment_history: true,
          marital_status: true,
          spouses: true,
          parents: true,
          person_other_names: true,
          biographic_info: true,
          petitioner_immigration_status: true,
          beneficiary_entry_info: true,
          beneficiary_native_language_info: true,
          beneficiary_family_members: true,
        },
      },
    },
  });

  const petitioner = participants.find((p) => p.role === 'petitioner')?.persons ?? null;
  const beneficiary = participants.find((p) => p.role === 'beneficiary')?.persons ?? null;

  const relatedPetitions = await prisma.related_petitions.findMany({
    where: { case_id: caseId },
    orderBy: { sequence: 'asc' },
  });

  const interpreter = await prisma.case_interpreters.findFirst({
    where: { case_id: caseId },
    include: { addresses: true },
  });
  const preparer = await prisma.case_preparers.findFirst({
    where: { case_id: caseId },
    include: { addresses: true },
  });

  return { cse, petitioner, beneficiary, relatedPetitions, interpreter, preparer };
}

type CaseData = Awaited<ReturnType<typeof loadCaseData>>;

function addressByKind(person: NonNullable<CaseData['petitioner']> | null, kind: string, sequence?: number) {
  if (!person) return null;
  const matches = person.addresses.filter((a) => a.address_kind === kind);
  if (sequence != null) return matches.find((a) => a.sequence === sequence) ?? null;
  return matches.find((a) => a.is_current) ?? matches[0] ?? null;
}

function pushAddressFields(
  plan: FieldPlanItem[],
  part: number,
  line: string,
  address: { in_care_of_name?: string | null; street_number_name: string; city_or_town: string; state?: string | null; zip_code?: string | null; province?: string | null; country: string; postal_code?: string | null } | null,
) {
  if (!address) return;
  if (address.in_care_of_name != null) {
    plan.push({ part, line, semantic: 'in_care_of_name', kind: 'text', value: address.in_care_of_name ?? '' });
  }
  plan.push(
    { part, line, semantic: 'street_number_name', kind: 'text', value: address.street_number_name },
    { part, line, semantic: 'city_or_town', kind: 'text', value: address.city_or_town },
    { part, line, semantic: 'country', kind: 'text', value: address.country },
  );
  if (address.state) plan.push({ part, line, semantic: 'state', kind: 'choice', value: address.state });
  if (address.zip_code) plan.push({ part, line, semantic: 'zip_code', kind: 'text', value: address.zip_code });
  if (address.province) plan.push({ part, line, semantic: 'province', kind: 'text', value: address.province });
  if (address.postal_code) plan.push({ part, line, semantic: 'postal_code', kind: 'text', value: address.postal_code });
}

const MARITAL_CHECKBOX: Record<string, string> = {
  single: 'single',
  married: 'married',
  divorced: 'divorced',
  widowed: 'widowed',
  separated: 'separated',
  annulled: 'annulled',
};

function pushPetitionerFields(plan: FieldPlanItem[], petitioner: CaseData['petitioner']) {
  if (!petitioner) return;

  plan.push(
    { part: 2, line: '4a', semantic: 'family_name', kind: 'text', value: petitioner.family_name },
    { part: 2, line: '4b', semantic: 'given_name', kind: 'text', value: petitioner.given_name },
    { part: 2, line: '4c', semantic: 'middle_name', kind: 'text', value: petitioner.middle_name ?? '' },
    { part: 2, line: '7', semantic: 'countryof_birth', kind: 'text', value: petitioner.country_of_birth ?? '' },
    { part: 2, line: '6', semantic: 'city_town_of_birth', kind: 'text', value: petitioner.city_of_birth ?? '' },
    { part: 2, line: '8', semantic: 'dateof_birth', kind: 'text', value: formatDate(petitioner.date_of_birth) },
    { part: 2, line: '9', semantic: 'male', kind: 'checkbox', value: petitioner.sex === 'M' },
    { part: 2, line: '9', semantic: 'female', kind: 'checkbox', value: petitioner.sex === 'F' },
    { part: 2, line: '11', semantic: 'ssn', kind: 'text', value: petitioner.ssn ?? '' },
    { part: 2, line: '1', semantic: 'alien_number', kind: 'text', value: petitioner.a_number ?? '' },
    { part: 2, line: '2', semantic: 'uscisonline_act_number', kind: 'text', value: petitioner.uscis_online_account ?? '' },
  );

  const otherName = petitioner.person_other_names.find((n) => n.sequence === 1);
  if (otherName) {
    plan.push(
      { part: 2, line: '5a', semantic: 'family_name', kind: 'text', value: otherName.family_name ?? '' },
      { part: 2, line: '5b', semantic: 'given_name', kind: 'text', value: otherName.given_name ?? '' },
      { part: 2, line: '5c', semantic: 'middle_name', kind: 'text', value: otherName.middle_name ?? '' },
    );
  }

  pushAddressFields(plan, 2, '10', addressByKind(petitioner, 'mailing'));

  const physical1 = addressByKind(petitioner, 'physical_history', 1);
  if (physical1) {
    pushAddressFields(plan, 2, '12', physical1);
    plan.push(
      { part: 2, line: '13a', semantic: 'date_from', kind: 'text', value: formatDate(physical1.date_from) },
      { part: 2, line: '13b', semantic: 'date_to', kind: 'text', value: physical1.is_current ? 'PRESENT' : formatDate(physical1.date_to) },
    );
  }
  const physical2 = addressByKind(petitioner, 'physical_history', 2);
  if (physical2) {
    pushAddressFields(plan, 2, '14', physical2);
    plan.push(
      { part: 2, line: '15a', semantic: 'date_from', kind: 'text', value: formatDate(physical2.date_from) },
      { part: 2, line: '15b', semantic: 'date_to', kind: 'text', value: formatDate(physical2.date_to) },
    );
  }

  const marital = petitioner.marital_status[0];
  if (marital) {
    const checkboxSemantic = MARITAL_CHECKBOX[marital.current_status];
    if (checkboxSemantic) plan.push({ part: 2, line: '17', semantic: checkboxSemantic, kind: 'checkbox', value: true });
    if (marital.times_married != null) {
      plan.push({ part: 2, line: '16', semantic: 'numberof_marriages', kind: 'text', value: String(marital.times_married) });
    }
    if (marital.date_of_current_marriage) {
      plan.push(
        { part: 2, line: '18', semantic: 'date_of_marriage', kind: 'text', value: formatDate(marital.date_of_current_marriage) },
        { part: 2, line: '19a', semantic: 'city_town', kind: 'text', value: marital.marriage_place_city ?? '' },
      );
      if (marital.marriage_place_state) plan.push({ part: 2, line: '19b', semantic: 'state', kind: 'choice', value: marital.marriage_place_state });
      if (marital.marriage_place_province) plan.push({ part: 2, line: '19c', semantic: 'province', kind: 'text', value: marital.marriage_place_province });
      if (marital.marriage_place_country) plan.push({ part: 2, line: '19d', semantic: 'country', kind: 'text', value: marital.marriage_place_country });
    }
  }

  const spouse1 = petitioner.spouses.find((s) => s.sequence === 1);
  if (spouse1) {
    // spouse1 family_name: campo no encontrado en el catálogo, ver nota de cobertura.
    plan.push(
      { part: 2, line: '20b', semantic: 'given_name', kind: 'text', value: spouse1.given_name },
      { part: 2, line: '20c', semantic: 'middle_name', kind: 'text', value: spouse1.middle_name ?? '' },
    );
    if (spouse1.date_marriage_ended) {
      plan.push({ part: 2, line: '21', semantic: 'date_marriage_ended', kind: 'text', value: formatDate(spouse1.date_marriage_ended) });
    }
  }
  const spouse2 = petitioner.spouses.find((s) => s.sequence === 2);
  if (spouse2) {
    plan.push(
      { part: 2, line: '22a', semantic: 'family_name', kind: 'text', value: spouse2.family_name },
      { part: 2, line: '22b', semantic: 'given_name', kind: 'text', value: spouse2.given_name },
      { part: 2, line: '22c', semantic: 'middle_name', kind: 'text', value: spouse2.middle_name ?? '' },
    );
    if (spouse2.date_marriage_ended) {
      plan.push({ part: 2, line: '23', semantic: 'date_marriage_ended_2', kind: 'text', value: formatDate(spouse2.date_marriage_ended) });
    }
  }

  const parent1 = petitioner.parents.find((p) => p.parent_number === 1);
  if (parent1) {
    plan.push(
      { part: 2, line: '24a', semantic: 'family_name', kind: 'text', value: parent1.family_name ?? '' },
      { part: 2, line: '24b', semantic: 'given_name', kind: 'text', value: parent1.given_name ?? '' },
      { part: 2, line: '24c', semantic: 'middle_name', kind: 'text', value: parent1.middle_name ?? '' },
      { part: 2, line: '25', semantic: 'dateof_birth', kind: 'text', value: formatDate(parent1.date_of_birth) },
      { part: 2, line: '26', semantic: 'male', kind: 'checkbox', value: parent1.sex === 'M' },
      { part: 2, line: '26', semantic: 'female', kind: 'checkbox', value: parent1.sex === 'F' },
      { part: 2, line: '27', semantic: 'countryof_birth', kind: 'text', value: parent1.country_of_birth ?? '' },
      { part: 2, line: '28', semantic: 'city_town_or_village_of_residence', kind: 'text', value: parent1.city_of_residence ?? '' },
      { part: 2, line: '29', semantic: 'country_of_residence', kind: 'text', value: parent1.country_of_residence ?? '' },
    );
  }
  const parent2 = petitioner.parents.find((p) => p.parent_number === 2);
  if (parent2) {
    plan.push(
      { part: 2, line: '30a', semantic: 'family_name', kind: 'text', value: parent2.family_name ?? '' },
      { part: 2, line: '30b', semantic: 'given_name', kind: 'text', value: parent2.given_name ?? '' },
      { part: 2, line: '30c', semantic: 'middle_name', kind: 'text', value: parent2.middle_name ?? '' },
      { part: 2, line: '31', semantic: 'dateof_birth', kind: 'text', value: formatDate(parent2.date_of_birth) },
      { part: 2, line: '32', semantic: 'male', kind: 'checkbox', value: parent2.sex === 'M' },
      { part: 2, line: '32', semantic: 'female', kind: 'checkbox', value: parent2.sex === 'F' },
      { part: 2, line: '33', semantic: 'countryof_birth', kind: 'text', value: parent2.country_of_birth ?? '' },
      { part: 2, line: '34', semantic: 'city_town_or_village_of_residence', kind: 'text', value: parent2.city_of_residence ?? '' },
      { part: 2, line: '35', semantic: 'country_of_residence', kind: 'text', value: parent2.country_of_residence ?? '' },
    );
  }

  const status = petitioner.petitioner_immigration_status;
  if (status) {
    plan.push({ part: 2, line: '36', semantic: status.status_type === 'us_citizen' ? 'uscitizen' : 'lpr', kind: 'checkbox', value: true });
    // citizenship_acquired_through (birth/naturalization/parents): checkboxes no encontrados en el catálogo.
    if (status.has_naturalization_certificate != null) {
      plan.push({ part: 2, line: '36', semantic: status.has_naturalization_certificate ? 'yes' : 'no', kind: 'checkbox', value: true });
    }
    if (status.certificate_number) plan.push({ part: 2, line: '37a', semantic: 'certificate_number', kind: 'text', value: status.certificate_number });
    if (status.certificate_place_of_issuance) plan.push({ part: 2, line: '37b', semantic: 'place_of_issuance', kind: 'text', value: status.certificate_place_of_issuance });
    if (status.certificate_date_of_issuance) plan.push({ part: 2, line: '37c', semantic: 'date_of_issuance', kind: 'text', value: formatDate(status.certificate_date_of_issuance) });
    if (status.lpr_gained_through_marriage != null) {
      plan.push({ part: 2, line: '41', semantic: status.lpr_gained_through_marriage ? 'yes' : 'no', kind: 'checkbox', value: true });
    }
  }

  const employer1 = petitioner.employment_history.find((e) => e.sequence === 1);
  if (employer1) {
    plan.push(
      { part: 2, line: '40', semantic: 'employer_or_comp_name', kind: 'text', value: employer1.employer_name },
      { part: 2, line: '42', semantic: 'occupation', kind: 'text', value: employer1.occupation ?? '' },
      { part: 2, line: '43a', semantic: 'date_from', kind: 'text', value: formatDate(employer1.date_from) },
      { part: 2, line: '43b', semantic: 'date_to', kind: 'text', value: employer1.date_to ? formatDate(employer1.date_to) : 'PRESENT' },
    );
    pushAddressFields(plan, 2, '41', employer1.street_number_name ? {
      street_number_name: employer1.street_number_name,
      city_or_town: employer1.city_or_town ?? '',
      state: employer1.state,
      zip_code: employer1.zip_code,
      province: employer1.province,
      country: employer1.country ?? '',
      postal_code: employer1.postal_code,
    } : null);
  }
  const employer2 = petitioner.employment_history.find((e) => e.sequence === 2);
  if (employer2) {
    plan.push(
      { part: 2, line: '44', semantic: 'employer_or_org_name', kind: 'text', value: employer2.employer_name },
      { part: 2, line: '46', semantic: 'occupation', kind: 'text', value: employer2.occupation ?? '' },
      { part: 2, line: '47a', semantic: 'date_from', kind: 'text', value: formatDate(employer2.date_from) },
      { part: 2, line: '47b', semantic: 'date_to', kind: 'text', value: formatDate(employer2.date_to) },
    );
    pushAddressFields(plan, 2, '45', employer2.street_number_name ? {
      street_number_name: employer2.street_number_name,
      city_or_town: employer2.city_or_town ?? '',
      state: employer2.state,
      zip_code: employer2.zip_code,
      province: employer2.province,
      country: employer2.country ?? '',
      postal_code: employer2.postal_code,
    } : null);
  }

  const bio = petitioner.biographic_info;
  if (bio) {
    if (bio.ethnicity) {
      plan.push({ part: 3, line: '1', semantic: 'ethnicity', kind: 'checkbox_value', value: bio.ethnicity === 'hispanic_latino' ? 'H' : 'NH' });
    }
    for (const race of bio.race ?? []) {
      const semantic = RACE_SEMANTIC[race.toLowerCase()];
      if (semantic) plan.push({ part: 3, line: '2', semantic, kind: 'checkbox', value: true });
    }
    if (bio.height_feet != null) plan.push({ part: 3, line: '3', semantic: 'height_feet', kind: 'choice', value: String(bio.height_feet) });
    if (bio.height_inches != null) plan.push({ part: 3, line: '3', semantic: 'height_inches', kind: 'choice', value: String(bio.height_inches) });
    if (bio.weight_pounds != null) {
      // El PDF divide el peso en 3 casillas de un dígito cada una (pound1-3).
      const digits = String(bio.weight_pounds).padStart(3, '0').split('');
      plan.push(
        { part: 3, line: '4', semantic: 'pound1', kind: 'text', value: digits[0] ?? '' },
        { part: 3, line: '4', semantic: 'pound2', kind: 'text', value: digits[1] ?? '' },
        { part: 3, line: '4', semantic: 'pound3', kind: 'text', value: digits[2] ?? '' },
      );
    }
    if (bio.eye_color) {
      const code = EYE_COLOR_CODE[bio.eye_color.toLowerCase()];
      if (code) plan.push({ part: 3, line: '5', semantic: 'eye_color', kind: 'checkbox_value', value: code });
    }
    if (bio.hair_color) {
      const code = HAIR_COLOR_CODE[bio.hair_color.toLowerCase()];
      if (code) plan.push({ part: 3, line: '6', semantic: 'hair_color', kind: 'checkbox_value', value: code });
    }
  }
}

function pushBeneficiaryFields(plan: FieldPlanItem[], beneficiary: CaseData['beneficiary']) {
  if (!beneficiary) return;

  plan.push(
    { part: 4, line: '4a', semantic: 'family_name', kind: 'text', value: beneficiary.family_name },
    { part: 4, line: '4b', semantic: 'given_name', kind: 'text', value: beneficiary.given_name },
    { part: 4, line: '4c', semantic: 'middle_name', kind: 'text', value: beneficiary.middle_name ?? '' },
    { part: 4, line: '7', semantic: 'city_town_of_birth', kind: 'text', value: beneficiary.city_of_birth ?? '' },
    { part: 4, line: '8', semantic: 'country_of_birth', kind: 'text', value: beneficiary.country_of_birth ?? '' },
    { part: 4, line: '9', semantic: 'date_of_birth', kind: 'text', value: formatDate(beneficiary.date_of_birth) },
    { part: 4, line: '9', semantic: 'male', kind: 'checkbox', value: beneficiary.sex === 'M' },
    { part: 4, line: '9', semantic: 'female', kind: 'checkbox', value: beneficiary.sex === 'F' },
    { part: 4, line: '3', semantic: 'ssn', kind: 'text', value: beneficiary.ssn ?? '' },
    { part: 4, line: '1', semantic: 'alien_number', kind: 'text', value: beneficiary.a_number ?? '' },
    { part: 4, line: '2', semantic: 'uscisonline_act_number', kind: 'text', value: beneficiary.uscis_online_account ?? '' },
  );

  const otherName = beneficiary.person_other_names.find((n) => n.sequence === 1);
  if (otherName) {
    plan.push(
      { part: 4, line: '16a', semantic: 'family_name', kind: 'text', value: otherName.family_name ?? '' },
      { part: 4, line: '16b', semantic: 'given_name', kind: 'text', value: otherName.given_name ?? '' },
      { part: 4, line: '16c', semantic: 'middle_name', kind: 'text', value: otherName.middle_name ?? '' },
    );
  }

  pushAddressFields(plan, 4, '11', addressByKind(beneficiary, 'mailing'));
  const physical = addressByKind(beneficiary, 'physical_history', 1) ?? addressByKind(beneficiary, 'foreign_current');
  if (physical) pushAddressFields(plan, 4, '13', physical);

  const marital = beneficiary.marital_status[0];
  if (marital) {
    plan.push({ part: 4, line: '17', semantic: 'numberof_marriages', kind: 'text', value: String(marital.times_married ?? '') });
    if (marital.date_of_current_marriage) {
      plan.push(
        { part: 4, line: '19', semantic: 'date_of_marriage', kind: 'text', value: formatDate(marital.date_of_current_marriage) },
        { part: 4, line: '20a', semantic: 'city_town', kind: 'text', value: marital.marriage_place_city ?? '' },
      );
    }
  }
  const spouse = beneficiary.spouses.find((s) => s.sequence === 1);
  if (spouse) {
    plan.push(
      { part: 4, line: '18a', semantic: 'family_name', kind: 'text', value: spouse.family_name },
      { part: 4, line: '18b', semantic: 'given_name', kind: 'text', value: spouse.given_name },
      { part: 4, line: '18c', semantic: 'middle_name', kind: 'text', value: spouse.middle_name ?? '' },
    );
  }

  const familyMembers = [...beneficiary.beneficiary_family_members].sort((a, b) => a.sequence - b.sequence);
  const memberBlocks: Array<{ line: string; countryLine: string }> = [
    { line: '30', countryLine: '49' },
    { line: '34', countryLine: '37' },
    { line: '38', countryLine: '41' },
  ];
  familyMembers.slice(0, 3).forEach((member, i) => {
    const block = memberBlocks[i];
    if (!block) return;
    plan.push(
      { part: 4, line: `${block.line}a`, semantic: 'family_name', kind: 'text', value: member.family_name },
      { part: 4, line: `${block.line}b`, semantic: 'given_name', kind: 'text', value: member.given_name },
      { part: 4, line: `${block.line}c`, semantic: 'middle_name', kind: 'text', value: member.middle_name ?? '' },
      { part: 4, line: String(Number(block.line) + 1), semantic: 'relationship', kind: 'text', value: member.relationship },
      { part: 4, line: String(Number(block.line) + 2), semantic: 'date_of_birth', kind: 'text', value: formatDate(member.date_of_birth) },
      { part: 4, line: block.countryLine, semantic: 'country_of_birth', kind: 'text', value: member.country_of_birth ?? '' },
    );
  });

  const entry = beneficiary.beneficiary_entry_info;
  if (entry) {
    plan.push({ part: 4, line: '20', semantic: entry.ever_in_us ? 'yes' : 'no', kind: 'checkbox', value: true });
    if (entry.current_class_of_admission) plan.push({ part: 4, line: '21a', semantic: 'class_of_admission', kind: 'choice', value: entry.current_class_of_admission });
    if (entry.i94_number) plan.push({ part: 4, line: '21b', semantic: 'arrival_departure', kind: 'text', value: entry.i94_number });
    if (entry.date_of_arrival) plan.push({ part: 4, line: '21c', semantic: 'date_of_arrival', kind: 'text', value: formatDate(entry.date_of_arrival) });
    plan.push({ part: 4, line: '21d', semantic: 'date_expired', kind: 'text', value: entry.authorized_stay_is_ds ? 'D/S' : formatDate(entry.authorized_stay_expires) });
    if (entry.passport_number) plan.push({ part: 4, line: '22', semantic: 'passport_number', kind: 'text', value: entry.passport_number });
    if (entry.travel_document_number) plan.push({ part: 4, line: '23', semantic: 'travel_doc_number', kind: 'text', value: entry.travel_document_number });
    if (entry.passport_country_of_issuance) plan.push({ part: 4, line: '24', semantic: 'country_of_issuance', kind: 'text', value: entry.passport_country_of_issuance });
    if (entry.passport_expiration_date) plan.push({ part: 4, line: '25', semantic: 'exp_date', kind: 'text', value: formatDate(entry.passport_expiration_date) });
    plan.push({ part: 4, line: '28', semantic: entry.ever_in_immigration_proceedings ? 'yes' : 'no', kind: 'checkbox', value: true });
    if (entry.proceedings_type) {
      const proceedingsSemantic: Record<string, string> = {
        removal: 'removal',
        exclusion_deportation: 'exclusion',
        rescission: 'rescission',
        other: 'judicial_proceedings',
      };
      const semantic = proceedingsSemantic[entry.proceedings_type];
      if (semantic) plan.push({ part: 4, line: '54', semantic, kind: 'checkbox', value: true });
    }
    if (entry.proceedings_city) plan.push({ part: 4, line: '55a', semantic: 'city_or_town', kind: 'text', value: entry.proceedings_city });
    if (entry.proceedings_state) plan.push({ part: 4, line: '55b', semantic: 'state', kind: 'choice', value: entry.proceedings_state });
    if (entry.proceedings_date) plan.push({ part: 4, line: '56', semantic: 'date', kind: 'text', value: formatDate(entry.proceedings_date) });
    if (entry.adjustment_uscis_office) plan.push({ part: 4, line: '60a', semantic: 'city_or_town', kind: 'text', value: entry.adjustment_uscis_office });
    if (entry.consular_city) plan.push({ part: 4, line: '61a', semantic: 'city_or_town', kind: 'text', value: entry.consular_city });
    if (entry.consular_country) plan.push({ part: 4, line: '61c', semantic: 'country', kind: 'text', value: entry.consular_country });
  }

  const employer = beneficiary.employment_history.find((e) => e.sequence === 1 && e.is_outside_us);
  if (employer) {
    plan.push(
      { part: 4, line: '26', semantic: 'name_of_company', kind: 'text', value: employer.employer_name },
      { part: 4, line: '27', semantic: 'date_employment_began', kind: 'text', value: formatDate(employer.date_from) },
    );
  }

  const native = beneficiary.beneficiary_native_language_info;
  if (native) {
    if (native.native_family_name) plan.push({ part: 4, line: '55a', semantic: 'family_name', kind: 'text', value: native.native_family_name });
    if (native.native_given_name) plan.push({ part: 4, line: '55b', semantic: 'given_name', kind: 'text', value: native.native_given_name });
    if (native.native_middle_name) plan.push({ part: 4, line: '55c', semantic: 'middle_name', kind: 'text', value: native.native_middle_name });
  }
}

function pushRelatedPetitions(plan: FieldPlanItem[], relatedPetitions: CaseData['relatedPetitions']) {
  const blocks = [
    { line: '6', relLine: '7' },
    { line: '8', relLine: '9' },
  ];
  relatedPetitions.slice(0, 2).forEach((rel, i) => {
    const block = blocks[i];
    if (!block) return;
    plan.push(
      { part: 4, line: `${block.line}a`, semantic: 'family_name', kind: 'text', value: rel.relative_family_name },
      { part: 4, line: `${block.line}b`, semantic: 'given_name', kind: 'text', value: rel.relative_given_name },
      { part: 4, line: `${block.line}c`, semantic: 'middle_name', kind: 'text', value: rel.relative_middle_name ?? '' },
      { part: 4, line: block.relLine, semantic: 'relationship', kind: 'text', value: rel.relationship },
    );
  });
}

function pushInterpreterAndPreparer(plan: FieldPlanItem[], interpreter: CaseData['interpreter'], preparer: CaseData['preparer']) {
  if (interpreter) {
    plan.push(
      { part: 7, line: '2', semantic: 'interpreter_businessor_org', kind: 'text', value: interpreter.business_name ?? '' },
      { part: 7, line: '4', semantic: 'interpreter_daytime_telephone', kind: 'text', value: interpreter.daytime_phone ?? '' },
      { part: 7, line: '5', semantic: 'email', kind: 'text', value: interpreter.email ?? '' },
    );
    pushAddressFields(plan, 7, '3', interpreter.addresses ?? null);
  }
  if (preparer) {
    plan.push(
      { part: 8, line: '2', semantic: 'business_name', kind: 'text', value: preparer.business_name ?? '' },
      { part: 8, line: '4', semantic: 'daytime_phone_number', kind: 'text', value: preparer.daytime_phone ?? '' },
      { part: 8, line: '6', semantic: 'email', kind: 'text', value: preparer.email ?? '' },
    );
    pushAddressFields(plan, 8, '3', preparer.addresses ?? null);
  }
}

function buildFieldPlan(data: CaseData): FieldPlanItem[] {
  const plan: FieldPlanItem[] = [];

  if (data.cse.relationship_type) {
    plan.push({ part: 1, line: '1', semantic: data.cse.relationship_type, kind: 'checkbox', value: true });
  }

  pushPetitionerFields(plan, data.petitioner);
  pushBeneficiaryFields(plan, data.beneficiary);
  pushRelatedPetitions(plan, data.relatedPetitions);
  pushInterpreterAndPreparer(plan, data.interpreter, data.preparer);

  return plan;
}

export async function fillI130(prisma: PrismaClient, caseId: number): Promise<{ filePath: string; bytes: Uint8Array }> {
  const data = await loadCaseData(prisma, caseId);
  const plan = buildFieldPlan(data);

  const edition = await prisma.form_editions.findFirstOrThrow({
    where: { form_code: 'I-130', is_active: true },
  });
  const catalog = await prisma.form_field_catalog.findMany({ where: { form_edition_id: edition.id } });
  // Varios campos comparten (part,line,semantic) cuando son opciones de un
  // mismo grupo de checkbox (eye_color, ethnicity...) -- se guarda la lista
  // completa y checkbox_value elige el field_id correcto por checked_value.
  const catalogGroups = new Map<string, { field_id: string; checked_value: string | null }[]>();
  for (const c of catalog) {
    const key = `${c.part_number}|${c.line_number}|${c.semantic_path}`;
    if (!catalogGroups.has(key)) catalogGroups.set(key, []);
    catalogGroups.get(key)!.push({ field_id: c.field_id, checked_value: c.checked_value });
  }

  const pdfBytes = fs.readFileSync(path.join(REPO_ROOT, 'forms', 'i-130.pdf'));
  const pdfDoc = await PDFDocument.load(pdfBytes, { password: '' });
  const form = pdfDoc.getForm();

  const skipped: string[] = [];
  for (const item of plan) {
    if ((item.kind === 'text' || item.kind === 'choice') && (item.value == null || item.value === '')) continue;
    const key = `${item.part}|${item.line}|${item.semantic}`;
    const group = catalogGroups.get(key);
    if (!group || group.length === 0) {
      skipped.push(`Part${item.part} Line${item.line} (${item.semantic})`);
      continue;
    }

    let fieldId: string | undefined;
    if (item.kind === 'checkbox_value') {
      const target = String(item.value).toLowerCase();
      fieldId = group.find((g) => g.checked_value?.replace(/^\//, '').toLowerCase() === target)?.field_id;
    } else {
      fieldId = group[0]?.field_id;
    }
    if (!fieldId) {
      skipped.push(`Part${item.part} Line${item.line} (${item.semantic}) -> sin checked_value "${item.value}"`);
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
      skipped.push(`Part${item.part} Line${item.line} (${item.semantic}) -> ${fieldId}: ${(e as Error).message}`);
    }
  }
  if (skipped.length > 0) {
    console.warn('Campos no encontrados o no llenables en el catalogo:', skipped);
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
