// Plan de campos del I-130A (Edition 04/01/24) — Supplemental Information
// for Spouse Beneficiary. Solo aplica cuando relationship_type = 'spouse';
// todos los datos provienen del BENEFICIARIO del caso.
//
// Igual que en fillI130.ts, la numeración se refiere a los NOMBRES INTERNOS
// del PDF, verificados contra el texto impreso real. Irregularidades de
// nomenclatura de USCIS confirmadas:
//   - El USCIS Online Account (impreso Part1 2) se llama internamente
//     "Pt2Line3_USCISELISActNumber" (part 2, línea 3).
//   - "Pt1Line14_CountryofBirth" NO es un país de nacimiento: su etiqueta
//     impresa real es "City/Town/Village of Residence 15." (padre 1).
//   - Los checkboxes de unidad de la página 1 llevan espacios en su
//     checked_value ("/ APT ") — el matcher normaliza con trim().
//
// Correspondencia impreso -> interno (Part 1, padres del beneficiario):
//   Padre 1: 10a-c nombres, 11 dob, 12 sexo, 13 ciudad nac -> 12CityTown,
//            14 país nac -> 13, 15 ciudad res -> 14, 16 país res -> 15
//   Padre 2: 17a-c nombres -> 16a-c, 18 dob -> 17, 19 sexo -> 19,
//            20 ciudad nac -> 18, 21 país nac -> 19, 22 ciudad res -> 20,
//            23 país res -> 21
//
// No se llenan: firmas (Pt4 6a, Pt5 6a, Pt6 8a), teléfono/email propios del
// beneficiario (sin columnas en persons), Part 7 (información adicional).
import { PrismaClient } from '@prisma/client';
import {
  FieldPlanItem,
  formatDate,
  fillPdfFromPlan,
  pushAddressSameLine,
  pushAddressSuffixed,
  AddressLike,
} from './engine';
import { loadCaseData, CaseData, pushAttorneyBlock } from './fillI130';

type PersonData = NonNullable<CaseData['beneficiary']>;

function addressByKind(person: PersonData, kind: string, sequence?: number) {
  const matches = person.addresses.filter((a) => a.address_kind === kind);
  if (sequence != null) return matches.find((a) => a.sequence === sequence) ?? null;
  return matches.find((a) => a.is_current) ?? matches[0] ?? null;
}

