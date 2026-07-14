// Diagnóstico de cobertura: inserta un caso de prueba con datos genéricos en
// TODAS las tablas canónicas y con TODAS las variantes de dirección/empleo
// que el I-130 y el I-130A imprimen, genera ambos PDFs, y reporta cualquier
// campo del plan que no se haya podido resolver contra el catálogo.
import { PrismaClient } from '@prisma/client';
import { fillI130 } from '../src/modules/pdf-fill/fillI130';
import { fillI130A } from '../src/modules/pdf-fill/fillI130A';

const prisma = new PrismaClient();

async function main() {
  const cse = await prisma.cases.create({
    data: { case_type: 'I-130', relationship_type: 'spouse', status: 'draft' },
  });

  // ------------------------------------------------------------------
  // PETICIONARIO
  // ------------------------------------------------------------------
  const petitioner = await prisma.persons.create({
    data: {
      family_name: 'GARCIA',
      given_name: 'JUAN',
      middle_name: 'CARLOS',
      date_of_birth: new Date('1985-03-15'),
      country_of_birth: 'MEXICO',
      city_of_birth: 'GUADALAJARA',
      sex: 'M',
      a_number: '000123456',
      uscis_online_account: 'ABC1234567',
      ssn: '123456789',
    },
  });

  const beneficiary = await prisma.persons.create({
    data: {
      family_name: 'LOPEZ',
      given_name: 'MARIA',
      middle_name: 'ELENA',
      date_of_birth: new Date('1990-07-22'),
      country_of_birth: 'MEXICO',
      city_of_birth: 'CDMX',
      sex: 'F',
      a_number: '000765432',
      uscis_online_account: 'XYZ7654321',
      ssn: '987654321',
    },
  });

  await prisma.case_participants.createMany({
    data: [
      { case_id: cse.id, person_id: petitioner.id, role: 'petitioner' },
      { case_id: cse.id, person_id: beneficiary.id, role: 'beneficiary' },
    ],
  });

  await prisma.person_other_names.createMany({
    data: [
      { person_id: petitioner.id, family_name: 'PEREZ', given_name: 'JUAN', sequence: 1 },
      { person_id: beneficiary.id, family_name: 'RAMIREZ', given_name: 'MARIA', sequence: 1 },
    ],
  });

  await prisma.addresses.createMany({
    data: [
      // Peticionario: mailing + 2 físicas
      {
        person_id: petitioner.id, address_kind: 'mailing', in_care_of_name: 'JUAN GARCIA',
        street_number_name: '123 MAIN ST', unit_type: 'APT', unit_number: '4B',
        city_or_town: 'HOUSTON', state: 'TX', zip_code: '77002', country: 'UNITED STATES',
        is_current: true, sequence: 1,
      },
      {
        person_id: petitioner.id, address_kind: 'physical_history',
        street_number_name: '123 MAIN ST', unit_type: 'APT', unit_number: '4B',
        city_or_town: 'HOUSTON', state: 'TX', zip_code: '77002', country: 'UNITED STATES',
        date_from: new Date('2022-01-01'), is_current: true, sequence: 1,
      },
      {
        person_id: petitioner.id, address_kind: 'physical_history',
        street_number_name: '45 OAK AVE', city_or_town: 'DALLAS', state: 'TX', zip_code: '75201',
        country: 'UNITED STATES', date_from: new Date('2018-01-01'), date_to: new Date('2022-01-01'),
        is_current: false, sequence: 2,
      },
      // Beneficiario: 2 físicas + fuera de EE.UU. + donde vivirá + convivencia
      {
        person_id: beneficiary.id, address_kind: 'physical_history',
        street_number_name: '45 REFORMA AVE', city_or_town: 'CDMX', zip_code: '01000',
        province: 'CDMX', postal_code: '01000', country: 'MEXICO',
        date_from: new Date('2021-06-01'), is_current: true, sequence: 1,
      },
      {
        person_id: beneficiary.id, address_kind: 'physical_history',
        street_number_name: '89 JUAREZ ST', city_or_town: 'PUEBLA', province: 'PUEBLA',
        postal_code: '72000', country: 'MEXICO',
        date_from: new Date('2019-01-01'), date_to: new Date('2021-06-01'), is_current: false, sequence: 2,
      },
      {
        person_id: beneficiary.id, address_kind: 'foreign_current',
        street_number_name: '45 REFORMA AVE', city_or_town: 'CDMX', province: 'CDMX',
        postal_code: '01000', country: 'MEXICO',
        date_from: new Date('2021-06-01'), is_current: true, sequence: 1,
      },
      {
        person_id: beneficiary.id, address_kind: 'us_intended',
        street_number_name: '123 MAIN ST', unit_type: 'APT', unit_number: '4B',
        city_or_town: 'HOUSTON', state: 'TX', zip_code: '77002', country: 'UNITED STATES',
        sequence: 1,
      },
      {
        person_id: beneficiary.id, address_kind: 'last_cohabitation',
        street_number_name: '77 HIDALGO ST', city_or_town: 'CDMX', province: 'CDMX',
        postal_code: '06600', country: 'MEXICO',
        date_from: new Date('2023-06-10'), date_to: new Date('2023-12-01'), sequence: 1,
      },
    ],
  });

  await prisma.employment_history.createMany({
    data: [
      // Peticionario: 2 empleos
      {
        person_id: petitioner.id, employer_name: 'ACME CORP', occupation: 'ENGINEER',
        street_number_name: '500 TECH BLVD', city_or_town: 'HOUSTON', state: 'TX', zip_code: '77001',
        country: 'UNITED STATES', date_from: new Date('2022-01-01'), is_outside_us: false, sequence: 1,
      },
      {
        person_id: petitioner.id, employer_name: 'BUILDCO LLC', occupation: 'TECHNICIAN',
        street_number_name: '200 WORK RD', city_or_town: 'DALLAS', state: 'TX', zip_code: '75202',
        country: 'UNITED STATES', date_from: new Date('2018-05-01'), date_to: new Date('2021-12-31'),
        is_outside_us: false, sequence: 2,
      },
      // Beneficiario: 2 empleos (el actual fuera de EE.UU.)
      {
        person_id: beneficiary.id, employer_name: 'GLOBAL TRADE SA', occupation: 'ACCOUNTANT',
        street_number_name: '10 INSURGENTES AVE', city_or_town: 'CDMX', province: 'CDMX',
        postal_code: '03100', country: 'MEXICO', date_from: new Date('2019-05-01'),
        is_outside_us: true, sequence: 1,
      },
      {
        person_id: beneficiary.id, employer_name: 'CONTADORES UNIDOS', occupation: 'CLERK',
        street_number_name: '5 CENTRO ST', city_or_town: 'PUEBLA', province: 'PUEBLA',
        postal_code: '72010', country: 'MEXICO', date_from: new Date('2017-01-01'),
        date_to: new Date('2019-04-30'), is_outside_us: true, sequence: 2,
      },
    ],
  });

  await prisma.marital_status.createMany({
    data: [
      {
        person_id: petitioner.id, times_married: 2, current_status: 'married',
        date_of_current_marriage: new Date('2023-06-10'),
        marriage_place_city: 'HOUSTON', marriage_place_state: 'TX', marriage_place_country: 'UNITED STATES',
      },
      {
        person_id: beneficiary.id, times_married: 1, current_status: 'married',
        date_of_current_marriage: new Date('2023-06-10'),
        marriage_place_city: 'HOUSTON', marriage_place_state: 'TX', marriage_place_country: 'UNITED STATES',
      },
    ],
  });

  await prisma.spouses.createMany({
    data: [
      { person_id: petitioner.id, family_name: 'LOPEZ', given_name: 'MARIA', middle_name: 'ELENA', sequence: 1 },
      { person_id: petitioner.id, family_name: 'TORRES', given_name: 'ANA', date_marriage_ended: new Date('2020-02-02'), sequence: 2 },
      { person_id: beneficiary.id, family_name: 'GARCIA', given_name: 'JUAN', middle_name: 'CARLOS', sequence: 1 },
    ],
  });

  // Padres del PETICIONARIO (I-130 Part 2) y del BENEFICIARIO (I-130A Part 1)
  await prisma.parents.createMany({
    data: [
      {
        person_id: petitioner.id, parent_number: 1, family_name: 'GARCIA', given_name: 'PEDRO',
        date_of_birth: new Date('1955-01-20'), sex: 'M', country_of_birth: 'MEXICO',
        city_of_residence: 'GUADALAJARA', country_of_residence: 'MEXICO',
      },
      {
        person_id: petitioner.id, parent_number: 2, family_name: 'MORALES', given_name: 'LUCIA',
        date_of_birth: new Date('1958-09-14'), sex: 'F', country_of_birth: 'MEXICO',
        city_of_residence: 'GUADALAJARA', country_of_residence: 'MEXICO',
      },
      {
        person_id: beneficiary.id, parent_number: 1, family_name: 'LOPEZ', given_name: 'ROBERTO',
        date_of_birth: new Date('1960-02-01'), sex: 'M', country_of_birth: 'MEXICO',
        city_of_residence: 'CDMX', country_of_residence: 'MEXICO',
      },
      {
        person_id: beneficiary.id, parent_number: 2, family_name: 'RAMIREZ', given_name: 'CARMEN',
        date_of_birth: new Date('1962-05-10'), sex: 'F', country_of_birth: 'MEXICO',
        city_of_residence: 'CDMX', country_of_residence: 'MEXICO',
      },
    ],
  });

  await prisma.biographic_info.create({
    data: {
      person_id: petitioner.id, ethnicity: 'hispanic_latino', race: ['white'],
      height_feet: 5, height_inches: 9, weight_pounds: 170, eye_color: 'brown', hair_color: 'black',
    },
  });

  await prisma.petitioner_immigration_status.create({
    data: {
      person_id: petitioner.id, status_type: 'us_citizen',
      citizenship_acquired_through: 'naturalization', has_naturalization_certificate: true,
      certificate_number: 'NAT0012345', certificate_place_of_issuance: 'HOUSTON, TX',
      certificate_date_of_issuance: new Date('2010-11-05'),
    },
  });

  await prisma.beneficiary_entry_info.create({
    data: {
      person_id: beneficiary.id, ever_in_us: true, current_class_of_admission: 'B2',
      i94_number: '12345678901', date_of_arrival: new Date('2024-01-15'),
      authorized_stay_expires: new Date('2024-07-15'),
      passport_number: 'G12345678', travel_document_number: 'TD445566',
      passport_country_of_issuance: 'MEXICO', passport_expiration_date: new Date('2030-01-01'),
      ever_in_immigration_proceedings: true, proceedings_type: 'removal',
      proceedings_city: 'SAN ANTONIO', proceedings_state: 'TX', proceedings_date: new Date('2015-03-01'),
      adjustment_location_type: 'adjustment_of_status', adjustment_uscis_office: 'HOUSTON',
      consular_city: 'CIUDAD JUAREZ', consular_country: 'MEXICO',
    },
  });

  await prisma.beneficiary_native_language_info.create({
    data: {
      person_id: beneficiary.id, native_family_name: 'LÓPEZ', native_given_name: 'MARÍA',
      native_middle_name: 'ELENA', native_address: 'AV. REFORMA 45, CDMX, MÉXICO 01000',
    },
  });

  await prisma.beneficiary_family_members.createMany({
    data: [
      { beneficiary_id: beneficiary.id, family_name: 'GARCIA', given_name: 'JUAN', middle_name: 'CARLOS', relationship: 'spouse', date_of_birth: new Date('1985-03-15'), country_of_birth: 'MEXICO', sequence: 1 },
      { beneficiary_id: beneficiary.id, family_name: 'GARCIA', given_name: 'SOFIA', relationship: 'daughter', date_of_birth: new Date('2015-01-01'), country_of_birth: 'MEXICO', sequence: 2 },
      { beneficiary_id: beneficiary.id, family_name: 'GARCIA', given_name: 'DIEGO', relationship: 'son', date_of_birth: new Date('2017-08-20'), country_of_birth: 'MEXICO', sequence: 3 },
      { beneficiary_id: beneficiary.id, family_name: 'GARCIA', given_name: 'VALERIA', relationship: 'daughter', date_of_birth: new Date('2019-04-11'), country_of_birth: 'MEXICO', sequence: 4 },
      { beneficiary_id: beneficiary.id, family_name: 'GARCIA', given_name: 'MATEO', relationship: 'son', date_of_birth: new Date('2021-12-05'), country_of_birth: 'MEXICO', sequence: 5 },
    ],
  });

  await prisma.prior_petitions_filed.create({
    data: {
      case_id: cse.id, filed_for_family_name: 'LOPEZ', filed_for_given_name: 'ANA',
      filed_city: 'HOUSTON', filed_state: 'TX', date_filed: new Date('2019-03-01'), result: 'approved',
    },
  });

  await prisma.related_petitions.createMany({
    data: [
      { case_id: cse.id, relative_family_name: 'LOPEZ', relative_given_name: 'PEDRO', relationship: 'brother', sequence: 1 },
      { case_id: cse.id, relative_family_name: 'LOPEZ', relative_given_name: 'JULIA', relationship: 'sister', sequence: 2 },
    ],
  });

  // Intérprete y preparador con persona + dirección
  const interpreterPerson = await prisma.persons.create({
    data: { family_name: 'MENDOZA', given_name: 'RAUL' },
  });
  const interpreterAddress = await prisma.addresses.create({
    data: {
      person_id: interpreterPerson.id, address_kind: 'mailing',
      street_number_name: '9 LANGUAGE LN', city_or_town: 'HOUSTON', state: 'TX', zip_code: '77005',
      country: 'UNITED STATES', sequence: 1,
    },
  });
  await prisma.case_interpreters.create({
    data: {
      case_id: cse.id, person_id: interpreterPerson.id, business_name: 'MENDOZA TRANSLATIONS',
      language: 'SPANISH', mailing_address_id: interpreterAddress.id,
      daytime_phone: '7135550000', email: 'interp@example.com',
    },
  });

  const preparerPerson = await prisma.persons.create({
    data: { family_name: 'SANTOS', given_name: 'LAURA' },
  });
  const preparerAddress = await prisma.addresses.create({
    data: {
      person_id: preparerPerson.id, address_kind: 'mailing',
      street_number_name: '100 PREP PLAZA', city_or_town: 'HOUSTON', state: 'TX', zip_code: '77010',
      country: 'UNITED STATES', sequence: 1,
    },
  });
  await prisma.case_preparers.create({
    data: {
      case_id: cse.id, person_id: preparerPerson.id, business_name: 'IMMIGRA AI PREP SERVICES',
      is_attorney_or_accredited_rep: false, representation_extends_beyond_form: false,
      mailing_address_id: preparerAddress.id,
      daytime_phone: '7135551234', email: 'preparer@example.com',
      volag_number: 'V12345', attorney_state_bar_number: 'TX998877',
      attorney_uscis_online_account: 'ATT1122334', g28_attached: true,
    },
  });

  console.log(`Caso de prueba completo: ${cse.id}`);

  const i130 = await fillI130(prisma, cse.id);
  console.log(`I-130 generado: ${i130.filePath}`);
  const i130a = await fillI130A(prisma, cse.id);
  console.log(`I-130A generado: ${i130a.filePath}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
