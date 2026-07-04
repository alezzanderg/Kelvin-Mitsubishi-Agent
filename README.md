# Kelvin

Agente técnico especializado en sistemas **Mitsubishi Electric HVAC** para técnicos certificados.

Kelvin responde consultas de campo fundamentadas en documentación oficial — con cita de modelo y página. **Nunca inventa un spec.**

> **Estado actual: Fase 0** — Pipeline de ingestión funcional. API del agente en desarrollo.

## Qué hay hoy

| Componente | Estado |
|------------|--------|
| [`packages/ingestion`](./packages/ingestion) | Parseo de PDFs, chunking por sección, embeddings (Voyage), persistencia en MongoDB Atlas |
| Extracción de tablas de compatibilidad | Capa de texto determinística + verificación opcional con visión (Anthropic) |
| [`apps/api`](./apps/api) | Health check — auth, agente y WebSocket pendientes (Fase 1) |

## Arquitectura

```
PDFs (locales) → Ingestión → MongoDB Atlas (chunks + specs)
                                    ↑
Frontend (próximo) → API → Agente Claude + tools + RAG
```

Detalle en [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

## Requisitos

- **Node.js** 20+
- **MongoDB Atlas** con Vector Search habilitado
- **Voyage AI** — embeddings (`voyage-3`, 1024 dimensiones)
- **Anthropic API** — solo para extracción de tablas con `--verify` (opcional en ingestión básica)

## Inicio rápido

```bash
git clone https://github.com/<tu-usuario>/kelvin.git
cd kelvin
npm install
cp .env.example .env
# Edita .env con tus API keys y MONGODB_URI
```

### 1. Añadir manuales

Coloca los PDFs en `packages/ingestion/manuals/raw/` y registra cada uno en `packages/ingestion/manuals/manifest.json`. Los PDFs **no se incluyen en el repositorio** por copyright.

Ver [docs/INGESTION.md](./docs/INGESTION.md) para el formato del manifest y el flujo completo.

### 2. Ejecutar ingestión

```bash
npm run ingest
```

Pipeline: parseo → chunking por sección → embeddings → MongoDB.

### 3. Probar búsqueda vectorial

```bash
npm run debug:search -- "código de error E6 comunicación indoor outdoor"
```

### 4. Extraer tablas de compatibilidad (MXZ)

```bash
npm run extract:vision -- M_MXZ-NA4_SERVICE_.pdf --pages 4-7 --type compatibility
npm run extract:vision -- M_MXZ-NA4_SERVICE_.pdf --page 4 --table 1 --type compatibility --verify
```

### 5. API (stub)

```bash
npm run dev:api
# GET http://localhost:3001/health
```

## Scripts

| Comando | Descripción |
|---------|-------------|
| `npm run ingest` | Pipeline completo de ingestión |
| `npm run extract:vision -- <pdf> --pages 4-7 --type compatibility` | Extrae matrices de compatibilidad indoor/outdoor |
| `npm run debug:parse -- <pdf>` | Inspecciona parseo de un PDF |
| `npm run debug:search -- "<query>"` | Búsqueda vectorial sobre chunks |
| `npm run debug:mongo` | Verifica conexión e índices en MongoDB |
| `npm run dev:api` | API en modo desarrollo |
| `npm run build` | Compila todos los workspaces |
| `npm run lint` | ESLint en todos los workspaces |

## Variables de entorno

Copia `.env.example` a `.env` en la raíz del monorepo:

| Variable | Requerida | Uso |
|----------|-----------|-----|
| `VOYAGE_API_KEY` | Sí (ingestión) | Embeddings del pipeline |
| `MONGODB_URI` | Sí (ingestión) | MongoDB Atlas |
| `MONGODB_DB_NAME` | No | Default: `kelvin` |
| `ANTHROPIC_API_KEY` | Solo con `--verify` | Verificación cruzada de tablas |
| `PORT` | No | API, default `3001` |

**Seguridad:** Nunca commitees `.env` ni API keys. Tras `git init`, activa el hook:

```bash
npm run setup:hooks
```

Esto bloquea commits con secretos. También puedes verificar manualmente con `npm run check:secrets`.

## Estructura del monorepo

```
kelvin/
├── apps/
│   └── api/                 # REST API (Fase 1)
├── packages/
│   └── ingestion/           # Pipeline offline de manuales
│       ├── manuals/
│       │   ├── manifest.json
│       │   ├── raw/         # PDFs locales (gitignored)
│       │   └── review/      # Salidas de extracción estructurada
│       └── src/
│           ├── pipeline/    # Parseo, chunking, embeddings
│           └── vision/      # Tablas de compatibilidad
├── docs/
└── kelvin-blueprint.md      # Blueprint completo del producto
```

## Roadmap

- **Fase 0** (actual) — Ingestión, base vectorial, extracción de tablas
- **Fase 1** — Agente con tools (`buscar_codigo_error`, `specs_tecnicas`, `rag_search`), chat web
- **Fase 2** — Calculadora, procedimientos guiados, skills A2L/R454B
- **Fase 3** — Voz, multi-tenant, suscripción B2B

Ver [kelvin-blueprint.md](./kelvin-blueprint.md) para el plan completo.

## Aviso legal

Kelvin es una herramienta independiente. **Mitsubishi Electric** y sus productos son marcas registradas de sus respectivos titulares.

Los service manuals son material con copyright. Este repositorio contiene únicamente el **código de ingestión y consulta** — no incluye PDFs de manuales. Cada usuario debe obtener sus propios documentos oficiales.

Kelvin cita y referencia la documentación; no reproduce manuales completos.

## Licencia

[MIT](./LICENSE) — ver también [docs/CONTRIBUTING.md](./docs/CONTRIBUTING.md).
