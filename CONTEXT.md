# Immigra AI — Contexto completo del proyecto

> **Propósito de este archivo**: que cualquier agente de código (Claude, otro LLM, u otra sesión) pueda retomar este proyecto sin haber visto la conversación original. Está escrito para ser autosuficiente. Léelo completo antes de tocar código.

## Qué es esto

Immigra AI es una plataforma para preparadores de documentos migratorios (no abogados, con cartera de clientes propia). El preparador captura los datos de un caso **una sola vez** y el sistema:

1. Genera automáticamente los formularios oficiales de USCIS ya llenos (PDF), escribiendo directamente sobre los campos del AcroForm real — **nunca regenera el PDF desde cero**.
2. (Planeado) Detecta inconsistencias objetivas en los datos antes de generar el documento.
3. Deja siempre una revisión humana obligatoria antes de cualquier envío.

**MVP actual: Form I-130 (Petition for Alien Relative) + Form I-130A (Supplemental Information for Spouse Beneficiary)**, edición 04/01/24.

## Restricción legal no negociable (UPL — Unauthorized Practice of Law)

El software es una herramienta de **productividad**, nunca de asesoría legal. Esto aplica a todo el código y los textos de la UI:

- La IA nunca decide qué formulario aplica ni interpreta ley migratoria.
- La IA solo: (a) extrae datos de documentos que el usuario sube, y (b) señala inconsistencias objetivas en los datos ya capturados (fechas que no cuadran, huecos en direcciones, nombres distintos entre documentos).
- Todo output de IA es una **propuesta** que un humano debe confirmar; nunca se escribe directo a la base de datos o al PDF final sin ese paso.
- No debe haber texto en la UI que suene a "te recomendamos", "deberías presentar", etc.

## Stack

- **Backend**: Node.js + TypeScript estricto (`strict: true`, sin `any` salvo justificación) + Express, en `apps/api/`.
- **Base de datos**: PostgreSQL en **Neon** (free tier gestionado — **este entorno de desarrollo no tiene Docker disponible**, por eso no se usa `docker-compose`). La connection string vive en `apps/api/.env` (nunca en `.env.example`, que solo tiene un placeholder — **ya ocurrió una vez que un usuario pegó la connection string real en `.env.example` por error; verifica siempre antes de leer o commitear ese archivo**).
- **ORM**: Prisma. **`db/schema_canonico.sql` es la única fuente de verdad del modelo de datos.** `apps/api/prisma/schema.prisma` se genera por introspección (`prisma db pull`) — nunca se edita a mano ni se usa para generar el esquema en sentido inverso. Si `schema_canonico.sql` cambia, hay que re-aplicarlo y volver a correr `db pull`.
- **Frontend**: Next.js 16 (App Router) + TypeScript + Tailwind, en `apps/web/`. **Ojo**: Next 16 tiene cambios de ruptura frente a versiones anteriores — hay un `apps/web/AGENTS.md` que avisa de esto; revisa `node_modules/next/dist/docs/` antes de asumir APIs de memoria.
- **Generación de PDF**: `@cantoo/pdf-lib` (**NO** `pdf-lib` a secas). Los PDF oficiales de USCIS vienen **cifrados** (contraseña de usuario vacía) y son **híbridos XFA** — `pdf-lib` puro no puede ni enumerar los campos (falla en 0 campos, sin error claro). `@cantoo/pdf-lib` con `PDFDocument.load(bytes, { password: '' })` sí descifra y funciona. Al guardar, elimina el paquete XFA (deseable: así el AcroForm se renderiza igual en cualquier visor).
- **IA**: SDK oficial de Anthropic (`@anthropic-ai/sdk`), modelo **`claude-sonnet-5`** (elegido explícitamente por costo sobre `claude-opus-4-8` — el usuario prefirió el más barato para este caso de uso de extracción/clasificación, no es el default recomendado por la skill de referencia). Salida estructurada vía `output_config.format` (JSON Schema), no prefill ni tool_choice forzado.

## Estructura del repo

