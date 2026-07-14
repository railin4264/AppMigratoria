// Fase 3, paso 8: extrae datos propuestos de una imagen de documento
// (pasaporte, acta de nacimiento). La IA solo extrae lo que ya está
// escrito en el documento que el usuario subió — nunca decide qué
// formulario aplica ni interpreta ley migratoria. El resultado es una
// PROPUESTA: el humano debe confirmarla en la UI antes de guardarla.
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

const EXTRACTION_SCHEMA = {
  type: 'object' as const,
  properties: {
    document_type: { type: 'string', enum: ['passport', 'birth_certificate', 'other'] },
    family_name: { type: 'string' },
    given_name: { type: 'string' },
    middle_name: { type: 'string' },
    date_of_birth: { type: 'string', description: 'Formato YYYY-MM-DD' },
    country_of_birth: { type: 'string' },
    sex: { type: 'string', enum: ['M', 'F'] },
    document_number: { type: 'string', description: 'Número de pasaporte u otro identificador del documento' },
    issuing_country: { type: 'string' },
    expiration_date: { type: 'string', description: 'Formato YYYY-MM-DD, si aplica' },
    fields_not_found: {
      type: 'array',
      items: { type: 'string' },
      description: 'Nombres de los campos anteriores que no se pudieron leer con confianza en la imagen',
    },
  },
  required: ['document_type', 'fields_not_found'],
  additionalProperties: false,
};

export type ExtractedDocumentFields = {
  document_type: 'passport' | 'birth_certificate' | 'other';
  family_name?: string;
  given_name?: string;
  middle_name?: string;
  date_of_birth?: string;
  country_of_birth?: string;
  sex?: 'M' | 'F';
  document_number?: string;
  issuing_country?: string;
  expiration_date?: string;
  fields_not_found: string[];
};

export async function extractDocumentFields(imageBase64: string, mediaType: string): Promise<ExtractedDocumentFields> {
  const response = await client.messages.create({
    model: 'claude-sonnet-5',
    max_tokens: 1024,
    thinking: { type: 'adaptive' },
    output_config: {
      format: { type: 'json_schema', schema: EXTRACTION_SCHEMA },
    },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: mediaType as 'image/jpeg' | 'image/png', data: imageBase64 },
          },
          {
            type: 'text',
            text:
              'Extrae únicamente los datos que están escritos textualmente en esta imagen de documento ' +
              '(pasaporte o acta de nacimiento). No infieras ni completes datos que no estén visibles — ' +
              'si un campo no se puede leer con confianza, agrégalo a fields_not_found y omítelo del resultado.',
          },
        ],
      },
    ],
  });

  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock || textBlock.type !== 'text') {
    throw new Error('Claude no devolvió una respuesta de texto');
  }
  return JSON.parse(textBlock.text) as ExtractedDocumentFields;
}
