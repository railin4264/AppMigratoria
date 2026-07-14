import express from 'express';
import { casesRouter } from './modules/cases/router';

const app = express();
const port = process.env.PORT ?? 4000;

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/cases', casesRouter);

app.listen(port, () => {
  console.log(`API escuchando en http://localhost:${port}`);
});
