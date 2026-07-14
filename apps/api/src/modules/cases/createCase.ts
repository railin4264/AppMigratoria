// Crea un caso completo con todas las tablas canónicas que fillI130.ts /
// fillI130A.ts ya saben mapear al PDF. Cada sección es opcional: el
// preparador captura lo que tenga: el motor de llenado usa lo que exista.
import { Prisma, PrismaClient } from '@prisma/client';

export type AddressInput = {
  address_kind: 'mailing' | 'physical_history' | 'us_intended' | 'foreign_current' | 'last_cohabitation';
  in_care_of_name?: string;
  street_number_name: string;
  unit_type?: 'APT' | 'STE' | 'FLR';
  unit_number?: string;
  city_or_town: string;
  state?: string;
  zip_code?: string;
  province?: string;
  postal_code?: string;
  country: string;
  date_from?: string;
  date_to?: string;
  is_current?: boolean;
  sequence?: number;
};

export type EmploymentInput = {
  employer_name: string;
  occupation?: string;
  street_number_name?: string;
  unit_type?: 'APT' | 'STE' | 'FLR';
  unit_number?: string;
  city_or_town?: string;
  state?: string;
  zip_code?: string;
  province?: string;
  postal_code?: string;
  country?: string;
  date_from?: string;
  date_to?: string;
  is_outside_us?: boolean;
};

export type MaritalStatusInput = {
  times_married?: number;
  current_status: 'single' | 'married' | 'divorced' | 'widowed' | 'separated' | 'annulled';
  date_of_current_marriage?: string;
  marriage_place_city?: string;
  marriage_place_state?: string;
  marriage_place_province?: string;
  marriage_place_country?: string;
};

export type SpouseInput = {
  family_name: string;
  given_name: string;
  middle_name?: string;
  date_marriage_ended?: string;
};

export type ParentInput = {
  parent_number: 1 | 2;
  family_name?: string;
  given_name?: string;
  middle_name?: string;
  date_of_birth?: string;
  sex?: 'M' | 'F';
  country_of_birth?: string;
  city_of_residence?: string;
  country_of_residence?: string;
};

export type OtherNameInput = { family_name?: string; given_name?: string; middle_name?: string };

export type BiographicInfoInput = {
  ethnicity?: 'hispanic_latino' | 'not_hispanic_latino';
  race?: string[];
  height_feet?: number;
  height_inches?: number;
  weight_pounds?: number;
  eye_color?: string;
  hair_color?: string;
};

export type PetitionerImmigrationStatusInput = {
  status_type: 'us_citizen' | 'lpr';
  citizenship_acquired_through?: 'birth' | 'naturalization' | 'parents';
  has_naturalization_certificate?: boolean;
  certificate_number?: string;
  certificate_place_of_issuance?: string;
  certificate_date_of_issuance?: string;
  lpr_class_of_admission?: string;
  lpr_date_of_admission?: string;
  lpr_place_of_admission_city?: string;
  lpr_place_of_admission_state?: string;
  lpr_gained_through_marriage?: boolean;
};

export type BeneficiaryEntryInfoInput = {
  ever_in_us: boolean;
  current_class_of_admission?: string;
  i94_number?: string;
  date_of_arrival?: string;
  authorized_stay_expires?: string;
  authorized_stay_is_ds?: boolean;
  passport_number?: string;
  travel_document_number?: string;
  passport_country_of_issuance?: string;
  passport_expiration_date?: string;
  ever_in_immigration_proceedings?: boolean;
  proceedings_type?: 'removal' | 'exclusion_deportation' | 'rescission' | 'other';
  proceedings_city?: string;
  proceedings_state?: string;
  proceedings_date?: string;
  adjustment_location_type?: 'adjustment_of_status' | 'consular_processing';
  adjustment_uscis_office?: string;
  consular_city?: string;
  consular_state?: string;
  consular_country?: string;
};

export type NativeLanguageInfoInput = {
  native_family_name?: string;
  native_given_name?: string;
  native_middle_name?: string;
  native_address?: string;
};

export type PersonInput = {
  family_name: string;
  given_name: string;
  middle_name?: string;
  date_of_birth?: string;
  country_of_birth?: string;
  city_of_birth?: string;
  sex?: 'M' | 'F';
  a_number?: string;
  uscis_online_account?: string;
  ssn?: string;
  other_name?: OtherNameInput;
  addresses?: AddressInput[];
  employment?: EmploymentInput[];
  marital_status?: MaritalStatusInput;
  spouses?: SpouseInput[];
  parents?: ParentInput[];
  biographic_info?: BiographicInfoInput;
  immigration_status?: PetitionerImmigrationStatusInput;
  entry_info?: BeneficiaryEntryInfoInput;
  native_language_info?: NativeLanguageInfoInput;
};

