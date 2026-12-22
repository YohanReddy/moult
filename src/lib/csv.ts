/** One CSV field. Text a spreadsheet would run as a formula gets a leading apostrophe. */
function field(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const toCsv = (rows: string[][]) => rows.map((row) => `${row.map(field).join(",")}\r\n`).join("");
