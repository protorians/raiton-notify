/**
 * Locale validation and negotiation helpers shared by templates, preferences
 * and digests. The module never depends on @raiton/i18n at runtime: hosts can
 * plug the i18n catalog through the optional module hooks.
 */

export const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-[A-Z]{2}|-\d{3})?$/
const BCP47_PATTERN = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/

export function isValidLocale(value: unknown): value is string {
  return typeof value === "string" && LOCALE_PATTERN.test(value)
}

export function normalizeLocale(value: string): string {
  return value.trim().replace(/_/g, "-")
}

export function baseLocale(locale: string): string {
  return normalizeLocale(locale).split("-")[0]!.toLowerCase()
}

/**
 * Negotiates the best locale from an ordered list of candidates. Exact
 * matches win, then the same base language, then the configured fallback.
 */
export function negotiateLocale(
  requested: string | undefined,
  available: readonly (string | undefined | null)[],
  fallback = "fr",
): string {
  const candidates = available
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map(normalizeLocale)
  const fallbackLocale = normalizeLocale(fallback)

  if (requested && requested.trim()) {
    const normalized = normalizeLocale(requested)
    if (!BCP47_PATTERN.test(normalized)) return fallbackLocale
    const exact = candidates.find(entry => entry.toLowerCase() === normalized.toLowerCase())
    if (exact) return exact
    const base = baseLocale(normalized)
    const sameLanguage = candidates.find(entry => baseLocale(entry) === base)
    if (sameLanguage) return sameLanguage
  }

  const fallbackExact = candidates.find(entry => entry.toLowerCase() === fallbackLocale.toLowerCase())
  if (fallbackExact) return fallbackExact
  const fallbackBase = candidates.find(entry => baseLocale(entry) === baseLocale(fallbackLocale))
  return fallbackBase ?? fallbackLocale
}
