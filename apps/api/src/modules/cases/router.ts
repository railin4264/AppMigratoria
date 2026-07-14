import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { fillI130 } from '../pdf-fill/fillI130';
import { fillI130A } from '../pdf-fill/fillI130A';
import { validateCase } from '../ai-validation/validateCase';
import { createCase, validateCreateCaseBody, CreateCaseBody } from './createCase';

const prisma = new PrismaClient();
export const casesRouter = Router();

casesRouter.post('/', async (req, res) => {
  const validationError = validateCreateCaseBody(req.body);
  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }
  try {
    const cse = await createCase(prisma, req.body as CreateCaseBody);
    res.status(201).json({ caseId: cse.id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'No se pudo crear el caso' });
  }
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
