# KELVIN — Blueprint de Aplicación

**Agente técnico especializado en sistemas Mitsubishi Electric HVAC**
Versión 1.0 · Julio 2026 · Franklin Garcia

---

## 1. Visión

Kelvin es un asistente técnico de nivel experto para técnicos HVAC certificados que trabajan con equipos Mitsubishi Electric (mini-splits M-Series, multi-zona MXZ, P-Series y eventualmente CITY MULTI). Su promesa central: **cada respuesta está fundamentada en documentación oficial de Mitsubishi, con cita de modelo y página. Kelvin nunca inventa un spec.**

Kelvin no reemplaza al técnico — le ahorra los 20 minutos de buscar en un service manual de 200 páginas mientras está en el techo de un cliente.

**Usuarios objetivo (en orden de prioridad):**

1. Técnicos instaladores/servicio con certificación EPA (usuario primario)
2. Empresas de HVAC (cuentas de equipo, fase posterior)
3. Distribuidores y counter staff (fase posterior)

**Canales:** chat web/móvil primero, voz (Vapi/Retell) como segundo canal sobre el mismo backend.

---

## 2. Arquitectura general

```
┌─────────────────────────────────────────────────────────┐
│                      CANALES                             │
│   Web App (Next.js)  ·  PWA móvil  ·  Voz (Vapi/Retell) │
└──────────────────────────┬──────────────────────────────┘
                           │ REST/WebSocket
┌──────────────────────────▼──────────────────────────────┐
│                  KELVIN API (Node/TS)                    │
│  · Auth y sesiones          · Orquestador del agente     │
│  · Modo de salida (texto/voz) · Rate limiting            │
└───────┬──────────────┬──────────────┬───────────────────┘
        │              │              │
┌───────▼──────┐ ┌─────▼──────┐ ┌────▼─────────────────┐
│ MOTOR AGENTE │ │   TOOLS    │ │      SKILLS          │
│ Claude API   │ │ error_code │ │ electrico-serial     │
│ tool use     │ │ specs      │ │ refrigeracion        │
│ nativo       │ │ calc       │ │ instalacion          │
│              │ │ procedim.  │ │ a2l-r454b            │
│              │ │ rag_search │ │ multizona-mxz        │
└──────────────┘ └─────┬──────┘ └──────────────────────┘
                       │
        ┌──────────────┼──────────────────┐
┌───────▼──────┐ ┌─────▼──────┐ ┌─────────▼────────┐
│ BASE VECTOR  │ │ SPECS DB   │ │ LOGS/FEEDBACK DB │
│ (pgvector /  │ │ (SQLite /  │ │ (MongoDB)        │
│  Mongo Atlas │ │  MongoDB)  │ │                  │
│  Vector)     │ │            │ │                  │
└──────────────┘ └────────────┘ └──────────────────┘
        ▲
┌───────┴──────────────────────────┐
│   PIPELINE DE INGESTIÓN          │
│   PDF → parser → chunks → embed  │
│   Tablas → JSON estructurado     │
└──────────────────────────────────┘
```

---

## 3. Componentes

### 3.1 Pipeline de ingestión (offline)

Es el componente que determina la calidad de todo lo demás.

**Corpus inicial:**
- Service manuals (M-Series: MSZ/MUZ, MXZ multi-zona)
- Installation manuals
- Technical & service data books (specs, tablas eléctricas, line sets)
- Boletines técnicos y service bulletins de METUS
- Guías A2L / R454B (procedimientos y seguridad)

**Proceso:**
1. **Parseo:** extraer texto y tablas respetando estructura. Las tablas de dip switches, specs eléctricos y flowcharts de diagnóstico NO se tratan como texto plano.
2. **Chunking semántico:** dividir por sección del manual (no por tamaño fijo). Cada chunk lleva metadata: `{ modelo(s), familia, tipo_doc, seccion, pagina, refrigerante }`.
3. **Doble destino:**
   - Texto narrativo → embeddings → base vectorial
   - Tablas de specs → extracción a JSON → base estructurada (specs DB)