```
db/schema_canonico.sql       fuente de verdad del modelo de datos (22 tablas)
catalogs/                    CSV de campos extraídos de los PDF reales
  i130_catalog.csv           450 filas: page,part,line,semantic_name,type,field_id,checked_value
  i130a_catalog.csv          194 filas, mismo formato
forms/                       PDF oficiales de USCIS (plantillas, nunca se editan a mano)
  i-130.pdf, i-130a.pdf
tools/                       scripts de una sola vez, NO son parte de la app
  extract_catalog.js         PDF -> catalogs/*.csv (usa pdfjs-dist, no pdf-lib -- ver más abajo)
  extract_labels.js          heurística de texto cercano a un campo (poco fiable, ver nota)
  render_page.js             renderiza páginas a PNG (usa node-canvas)
  demo_fill.js                primer prototipo de llenado (histórico)
apps/api/                    backend
  prisma/schema.prisma       generado por introspección, no tocar a mano
  scripts/
    seed-form-catalog.ts     carga catalogs/*.csv a form_editions + form_field_catalog
    generate-full-test-i130.ts  script de diagnóstico: caso con datos genéricos en
                             TODAS las tablas, genera ambos PDF, reporta campos no resueltos
  src/
    server.ts                monta express.json({limit:'15mb'}) + los 3 routers
    modules/
      pdf-fill/
        engine.ts             motor común: applyPlan(), loadCatalogGroups(), helpers de
                               dirección (pushAddressSameLine / pushAddressSuffixed)
        fillI130.ts           plan de campos completo del I-130 (244/450 campos)
        fillI130A.ts          plan de campos completo del I-130A (103/194 campos)
      cases/
        createCase.ts         POST /api/cases: acepta TODAS las tablas canónicas
        router.ts             rutas: POST /, GET /:id, POST /:id/generate-i130,
                               POST /:id/generate-i130a, POST /:id/validate
      ai-extraction/
        extractDocument.ts    POST /api/documents/extract (pasaporte/acta -> JSON propuesto)
        router.ts
      ai-validation/
        validateCase.ts       POST /api/cases/:id/validate (inconsistencias objetivas)
apps/web/                    frontend (wizard MUY básico, ver "Estado del frontend" abajo)
  src/app/wizard.tsx          único componente del wizard (client component)
  src/app/page.tsx
generated/                   PDFs de prueba (gitignored, no subir)
```

## Estado real por fase (del prompt original)

- **Fase 1 (fundación)**: ✅ completa. Repo, schema aplicado a Neon, catálogo cargado, script de prueba genera un I-130.
- **Fase 2 (wizard + generación)**: ⚠️ parcial. El backend (`createCase.ts`) acepta el modelo de datos completo; **el wizard del frontend solo captura una fracción mínima** (nombre/DOB/país/sexo/dirección de peticionario y beneficiario, un empleo, estado civil simple, familia del beneficiario). Ver "Próximos pasos".
- **Fase 3 (IA)**: ✅ endpoints construidos y con manejo de errores correcto, **pero sin probar en vivo** — falta que el usuario agregue `ANTHROPIC_API_KEY` a `apps/api/.env` (no está puesta a propósito, nunca se debe pedir que la pegue en el chat).
- **Fase 4 (revisión y expediente)**: ❌ no iniciada.

## El hallazgo más importante de todo el proyecto

**La numeración interna de los campos del PDF (`field_id`, ej. `Pt2Line37a_CertificateNumber`) NO coincide con el número impreso visible en el formulario**, y a veces el nombre interno está directamente mal puesto por quien diseñó el PDF en USCIS. Ejemplos reales confirmados (verificados extrayendo el texto real de cada página con `pdfjs-dist`, no adivinando):

- `form1[0].#subform[1].Pt1Line14_CountryofBirth[0]` en el I-130A **no es un país de nacimiento** — su etiqueta impresa real es "City/Town/Village of Residence 15." (es la ciudad de residencia del padre 1).
- El apellido del "Spouse 1" del peticionario en el I-130 es el campo `form1[0].#subform[2].PtLine20a_FamilyName[0]` — nota que dice `PtLine20a`, **sin el número de parte** (debería ser `Pt2Line20a`); es un error de nomenclatura de USCIS, no un bug nuestro.
- Internamente "Line42" del I-130 Part 2 es el nombre del **primer empleador**, pero el ítem impreso 42 en la página es distinto — el corrimiento interno/impreso es de varias posiciones y no es constante en toda la página.
- Varios "grupos de checkbox" comparten el mismo `semantic_path` con distintas opciones (`eye_color` aparece 9 veces con `checked_value` distinto: `/BLU`, `/BRN`, etc.) — hay que buscar por `checked_value`, no tratarlo como un booleano simple.

