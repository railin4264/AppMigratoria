import { Router } from 'express';
import { extractDocumentFields } from './extractDocument';

export const documentsRouter = Router();

// Nunca escribe a la base de datos: devuelve una propuesta que el
// usuario debe revisar y confirmar en el wizard antes de guardarse.
documentsRouter.post('/extract', async (req, res) => {
  const { imageBase64, mediaType } = req.body as { imageBase64?: string; mediaType?: string };
  if (!imageBase64 || !mediaType) {
    res.status(400).json({ error: 'imageBase64 y mediaType son obligatorios' });
    return;
  }
  try {
    const fields = await extractDocumentFields(imageBase64, mediaType);
    res.json({ proposed: fields });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'No se pudo extraer el documento' });
  }
});