4. **Versionado:** cada documento con hash y fecha; los manuales se actualizan y los boletines corrigen manuales anteriores.

### 3.2 Motor del agente

- Claude API con tool use nativo. El orquestador vive en el backend (Node/TS).
- **System prompt núcleo (reglas duras):**
  - Responder solo con información recuperada de tools/manuales
  - Citar siempre modelo + documento + página
  - Si no hay fuente: "No tengo ese dato en la documentación" — jamás estimar specs, cargas ni torques
  - Confirmar el modelo exacto antes de diagnosticar (un E6 en M-Series ≠ CITY MULTI)
  - Distinguir técnico certificado vs. homeowner; Kelvin es herramienta profesional
- **Parámetro `mode`:** `text` (detallado, con tablas) vs `voice` (frases cortas, un paso a la vez, sin formato).

### 3.3 Tools

| Tool | Función | Fuente |
|------|---------|--------|
| `buscar_codigo_error` | Recibe modelo + código (E6, P6, U4, patrones de blinks). Devuelve definición, causas ordenadas por probabilidad y procedimiento de diagnóstico | Specs DB + RAG |
| `specs_tecnicas` | MCA/MOP, breaker, tamaño de líneas, carga base y por pie adicional, rangos de operación, compatibilidad indoor/outdoor en MXZ | Specs DB (consulta exacta, no semántica) |
| `calculadora` | Carga adicional por longitud de línea, superheat/subcooling targets, P/T para R410A y R454B, conversiones | Lógica pura + constantes de la DB |
| `procedimientos` | Flujos guiados paso a paso: test run con dip switches, modo diagnóstico, recuperación, vacío y presurización. Espera confirmación del técnico entre pasos | RAG + plantillas |
| `rag_search` | Búsqueda semántica general sobre el corpus para preguntas que no encajan en las tools anteriores | Base vectorial |

### 3.4 Skills (dominios de razonamiento)

Cada skill es un módulo de instrucciones que el agente carga según el contexto de la consulta:

- **electrico-serial:** comunicación S1-S2-S3, voltajes DC esperados, polaridad, empalmes, errores E6/E7, asignación de puertos en MXZ. Regla: verificar voltaje y cableado antes de sugerir reemplazo de boards.
- **refrigeracion:** presiones, diagnóstico de carga, detección de fugas, interpretación de superheat/subcooling según condiciones.
- **instalacion:** line sets (longitudes máx/mín, elevación), drenajes, ubicación de unidades, torques de flare.
- **a2l-r454b:** procedimientos específicos, precauciones de seguridad, herramientas requeridas, diferencias vs R410A, test runs con dip switches específicos.
- **multizona-mxz:** branch boxes, límites de conexión, comportamiento con zonas apagadas, diagnóstico por puerto.

### 3.5 Logs y feedback

Cada consulta se registra: pregunta, modelo del equipo, tools usadas, chunks recuperados, respuesta, y un feedback binario del técnico (¿resolvió?). Este dataset sirve para:
- Detectar manuales o secciones faltantes
- Mejorar retrieval y prompts
- Métricas de valor (consultas resueltas, tiempo ahorrado) — tu argumento de venta B2B

---

## 4. Modelo de datos (colecciones principales)

```
manuals        { _id, titulo, tipo, familia, modelos[], refrigerante,
                 version, fecha, hash, url_original }

chunks         { _id, manual_id, seccion, pagina, contenido,
                 embedding, metadata }

specs          { _id, modelo, familia, tipo_unidad, electrico: {mca, mop,
                 voltaje, breaker}, lineas: {liquido, succion, max_long,
                 max_elev}, refrigerante: {tipo, carga_base, oz_por_pie},
                 compatibilidad[], fuente: {manual_id, pagina} }

error_codes    { _id, codigo, familias[], definicion, causas[],
                 procedimiento_id, fuente }

procedures     { _id, nombre, familia, pasos[], advertencias[],
                 herramientas[], fuente }

sessions       { _id, user_id, canal, mensajes[], equipo_contexto }

feedback       { _id, session_id, consulta, resuelto, comentario, fecha }

users          { _id, nombre, email, certificaciones, empresa, rol, plan }
```