**Regla de trabajo**: antes de mapear cualquier campo nuevo, verifica su significado real extrayendo el texto de la página con `pdfjs-dist` (`page.getTextContent()`), **no confíes en el nombre del campo ni en su número de línea interno**. El patrón exacto de por qué ocurre esto: los formularios USCIS se diseñan en Adobe LiveCycle/XFA y a veces se revisan (renumeran ítems) sin actualizar los nombres internos de los campos.

## Cómo se construyó el catálogo (`catalogs/*.csv`)

`tools/extract_catalog.js` usa **`pdfjs-dist`**, no `pdf-lib`, porque `pdf-lib` no puede ni leer el AcroForm de estos PDFs cifrados+XFA (falla con 0 campos sin lanzar error claro — es fácil no darse cuenta). El script:
1. Lee cada página con `page.getAnnotations({intent:'display'})`.
2. Extrae `part`/`line` del `field_id` con regex (`Pt(\d+)Line(\d+[a-z]?)`) — **el sufijo de línea debe ser `[a-z]?` en minúscula, no `[A-Za-z]?`**: usar mayúscula se come la primera letra de palabras como "...Line1Checkbox" (lo leía como línea "1C", dejando el semantic_name truncado a "heckbox"). Ya está corregido en el script actual.
3. Desambigua campos de texto que se repiten dentro del mismo `(part,line,semantic_name)` agregando sufijo `_2`, `_3` (para casos como "espejo de identidad en la página de firma" o cónyuge 1 vs 2). **No** aplica a checkboxes (esos se distinguen por `checked_value`).

Si necesitas regenerar los catálogos: `node tools/extract_catalog.js forms/i-130.pdf I-130 catalogs/i130_catalog.csv` (mismo patrón para I-130A).

## Motor de llenado (`apps/api/src/modules/pdf-fill/`)

`engine.ts` expone:
- `FieldPlanItem = { part: number|null, line: string, semantic: string, kind: 'text'|'checkbox'|'choice'|'checkbox_value', value: string|boolean }`. `part: null` es para los pocos campos cuyo nombre interno omite el número de parte (ver ejemplo de `PtLine20a` arriba).
- `applyPlan(form, groups, plan)`: resuelve cada item contra el catálogo cargado en `form_field_catalog`, y:
  - `text` → `form.getTextField(id).setText(value)`
  - `choice` → `form.getDropdown(id).select(value)` (los campos de estado — `state` — y algunos otros son dropdowns, **no texto**; si los tratas como texto, `@cantoo/pdf-lib` lanza `Expected field to be of type PDFTextField, but it is actually of type PDFDropdown`)
  - `checkbox` → marca si `value` es `true`
  - `checkbox_value` → busca dentro del grupo `(part,line,semantic)` el `field_id` cuyo `checked_value` (sin el `/` inicial, sin espacios) coincide con `value` — para grupos como `eye_color`, `hair_color`, `ethnicity`, `marital_status`.
- `pushAddressSameLine` / `pushAddressSuffixed`: dos patrones distintos de cómo el PDF nombra los sub-campos de una dirección (mismo `line` para todos los sub-campos vs. sufijos `a-h` en el propio `line`).

`fillI130.ts` y `fillI130A.ts` tienen un comentario extenso al inicio de cada archivo documentando **cada correspondencia impreso→interno no obvia** y **cada hueco conocido**. Léelo antes de tocar el plan de campos.

## Cobertura actual (verificada, no estimada)

Con un caso de prueba con datos genéricos en las 22 tablas (`apps/api/scripts/generate-full-test-i130.ts`):

- **I-130: 244 de 450 campos llenos.** Los ~206 restantes se dividen en: opciones alternas de checkbox no elegidas (correcto que queden vacías), campos condicionales sin dato en ese caso concreto, firmas (nunca se llenan, se firman a mano), Part 9 "información adicional" (sin tabla en el esquema), y huecos de esquema documentados abajo.
- **I-130A: 103 de 194 campos llenos.**

