/** Small CSV reader and writer. Fields that need it are quoted. No multiline fields. */

export function escapeCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function writeCsv(headers: string[], rows: string[][]): string {
  const lines = [headers.join(",")];
  for (const row of rows) {
    if (row.length !== headers.length) {
      throw new Error(`CSV row has ${row.length} cells, expected ${headers.length}`);
    }
    lines.push(row.map(escapeCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export function parseCsv(text: string): Record<string, string>[] {
  const rows = parseRows(text);
  if (rows.length === 0) return [];
  const headers = rows[0];
  if (headers.length === 0 || headers.some((header) => !header)) {
    throw new Error("CSV header is empty");
  }
  return rows.slice(1).filter((row) => row.some((cell) => cell !== "")).map((row, index) => {
    if (row.length !== headers.length) {
      throw new Error(`CSV line ${index + 2} has ${row.length} cells, expected ${headers.length}`);
    }
    const record: Record<string, string> = {};
    headers.forEach((header, cell) => {
      record[header] = row[cell];
    });
    return record;
  });
}

function parseRows(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (inQuotes) throw new Error("CSV has an unterminated quote");
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((parsed) => !(parsed.length === 1 && parsed[0] === ""));
}
