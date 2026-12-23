/**
 * Attributes the merchant names themselves (e.g. "Size" → "XL"), for product types without built-in
 * fields (anything but glass, brake lining and coffee tools). They're optional; the product name is not.
 */

export type AttributeRow = { id: string; key: string; value: string };

export function newAttributeRow(key = "", value = ""): AttributeRow {
  return { id: crypto.randomUUID(), key, value };
}

/** A saved product's attributes as editable rows. */
export function rowsFromAttributes(attributes: Record<string, unknown> | null | undefined): AttributeRow[] {
  return Object.entries(attributes ?? {})
    .filter(([key, value]) => key.trim() && value != null && String(value).trim() !== "")
    .map(([key, value]) => newAttributeRow(key, String(value)));
}

/**
 * The rows as `attributes`: empty rows are skipped, a name without a value is an unfinished row. A value
 * without a name, or a name used twice, is an error.
 */
export function attributesFromRows(rows: AttributeRow[]): { attributes: Record<string, string>; error: string | null } {
  const attributes: Record<string, string> = {};
  const seen = new Set<string>();
  for (const row of rows) {
    const key = row.key.trim().replace(/\s+/g, " ");
    const value = row.value.trim();
    if (!key && !value) continue;
    if (!key) return { attributes, error: "Give every attribute a name." };
    if (seen.has(key.toLowerCase())) return { attributes, error: `The attribute "${key}" is listed twice.` };
    seen.add(key.toLowerCase());
    if (value) attributes[key] = value;
  }
  return { attributes, error: null };
}
