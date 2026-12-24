type Cell = string | number | null | undefined;

function toCell(value: Cell): string {
  let text = value === null || value === undefined ? '' : String(value);
  // Spreadsheets run cells that start like a formula, and visitors can type some of this text.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function downloadCsv(name: string, rows: Cell[][]): void {
  const csv = rows.map((row) => row.map(toCell).join(',')).join('\r\n');
  // The byte order mark makes Excel read Urdu titles correctly.
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `giki-chronicles-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
