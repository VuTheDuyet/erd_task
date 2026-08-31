// Minimal CSV serializer — no external dependency needed for the
// row shapes reports produce here. Quotes a field only when it contains
// a comma, quote, or newline (RFC 4180), doubling any embedded quotes.
export function toCsv(rows: Record<string, string | number>[]): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0] as Record<string, string | number>);
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvField(row[h])).join(','));
  }
  return lines.join('\n');
}

function escapeCsvField(value: string | number | undefined): string {
  const str = String(value ?? '');
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
