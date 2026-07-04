# Guía de ingestión

El pipeline de ingestión convierte service manuals PDF en chunks vectoriales y datos estructurados listos para RAG.

## Prerrequisitos

1. Cuenta en [MongoDB Atlas](https://www.mongodb.com/atlas) con un cluster M10+ (Vector Search requiere Atlas).
2. API key de [Voyage AI](https://www.voyageai.com/).
3. PDFs oficiales de Mitsubishi Electric (obtenidos por tus propios medios — no se distribuyen con este repo).

Configura las variables en `.env` (ver `.env.example`).

## Añadir un manual

### 1. Colocar el PDF

```
packages/ingestion/manuals/raw/MI_MANUAL.pdf
```

Los archivos `.pdf` en esta carpeta están en `.gitignore`.

### 2. Registrar en el manifest

Edita `packages/ingestion/manuals/manifest.json`:

```json
{
  "manuales": [
    {
      "archivo": "MI_MANUAL.pdf",
      "titulo": "Service Manual Indoor Unit MSZ-GX Series",
      "tipo": "service_manual",
      "familia": "M-Series",
      "modelos": ["MSZ-GX09NL", "MSZ-GX12NL"],
      "refrigerante": "R454B",
      "version": "OBH950-A"
    }
  ]
}
```

**Campos:**

| Campo | Valores |
|-------|---------|
| `archivo` | Nombre del PDF (sin rutas) |
| `tipo` | `service_manual`, `installation_manual`, `technical_data_book`, `service_bulletin`, `a2l_guide` |
| `familia` | `M-Series`, `MXZ`, `P-Series`, `CITY_MULTI` |
| `modelos` | Array de modelos cubiertos por el manual |
| `refrigerante` | Ej. `R410A`, `R454B`, o `null` |
| `version` | Identificador de revisión del manual |

El manifest debe estar **sincronizado** con los PDFs en `raw/`: cada PDF necesita una entrada y viceversa. El pipeline valida esto al arrancar.

### 3. Ejecutar ingestión

```bash
npm run ingest
```

**Pasos del pipeline:**

1. Carga y valida el manifest
2. Parsea cada PDF (texto + tablas por página)
3. Chunking por sección del manual (máx. 4000 caracteres, overlap 200)
4. Genera embeddings con Voyage `voyage-3`
5. Persiste en MongoDB (`manuals` + `chunks`)
6. Crea el índice vectorial si no existe (`chunks_vector_index`, 1024 dims, cosine)

## Índice vectorial en Atlas

El pipeline crea automáticamente el índice `chunks_vector_index` en la colección `chunks`. Si lo creas manualmente en Atlas UI:

- **Type:** Vector Search
- **Field:** `embedding`
- **Dimensions:** 1024
- **Similarity:** cosine

## Scripts de depuración

### Inspeccionar parseo de un PDF

```bash
npm run debug:parse -- OBH950A.pdf
```

Muestra páginas, secciones detectadas y tablas encontradas.

### Búsqueda vectorial

```bash
npm run debug:search -- "procedimiento test run dip switch"
```

Ejecuta `$vectorSearch` sobre la colección `chunks` y muestra los 5 mejores resultados con score, sección y página.

### Verificar MongoDB

```bash
npm run debug:mongo
```

Comprueba conexión, colecciones e índice vectorial.

## Extracción de tablas de compatibilidad

Para manuales MXZ con matrices indoor/outdoor:

```bash
# Rango de páginas
npm run extract:vision -- M_MXZ-NA4_SERVICE_.pdf --pages 4-7 --type compatibility

# Una página y tabla específica
npm run extract:vision -- M_MXZ-NA4_SERVICE_.pdf --page 4 --table 1 --type compatibility

# Con verificación cruzada Anthropic (requiere ANTHROPIC_API_KEY)
npm run extract:vision -- M_MXZ-NA4_SERVICE_.pdf --pages 4-7 --type compatibility --verify
```

**Flujo:**

1. Detecta tablas en la capa de texto del PDF (determinístico)
2. Recorta cada tabla como imagen PNG
3. Extrae filas de unidades interiores y capacidades compatibles
4. Guarda JSON en `packages/ingestion/manuals/review/`

Ejemplo de salida en `manuals/review/` (incluido en el repo como referencia):

```json
{
  "manual_id": "e98a36b1493a",
  "archivo": "M_MXZ-NA4_SERVICE_.pdf",
  "tablas": [
    {
      "modelo_unidad_exterior": "MXZ-2C20NA2-U1/U4",
      "filas": [
        {
          "tipo_unidad": "Wall mounted",
          "modelo_interior": "MSZ-FH**NA2",
          "capacidades_compatibles": ["06", "09", "12", "15"]
        }
      ]
    }
  ]
}
```

### Smoke test de visión

```bash
npm run smoke:vision --workspace @kelvin/ingestion
```

## Chunking: reglas

- Solo el **texto narrativo** se chunka (`ParsedPage.texto`).
- Las **tablas** van al pipeline estructurado (`extract-specs.ts` → colección `specs`), no al RAG narrativo.
- Las secciones se detectan por encabezados del manual (patrones Mitsubishi: MAYÚSCULAS, numeración).
- Secciones largas se subdividen respetando overlap y metadata de sección/página.

## Versionado de manuales

Cada manual recibe un `manualId` determinístico (hash del contenido del PDF). Si actualizas un PDF:

1. Reemplaza el archivo en `raw/`
2. Actualiza `version` en el manifest
3. Re-ejecuta `npm run ingest` — sobrescribe chunks del manual anterior

## Troubleshooting

| Error | Causa probable |
|-------|----------------|
| `Manifest desincronizado` | PDF en `raw/` sin entrada en manifest, o al revés |
| `VOYAGE_API_KEY is required` | Falta `.env` o variable vacía |
| `listSearchIndexes` no soportado | Driver antiguo o MongoDB local sin Atlas Vector Search |
| Tablas con filas `dudoso: true` | Marca ambigua en el PDF — revisar crop en `.cache/pages/` |

Los recortes de depuración se guardan en `packages/ingestion/.cache/` (gitignored).
