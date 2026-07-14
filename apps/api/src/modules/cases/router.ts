import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { fillI130 } from '../pdf-fill/fillI130';
import { fillI130A } from '../pdf-fill/fillI130A';
import { validateCase } from '../ai-validation/validateCase';

const prisma = new PrismaClient();
export const casesRouter = Router();

type PersonInput = {
  family_name: string;
  given_name: string;
  middle_name?: string;
  date_of_birth?: string;
  country_of_birth?: string;
  sex?: 'M' | 'F';
  address?: {
    street_number_name: string;
    city_or_town: string;
    state?: string;
    zip_code?: string;
    country: string;
  };
};

type EmploymentInput = { employer_name: string; occupation?: string };
type FamilyMemberInput = {
  family_name: string;
  given_name: string;
  middle_name?: string;
  relationship: string;
  date_of_birth?: string;
  country_of_birth?: string;
};

type CreateCaseBody = {
  relationship_type: 'spouse' | 'parent' | 'child' | 'sibling';
  child_relationship_detail?: string;
  petitioner: PersonInput;
  beneficiary: PersonInput;
  petitioner_employment?: EmploymentInput;
  beneficiary_employment?: EmploymentInput;
  petitioner_marital_status?: string;
  beneficiary_family_members?: FamilyMemberInput[];
};

function validateCreateCaseBody(body: unknown): string | null {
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

async function createPersonWithAddress(person: PersonInput) {
  return prisma.persons.create({
    data: {
      family_name: person.family_name,
      given_name: person.given_name,
      middle_name: person.middle_name,
      date_of_birth: person.date_of_birth ? new Date(person.date_of_birth) : undefined,
      country_of_birth: person.country_of_birth,
      sex: person.sex,
      addresses: person.address
        ? {
            create: {
              address_kind: 'mailing',
              street_number_name: person.address.street_number_name,
              city_or_town: person.address.city_or_town,
              state: person.address.state,
              zip_code: person.address.zip_code,
              country: person.address.country,
              is_current: true,
              sequence: 1,
            },
          }
        : undefined,
    },
  });
}

casesRouter.post('/', async (req, res) => {
  const validationError = validateCreateCaseBody(req.body);
  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }
  const body = req.body as CreateCaseBody;

  const cse = await prisma.cases.create({
    data: {
      case_type: 'I-130',
      relationship_type: body.relationship_type,
      child_relationship_detail: body.child_relationship_detail,
      status: 'draft',
    },
  });

  const petitioner = await createPersonWithAddress(body.petitioner);
  const beneficiary = await createPersonWithAddress(body.beneficiary);

  await prisma.case_participants.createMany({
    data: [
      { case_id: cse.id, person_id: petitioner.id, role: 'petitioner' },
      { case_id: cse.id, person_id: beneficiary.id, role: 'beneficiary' },
    ],
  });

  if (body.petitioner_employment) {
    await prisma.employment_history.create({
      data: {
        person_id: petitioner.id,
        employer_name: body.petitioner_employment.employer_name,
        occupation: body.petitioner_employment.occupation,
        is_outside_us: false,
        sequence: 1,
      },
    });
  }
  if (body.beneficiary_employment) {
    await prisma.employment_history.create({
      data: {
        person_id: beneficiary.id,
        employer_name: body.beneficiary_employment.employer_name,
        occupation: body.beneficiary_employment.occupation,
        is_outside_us: false,
        sequence: 1,
      },
    });
  }
  if (body.petitioner_marital_status) {
    await prisma.marital_status.create({
      data: { person_id: petitioner.id, current_status: body.petitioner_marital_status },
    });
  }
  if (body.beneficiary_family_members?.length) {
    await prisma.beneficiary_family_members.createMany({
      data: body.beneficiary_family_members.map((m, i) => ({
        beneficiary_id: beneficiary.id,
        family_name: m.family_name,
        given_name: m.given_name,
        middle_name: m.middle_name,
        relationship: m.relationship,
        date_of_birth: m.date_of_birth ? new Date(m.date_of_birth) : undefined,
        country_of_birth: m.country_of_birth,
        sequence: i + 1,
      })),
    });
  }

  res.status(201).json({ caseId: cse.id });
});

casesRouter.get('/:id', async (req, res) => {
  const caseId = Number(req.params.id);
  const cse = await prisma.cases.findUnique({
    where: { id: caseId },
    include: {
      case_participants: { include: { persons: { include: { addresses: true, employment_history: true, marital_status: true } } } },
    },
  });
  if (!cse) {
    res.status(404).json({ error: 'Caso no encontrado' });
    return;
  }
  res.json(cse);
});

casesRouter.post('/:id/generate-i130', async (req, res) => {
  const caseId = Number(req.params.id);
  try {
    const { bytes } = await fillI130(prisma, caseId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="i-130_case-${caseId}.pdf"`);
    res.send(Buffer.from(bytes));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'No se pudo generar el PDF' });
  }
});

casesRouter.post('/:id/generate-i130a', async (req, res) => {
  const caseId = Number(req.params.id);
  try {
    const { bytes } = await fillI130A(prisma, caseId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="i-130a_case-${caseId}.pdf"`);
    res.send(Buffer.from(bytes));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'No se pudo generar el I-130A' });
  }
});

casesRouter.post('/:id/validate', async (req, res) => {
  const caseId = Number(req.params.id);
  try {
    const findings = await validateCase(prisma, caseId);
    res.json({ findings });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'No se pudo validar el caso' });
  }
});