export type FamilyMemberInput = {
  family_name: string;
  given_name: string;
  middle_name?: string;
  relationship: string;
  date_of_birth?: string;
  country_of_birth?: string;
};

export type PriorPetitionInput = {
  filed_for_family_name?: string;
  filed_for_given_name?: string;
  filed_for_middle_name?: string;
  filed_city?: string;
  filed_state?: string;
  date_filed?: string;
  result?: 'approved' | 'denied' | 'withdrawn';
};

export type RelatedPetitionInput = {
  relative_family_name: string;
  relative_given_name: string;
  relative_middle_name?: string;
  relationship: string;
};

export type ContactPersonInput = { family_name: string; given_name: string };

export type InterpreterInput = {
  person?: ContactPersonInput;
  business_name?: string;
  language: string;
  address?: AddressInput;
  daytime_phone?: string;
  mobile_phone?: string;
  email?: string;
};

export type PreparerInput = {
  person?: ContactPersonInput;
  business_name?: string;
  is_attorney_or_accredited_rep?: boolean;
  representation_extends_beyond_form?: boolean;
  address?: AddressInput;
  daytime_phone?: string;
  mobile_phone?: string;
  email?: string;
  volag_number?: string;
  attorney_state_bar_number?: string;
  attorney_uscis_online_account?: string;
  g28_attached?: boolean;
};

export type CreateCaseBody = {
  relationship_type: 'spouse' | 'parent' | 'child' | 'sibling';
  child_relationship_detail?: string;
  siblings_related_by_adoption?: boolean;
  petitioner: PersonInput;
  beneficiary: PersonInput;
  beneficiary_family_members?: FamilyMemberInput[];
  prior_petitions_filed?: PriorPetitionInput[];
  related_petitions?: RelatedPetitionInput[];
  interpreter?: InterpreterInput;
  preparer?: PreparerInput;
};

export function validateCreateCaseBody(body: unknown): string | null {
  const b = body as Partial<CreateCaseBody> | null;
  if (!b || typeof b !== 'object') return 'Cuerpo de la petición inválido';
  if (!['spouse', 'parent', 'child', 'sibling'].includes(b.relationship_type ?? '')) {
    return 'relationship_type debe ser spouse, parent, child o sibling';
  }
  for (const role of ['petitioner', 'beneficiary'] as const) {
    const p = b[role];
    if (!p || !p.family_name || !p.given_name) {
      return `${role}.family_name y ${role}.given_name son obligatorios`;
    }
  }
  return null;
}

const toDate = (s?: string) => (s ? new Date(s) : undefined);

function buildSingleAddress(a: AddressInput, personId: number): Prisma.addressesUncheckedCreateInput {
  return {
    person_id: personId,
    address_kind: a.address_kind,
    in_care_of_name: a.in_care_of_name,
    street_number_name: a.street_number_name,
    unit_type: a.unit_type,
    unit_number: a.unit_number,
    city_or_town: a.city_or_town,
    state: a.state,
    zip_code: a.zip_code,
    province: a.province,
    postal_code: a.postal_code,
    country: a.country,
    date_from: toDate(a.date_from),
    date_to: toDate(a.date_to),
    is_current: a.is_current ?? false,
    sequence: a.sequence ?? 1,
  };
}

function addressesCreateInput(addresses?: AddressInput[]): Prisma.addressesCreateWithoutPersonsInput[] {
  if (!addresses?.length) return [];
  const seqByKind = new Map<string, number>();
  return addresses.map((a) => {
    const nextSeq = (seqByKind.get(a.address_kind) ?? 0) + 1;
    seqByKind.set(a.address_kind, nextSeq);
    return {
      address_kind: a.address_kind,
      in_care_of_name: a.in_care_of_name,
      street_number_name: a.street_number_name,
      unit_type: a.unit_type,
      unit_number: a.unit_number,
      city_or_town: a.city_or_town,
      state: a.state,
      zip_code: a.zip_code,
      province: a.province,
      postal_code: a.postal_code,
      country: a.country,
      date_from: toDate(a.date_from),
      date_to: toDate(a.date_to),
      is_current: a.is_current ?? false,
      sequence: a.sequence ?? nextSeq,
    };
  });
}

function employmentCreateInput(employment?: EmploymentInput[]): Prisma.employment_historyCreateWithoutPersonsInput[] {
  if (!employment?.length) return [];
  return employment.map((e, i) => ({
    employer_name: e.employer_name,
    occupation: e.occupation,
    street_number_name: e.street_number_name,
    unit_type: e.unit_type,
    unit_number: e.unit_number,
    city_or_town: e.city_or_town,
    state: e.state,
    zip_code: e.zip_code,
    province: e.province,
    postal_code: e.postal_code,
    country: e.country,
    date_from: toDate(e.date_from),
    date_to: toDate(e.date_to),
    is_outside_us: e.is_outside_us ?? false,
    sequence: i + 1,
  }));
}