### Huecos de MODELO DE DATOS (no de mapeo — requieren tocar `schema_canonico.sql`, avisar antes)

- `persons` no tiene columnas `phone`/`email` — el teléfono/email propio del peticionario (I-130 Part 6, ítems 3-5) y del beneficiario (Part 4, ítems 14-16) no se pueden guardar ni llenar todavía.
- `case_preparers` no tiene columna de fax (I-130 Pt8 ítem 5).
- `parents` no tiene columna de ciudad de nacimiento (el PDF la pide, el esquema no la guarda).
- No hay tabla para Part 9 (información adicional / overflow de texto largo).
- Part 1 ítem 4 del I-130 ("¿obtuviste LPR/ciudadanía por adopción?") y Part 4 ítem 10 ("¿alguien más presentó petición por el beneficiario?") no tienen columna.

### Huecos de EXTRACCIÓN (el campo existe en el PDF pero no apareció en el catálogo automático — pendiente de investigar, no necesariamente imposible)

- Los checkboxes de "citizenship acquired through" (birth/naturalization/parents) del I-130 Part 2 ítem 37 — **resuelto**: en realidad son los campos internos `Pt2Line23a_checkbox`/`23b`/`23c` (ya mapeados en `fillI130.ts`), este hueco quedó cerrado durante la sesión de "completa los 450 campos".

## Endpoints HTTP (`apps/api`, puerto 4000 por defecto)

- `GET /health`
- `POST /api/cases` — body completo documentado en los tipos exportados de `createCase.ts` (`CreateCaseBody`). Acepta petitioner/beneficiary con todas las sub-secciones (direcciones múltiples, empleo, estado civil, cónyuges, padres, info biográfica, estatus migratorio, info de entrada, idioma nativo), más `beneficiary_family_members`, `prior_petitions_filed`, `related_petitions`, `interpreter`, `preparer`. Todo en una transacción Prisma.
- `GET /api/cases/:id`
- `POST /api/cases/:id/generate-i130` → descarga el PDF (`Content-Disposition: attachment`)
- `POST /api/cases/:id/generate-i130a` → solo válido si `relationship_type === 'spouse'` (lanza error si no)
- `POST /api/cases/:id/validate` → llama a Claude, guarda hallazgos en `validation_findings`, requiere `ANTHROPIC_API_KEY`
- `POST /api/documents/extract` — body `{ imageBase64, mediaType }`, devuelve `{ proposed: {...} }`. Nunca escribe a la BD.

## Estado del frontend (`apps/web/src/app/wizard.tsx`)

Es un wizard de 5 pasos (relación → peticionario → beneficiario → empleo/familia → revisión), con lógica condicional real sobre `relationship_type`. **Solo envía un subconjunto mínimo** del `CreateCaseBody` que la API ya acepta completo (ver arriba) — captura nombre/DOB/país/sexo/dirección, un empleo, estado civil simple, y hasta un miembro de familia por vez. **No captura**: SSN, A-Number, otros nombres, historial de direcciones, cónyuges, padres, info biográfica, estatus migratorio, info de entrada, idioma nativo, peticiones previas/relacionadas, intérprete, preparador. Expandir el wizard para que use el resto de la API es el trabajo pendiente más grande y visible.

## Seguridad y datos sensibles

- `a_number`, `ssn`, `passport_number`, `certificate_number` son PII sensible — la nota original de `schema_canonico.sql` pide cifrarlos en reposo (**pendiente, no implementado todavía**) y nunca loguearlos en texto plano.
- `validateCase.ts` **excluye deliberadamente** `ssn`, `a_number`, `passport_number`, `uscis_online_account` del payload que se envía a Claude — no se necesitan para el chequeo de consistencia de datos y son sensibles. Mantén este criterio si extiendes la validación.
- `.env` real nunca debe pegarse en `.env.example` ni en el chat — ya ocurrió un incidente donde el usuario pegó la connection string de Neon en `.env.example` por error; se corrigió moviéndola a `.env` (gitignored).

## Cómo levantar el entorno de desarrollo (sin Docker)

