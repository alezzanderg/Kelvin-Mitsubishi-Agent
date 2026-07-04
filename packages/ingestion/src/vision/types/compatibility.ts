import { z } from "zod";

/** Fila ancla presente en todas las tablas de compatibilidad MXZ de este manual */
export const REQUIRED_ANCHOR_ROW = "MSZ-FH**NA2";

/** Códigos de modelo interior; admite comodines (*) p. ej. MSZ-GL**NA-U1 */
export const ModeloInteriorSchema = z.string().min(1);

function validateUniqueCapacidades(
  capacidades: string[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();

  for (const capacidad of capacidades) {
    if (seen.has(capacidad)) {
      ctx.addIssue({
        code: "custom",
        message:
          `capacidades_compatibles contiene valor duplicado "${capacidad}". ` +
          "Cada capacidad debe aparecer como máximo una vez por fila.",
      });
      return;
    }
    seen.add(capacidad);
  }
}

export const CompatibilityRowSchema = z
  .object({
    tipo_unidad: z.string().min(1),
    modelo_interior: ModeloInteriorSchema,
    capacidades_compatibles: z.array(z.string().min(1)),
    dudoso: z.boolean().optional(),
    motivo_duda: z.string().optional(),
  })
  .superRefine((row, ctx) => {
    validateUniqueCapacidades(row.capacidades_compatibles, ctx);
  });

function validateUniqueModeloInterior(
  filas: z.infer<typeof CompatibilityRowSchema>[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Map<string, number>();

  for (let index = 0; index < filas.length; index++) {
    const modelo = filas[index]?.modelo_interior;
    if (!modelo) {
      continue;
    }

    const previousIndex = seen.get(modelo);
    if (previousIndex !== undefined) {
      ctx.addIssue({
        code: "custom",
        message:
          `modelo_interior duplicado "${modelo}" (filas ${String(previousIndex + 1)} y ${String(index + 1)}). ` +
          "Cada modelo interior debe aparecer una sola vez por tabla.",
      });
    } else {
      seen.set(modelo, index);
    }
  }
}

function validateAnchorRow(
  filas: z.infer<typeof CompatibilityRowSchema>[],
  ctx: z.RefinementCtx,
): void {
  const hasAnchor = filas.some((fila) => fila.modelo_interior === REQUIRED_ANCHOR_ROW);
  if (!hasAnchor) {
    ctx.addIssue({
      code: "custom",
      message:
        `Falta la fila ancla "${REQUIRED_ANCHOR_ROW}". ` +
        "Todas las tablas de este manual la incluyen; su ausencia indica que el recorte cortó filas.",
    });
  }
}

export const CompatibilityTableSchema = z
  .object({
    modelo_unidad_exterior: z
      .string()
      .min(1)
      .regex(/^MXZ-/i, "modelo_unidad_exterior debe provenir del encabezado <MXZ-...>"),
    filas: z.array(CompatibilityRowSchema),
  })
  .superRefine((table, ctx) => {
    validateUniqueModeloInterior(table.filas, ctx);
    validateAnchorRow(table.filas, ctx);
  });

export const NormalizedBBoxSchema = z.object({
  x0: z.number().min(0).max(1),
  y0: z.number().min(0).max(1),
  x1: z.number().min(0).max(1),
  y1: z.number().min(0).max(1),
});

/** Respuesta de visión por recorte: el modelo exterior viene confirmado del texto y solo se hace eco */
export const SingleTableVisionResponseSchema = CompatibilityTableSchema;

export const CompatibilityPageSchema = z.object({
  pagina: z.number().int().positive(),
  tablas: z.array(CompatibilityTableSchema),
});

export const CompatibilityEntrySchema = CompatibilityTableSchema.extend({
  pagina: z.number().int().positive(),
});

export const CompatibilityReviewSchema = z.object({
  manual_id: z.string().min(1),
  archivo: z.string().min(1),
  paginas: z.array(z.number().int().positive()),
  extracted_at: z.iso.datetime(),
  tablas: z.array(CompatibilityEntrySchema),
});

export type CompatibilityRow = z.infer<typeof CompatibilityRowSchema>;
export type CompatibilityTable = z.infer<typeof CompatibilityTableSchema>;
export type CompatibilityPage = z.infer<typeof CompatibilityPageSchema>;
export type CompatibilityEntry = z.infer<typeof CompatibilityEntrySchema>;
export type CompatibilityReview = z.infer<typeof CompatibilityReviewSchema>;
export type NormalizedBBox = z.infer<typeof NormalizedBBoxSchema>;

export function findOutdoorModelDuplicates(
  tablas: Array<{ modelo_unidad_exterior: string }>,
): { indices: number[]; message: string } | null {
  const byModel = new Map<string, number[]>();

  for (let index = 0; index < tablas.length; index++) {
    const modelo = tablas[index]?.modelo_unidad_exterior;
    if (!modelo) {
      continue;
    }
    const indices = byModel.get(modelo) ?? [];
    indices.push(index);
    byModel.set(modelo, indices);
  }

  for (const [modelo, indices] of byModel) {
    if (indices.length > 1) {
      const labels = indices.map((i) => String(i + 1)).join(" y ");
      return {
        indices,
        message:
          `modelo_unidad_exterior duplicado "${modelo}" en tablas ${labels} ` +
          "de la misma página. Cada tabla debe tener un modelo exterior distinto.",
      };
    }
  }

  return null;
}
