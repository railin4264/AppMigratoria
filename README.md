# Immigra AI — MVP I-130 / I-130A

Plataforma para preparadores de documentos migratorios: captura los datos de
un caso una sola vez y genera los formularios oficiales de USCIS ya llenos,
con revisión humana obligatoria antes de cualquier envío. El software es una
herramienta de productividad — nunca decide qué formulario aplica ni da
asesoría legal.

## Estado actual

**Fase 1 (fundación) completa:** esquema canónico aplicado, catálogo de
campos cargado, y un script de prueba genera un I-130 lleno a partir de datos
insertados en las tablas canónicas.

## Stack

- Backend: Node.js + TypeScript + Express + Prisma
- Base de datos: PostgreSQL (Neon en desarrollo — no se usa Docker en este
  entorno)
- Llenado de PDF: [`@cantoo/pdf-lib`](https://www.npmjs.com/package/@cantoo/pdf-lib)
  (fork de `pdf-lib` con soporte de descifrado — los PDF oficiales de USCIS
  vienen cifrados con contraseña de usuario vacía y son formularios híbridos
  XFA; `pdf-lib` puro no puede leerlos)
- Frontend: Next.js + TypeScript + Tailwind (Fase 2 en adelante)

## Estructura

```
db/         schema_canonico.sql — fuente de verdad del modelo de datos
catalogs/    CSV de campos por formulario (page/part/line/semantic_name/field_id)
forms/       PDF oficiales de USCIS (plantillas, nunca se regeneran)
tools/       scripts de una sola vez usados para extraer los catálogos y
             validar el llenado (no son parte de la app)
apps/api/    backend Node/TS + Prisma
apps/web/    frontend Next.js (aún no iniciado)
generated/   PDF generados por los scripts de prueba (no se versiona)
```

## Arranque (desarrollo)

Este entorno no usa Docker. La base de datos vive en un Postgres gestionado
(Neon free tier).

1. Crea un proyecto en [neon.tech](https://neon.tech) y copia el connection
   string.
2. Copia `apps/api/.env.example` a `apps/api/.env` y pega ahí tu
   `DATABASE_URL`.
3. Instala dependencias:
   ```
   cd apps/api
   npm install
   ```
4. Aplica el esquema canónico (solo la primera vez, o cuando cambie
   `db/schema_canonico.sql`):
   ```
   npx prisma db execute --schema=prisma/schema.prisma --file=../../db/schema_canonico.sql
   npx prisma db pull --schema=prisma/schema.prisma
   npx prisma generate
   ```
5. Carga el catálogo de campos (form_editions + form_field_catalog):
   ```
   npm run seed:catalog
   ```
6. Corre la prueba de aceptación de la Fase 1 — inserta un caso de prueba y
   genera un I-130 lleno:
   ```
   npm run test:generate-i130
   ```
   El PDF resultante queda en `generated/i-130_case-<id>.pdf`.

## Principio de diseño

`db/schema_canonico.sql` es la única fuente de verdad del modelo de datos.
`apps/api/prisma/schema.prisma` se genera por introspección (`prisma db
pull`) para garantizar que coincide exactamente con lo aplicado en Postgres
— nunca se edita a mano ni se usa para generar el esquema en sentido
inverso.
