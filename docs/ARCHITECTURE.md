# Arquitectura

Kelvin es un agente técnico HVAC para técnicos certificados que trabajan con equipos Mitsubishi Electric (M-Series, MXZ, P-Series, CITY MULTI).

## Principio central

Cada respuesta debe estar fundamentada en documentación oficial, con cita de modelo y página. Si no hay fuente recuperada, el agente debe decirlo — nunca estimar specs, cargas ni torques.

## Vista general

```
┌─────────────────────────────────────────────────────────┐
│                      CANALES                             │
│   Web App (Next.js)  ·  PWA móvil  ·  Voz (fase 3)      │
└──────────────────────────┬──────────────────────────────┘
                           │ REST / WebSocket
┌──────────────────────────▼──────────────────────────────┐
│                  KELVIN API (Node/TS)                    │
│  Auth · sesiones · orquestador del agente · rate limit   │
└───────┬──────────────┬──────────────┬───────────────────┘
        │              │              │
┌───────▼──────┐ ┌─────▼──────┐ ┌────▼─────────────────┐
│ MOTOR AGENTE │ │   TOOLS    │ │      SKILLS          │
│ Claude API   │ │ error_code │ │ electrico-serial     │
│ tool use     │ │ specs      │ │ refrigeracion        │
│              │ │ calc       │ │ instalacion          │
│              │ │ procedim.  │ │ a2l-r454b            │
│              │ │ rag_search │ │ multizona-mxz        │
└──────────────┘ └─────┬──────┘ └──────────────────────┘
                       │
        ┌──────────────┼──────────────────┐
┌───────▼──────┐ ┌─────▼──────┐ ┌─────────▼────────┐
│ BASE VECTOR  │ │ SPECS DB   │ │ LOGS / FEEDBACK  │
│ MongoDB      │ │ MongoDB    │ │ MongoDB          │
│ Atlas Vector │ │            │ │                  │
└──────────────┘ └────────────┘ └──────────────────┘
        ▲
┌───────┴──────────────────────────┐
│   PIPELINE DE INGESTIÓN (offline)  │
│   PDF → parser → chunks → embed    │
│   Tablas → JSON estructurado       │
└──────────────────────────────────┘
```

## Componentes implementados (Fase 0)

### Pipeline de ingestión (`packages/ingestion`)

1. **Parseo** — Extrae texto y tablas de PDFs con `unpdf` / `mupdf`, respetando estructura de página.
2. **Chunking semántico** — Divide por sección del manual (no por tamaño fijo). Metadata: modelo, familia, tipo de documento, sección, página, refrigerante.
3. **Embeddings** — Voyage AI `voyage-3` (1024 dimensiones, cosine similarity).
4. **Persistencia** — Colecciones `manuals` y `chunks` en MongoDB Atlas con índice vectorial.
5. **Extracción estructurada** — Tablas de compatibilidad MXZ: capa de texto determinística + verificación opcional con visión (Anthropic).

### API (`apps/api`)

Stub con endpoint `/health`. Fase 1 añadirá auth, orquestador del agente y WebSocket para streaming.

## Doble destino de datos

| Tipo de contenido | Destino | Uso |
|-------------------|---------|-----|
| Texto narrativo (procedimientos, diagnóstico) | Chunks + embeddings | RAG semántico |
| Tablas (specs eléctricos, compatibilidad, cargas) | JSON estructurado (`specs`, `review/`) | Consulta exacta por modelo |

Las tablas críticas **no** se tratan como texto plano en el chunking narrativo.

## Tools planificadas (Fase 1+)

| Tool | Función |
|------|---------|
| `buscar_codigo_error` | Código + modelo → definición, causas, procedimiento |
| `specs_tecnicas` | MCA/MOP, líneas, cargas, compatibilidad MXZ |
| `calculadora` | Carga por longitud, superheat/subcooling, P/T |
| `procedimientos` | Flujos guiados paso a paso |
| `rag_search` | Búsqueda semántica general |

## Modelo de datos

```
manuals   { _id, titulo, tipo, familia, modelos[], refrigerante,
            version, fecha, hash, url_original }

chunks    { _id, manual_id, seccion, pagina, contenido,
            embedding, metadata }

specs     { _id, modelo, familia, electrico, lineas, refrigerante,
            compatibilidad[], fuente }

sessions  { _id, user_id, canal, mensajes[], equipo_contexto }

feedback  { _id, session_id, consulta, resuelto, comentario }
```

## Stack

| Capa | Tecnología |
|------|------------|
| Backend | Node.js + TypeScript |
| Agente | Claude API (tool use nativo) |
| Embeddings | Voyage AI |
| Base de datos | MongoDB Atlas + Vector Search |
| Frontend (fase 1) | Next.js + Tailwind + ShadCN |
| Ingestión | Scripts offline en Node |

## Riesgos y mitigaciones

- **Alucinación de specs** — Specs DB estructurada + regla de citación + evals automáticos.
- **Extracción de tablas imperfecta** — Validación manual; verificación cruzada con visión.
- **Copyright de manuales** — Repo sin PDFs; Kelvin cita, no reproduce.