function personCreateInput(person: PersonInput): Prisma.personsCreateInput {
  return {
    family_name: person.family_name,
    given_name: person.given_name,
    middle_name: person.middle_name,
    date_of_birth: toDate(person.date_of_birth),
    country_of_birth: person.country_of_birth,
    city_of_birth: person.city_of_birth,
    sex: person.sex,
    a_number: person.a_number,
    uscis_online_account: person.uscis_online_account,
    ssn: person.ssn,
    person_other_names: person.other_name
      ? { create: [{ family_name: person.other_name.family_name, given_name: person.other_name.given_name, middle_name: person.other_name.middle_name, sequence: 1 }] }
      : undefined,
    addresses: person.addresses?.length ? { create: addressesCreateInput(person.addresses) } : undefined,
    employment_history: person.employment?.length ? { create: employmentCreateInput(person.employment) } : undefined,
    marital_status: person.marital_status
      ? {
          create: [{
            times_married: person.marital_status.times_married,
            current_status: person.marital_status.current_status,
            date_of_current_marriage: toDate(person.marital_status.date_of_current_marriage),
            marriage_place_city: person.marital_status.marriage_place_city,
            marriage_place_state: person.marital_status.marriage_place_state,
            marriage_place_province: person.marital_status.marriage_place_province,
            marriage_place_country: person.marital_status.marriage_place_country,
          }],
        }
      : undefined,
    spouses: person.spouses?.length
      ? { create: person.spouses.map((s, i) => ({ family_name: s.family_name, given_name: s.given_name, middle_name: s.middle_name, date_marriage_ended: toDate(s.date_marriage_ended), sequence: i + 1 })) }
      : undefined,
    parents: person.parents?.length
      ? {
          create: person.parents.map((p) => ({
            parent_number: p.parent_number,
            family_name: p.family_name,
            given_name: p.given_name,
            middle_name: p.middle_name,
            date_of_birth: toDate(p.date_of_birth),
            sex: p.sex,
            country_of_birth: p.country_of_birth,
            city_of_residence: p.city_of_residence,
            country_of_residence: p.country_of_residence,
          })),
        }
      : undefined,
    biographic_info: person.biographic_info
      ? {
          create: {
            ethnicity: person.biographic_info.ethnicity,
            race: person.biographic_info.race,
            height_feet: person.biographic_info.height_feet,
            height_inches: person.biographic_info.height_inches,
            weight_pounds: person.biographic_info.weight_pounds,
            eye_color: person.biographic_info.eye_color,
            hair_color: person.biographic_info.hair_color,
          },
        }
      : undefined,
    petitioner_immigration_status: person.immigration_status
      ? {
          create: {
            status_type: person.immigration_status.status_type,
            citizenship_acquired_through: person.immigration_status.citizenship_acquired_through,
            has_naturalization_certificate: person.immigration_status.has_naturalization_certificate,
            certificate_number: person.immigration_status.certificate_number,
            certificate_place_of_issuance: person.immigration_status.certificate_place_of_issuance,
            certificate_date_of_issuance: toDate(person.immigration_status.certificate_date_of_issuance),
            lpr_class_of_admission: person.immigration_status.lpr_class_of_admission,
            lpr_date_of_admission: toDate(person.immigration_status.lpr_date_of_admission),
            lpr_place_of_admission_city: person.immigration_status.lpr_place_of_admission_city,
            lpr_place_of_admission_state: person.immigration_status.lpr_place_of_admission_state,
            lpr_gained_through_marriage: person.immigration_status.lpr_gained_through_marriage,
          },
        }
      : undefined,
    beneficiary_entry_info: person.entry_info
      ? {
          create: {
            ever_in_us: person.entry_info.ever_in_us,
            current_class_of_admission: person.entry_info.current_class_of_admission,
            i94_number: person.entry_info.i94_number,
            date_of_arrival: toDate(person.entry_info.date_of_arrival),
            authorized_stay_expires: toDate(person.entry_info.authorized_stay_expires),
            authorized_stay_is_ds: person.entry_info.authorized_stay_is_ds ?? false,
            passport_number: person.entry_info.passport_number,
            travel_document_number: person.entry_info.travel_document_number,
            passport_country_of_issuance: person.entry_info.passport_country_of_issuance,
            passport_expiration_date: toDate(person.entry_info.passport_expiration_date),
            ever_in_immigration_proceedings: person.entry_info.ever_in_immigration_proceedings ?? false,
            proceedings_type: person.entry_info.proceedings_type,
            proceedings_city: person.entry_info.proceedings_city,
            proceedings_state: person.entry_info.proceedings_state,
            proceedings_date: toDate(person.entry_info.proceedings_date),
            adjustment_location_type: person.entry_info.adjustment_location_type,
            adjustment_uscis_office: person.entry_info.adjustment_uscis_office,
            consular_city: person.entry_info.consular_city,
            consular_state: person.entry_info.consular_state,
            consular_country: person.entry_info.consular_country,
          },
        }
      : undefined,
    beneficiary_native_language_info: person.native_language_info
      ? {
          create: {
            native_family_name: person.native_language_info.native_family_name,
            native_given_name: person.native_language_info.native_given_name,
            native_middle_name: person.native_language_info.native_middle_name,
            native_address: person.native_language_info.native_address,
          },
        }
      : undefined,
  };
}

