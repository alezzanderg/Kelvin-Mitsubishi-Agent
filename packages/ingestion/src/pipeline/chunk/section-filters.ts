/** Línea que es solo un número de página suelto */
export function isOnlyPageNumber(line: string): boolean {
  return /^\d{1,3}$/.test(line.trim());
}

/** Filas de tabla u otros datos mayormente numéricos */
export function isMostlyNumeric(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return true;
  }

  const digitCount = (trimmed.match(/\d/g) ?? []).length;
  return digitCount / trimmed.length > 0.5;
}

/** Unidades de medida sueltas típicas de tablas y specs eléctricos */
export function hasLooseMeasurementUnits(line: string): boolean {
  return (
    /(?:\d\s*)?Ω\b/.test(line) ||
    /\bV\s*DC\b/i.test(line) ||
    /\b\d+\s*×\s*\d+\s*mm\b/i.test(line) ||
    /\b\d+(?:\.\d+)?\s*mm\b/i.test(line) ||
    /\b\d+\s*Hz\b/i.test(line) ||
    /\b\d+\s*[–-]\s*\d+\s*Ω\b/.test(line)
  );
}

export function shouldIgnoreAsSectionHeader(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return true;
  }
  return isOnlyPageNumber(trimmed) || isMostlyNumeric(trimmed) || hasLooseMeasurementUnits(trimmed);
}

export function alphabeticRatio(text: string): number {
  const letters = (text.match(/[a-zA-ZÀ-ÿ]/g) ?? []).length;
  const alphanumeric = (text.match(/[a-zA-ZÀ-ÿ0-9]/g) ?? []).length;
  if (alphanumeric === 0) {
    return 0;
  }
  return letters / alphanumeric;
}

/** Proporción de letras en mayúsculas — subsecciones Mitsubishi reales van en CAPS */
export function uppercaseLetterRatio(text: string): number {
  const letters = text.match(/[a-zA-ZÀ-ÿ]/g) ?? [];
  if (letters.length === 0) {
    return 0;
  }
  const uppercaseCount = letters.filter(
    (char) => char === char.toUpperCase() && char !== char.toLowerCase(),
  ).length;
  return uppercaseCount / letters.length;
}

/** Referencias cruzadas dentro del cuerpo del manual (ej. "see Fig. 3.)"), no encabezados reales */
export function isCrossReferenceTitle(titulo: string): boolean {
  return titulo.trim().endsWith(".)");
}

export function isPredominantlyUppercase(titulo: string, threshold = 0.7): boolean {
  return uppercaseLetterRatio(titulo) >= threshold;
}
