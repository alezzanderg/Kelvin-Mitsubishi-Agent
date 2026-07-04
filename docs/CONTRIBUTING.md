# Contribuir

Gracias por interesarte en Kelvin. El proyecto está en **Fase 0** — el foco actual es calidad de ingestión y extracción de tablas.

## Setup de desarrollo

```bash
git clone https://github.com/<tu-usuario>/kelvin.git
cd kelvin
npm install
cp .env.example .env
```

Necesitas MongoDB Atlas, Voyage AI y (opcionalmente) Anthropic para probar la extracción con `--verify`.

## Áreas donde ayuda es bienvenida

- Mejoras al parser de PDFs y detección de secciones
- Extracción estructurada de tablas (eléctricas, cargas, compatibilidad)
- Evals de retrieval (conjunto de preguntas con respuesta conocida del manual)
- Fase 1: agente, tools y API

## Convenciones

- TypeScript estricto, ESM (`"type": "module"`)
- Scripts de ingestión en `packages/ingestion/src/`
- Commits descriptivos en español o inglés
- **No incluir** PDFs de manuales, API keys ni datos de clientes
- Las credenciales van **solo** en `.env` (gitignored). Usa `.env.example` como plantilla vacía
- Activa el hook pre-commit: `npm run setup:hooks`

## Reportar issues

Incluye:
- Modelo de equipo y manual de referencia (si aplica)
- Comando ejecutado y salida del error
- Para tablas: página, número de tabla y crop de `.cache/` si existe

## Licencia

Al contribuir, aceptas que tu código se publique bajo la [licencia MIT](../LICENSE).
