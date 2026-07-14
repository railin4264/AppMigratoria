import express from 'express';
import { casesRouter } from './modules/cases/router';
import { documentsRouter } from './modules/ai-extraction/router';

const app = express();
const port = process.env.PORT ?? 4000;

// Límite ampliado: las imágenes de documentos van en base64 en el body.
app.use(express.json({ limit: '15mb' }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/cases', casesRouter);
app.use('/api/documents', documentsRouter);

app.listen(port, () => {
  console.log(`API escuchando en http://localhost:${port}`);
});
