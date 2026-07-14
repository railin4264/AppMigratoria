// Plan de campos del I-130 (Edition 04/01/24): dato canónico -> field_id.
// Ningún valor se decide aquí; solo se traslada lo que ya está en las tablas
// canónicas a los campos exactos del formulario oficial.
//
// TODA la numeración de líneas de este archivo se refiere a los NOMBRES
// INTERNOS de los campos del PDF, que NO coinciden con los números impresos
// visibles (van corridos varias posiciones y a veces mal escritos por USCIS,
// ej. "PtLine20a" sin el 2, o "Pt1Line14_CountryofBirth" que en realidad es
// la ciudad de residencia). Cada bloque fue verificado contra el texto real
// impreso de la página antes de mapearse. Correspondencias no obvias:
//   impreso Part2 37 (adquisición ciudadanía) -> interno 23a/23b/23c
//   impreso Part2 38 yes/no (certificado)     -> interno 36 yes/no
//   impreso Part2 39a-c (certificado)         -> interno 37a-c
//   impreso Part2 42-49 (empleo)              -> interno 40-43 y 44-47
//   impreso Part4 5a-c (otros nombres)        -> interno 5a (sin part)/5b/5c
//   (ver tabla completa en el commit)
//   impreso Part4 21-24 (cónyuges)            -> interno 16a-c/17 y 18a-c/17[1]
//   impreso Part4 25-49 (familia 1-5)         -> interno 30/34/38/42/46 + rel/dob/país
//   impreso Part4 45-56 (entrada/empleo/proc) -> interno 20-28 y 54-56
//   impreso Part4 57-62 (nativo/cohabit/visa) -> interno 55-61
//   impreso Part5 1 (petición previa)         -> interno Part4Line1 (sin part)
//
// Campos que NUNCA se llenan desde aquí (por diseño):
//   - Firmas (Pt6Line6a, Pt7Line7a, Pt8Line8a): deben firmarse a mano.
//   - Bloque "For USCIS Use Only" de la página 1.
//   - Códigos de barras PDF417 (los genera Adobe/USCIS).
//
// Huecos de MODELO DE DATOS (no de mapeo) documentados:
//   - Teléfono/email del peticionario (impreso Part5 3-5) y del beneficiario
//     (impreso Part4 14-16): persons no tiene columnas phone/email.
//   - Part1 item 4 (¿obtuviste LPR/ciudadanía por adopción?): sin columna.
//   - Part4 item 10 (¿alguien más pidió al beneficiario?): sin columna.
//   - Dirección nativa (impreso 58a-f): el esquema guarda un TEXT único
//     (native_address); se escribe completo en el campo street del bloque 56.
//   - Oficina de ajuste (impreso 61a/61b): el esquema solo tiene el nombre de
//     la oficina; se escribe en 60a, el estado 60b queda vacío.
//   - Consulado (impreso 62a-c): el esquema no tiene provincia consular.
import { PrismaClient } from '@prisma/client';
import {
  FieldPlanItem,
  formatDate,
  fillPdfFromPlan,
  pushAddressSameLine,
} from './engine';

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
// Part 4 interno Line18: /SNM single, /M married, /D divorced, /W widowed, /S separated, /A annulled
const BENEFICIARY_MARITAL_CODE: Record<string, string> = {
  single: 'SNM', married: 'M', divorced: 'D', widowed: 'W', separated: 'S', annulled: 'A',
};
const PETITIONER_MARITAL_SEMANTIC: Record<string, string> = {
  single: 'single', married: 'married', divorced: 'divorced', widowed: 'widowed', separated: 'separated', annulled: 'annulled',
};
const CHILD_DETAIL_SEMANTIC: Record<string, string> = {
  born_in_wedlock: 'in_wedlock', stepchild: 'stepchild', born_out_of_wedlock: 'out_of_wedlock', adopted: 'adopted_child',
};
// impreso Part2 37: interno 23a=Birth, 23b=Naturalization, 23c=Parents (orden de impresión)
const ACQUIRED_THROUGH_LINE: Record<string, string> = {
  birth: '23a', naturalization: '23b', parents: '23c',
};

