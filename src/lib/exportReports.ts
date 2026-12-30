import { jsPDF } from 'jspdf';
import type { VoteReceipt, VoterRecord } from '../types/election';

export function exportReportPdf(title: string, subtitle: string, headers: string[], rows: (string | number)[][], filename: string) {
  const doc = new jsPDF({ orientation: headers.length > 5 ? 'landscape' : 'portrait' });
  doc.setFontSize(16);
  doc.text('CivicBallot Official Report', 14, 18);
  doc.setFontSize(12);
  doc.text(title, 14, 26);
  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text(`${subtitle} · Generated ${new Date().toLocaleString()}`, 14, 32);
  doc.setTextColor(15);

  let y = 42;
  const pageWidth = doc.internal.pageSize.getWidth();
  const colWidth = (pageWidth - 28) / Math.max(1, headers.length);

  doc.setFontSize(9);
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y - 5, pageWidth - 28, 8, 'F');
  headers.forEach((h, i) => {
    doc.text(String(h).slice(0, 24), 16 + i * colWidth, y);
  });
  y += 8;

  rows.forEach((row) => {
    if (y > doc.internal.pageSize.getHeight() - 18) {
      doc.addPage();
      y = 20;
    }
    row.forEach((cell, i) => {
      doc.text(String(cell ?? '').slice(0, 28), 16 + i * colWidth, y);
    });
    y += 7;
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function exportReceiptPdf(receipt: VoteReceipt) {
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.text('CivicBallot — Official Vote Receipt', 14, 22);
  doc.setFontSize(11);
  doc.text(`Election: ${receipt.electionTitle}`, 14, 34);
  doc.text(`Cast At: ${new Date(receipt.castAt).toLocaleString()}`, 14, 42);
  doc.setFontSize(9);
  doc.text(`Verification Hash: ${receipt.receiptHash}`, 14, 50);

  let y = 64;
  doc.setFontSize(11);
  doc.text('Recorded Ballot Summary (Anonymous Verification):', 14, y);
  y += 10;

  doc.setFontSize(10);
  receipt.selectionsSummary.forEach((item) => {
    if (y > 270) {
      doc.addPage();
      y = 20;
    }
    doc.text(`${item.positionTitle}: ${item.candidateNames.length ? item.candidateNames.join(', ') : 'Abstained'}`, 16, y);
    y += 8;
  });

  doc.save(`vote-receipt-${receipt.receiptHash.slice(0, 10)}.pdf`);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSpreadsheetFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function exportReportExcel(
  sheets: { name: string; rows: Record<string, string | number | boolean | undefined>[] }[],
  filename: string,
) {
  const worksheetsXml = sheets
    .map((sheet) => {
      const safeName = escapeXml(
        (sheet.name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet',
      );
      const rows = sheet.rows.length ? sheet.rows : [{ Info: 'No records' }];
      const headers = Array.from(
        rows.reduce((set, row) => {
          Object.keys(row).forEach((k) => set.add(k));
          return set;
        }, new Set<string>()),
      );

      const headerRowXml = `<Row ss:StyleID="Header">${headers
        .map(
          (h) =>
            `<Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetFormula(String(h)))}</Data></Cell>`,
        )
        .join('')}</Row>`;

      const dataRowsXml = rows
        .map((row) => {
          const cells = headers
            .map((h) => {
              const raw = row[h];
              if (typeof raw === 'number' && Number.isFinite(raw)) {
                return `<Cell><Data ss:Type="Number">${raw}</Data></Cell>`;
              }
              const str = sanitizeSpreadsheetFormula(String(raw ?? ''));
              return `<Cell><Data ss:Type="String">${escapeXml(str)}</Data></Cell>`;
            })
            .join('');
          return `<Row>${cells}</Row>`;
        })
        .join('');

      return `<Worksheet ss:Name="${safeName}"><Table>${headerRowXml}${dataRowsXml}</Table></Worksheet>`;
    })
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#0F172A"/>
   <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 ${worksheetsXml}
</Workbook>`;

  const targetName = filename.replace(/\.xlsx$/i, '.xls');
  const finalName = targetName.endsWith('.xls') ? targetName : `${targetName}.xls`;
  const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportVotersCsv(voters: VoterRecord[], filename = 'civicballot-voters.csv') {
  const headers = ['VoterNumber', 'FullName', 'OrganizationId', 'ElectionId', 'ApprovalStatus', 'QrToken', 'RegisteredAt'];
  const escape = (val: string) => `"${sanitizeSpreadsheetFormula(String(val ?? '')).replace(/"/g, '""')}"`;
  const lines = [
    headers.join(','),
    ...voters.map((v) =>
      [
        escape(v.voterNumber),
        escape(v.fullName),
        escape(v.organizationId),
        escape(v.electionId),
        escape(v.approvalStatus),
        escape(v.qrToken || ''),
        escape(v.registeredAt || ''),
      ].join(','),
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function parseVoterCsv(csvText: string): { fullName: string; voterNumber?: string }[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstLower = lines[0]!.toLowerCase();
  const startIdx = firstLower.includes('name') || firstLower.includes('voter') ? 1 : 0;

  return lines.slice(startIdx).map((line) => {
    const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
    if (cols.length >= 2 && /^VTR-/i.test(cols[0]!)) {
      return { voterNumber: cols[0], fullName: cols[1] || 'Registered Voter' };
    }
    return { fullName: cols[0] || 'Registered Voter', voterNumber: cols[1] || undefined };
  });
}
