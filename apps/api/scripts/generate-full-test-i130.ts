// Diagnóstico: inserta un caso de prueba con datos genéricos en TODAS las
// tablas canónicas (no solo las que ya mapea fillI130), genera el I-130
// con el mapeo actual, y reporta qué tablas no tienen ningún campo
// reflejado en el PDF todavía. No es parte de la app — es una prueba
// puntual para medir cobertura real del mapeo contra el esquema completo.
import { PrismaClient } from '@prisma/client';
import { fillI130 } from '../src/modules/pdf-fill/fillI130';

const prisma = new PrismaClient();

async function main() {
  const cse = await prisma.cases.create({
    data: {
      case_type: 'I-130',
      relationship_type: 'spouse',
      status: 'draft',
    },
  });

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
    },
  });

  await prisma.case_participants.createMany({
    data: [
      { case_id: cse.id, person_id: petitioner.id, role: 'petitioner' },
      { case_id: cse.id, person_id: beneficiary.id, role: 'beneficiary' },
    ],
  });

  await prisma.person_other_names.create({
    data: { person_id: petitioner.id, family_name: 'PEREZ', given_name: 'JUAN', sequence: 1 },
  });

  await prisma.addresses.createMany({
    data: [
      {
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
      {
        person_id: petitioner.id,
        address_kind: 'physical_history',
        street_number_name: '45 OAK AVE',
        city_or_town: 'DALLAS',
        state: 'TX',
        zip_code: '75201',
        country: 'UNITED STATES',
        date_from: new Date('2018-01-01'),
        date_to: new Date('2022-01-01'),
        is_current: false,
        sequence: 2,
      },
      {
        person_id: beneficiary.id,
        address_kind: 'mailing',
        street_number_name: '45 REFORMA AVE',
        city_or_town: 'CDMX',
        zip_code: '01000',
        country: 'MEXICO',
        is_current: true,
        sequence: 1,
      },
    ],
  });

  await prisma.employment_history.createMany({
    data: [
      {
        person_id: petitioner.id,
        employer_name: 'ACME CORP',
        occupation: 'ENGINEER',
        city_or_town: 'HOUSTON',
        state: 'TX',
        country: 'UNITED STATES',
        date_from: new Date('2022-01-01'),
        is_outside_us: false,
        sequence: 1,
      },
      {
        person_id: beneficiary.id,
        employer_name: 'GLOBAL TRADE SA',
        occupation: 'ACCOUNTANT',
        city_or_town: 'CDMX',
        country: 'MEXICO',
        date_from: new Date('2019-05-01'),
        is_outside_us: true,
        sequence: 1,
      },
    ],
  });

  await prisma.marital_status.create({
    data: {
      person_id: petitioner.id,
      times_married: 1,
      current_status: 'married',
      date_of_current_marriage: new Date('2023-06-10'),
      marriage_place_city: 'HOUSTON',
      marriage_place_state: 'TX',
      marriage_place_country: 'UNITED STATES',
    },
  });

  await prisma.spouses.create({
    data: {
      person_id: petitioner.id,
      family_name: 'LOPEZ',
      given_name: 'MARIA',
      middle_name: 'ELENA',
      sequence: 1,
    },
  });

  await prisma.biographic_info.create({
    data: {
      person_id: petitioner.id,
      ethnicity: 'hispanic_latino',
      race: ['white'],
      height_feet: 5,
      height_inches: 9,
      weight_pounds: 170,
      eye_color: 'brown',
      hair_color: 'black',
    },
  });

  await prisma.petitioner_immigration_status.create({
    data: {
      person_id: petitioner.id,
      status_type: 'us_citizen',
      citizenship_acquired_through: 'birth',
    },
  });

  await prisma.beneficiary_entry_info.create({
    data: {
      person_id: beneficiary.id,
      ever_in_us: true,
      current_class_of_admission: 'B2',
      i94_number: '12345678901',
      date_of_arrival: new Date('2024-01-15'),
      passport_number: 'G12345678',
      passport_country_of_issuance: 'MEXICO',
      passport_expiration_date: new Date('2030-01-01'),
    },
  });

  await prisma.beneficiary_native_language_info.create({
    data: {
      person_id: beneficiary.id,
      native_family_name: 'LÓPEZ',
      native_given_name: 'MARÍA',
      native_address: 'AV. REFORMA 45, CDMX',
    },
  });

  await prisma.beneficiary_family_members.createMany({
    data: [
      {
        beneficiary_id: beneficiary.id,
        family_name: 'GARCIA',
        given_name: 'SOFIA',
        relationship: 'daughter',
        date_of_birth: new Date('2015-01-01'),
        country_of_birth: 'MEXICO',
        sequence: 1,
      },
    ],
  });

  await prisma.parents.createMany({
    data: [
      {
        person_id: beneficiary.id,
        parent_number: 1,
        family_name: 'LOPEZ',
        given_name: 'ROBERTO',
        date_of_birth: new Date('1960-02-01'),
        sex: 'M',
        country_of_birth: 'MEXICO',
        country_of_residence: 'MEXICO',
      },
      {
        person_id: beneficiary.id,
        parent_number: 2,
        family_name: 'RAMIREZ',
        given_name: 'CARMEN',
        date_of_birth: new Date('1962-05-10'),
        sex: 'F',
        country_of_birth: 'MEXICO',
        country_of_residence: 'MEXICO',
      },
    ],
  });

  await prisma.prior_petitions_filed.create({
    data: {
      case_id: cse.id,
      filed_for_family_name: 'LOPEZ',
      filed_for_given_name: 'ANA',
      filed_city: 'HOUSTON',
      filed_state: 'TX',
      date_filed: new Date('2019-03-01'),
      result: 'approved',
    },
  });

  await prisma.related_petitions.create({
    data: {
      case_id: cse.id,
      relative_family_name: 'LOPEZ',
      relative_given_name: 'PEDRO',
      relationship: 'brother',
      sequence: 1,
    },
  });

  await prisma.case_preparers.create({
    data: {
      case_id: cse.id,
      business_name: 'IMMIGRA AI PREP SERVICES',
      is_attorney_or_accredited_rep: false,
      daytime_phone: '7135551234',
      email: 'preparer@example.com',
    },
  });

  console.log(`Caso de prueba completo: ${cse.id}`);

  const { filePath } = await fillI130(prisma, cse.id);
  console.log(`PDF generado: ${filePath}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