export async function loadCaseData(prisma: PrismaClient, caseId: number) {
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
  const priorPetitions = await prisma.prior_petitions_filed.findMany({ where: { case_id: caseId } });

  const interpreter = await prisma.case_interpreters.findFirst({
    where: { case_id: caseId },
    include: { addresses: true, persons: true },
  });
  const preparer = await prisma.case_preparers.findFirst({
    where: { case_id: caseId },
    include: { addresses: true, persons: true },
  });

  return { cse, petitioner, beneficiary, relatedPetitions, priorPetitions, interpreter, preparer };
}

export type CaseData = Awaited<ReturnType<typeof loadCaseData>>;
type PersonData = NonNullable<CaseData['petitioner']>;

function addressByKind(person: PersonData | null, kind: string, sequence?: number) {
  if (!person) return null;
  const matches = person.addresses.filter((a) => a.address_kind === kind);
  if (sequence != null) return matches.find((a) => a.sequence === sequence) ?? null;
  return matches.find((a) => a.is_current) ?? matches[0] ?? null;
}

function employmentToAddress(e: PersonData['employment_history'][number]) {
  if (!e.street_number_name) return null;
  return {
    street_number_name: e.street_number_name,
    unit_type: e.unit_type,
    unit_number: e.unit_number,
    city_or_town: e.city_or_town ?? '',
    state: e.state,
    zip_code: e.zip_code,
    province: e.province,
    country: e.country ?? '',
    postal_code: e.postal_code,
  };
}

function pushPart1(plan: FieldPlanItem[], cse: CaseData['cse']) {
  if (cse.relationship_type) {
    // 'sibling' se llama 'siblings' en el PDF
    const semantic = cse.relationship_type === 'sibling' ? 'siblings' : cse.relationship_type;
    plan.push({ part: 1, line: '1', semantic, kind: 'checkbox', value: true });
  }
  if (cse.child_relationship_detail) {
    const semantic = CHILD_DETAIL_SEMANTIC[cse.child_relationship_detail];
    if (semantic) plan.push({ part: 1, line: '2', semantic, kind: 'checkbox', value: true });
  }
  if (cse.siblings_related_by_adoption != null) {
    plan.push({ part: 1, line: '3', semantic: cse.siblings_related_by_adoption ? 'yes' : 'no', kind: 'checkbox', value: true });
  }
  // Part1 item 4 (LPR/ciudadanía por adopción): sin columna en el esquema.
}

