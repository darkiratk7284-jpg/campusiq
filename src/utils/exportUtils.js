/**
 * Export utilities: Print, Excel (.xlsx via OOXML Store ZIP), and PDF (pure-JS PDF 1.4).
 * Zero external dependencies required; works offline and produces valid binary .xlsx and .pdf files.
 */

function escapeXml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes =
      file.data instanceof Uint8Array ? file.data : encoder.encode(file.data);
    const crc = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // Store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localParts.push(local, dataBytes);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const allParts = [...localParts, ...centralParts, eocd];
  const totalLength = allParts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(totalLength);
  let pos = 0;
  for (const part of allParts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function colLetter(index) {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Export tabular data to a genuine .xlsx workbook.
 */
export function exportToExcel({ fileName = "campusiq-report.xlsx", sheetName = "Report", columns, rows }) {
  const safeSheet = sheetName.replace(/[\\/*?:[\]]/g, "").slice(0, 31) || "Report";
  const allRows = [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => r[c.key] ?? ""))];

  const sheetRowsXml = allRows
    .map((row, rIdx) => {
      const cellsXml = row
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          if (typeof val === "number" && Number.isFinite(val) && rIdx > 0) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join("");

  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${sheetRowsXml}</sheetData>` +
    `</worksheet>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="${escapeXml(safeSheet)}" sheetId="1" r:id="rId1"/></sheets>` +
    `</workbook>`;

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const wbRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `</Relationships>`;

  const zipBytes = buildZip([
    { name: "[Content_Types].xml", data: contentTypesXml },
    { name: "_rels/.rels", data: rootRelsXml },
    { name: "xl/workbook.xml", data: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", data: wbRelsXml },
    { name: "xl/worksheets/sheet1.xml", data: sheetXml },
  ]);

  const finalName = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
  const blob = new Blob([zipBytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, finalName);
}

function pdfEscape(str) {
  return String(str ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

/**
 * Export tabular report to a multi-page PDF document (Letter landscape/portrait auto-fitted).
 */
export function exportToPdf({
  fileName = "campusiq-report.pdf",
  title = "CampusIQ Report",
  subtitle = "",
  columns,
  rows,
}) {
  const pageWidth = 842; // A4 Landscape
  const pageHeight = 595;
  const margin = 36;
  const usableWidth = pageWidth - margin * 2;
  const colWidth = usableWidth / Math.max(1, columns.length);
  const rowHeight = 18;
  const rowsPerPage = 23;

  const pages = [];
  const totalPages = Math.max(1, Math.ceil(rows.length / rowsPerPage));

  for (let p = 0; p < totalPages; p++) {
    const slice = rows.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    const cmds = [];

    // Header
    cmds.push("BT");
    cmds.push("/F2 14 Tf");
    cmds.push(`1 0 0 1 ${margin} ${pageHeight - 38} Tm`);
    cmds.push(`(${pdfEscape(title)}) Tj`);
    cmds.push("ET");

    if (subtitle) {
      cmds.push("BT");
      cmds.push("/F1 9 Tf");
      cmds.push(`1 0 0 1 ${margin} ${pageHeight - 54} Tm`);
      cmds.push(`(${pdfEscape(subtitle)}) Tj`);
      cmds.push("ET");
    }

    // Column Header background
    const headerY = pageHeight - 82;
    cmds.push("0.12 0.24 0.48 rg");
    cmds.push(`${margin} ${headerY} ${usableWidth} ${rowHeight} re f`);
    cmds.push("1 1 1 rg");

    columns.forEach((col, i) => {
      const x = margin + i * colWidth + 4;
      const maxChars = Math.max(6, Math.floor((colWidth - 8) / 5.2));
      const label = String(col.label).slice(0, maxChars);
      cmds.push("BT");
      cmds.push("/F2 8 Tf");
      cmds.push(`1 0 0 1 ${x.toFixed(1)} ${headerY + 5} Tm`);
      cmds.push(`(${pdfEscape(label)}) Tj`);
      cmds.push("ET");
    });

    // Data rows
    slice.forEach((row, rIdx) => {
      const y = headerY - (rIdx + 1) * rowHeight;
      if (rIdx % 2 === 1) {
        cmds.push("0.96 0.97 0.99 rg");
        cmds.push(`${margin} ${y} ${usableWidth} ${rowHeight} re f`);
      }
      cmds.push("0.1 0.14 0.2 rg");
      columns.forEach((col, i) => {
        const x = margin + i * colWidth + 4;
        const maxChars = Math.max(6, Math.floor((colWidth - 8) / 4.8));
        const text = String(row[col.key] ?? "—").slice(0, maxChars);
        cmds.push("BT");
        cmds.push("/F1 8 Tf");
        cmds.push(`1 0 0 1 ${x.toFixed(1)} ${y + 5} Tm`);
        cmds.push(`(${pdfEscape(text)}) Tj`);
        cmds.push("ET");
      });
    });

    // Footer
    cmds.push("0.45 0.5 0.58 rg");
    cmds.push("BT");
    cmds.push("/F1 8 Tf");
    cmds.push(`1 0 0 1 ${margin} 22 Tm`);
    cmds.push(`(Generated by CampusIQ on ${pdfEscape(new Date().toLocaleString())} | Page ${p + 1} of ${totalPages}) Tj`);
    cmds.push("ET");

    pages.push(cmds.join("\n"));
  }

  // Build PDF objects
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  const pagesObjId = addObj(""); // placeholder

  const pageIds = [];
  for (const content of pages) {
    const contentId = addObj(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesObjId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const finalName = fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`;
  const blob = new Blob([pdf], { type: "application/pdf" });
  triggerDownload(blob, finalName);
}

/**
 * Trigger browser print for the active view or printable section.
 */
export function printCurrentReport() {
  window.print();
}