```bash
# 1. Backend
cd apps/api
# .env ya debe existir con DATABASE_URL (Neon) y opcionalmente ANTHROPIC_API_KEY
npm install
npx prisma generate
npm run dev              # tsx watch src/server.ts, puerto 4000

# 2. (primera vez o si schema_canonico.sql cambió)
npx prisma db execute --schema=prisma/schema.prisma --file=../../db/schema_canonico.sql
npx prisma db pull --schema=prisma/schema.prisma
npx prisma generate
npm run seed:catalog      # carga catalogs/*.csv

# 3. Prueba de humo sin frontend
npm run test:generate-i130     # genera generated/i-130_case-N.pdf con datos genéricos completos

# 4. Frontend
cd apps/web
npm install
npm run dev               # puerto 3000, next.config.ts hace rewrite de /api/* a localhost:4000
```

**Nota de entorno**: esta máquina Windows tiene npm 11 con gating nativo de scripts de instalación (`npm approve-scripts --all` si aparece la advertencia `allow-scripts`). No hay Python real instalado (solo el stub de Microsoft Store) ni Docker.

## Decisiones y preferencias del usuario (para no repetir la misma pregunta)

- **No usar Docker** — este entorno no lo tiene disponible.
- **Postgres en Neon** (cloud, free tier) en vez de instalación local — elegido explícitamente.
- **`@cantoo/pdf-lib` en vez de `pdf-lib`** — aprobado explícitamente tras encontrar que `pdf-lib` no puede leer estos PDFs.
- **`claude-sonnet-5` en vez de `claude-opus-4-8`** — el usuario priorizó costo sobre la recomendación por defecto de la skill de referencia, dado que es un caso de uso de extracción/clasificación estructurada (no razonamiento complejo).
- **No rediseñar `schema_canonico.sql` sin avisar primero y explicar por qué** — instrucción explícita del usuario desde el prompt original.
- El usuario pidió explícitamente **verificar cada campo contra el PDF real antes de mapearlo** ("todos los campos, absolutamente todo") tras descubrir que confiar ciegamente en los nombres internos producía mapeos incorrectos (ver el hallazgo de `Pt1Line14_CountryofBirth`).
- Preferencia por **probar de verdad** (vía HTTP real, no solo scripts internos) antes de dar por buena una funcionalidad — varias veces se pidió repetir pruebas end-to-end tras cambios.

## Próximos pasos sugeridos (en orden de impacto)

1. **Expandir el wizard del frontend** para que capture todo lo que `POST /api/cases` ya acepta (la brecha más visible hoy).
2. **Cerrar los huecos de esquema** documentados arriba (phone/email, fax, ciudad de nacimiento de padres, Part 9) — requiere tocar `schema_canonico.sql`, avisar antes.
3. **Probar Fase 3 en vivo** en cuanto el usuario agregue `ANTHROPIC_API_KEY` a `apps/api/.env`.
4. **Cifrado en reposo** de `ssn`/`a_number`/`passport_number`/`certificate_number` (pendiente, mencionado en la nota de seguridad del schema).
5. **Fase 4**: vista de revisión de `validation_findings` + empaquetado del expediente final (I-130 + I-130A + soportes) en un solo ZIP/PDF.
6. Mapear el resto de I-130A más allá del bloque ya cubierto (empleo/entrada/biográfico específicos de I-130A que difieran del I-130).
7. Considerar reutilización de clientes existentes (buscar persona ya capturada en vez de crear una nueva por caso) — pedido por el usuario y pospuesto explícitamente para después de la Fase 3.

## Historial de commits relevantes

```
8e2360b Fase 1: fundacion - esquema canonico, catalogos y prueba de aceptacion I-130
8e04a31 Corrige extraccion del catalogo: sufijo de linea y campos repetidos
e60a2b2 Fase 2: API de casos y wizard de intake en Next.js
34bc900 Fase 3 (IA) + cobertura de mapeo PDF de 21 a 82 campos verificados
f40b4ef Cobertura completa I-130 (244 campos) + generador I-130A completo (103)
b78aac3 Elimina archivo temporal de diagnostico (tools/covered.json)
8e87efb Amplia POST /api/cases para aceptar todos los datos que fillI130 mapea
```

Lee los mensajes de commit completos (`git log`) para el detalle de cada corrección — están escritos para ser el registro histórico de decisiones, no solo un resumen.