---

## 5. Stack técnico

- **Backend:** Node.js + TypeScript, API REST + WebSocket para streaming
- **Agente:** Claude API (tool use nativo), orquestador propio
- **Frontend:** Next.js 14 + Tailwind + ShadCN, PWA para uso en campo
- **Bases de datos:** MongoDB (Atlas Vector Search para embeddings + colecciones estructuradas — un solo sistema en lugar de pgvector separado, aprovechando tu stack)
- **Voz (fase 2):** Vapi o Retell AI como capa de orquestación de voz, apuntando al mismo endpoint de Kelvin con `mode: voice`
- **Ingestión:** scripts en Node o Python (parseo de PDF), corren offline
- **Deploy:** Vercel (frontend) + Railway/Render o VPS (backend + ingestión)
- **Auth:** NextAuth.js con verificación manual de certificación EPA en onboarding

---

## 6. Flujo de una consulta típica

1. Técnico: *"Tengo un E6 en una MSZ-GX09 conectada a un MXZ de 3 zonas"*
2. Kelvin identifica: código E6, familia M-Series, contexto multi-zona → carga skills `electrico-serial` + `multizona-mxz`
3. Llama `buscar_codigo_error(modelo: "MSZ-GX09NA", codigo: "E6")`
4. Responde con definición (falla de comunicación indoor↔outdoor), y guía el diagnóstico paso a paso: voltaje S2-S3, cableado, puerto del branch, board — esperando confirmación en cada paso
5. Cita: *Service Manual MXZ-3C24NA2, sección 9-2, pág. 47*
6. Al cierre pide feedback: ¿se resolvió?

---

## 7. Roadmap por fases

**Fase 0 — Fundación (semanas 1-3)**
Ingestión de 3-5 manuales núcleo (los modelos que más instalas: MSZ/MUZ-GL, GX, MXZ). Base vectorial + specs DB. Validación manual de la extracción de tablas.

**Fase 1 — MVP (semanas 4-7)**
Backend con el agente + tools `buscar_codigo_error`, `specs_tecnicas` y `rag_search`. Chat web simple. Tú y tu equipo como usuarios beta en trabajos reales. Meta: que resuelva el 70% de consultas de campo con cita correcta.

**Fase 2 — Profundidad (semanas 8-12)**
Tools `calculadora` y `procedimientos` con flujos guiados. Skills completas incluyendo A2L. Sistema de feedback. Ampliar corpus a toda la línea M-Series y MXZ.

**Fase 3 — Voz y producto (mes 4+)**
Canal de voz con Vapi/Retell. Cuentas de empresa multi-usuario. Dashboard de métricas. Modelo de suscripción (por técnico/mes) para venderlo a otras empresas de HVAC.

---

## 8. Riesgos y mitigaciones

- **Alucinación de specs:** mitigado con specs DB estructurada + regla dura de citación + evals automáticos (set de 100 preguntas con respuesta conocida del manual, corridas en cada cambio de prompt).
- **Extracción de tablas imperfecta:** validación manual en Fase 0; las tablas críticas (eléctricas, cargas) se verifican una a una contra el PDF.
- **Copyright de manuales:** Kelvin cita y referencia, no reproduce manuales completos; uso interno/herramienta profesional. Para comercializar, evaluar programa de partners de METUS.
- **Scope creep** (tu patrón conocido): el MVP es SOLO chat + 3 tools + 5 manuales. Nada de voz, ni multi-tenant, ni dashboard hasta que la Fase 1 esté resolviendo consultas reales.

---

## 9. Métricas de éxito

- % de consultas resueltas (feedback del técnico)
- % de respuestas con cita verificable
- Tiempo promedio de resolución vs. búsqueda manual
- Consultas sin fuente encontrada (backlog de ingestión)
- Retención semanal de técnicos activos