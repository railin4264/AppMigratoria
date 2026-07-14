// Fase 3, paso 9: audita el caso completo en busca de inconsistencias
// OBJETIVAS en los datos ya capturados (fechas que no cuadran, huecos
// en el historial de direcciones, nombres distintos entre registros).
// La IA nunca decide qué formulario aplica ni redacta asesoría legal —
// solo señala discrepancias de datos para que un humano las revise.
import Anthropic from '@anthropic-ai/sdk';
import { PrismaClient } from '@prisma/client';

const client = new Anthropic();

const SYSTEM_PROMPT = `Eres un auditor de consistencia de datos para un preparador de documentos migratorios.
Tu única tarea es comparar los datos ya capturados de un caso y señalar inconsistencias OBJETIVAS y verificables:
- Fechas que no son cronológicamente posibles o que se contradicen entre sí.
- Huecos sin explicar en el historial de direcciones o empleo (más de 60 días sin cubrir).
- Nombres, fechas de nacimiento o países de nacimiento que difieren entre registros de la misma persona.

Reglas estrictas:
- NUNCA sugieras qué formulario migratorio aplica.
- NUNCA des asesoría legal, no interpretes ley migratoria, no sugieras estrategias de caso.
- NUNCA uses frases como "deberías presentar", "te recomendamos", "esto califica para".
- Si no encuentras inconsistencias objetivas, devuelve una lista vacía. No inventes hallazgos.`;

const FINDINGS_SCHEMA = {
  type: 'object' as const,
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['error', 'warning', 'info'] },
          category: {
            type: 'string',
            enum: ['date_inconsistency', 'address_gap', 'name_mismatch', 'other'],
          },
          description: { type: 'string' },
          related_table: { type: 'string' },
        },
        required: ['severity', 'category', 'description'],
        additionalProperties: false,
      },
    },
  },
  required: ['findings'],
  additionalProperties: false,
};

type FindingsResponse = {
  findings: Array<{
    severity: 'error' | 'warning' | 'info';
    category: 'date_inconsistency' | 'address_gap' | 'name_mismatch' | 'other';
    description: string;
    related_table?: string;
  }>;
};

// Campos deliberadamente excluidos del payload enviado a la IA: no se
// necesitan para chequear consistencia y son datos sensibles (a_number,
// ssn, passport_number, uscis_online_account).
function sanitizePerson(p: {
  id: number;
  family_name: string;
  given_name: string;
  middle_name: string | null;
  date_of_birth: Date | null;
  country_of_birth: string | null;
  sex: string | null;
}) {
  return {
    id: p.id,
    family_name: p.family_name,
    given_name: p.given_name,
    middle_name: p.middle_name,
    date_of_birth: p.date_of_birth,
    country_of_birth: p.country_of_birth,
    sex: p.sex,
  };
}

export async function validateCase(prisma: PrismaClient, caseId: number) {
  const cse = await prisma.cases.findUniqueOrThrow({ where: { id: caseId } });
  const participants = await prisma.case_participants.findMany({
    where: { case_id: caseId },
    include: {
      persons: {
        include: {
          addresses: true,
          employment_history: true,
          marital_status: true,
          person_other_names: true,
        },
      },
    },
  });

  const caseSummary = {
    relationship_type: cse.relationship_type,
    participants: participants.map((p) => ({
      role: p.role,
      person: sanitizePerson(p.persons),
      other_names: p.persons.person_other_names.map((n) => ({
        family_name: n.family_name,
        given_name: n.given_name,
      })),
      addresses: p.persons.addresses.map((a) => ({
        kind: a.address_kind,
        city_or_town: a.city_or_town,
        country: a.country,
        date_from: a.date_from,
        date_to: a.date_to,
        is_current: a.is_current,
        sequence: a.sequence,
      })),
      employment_history: p.persons.employment_history.map((e) => ({
        employer_name: e.employer_name,
        date_from: e.date_from,
        date_to: e.date_to,
        sequence: e.sequence,
      })),
      marital_status: p.persons.marital_status.map((m) => ({ current_status: m.current_status })),
    })),
  };

  const response = await client.messages.create({
    model: 'claude-sonnet-5',
    max_tokens: 2048,
    thinking: { type: 'adaptive' },
    system: SYSTEM_PROMPT,
    output_config: {
      format: { type: 'json_schema', schema: FINDINGS_SCHEMA },
    },
    messages: [
      {
        role: 'user',
        content: `Datos del caso (JSON):\n${JSON.stringify(caseSummary, null, 2)}`,
      },
    ],
  });

  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock || textBlock.type !== 'text') {
    throw new Error('Claude no devolvió una respuesta de texto');
  }
  const parsed = JSON.parse(textBlock.text) as FindingsResponse;

  await prisma.validation_findings.createMany({
    data: parsed.findings.map((f) => ({
      case_id: caseId,
      severity: f.severity,
      category: f.category,
      description: f.description,
      related_table: f.related_table,
      status: 'open',
    })),
  });

  return parsed.findings;
}