function employmentToAddress(e: PersonData['employment_history'][number]): AddressLike | null {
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

const SUFFIXES_ADDR = { street: 'a', unit: 'b', city: 'c', state: 'd', zip: 'e', province: 'f', postal: 'g', country: 'h' };

function buildI130APlan(data: CaseData): FieldPlanItem[] {
  const plan: FieldPlanItem[] = [];
  const b = data.beneficiary;
  if (!b) return plan;

  pushAttorneyBlock(plan, data.preparer);

  // --- Part 1: identidad ---
  plan.push(
    { part: 1, line: '1', semantic: 'alien_number', kind: 'text', value: b.a_number ?? '' },
    { part: 2, line: '3', semantic: 'usciselisact_number', kind: 'text', value: b.uscis_online_account ?? '' },
    { part: 1, line: '3a', semantic: 'family_name', kind: 'text', value: b.family_name },
    { part: 1, line: '3b', semantic: 'given_name', kind: 'text', value: b.given_name },
    { part: 1, line: '3c', semantic: 'middle_name', kind: 'text', value: b.middle_name ?? '' },
    // Espejo de identidad en la página 6 (Part 7)
    { part: 1, line: '1', semantic: 'alien_number_2', kind: 'text', value: b.a_number ?? '' },
    { part: 1, line: '3a', semantic: 'family_name_2', kind: 'text', value: b.family_name },
    { part: 1, line: '3b', semantic: 'given_name_2', kind: 'text', value: b.given_name },
    { part: 1, line: '3c', semantic: 'middle_name_2', kind: 'text', value: b.middle_name ?? '' },
  );

  // --- Part 1: historial de direcciones (2 físicas + última fuera de EE.UU.) ---
  const addr1 = addressByKind(b, 'physical_history', 1) ?? addressByKind(b, 'mailing');
  if (addr1) {
    pushAddressSuffixed(plan, 1, '4', addr1, SUFFIXES_ADDR);
    plan.push(
      { part: 1, line: '5a', semantic: 'date_from', kind: 'text', value: formatDate(addr1.date_from) },
      { part: 1, line: '5b', semantic: 'date_to', kind: 'text', value: addr1.is_current ? 'PRESENT' : formatDate(addr1.date_to) },
    );
  }
  const addr2 = addressByKind(b, 'physical_history', 2);
  if (addr2) {
    pushAddressSuffixed(plan, 1, '6', addr2, SUFFIXES_ADDR);
    plan.push(
      { part: 1, line: '7a', semantic: 'date_from', kind: 'text', value: formatDate(addr2.date_from) },
      { part: 1, line: '7b', semantic: 'date_to', kind: 'text', value: formatDate(addr2.date_to) },
    );
  }
  const lastForeign = addressByKind(b, 'foreign_current');
  if (lastForeign) {
    pushAddressSuffixed(plan, 1, '8', lastForeign, { street: 'a', unit: 'b', city: 'c', province: 'd', postal: 'e', country: 'f' });
    plan.push(
      { part: 1, line: '9a', semantic: 'date_from', kind: 'text', value: formatDate(lastForeign.date_from) },
      { part: 1, line: '9b', semantic: 'date_to', kind: 'text', value: lastForeign.is_current ? 'PRESENT' : formatDate(lastForeign.date_to) },
    );
  }

  // --- Part 1: padres del beneficiario ---
  const parent1 = b.parents.find((p) => p.parent_number === 1);
  if (parent1) {
    plan.push(
      { part: 1, line: '10', semantic: 'family_name', kind: 'text', value: parent1.family_name ?? '' },
      { part: 1, line: '10', semantic: 'given_name', kind: 'text', value: parent1.given_name ?? '' },
      { part: 1, line: '10', semantic: 'middle_name', kind: 'text', value: parent1.middle_name ?? '' },
      { part: 1, line: '11', semantic: 'dateof_birth', kind: 'text', value: formatDate(parent1.date_of_birth) },
      { part: 1, line: '12', semantic: 'male', kind: 'checkbox', value: parent1.sex === 'M' },
      { part: 1, line: '12', semantic: 'female', kind: 'checkbox', value: parent1.sex === 'F' },
      // interno 12CityTown = ciudad de nacimiento (esquema no la tiene: se omite)
      { part: 1, line: '13', semantic: 'countryof_birth', kind: 'text', value: parent1.country_of_birth ?? '' },
      // interno 14 "CountryofBirth" = en realidad ciudad de residencia (nombre mal puesto por USCIS)
      { part: 1, line: '14', semantic: 'countryof_birth', kind: 'text', value: parent1.city_of_residence ?? '' },
      { part: 1, line: '15', semantic: 'countryof_residence', kind: 'text', value: parent1.country_of_residence ?? '' },
    );
  }
  const parent2 = b.parents.find((p) => p.parent_number === 2);
  if (parent2) {
    plan.push(
      { part: 1, line: '16', semantic: 'family_name', kind: 'text', value: parent2.family_name ?? '' },
      { part: 1, line: '16', semantic: 'given_name', kind: 'text', value: parent2.given_name ?? '' },
      { part: 1, line: '16', semantic: 'middle_name', kind: 'text', value: parent2.middle_name ?? '' },
      { part: 1, line: '17', semantic: 'dateof_birth', kind: 'text', value: formatDate(parent2.date_of_birth) },
      { part: 1, line: '19', semantic: 'male', kind: 'checkbox', value: parent2.sex === 'M' },
      { part: 1, line: '19', semantic: 'female', kind: 'checkbox', value: parent2.sex === 'F' },
      // interno 18 = ciudad de nacimiento del padre 2 (esquema no la tiene: se omite)
      { part: 1, line: '19', semantic: 'countryof_birth', kind: 'text', value: parent2.country_of_birth ?? '' },
      { part: 1, line: '20', semantic: 'city_town_villageof_res', kind: 'text', value: parent2.city_of_residence ?? '' },
      { part: 1, line: '21', semantic: 'countryof_residence', kind: 'text', value: parent2.country_of_residence ?? '' },
    );
  }

  // --- Part 2: empleo (dentro o fuera de EE.UU., los 2 más recientes) ---
  const employments = [...b.employment_history].sort((a, x) => a.sequence - x.sequence);
  const emp1 = employments[0];
  if (emp1) {
    plan.push(
      { part: 2, line: '1', semantic: 'employer_or_comp_name', kind: 'text', value: emp1.employer_name },
      { part: 2, line: '3', semantic: 'occupation', kind: 'text', value: emp1.occupation ?? '' },
      { part: 2, line: '4a', semantic: 'date_from', kind: 'text', value: formatDate(emp1.date_from) },
      { part: 2, line: '4b', semantic: 'date_to', kind: 'text', value: emp1.date_to ? formatDate(emp1.date_to) : 'PRESENT' },
    );
    pushAddressSuffixed(plan, 2, '2', employmentToAddress(emp1), SUFFIXES_ADDR);
  }
  const emp2 = employments[1];
  if (emp2) {
    plan.push(
      { part: 2, line: '5', semantic: 'employer_or_comp_name', kind: 'text', value: emp2.employer_name },
      { part: 2, line: '7', semantic: 'occupation', kind: 'text', value: emp2.occupation ?? '' },
      { part: 2, line: '8a', semantic: 'date_from', kind: 'text', value: formatDate(emp2.date_from) },
      { part: 2, line: '8b', semantic: 'date_to', kind: 'text', value: formatDate(emp2.date_to) },
    );
    // El bloque de dirección del empleador 2 comparte line '6' (mismo patrón que I-130)
    pushAddressSameLine(plan, 2, '6', employmentToAddress(emp2));
  }

  // --- Part 3: último empleo fuera de EE.UU. ---
  const outsideEmp = employments.find((e) => e.is_outside_us);
  if (outsideEmp) {
    plan.push(
      { part: 3, line: '1', semantic: 'employer_or_comp_name', kind: 'text', value: outsideEmp.employer_name },
      { part: 3, line: '3', semantic: 'occupation', kind: 'text', value: outsideEmp.occupation ?? '' },
      { part: 3, line: '4a', semantic: 'date_from', kind: 'text', value: formatDate(outsideEmp.date_from) },
      { part: 3, line: '4b', semantic: 'date_to', kind: 'text', value: outsideEmp.date_to ? formatDate(outsideEmp.date_to) : 'PRESENT' },
    );
    pushAddressSuffixed(plan, 3, '2', employmentToAddress(outsideEmp), SUFFIXES_ADDR);
  }

  // --- Part 4: declaración del beneficiario ---
  if (data.interpreter) {
    plan.push(
      { part: 4, line: '1', semantic: 'checkbox', kind: 'checkbox_value', value: 'B' },
      { part: 4, line: '1b', semantic: 'language', kind: 'text', value: data.interpreter.language },
    );
  } else {
    plan.push({ part: 4, line: '1', semantic: 'checkbox', kind: 'checkbox_value', value: 'A' });
  }
  if (data.preparer) {
    const preparerName = data.preparer.persons
      ? `${data.preparer.persons.given_name} ${data.preparer.persons.family_name}`
      : data.preparer.business_name ?? '';
    plan.push(
      { part: null, line: '', semantic: 'pt4_checkbox', kind: 'checkbox', value: true },
      { part: 4, line: '2', semantic: 'representative_name', kind: 'text', value: preparerName },
    );
  }
  // Contacto del beneficiario (Pt4 3/4/5): sin columnas phone/email en persons.

  // --- Part 5: intérprete ---
  if (data.interpreter) {
    if (data.interpreter.persons) {
      plan.push(
        { part: 5, line: '1a', semantic: 'interpreter_family_name', kind: 'text', value: data.interpreter.persons.family_name },
        { part: 5, line: '1b', semantic: 'interpreter_given_name', kind: 'text', value: data.interpreter.persons.given_name },
      );
    }
    plan.push(
      { part: 5, line: '2', semantic: 'interpreter_businessor_org', kind: 'text', value: data.interpreter.business_name ?? '' },
      { part: 5, line: '4', semantic: 'interpreter_daytime_telephone', kind: 'text', value: data.interpreter.daytime_phone ?? '' },
      { part: 5, line: '5', semantic: 'email', kind: 'text', value: data.interpreter.email ?? '' },
      { part: null, line: '', semantic: 'pt5_nameof_language', kind: 'text', value: data.interpreter.language },
    );
    pushAddressSuffixed(plan, 5, '3', data.interpreter.addresses ?? null, { street: 'a', unit: 'b', city: 'c', state: 'd', zip: 'e', province: 'f', postal: 'g', country: 'h' });
  }

  // --- Part 6: preparador ---
  if (data.preparer) {
    if (data.preparer.persons) {
      plan.push(
        { part: 6, line: '1a', semantic: 'preparer_family_name', kind: 'text', value: data.preparer.persons.family_name },
        { part: 6, line: '1b', semantic: 'preparer_given_name', kind: 'text', value: data.preparer.persons.given_name },
      );
    }
    plan.push(
      { part: 6, line: '2', semantic: 'business_name', kind: 'text', value: data.preparer.business_name ?? '' },
      { part: 6, line: '4', semantic: 'daytime_phone_number', kind: 'text', value: data.preparer.daytime_phone ?? '' },
      { part: 6, line: '6', semantic: 'email', kind: 'text', value: data.preparer.email ?? '' },
      { part: 6, line: '7', semantic: 'checkbox', kind: 'checkbox_value', value: data.preparer.is_attorney_or_accredited_rep ? 'B' : 'A' },
    );
    if (data.preparer.representation_extends_beyond_form != null) {
      plan.push({ part: 6, line: '7b', semantic: 'checkbox', kind: 'checkbox_value', value: data.preparer.representation_extends_beyond_form ? 'Y' : 'N' });
    }
    pushAddressSuffixed(plan, 6, '3', data.preparer.addresses ?? null, { street: 'a', unit: 'b', city: 'c', state: 'd', zip: 'e', province: 'f', postal: 'g', country: 'h' });
  }

  return plan;
}

export async function fillI130A(prisma: PrismaClient, caseId: number): Promise<{ filePath: string; bytes: Uint8Array }> {
  const data = await loadCaseData(prisma, caseId);
  if (data.cse.relationship_type !== 'spouse') {
    throw new Error('El I-130A solo aplica cuando la relación es spouse');
  }
  const plan = buildI130APlan(data);
  const { filePath, bytes } = await fillPdfFromPlan(prisma, caseId, 'I-130A', 'i-130a.pdf', `i-130a_case-${caseId}.pdf`, plan);
  return { filePath, bytes };
}
