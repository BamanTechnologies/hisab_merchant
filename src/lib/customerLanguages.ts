export const CUSTOMER_LANGUAGE_OPTIONS = [
  { value: "am", label: "አማርኛ" },
  { value: "en", label: "English" },
  { value: "om", label: "Afaan Oromoo" },
  { value: "ti", label: "ትግርኛ" },
] as const;

export const DEFAULT_CUSTOMER_LANGUAGE = "am";

export function normalizeCustomerLanguage(value: unknown): string {
  return typeof value === "string" &&
    CUSTOMER_LANGUAGE_OPTIONS.some((option) => option.value === value)
    ? value
    : DEFAULT_CUSTOMER_LANGUAGE;
}

export function customerLanguageLabel(value: string | null | undefined): string {
  return (
    CUSTOMER_LANGUAGE_OPTIONS.find((option) => option.value === value)?.label ??
    CUSTOMER_LANGUAGE_OPTIONS[0].label
  );
}