function pushPetitionerFields(plan: FieldPlanItem[], petitioner: CaseData['petitioner']) {
  if (!petitioner) return;

  plan.push(
    { part: 2, line: '4a', semantic: 'family_name', kind: 'text', value: petitioner.family_name },
    { part: 2, line: '4b', semantic: 'given_name', kind: 'text', value: petitioner.given_name },
    { part: 2, line: '4c', semantic: 'middle_name', kind: 'text', value: petitioner.middle_name ?? '' },
    { part: 2, line: '6', semantic: 'city_town_of_birth', kind: 'text', value: petitioner.city_of_birth ?? '' },
    { part: 2, line: '7', semantic: 'countryof_birth', kind: 'text', value: petitioner.country_of_birth ?? '' },
    { part: 2, line: '8', semantic: 'dateof_birth', kind: 'text', value: formatDate(petitioner.date_of_birth) },
    { part: 2, line: '9', semantic: 'male', kind: 'checkbox', value: petitioner.sex === 'M' },
    { part: 2, line: '9', semantic: 'female', kind: 'checkbox', value: petitioner.sex === 'F' },
    { part: 2, line: '11', semantic: 'ssn', kind: 'text', value: petitioner.ssn ?? '' },
    { part: 2, line: '1', semantic: 'alien_number', kind: 'text', value: petitioner.a_number ?? '' },
    { part: 2, line: '2', semantic: 'uscisonline_act_number', kind: 'text', value: petitioner.uscis_online_account ?? '' },
    // Espejo de identidad en la página 12 (Part 9)
    { part: 2, line: '1', semantic: 'alien_number_2', kind: 'text', value: petitioner.a_number ?? '' },
    { part: 2, line: '4a', semantic: 'family_name_2', kind: 'text', value: petitioner.family_name },
    { part: 2, line: '4b', semantic: 'given_name_2', kind: 'text', value: petitioner.given_name },
    { part: 2, line: '4c', semantic: 'middle_name_2', kind: 'text', value: petitioner.middle_name ?? '' },
  );

  const otherName = petitioner.person_other_names.find((n) => n.sequence === 1);
  if (otherName) {
    plan.push(
      { part: 2, line: '5a', semantic: 'family_name', kind: 'text', value: otherName.family_name ?? '' },
      { part: 2, line: '5b', semantic: 'given_name', kind: 'text', value: otherName.given_name ?? '' },
      { part: 2, line: '5c', semantic: 'middle_name', kind: 'text', value: otherName.middle_name ?? '' },
    );
  }

  pushAddressSameLine(plan, 2, '10', addressByKind(petitioner, 'mailing'));

  // Impreso item 11: ¿la dirección postal es igual a la física? Regla
  // determinística: si capturaron historial físico separado -> No; si solo
  // hay mailing -> Yes.
  const physicalHistory = petitioner.addresses.filter((a) => a.address_kind === 'physical_history');
  plan.push({ part: 2, line: '11', semantic: physicalHistory.length > 0 ? 'no' : 'yes', kind: 'checkbox', value: true });

  const physical1 = addressByKind(petitioner, 'physical_history', 1);
  if (physical1) {
    pushAddressSameLine(plan, 2, '12', physical1);
    plan.push(
      { part: 2, line: '13a', semantic: 'date_from', kind: 'text', value: formatDate(physical1.date_from) },
      { part: 2, line: '13b', semantic: 'date_to', kind: 'text', value: physical1.is_current ? 'PRESENT' : formatDate(physical1.date_to) },
    );
  }
  const physical2 = addressByKind(petitioner, 'physical_history', 2);
  if (physical2) {
    pushAddressSameLine(plan, 2, '14', physical2);
    plan.push(
      { part: 2, line: '15a', semantic: 'date_from', kind: 'text', value: formatDate(physical2.date_from) },
      { part: 2, line: '15b', semantic: 'date_to', kind: 'text', value: formatDate(physical2.date_to) },
    );
  }

  const marital = petitioner.marital_status[0];
  if (marital) {
    const checkboxSemantic = PETITIONER_MARITAL_SEMANTIC[marital.current_status];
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
    plan.push(
      // El nombre interno del apellido de Spouse 1 es "PtLine20a" (USCIS omitió
      // el "2" de Pt2), por eso part es null en el catálogo.
      { part: null, line: '20a', semantic: 'pt_line20a_family_name', kind: 'text', value: spouse1.family_name },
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
      plan.push({ part: 2, line: '23', semantic: 'date_marriage_ended', kind: 'text', value: formatDate(spouse2.date_marriage_ended) });
    }
  }

  const parent1 = petitioner.parents.find((p) => p.parent_number === 1);
  if (parent1) {
    plan.push(
      // Los nombres del Padre 1 comparten la línea interna '24' sin sufijos a/b/c
      { part: 2, line: '24', semantic: 'family_name', kind: 'text', value: parent1.family_name ?? '' },
      { part: 2, line: '24', semantic: 'given_name', kind: 'text', value: parent1.given_name ?? '' },
      { part: 2, line: '24', semantic: 'middle_name', kind: 'text', value: parent1.middle_name ?? '' },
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
    if (status.citizenship_acquired_through) {
      const line = ACQUIRED_THROUGH_LINE[status.citizenship_acquired_through];
      if (line) plan.push({ part: 2, line, semantic: 'checkbox', kind: 'checkbox', value: true });
    }
    if (status.has_naturalization_certificate != null) {
      plan.push({ part: 2, line: '36', semantic: status.has_naturalization_certificate ? 'yes' : 'no', kind: 'checkbox', value: true });
    }
    if (status.certificate_number) plan.push({ part: 2, line: '37a', semantic: 'certificate_number', kind: 'text', value: status.certificate_number });
    if (status.certificate_place_of_issuance) plan.push({ part: 2, line: '37b', semantic: 'place_of_issuance', kind: 'text', value: status.certificate_place_of_issuance });
    if (status.certificate_date_of_issuance) plan.push({ part: 2, line: '37c', semantic: 'date_of_issuance', kind: 'text', value: formatDate(status.certificate_date_of_issuance) });
    // Bloque LPR (impreso 40.a-41): interno 40a/40b/40d/40e
    if (status.lpr_class_of_admission) plan.push({ part: 2, line: '40a', semantic: 'class_of_admission', kind: 'text', value: status.lpr_class_of_admission });
    if (status.lpr_date_of_admission) plan.push({ part: 2, line: '40b', semantic: 'date_of_admission', kind: 'text', value: formatDate(status.lpr_date_of_admission) });
    if (status.lpr_place_of_admission_city) plan.push({ part: 2, line: '40d', semantic: 'city_or_town', kind: 'text', value: status.lpr_place_of_admission_city });
    if (status.lpr_place_of_admission_state) plan.push({ part: 2, line: '40e', semantic: 'state', kind: 'choice', value: status.lpr_place_of_admission_state });
    if (status.lpr_gained_through_marriage != null) {
      plan.push({ part: 2, line: '41', semantic: status.lpr_gained_through_marriage ? 'yes' : 'no', kind: 'checkbox', value: true });
    }
  }

  // Empleo (impreso 42-49 -> interno 40-43 empleador 1, 44-47 empleador 2)
  const employer1 = petitioner.employment_history.find((e) => e.sequence === 1);
  if (employer1) {
    plan.push(
      { part: 2, line: '40', semantic: 'employer_or_comp_name', kind: 'text', value: employer1.employer_name },
      { part: 2, line: '42', semantic: 'occupation', kind: 'text', value: employer1.occupation ?? '' },
      { part: 2, line: '43a', semantic: 'date_from', kind: 'text', value: formatDate(employer1.date_from) },
      { part: 2, line: '43b', semantic: 'date_to', kind: 'text', value: employer1.date_to ? formatDate(employer1.date_to) : 'PRESENT' },
    );
    pushAddressSameLine(plan, 2, '41', employmentToAddress(employer1));
  }
  const employer2 = petitioner.employment_history.find((e) => e.sequence === 2);
  if (employer2) {
    plan.push(
      { part: 2, line: '44', semantic: 'employer_or_org_name', kind: 'text', value: employer2.employer_name },
      { part: 2, line: '46', semantic: 'occupation', kind: 'text', value: employer2.occupation ?? '' },
      { part: 2, line: '47a', semantic: 'date_from', kind: 'text', value: formatDate(employer2.date_from) },
      { part: 2, line: '47b', semantic: 'date_to', kind: 'text', value: formatDate(employer2.date_to) },
    );
    pushAddressSameLine(plan, 2, '45', employmentToAddress(employer2));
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

  // Otros nombres (impreso 5a-c). El apellido tiene nombre interno irregular
  // "P4Line5a_FamilyName" (sin part).
  const otherName = beneficiary.person_other_names.find((n) => n.sequence === 1);
  if (otherName) {
    plan.push(
      { part: null, line: '5a', semantic: 'p4_line5a_family_name', kind: 'text', value: otherName.family_name ?? '' },
      { part: 4, line: '5b', semantic: 'given_name', kind: 'text', value: otherName.given_name ?? '' },
      { part: 4, line: '5c', semantic: 'middle_name', kind: 'text', value: otherName.middle_name ?? '' },
    );
  }

  // Direcciones: interno 11 = física actual, 12 = donde vivirá en EE.UU.,
  // 13 = dirección fuera de EE.UU.
  const physical = addressByKind(beneficiary, 'physical_history', 1) ?? addressByKind(beneficiary, 'mailing');
  pushAddressSameLine(plan, 4, '11', physical);
  const usIntended = addressByKind(beneficiary, 'us_intended');
  if (usIntended) {
    plan.push(
      { part: 4, line: '12a', semantic: 'street_number_name', kind: 'text', value: usIntended.street_number_name },
      { part: 4, line: '12c', semantic: 'city_or_town', kind: 'text', value: usIntended.city_or_town },
    );
    if (usIntended.unit_type) plan.push({ part: 4, line: '12b', semantic: 'unit', kind: 'checkbox_value', value: usIntended.unit_type });
    if (usIntended.unit_number) plan.push({ part: 4, line: '12b', semantic: 'apt_ste_flr_number', kind: 'text', value: usIntended.unit_number });
    if (usIntended.state) plan.push({ part: 4, line: '12d', semantic: 'state', kind: 'choice', value: usIntended.state });
    if (usIntended.zip_code) plan.push({ part: 4, line: '12e', semantic: 'zip_code', kind: 'text', value: usIntended.zip_code });
  }
  const foreign = addressByKind(beneficiary, 'foreign_current');
  pushAddressSameLine(plan, 4, '13', foreign);

  const marital = beneficiary.marital_status[0];
  if (marital) {
    if (marital.times_married != null) {
      plan.push({ part: 4, line: '17', semantic: 'numberof_marriages', kind: 'text', value: String(marital.times_married) });
    }
    const code = BENEFICIARY_MARITAL_CODE[marital.current_status];
    if (code) plan.push({ part: 4, line: '18', semantic: 'marital_status', kind: 'checkbox_value', value: code });
    if (marital.date_of_current_marriage) {
      plan.push(
        { part: 4, line: '19', semantic: 'date_of_marriage', kind: 'text', value: formatDate(marital.date_of_current_marriage) },
        { part: 4, line: '20a', semantic: 'city_town', kind: 'text', value: marital.marriage_place_city ?? '' },
      );
      if (marital.marriage_place_state) plan.push({ part: 4, line: '20b', semantic: 'state', kind: 'choice', value: marital.marriage_place_state });
      if (marital.marriage_place_province) plan.push({ part: 4, line: '20c', semantic: 'province', kind: 'text', value: marital.marriage_place_province });
      if (marital.marriage_place_country) plan.push({ part: 4, line: '20d', semantic: 'country', kind: 'text', value: marital.marriage_place_country });
    }
  }

  // Cónyuges (impreso 21-24 -> interno Spouse1=16a-c + 17[0], Spouse2=18a-c + 17[1])
  const spouse1 = beneficiary.spouses.find((s) => s.sequence === 1);
  if (spouse1) {
    plan.push(
      { part: 4, line: '16a', semantic: 'family_name', kind: 'text', value: spouse1.family_name },
      { part: 4, line: '16b', semantic: 'given_name', kind: 'text', value: spouse1.given_name },
      { part: 4, line: '16c', semantic: 'middle_name', kind: 'text', value: spouse1.middle_name ?? '' },
    );
    if (spouse1.date_marriage_ended) {
      plan.push({ part: 4, line: '17', semantic: 'date_marriage_ended', kind: 'text', value: formatDate(spouse1.date_marriage_ended) });
    }
  }
  const spouse2 = beneficiary.spouses.find((s) => s.sequence === 2);
  if (spouse2) {
    plan.push(
      { part: 4, line: '18a', semantic: 'family_name', kind: 'text', value: spouse2.family_name },
      { part: 4, line: '18b', semantic: 'given_name', kind: 'text', value: spouse2.given_name },
      { part: 4, line: '18c', semantic: 'middle_name', kind: 'text', value: spouse2.middle_name ?? '' },
    );
    if (spouse2.date_marriage_ended) {
      plan.push({ part: 4, line: '17', semantic: 'date_marriage_ended_2', kind: 'text', value: formatDate(spouse2.date_marriage_ended) });
    }
  }

  // Familia del beneficiario (impreso Persons 1-5 -> bloques internos)
  const familyMembers = [...beneficiary.beneficiary_family_members].sort((a, b) => a.sequence - b.sequence);
  const memberBlocks = [
    { name: '30', rel: '31', dob: '32', country: '49', countrySemantic: 'country_of_birth' },
    { name: '34', rel: '35', dob: '36', country: '37', countrySemantic: 'country_of_birth' },
    { name: '38', rel: '39', dob: '40', country: '41', countrySemantic: 'country_of_birth' },
    { name: '42', rel: '43', dob: '44', country: '45', countrySemantic: 'country_of_birth' },
    { name: '46', rel: '47', dob: '48', country: '49', countrySemantic: 'country_of_birth_2' },
  ];
  familyMembers.slice(0, 5).forEach((member, i) => {
    const block = memberBlocks[i];
    if (!block) return;
    plan.push(
      { part: 4, line: `${block.name}a`, semantic: 'family_name', kind: 'text', value: member.family_name },
      { part: 4, line: `${block.name}b`, semantic: 'given_name', kind: 'text', value: member.given_name },
      { part: 4, line: `${block.name}c`, semantic: 'middle_name', kind: 'text', value: member.middle_name ?? '' },
      { part: 4, line: block.rel, semantic: 'relationship', kind: 'text', value: member.relationship },
      { part: 4, line: block.dob, semantic: 'date_of_birth', kind: 'text', value: formatDate(member.date_of_birth) },
      { part: 4, line: block.country, semantic: block.countrySemantic, kind: 'text', value: member.country_of_birth ?? '' },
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

  // Empleo actual (impreso 51-52 -> interno 26-27), con dirección completa
  const employer = beneficiary.employment_history.find((e) => e.sequence === 1);
  if (employer) {
    plan.push(
      { part: 4, line: '26', semantic: 'name_of_company', kind: 'text', value: employer.employer_name },
      { part: 4, line: '27', semantic: 'date_employment_began', kind: 'text', value: formatDate(employer.date_from) },
    );
    pushAddressSameLine(plan, 4, '26', employmentToAddress(employer));
  }

  // Nombre en escritura nativa (impreso 57 -> interno 55) y dirección nativa
  // (impreso 58 -> interno 56; el esquema guarda un TEXT único, va en street).
  const native = beneficiary.beneficiary_native_language_info;
  if (native) {
    if (native.native_family_name) plan.push({ part: 4, line: '55a', semantic: 'family_name', kind: 'text', value: native.native_family_name });
    if (native.native_given_name) plan.push({ part: 4, line: '55b', semantic: 'given_name', kind: 'text', value: native.native_given_name });
    if (native.native_middle_name) plan.push({ part: 4, line: '55c', semantic: 'middle_name', kind: 'text', value: native.native_middle_name });
    if (native.native_address) plan.push({ part: 4, line: '56', semantic: 'street_number_name', kind: 'text', value: native.native_address });
  }

  // Última dirección de convivencia (impreso 59-60 -> interno 57-58)
  const cohabitation = addressByKind(beneficiary, 'last_cohabitation');
  if (cohabitation) {
    pushAddressSameLine(plan, 4, '57', cohabitation);
    plan.push(
      { part: 4, line: '58a', semantic: 'date_from', kind: 'text', value: formatDate(cohabitation.date_from) },
      { part: 4, line: '58b', semantic: 'date_to', kind: 'text', value: cohabitation.is_current ? 'PRESENT' : formatDate(cohabitation.date_to) },
    );
  }
}

function pushPart5(plan: FieldPlanItem[], data: CaseData) {
  // Impreso Part5 item 1: ¿has presentado antes una petición? Solo se marca
  // "Yes" si hay registros; la ausencia de registros no permite afirmar "No".
  const prior = data.priorPetitions[0];
  if (prior) {
    plan.push(
      { part: null, line: '1', semantic: 'part4_line1_yes', kind: 'checkbox', value: true },
      { part: 5, line: '2a', semantic: 'family_name', kind: 'text', value: prior.filed_for_family_name ?? '' },
      { part: 5, line: '2b', semantic: 'given_name', kind: 'text', value: prior.filed_for_given_name ?? '' },
      { part: 5, line: '2c', semantic: 'middle_name', kind: 'text', value: prior.filed_for_middle_name ?? '' },
      { part: 5, line: '3a', semantic: 'city_or_town', kind: 'text', value: prior.filed_city ?? '' },
      { part: 5, line: '4', semantic: 'date_filed', kind: 'text', value: formatDate(prior.date_filed) },
      { part: 5, line: '5', semantic: 'result', kind: 'text', value: prior.result ?? '' },
    );
    if (prior.filed_state) plan.push({ part: 5, line: '3b', semantic: 'state', kind: 'choice', value: prior.filed_state });
  }

  const blocks = [
    { line: '6', relLine: '7' },
    { line: '8', relLine: '9' },
  ];
  data.relatedPetitions.slice(0, 2).forEach((rel, i) => {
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

function pushPart6Statement(plan: FieldPlanItem[], data: CaseData) {
  // Declaración del peticionario: 1.a (leo inglés) o 1.b (usé intérprete),
  // y 2 (usó preparador). Derivación determinística de los registros del caso.
  if (data.interpreter) {
    plan.push(
      { part: 6, line: '1', semantic: 'checkbox', kind: 'checkbox_value', value: 'B' },
      { part: 6, line: '1b', semantic: 'language', kind: 'text', value: data.interpreter.language },
    );
  } else {
    plan.push({ part: 6, line: '1', semantic: 'checkbox', kind: 'checkbox_value', value: 'A' });
  }
  if (data.preparer) {
    const preparerName = data.preparer.persons
      ? `${data.preparer.persons.given_name} ${data.preparer.persons.family_name}`
      : data.preparer.business_name ?? '';
    plan.push(
      { part: 6, line: '2', semantic: 'checkbox', kind: 'checkbox_value', value: 'C' },
      { part: 6, line: '2', semantic: 'representative_name', kind: 'text', value: preparerName },
    );
  }
  // Contacto del peticionario (Pt6 3/4/5): sin columnas phone/email en persons.
  // Firma (6a/6b): siempre en blanco, debe firmarse a mano.
}

function pushInterpreterAndPreparer(plan: FieldPlanItem[], interpreter: CaseData['interpreter'], preparer: CaseData['preparer']) {
  if (interpreter) {
    if (interpreter.persons) {
      plan.push(
        { part: 7, line: '1a', semantic: 'interpreter_family_name', kind: 'text', value: interpreter.persons.family_name },
        { part: 7, line: '1b', semantic: 'interpreter_given_name', kind: 'text', value: interpreter.persons.given_name },
      );
    }
    plan.push(
      { part: 7, line: '2', semantic: 'interpreter_businessor_org', kind: 'text', value: interpreter.business_name ?? '' },
      { part: 7, line: '4', semantic: 'interpreter_daytime_telephone', kind: 'text', value: interpreter.daytime_phone ?? '' },
      { part: 7, line: '5', semantic: 'email', kind: 'text', value: interpreter.email ?? '' },
      { part: null, line: '', semantic: 'pt7_nameof_language', kind: 'text', value: interpreter.language },
    );
    pushAddressSameLine(plan, 7, '3', interpreter.addresses ?? null);
  }
  if (preparer) {
    if (preparer.persons) {
      plan.push(
        { part: 8, line: '1a', semantic: 'preparer_family_name', kind: 'text', value: preparer.persons.family_name },
        { part: 8, line: '1b', semantic: 'preparer_given_name', kind: 'text', value: preparer.persons.given_name },
      );
    }
    plan.push(
      { part: 8, line: '2', semantic: 'business_name', kind: 'text', value: preparer.business_name ?? '' },
      { part: 8, line: '4', semantic: 'daytime_phone_number', kind: 'text', value: preparer.daytime_phone ?? '' },
      { part: 8, line: '6', semantic: 'email', kind: 'text', value: preparer.email ?? '' },
    );
    pushAddressSameLine(plan, 8, '3', preparer.addresses ?? null);
    // Declaración del preparador (impreso 7.a: no soy abogado /A, soy abogado /B;
    // 7.b: la representación se extiende Y/N)
    plan.push({ part: 8, line: '7', semantic: 'checkbox', kind: 'checkbox_value', value: preparer.is_attorney_or_accredited_rep ? 'B' : 'A' });
    if (preparer.representation_extends_beyond_form != null) {
      plan.push({ part: 8, line: '7b', semantic: 'checkbox', kind: 'checkbox_value', value: preparer.representation_extends_beyond_form ? 'Y' : 'N' });
    }
  }
}

// Bloque "attorney or accredited representative" de la página 1 (campos sin
// part/line en el nombre interno). Compartido conceptualmente por I-130 e I-130A.
export function pushAttorneyBlock(plan: FieldPlanItem[], preparer: CaseData['preparer']) {
  if (!preparer) return;
  if (preparer.g28_attached) plan.push({ part: null, line: '', semantic: 'check_box1', kind: 'checkbox', value: true });
  if (preparer.volag_number) plan.push({ part: null, line: '', semantic: 'volag_number', kind: 'text', value: preparer.volag_number });
  if (preparer.attorney_state_bar_number) plan.push({ part: null, line: '', semantic: 'attorney_state_bar_number', kind: 'text', value: preparer.attorney_state_bar_number });
  if (preparer.attorney_uscis_online_account) plan.push({ part: null, line: '', semantic: 'uscisonline_acct_number', kind: 'text', value: preparer.attorney_uscis_online_account });
}

export function buildFieldPlan(data: CaseData): FieldPlanItem[] {
  const plan: FieldPlanItem[] = [];
  pushAttorneyBlock(plan, data.preparer);
  pushPart1(plan, data.cse);
  pushPetitionerFields(plan, data.petitioner);
  pushBeneficiaryFields(plan, data.beneficiary);
  pushPart5(plan, data);
  pushPart6Statement(plan, data);
  pushInterpreterAndPreparer(plan, data.interpreter, data.preparer);
  return plan;
}

export async function fillI130(prisma: PrismaClient, caseId: number): Promise<{ filePath: string; bytes: Uint8Array }> {
  const data = await loadCaseData(prisma, caseId);
  const plan = buildFieldPlan(data);
  const { filePath, bytes } = await fillPdfFromPlan(prisma, caseId, 'I-130', 'i-130.pdf', `i-130_case-${caseId}.pdf`, plan);
  return { filePath, bytes };
}
