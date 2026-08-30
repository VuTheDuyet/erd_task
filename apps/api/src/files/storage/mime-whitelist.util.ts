// Parses the comma-separated STORAGE_ALLOWED_MIME_TYPES env value.
export function parseAllowedMimeTypes(csv: string): string[] {
  return csv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isAllowedMimeType(mimeType: string, allowed: string[]): boolean {
  return allowed.includes(mimeType);
}