export async function createCase(prisma: PrismaClient, body: CreateCaseBody) {
  return prisma.$transaction(async (tx) => {
    const cse = await tx.cases.create({
      data: {
        case_type: 'I-130',
        relationship_type: body.relationship_type,
        child_relationship_detail: body.child_relationship_detail,
        siblings_related_by_adoption: body.siblings_related_by_adoption,
        status: 'draft',
      },
    });

    const petitioner = await tx.persons.create({ data: personCreateInput(body.petitioner) });
    const beneficiary = await tx.persons.create({ data: personCreateInput(body.beneficiary) });

    await tx.case_participants.createMany({
      data: [
        { case_id: cse.id, person_id: petitioner.id, role: 'petitioner' },
        { case_id: cse.id, person_id: beneficiary.id, role: 'beneficiary' },
      ],
    });

    if (body.beneficiary_family_members?.length) {
      await tx.beneficiary_family_members.createMany({
        data: body.beneficiary_family_members.map((m, i) => ({
          beneficiary_id: beneficiary.id,
          family_name: m.family_name,
          given_name: m.given_name,
          middle_name: m.middle_name,
          relationship: m.relationship,
          date_of_birth: toDate(m.date_of_birth),
          country_of_birth: m.country_of_birth,
          sequence: i + 1,
        })),
      });
    }

    if (body.prior_petitions_filed?.length) {
      await tx.prior_petitions_filed.createMany({
        data: body.prior_petitions_filed.map((p) => ({
          case_id: cse.id,
          filed_for_family_name: p.filed_for_family_name,
          filed_for_given_name: p.filed_for_given_name,
          filed_for_middle_name: p.filed_for_middle_name,
          filed_city: p.filed_city,
          filed_state: p.filed_state,
          date_filed: toDate(p.date_filed),
          result: p.result,
        })),
      });
    }

    if (body.related_petitions?.length) {
      await tx.related_petitions.createMany({
        data: body.related_petitions.map((r, i) => ({
          case_id: cse.id,
          relative_family_name: r.relative_family_name,
          relative_given_name: r.relative_given_name,
          relative_middle_name: r.relative_middle_name,
          relationship: r.relationship,
          sequence: i + 1,
        })),
      });
    }

    if (body.interpreter) {
      const interp = body.interpreter;
      const interpPerson = interp.person
        ? await tx.persons.create({ data: { family_name: interp.person.family_name, given_name: interp.person.given_name } })
        : null;
      const interpAddress = interp.address
        ? await tx.addresses.create({ data: buildSingleAddress(interp.address, interpPerson?.id ?? petitioner.id) })
        : null;
      await tx.case_interpreters.create({
        data: {
          case_id: cse.id,
          person_id: interpPerson?.id,
          business_name: interp.business_name,
          language: interp.language,
          mailing_address_id: interpAddress?.id,
          daytime_phone: interp.daytime_phone,
          mobile_phone: interp.mobile_phone,
          email: interp.email,
        },
      });
    }

    if (body.preparer) {
      const prep = body.preparer;
      const prepPerson = prep.person
        ? await tx.persons.create({ data: { family_name: prep.person.family_name, given_name: prep.person.given_name } })
        : null;
      const prepAddress = prep.address
        ? await tx.addresses.create({ data: buildSingleAddress(prep.address, prepPerson?.id ?? petitioner.id) })
        : null;
      await tx.case_preparers.create({
        data: {
          case_id: cse.id,
          person_id: prepPerson?.id,
          business_name: prep.business_name,
          is_attorney_or_accredited_rep: prep.is_attorney_or_accredited_rep ?? false,
          representation_extends_beyond_form: prep.representation_extends_beyond_form,
          mailing_address_id: prepAddress?.id,
          daytime_phone: prep.daytime_phone,
          mobile_phone: prep.mobile_phone,
          email: prep.email,
          volag_number: prep.volag_number,
          attorney_state_bar_number: prep.attorney_state_bar_number,
          attorney_uscis_online_account: prep.attorney_uscis_online_account,
          g28_attached: prep.g28_attached ?? false,
        },
      });
    }

    return cse;
  });
}
