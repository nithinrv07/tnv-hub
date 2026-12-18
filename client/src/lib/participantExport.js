
/**
 * Standardized participant export columns shared identically by Excel & PDF exports.
 * Row 1 carries the Event Title heading; Registration ID & Ticket ID are omitted.
 */
export const PARTICIPANT_EXPORT_HEADERS = [
  'S.No',
  'Attendee Type',
  'Name',
  'Category',
  'Phone Number',
  'Email ID',
  'Emergency Phone',
  'District',
  'Address',
  'Registered At',
  'Check-In Status',
  'Checked In At',
  'Checked Out',
  'Rating',
  'Feedback'
];

export function buildStandardParticipantRows(participants = []) {
  const rows = [];
  let serial = 1;

  (participants || []).forEach(reg => {
    const attList = Array.isArray(reg.attendees) && reg.attendees.length > 0
      ? reg.attendees
      : [{
          name: reg.volunteer_name,
          phone: reg.volunteer_phone,
          email: reg.volunteer_email,
          emergency_phone: reg.emergency_phone || '',
          participant_category: reg.participant_category || reg.category || '',
          is_primary: true,
          checked_in: reg.status === 'ATTENDED' || Boolean(reg.checked_in),
          checked_in_at: reg.checked_in_at || '',
          checked_out: Boolean(reg.checked_out),
          rating: reg.rating || '',
          feedback: reg.feedback || ''
        }];

    attList.forEach(att => {
      rows.push([
        String(serial++),
        att.is_primary ? 'Primary' : `Companion (${reg.volunteer_name || 'Primary'})`,
        att.name || '',
        att.participant_category || att.category || reg.participant_category || reg.category || '—',
        att.phone || reg.volunteer_phone || '',
        att.email || reg.volunteer_email || '',
        att.emergency_phone || reg.emergency_phone || '',
        reg.district || '',
        reg.address || '',
        reg.registered_at ? new Date(reg.registered_at).toLocaleString('en-IN') : '',
        att.checked_in ? 'Checked In' : 'Pending',
        att.checked_in_at ? new Date(att.checked_in_at).toLocaleString('en-IN') : '',
        att.checked_out ? 'Yes' : 'No',
        att.rating ? `${att.rating}/5` : '',
        att.feedback || ''
      ]);
    });
  });

  return rows;
}

function safeFilePrefix(evt) {
  return String(evt?.title || evt?.id || 'event')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'event';
}

export async function exportParticipantsAsExcel(evt, participants = []) {
  const XLSX = await import('xlsx');
  const rows = buildStandardParticipantRows(participants);
  if (rows.length === 0) return 0;

  const eventTitle = evt?.title || 'TNV Event Participants';
  const metaLine = [
    evt?.district ? `District: ${evt.district}` : '',
    evt?.start_date ? `Date: ${evt.start_date}` : '',
    evt?.venue ? `Venue: ${evt.venue}` : '',
    `Total Passes: ${rows.length}`
  ].filter(Boolean).join('  |  ');

  const aoa = [
    [eventTitle],
    [metaLine],
    [],
    PARTICIPANT_EXPORT_HEADERS,
    ...rows
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastCol = PARTICIPANT_EXPORT_HEADERS.length - 1;
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } }
  ];
  ws['!cols'] = [
    { wch: 6 },   // S.No
    { wch: 24 },  // Attendee Type
    { wch: 22 },  // Name
    { wch: 20 },  // Category
    { wch: 15 },  // Phone
    { wch: 26 },  // Email
    { wch: 15 },  // Emergency
    { wch: 16 },  // District
    { wch: 28 },  // Address
    { wch: 20 },  // Registered At
    { wch: 14 },  // Check-In
    { wch: 20 },  // Checked In At
    { wch: 12 },  // Checked Out
    { wch: 10 },  // Rating
    { wch: 32 }   // Feedback
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Participants');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `TNV_${safeFilePrefix(evt)}_Participants_${stamp}.xlsx`);
  return rows.length;
}

export async function exportParticipantsAsPdf(evt, participants = []) {
  const { jsPDF } = await import('jspdf');
  const rows = buildStandardParticipantRows(participants);
  if (rows.length === 0) return 0;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297
  const pageHeight = doc.internal.pageSize.getHeight(); // 210
  const margin = 8;
  const contentWidth = pageWidth - margin * 2; // 281mm

  // Sum strictly = 281mm across the 15 standardized columns
  const colWidths = [8, 18, 22, 17, 18, 28, 18, 17, 27, 19, 14, 19, 12, 11, 33];
  const eventTitle = evt?.title || 'TNV Event Participants';
  const metaLine = [
    evt?.district ? `District: ${evt.district}` : '',
    evt?.start_date ? `Date: ${evt.start_date}` : '',
    evt?.venue ? `Venue: ${evt.venue}` : '',
    `Total Participants: ${rows.length}`
  ].filter(Boolean).join('   |   ');

  const drawPageHeader = () => {
    // Row 1 Banner: Event Title heading
    doc.setFillColor(20, 83, 45);
    doc.rect(0, 0, pageWidth, 18, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(doc.splitTextToSize(eventTitle, contentWidth - 45)[0] || eventTitle, margin, 8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(250, 204, 21);
    doc.text(doc.splitTextToSize(metaLine, contentWidth - 45)[0] || metaLine, margin, 14);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(7);
    doc.text(`TNV Participant Roster  •  ${new Date().toLocaleDateString('en-GB')}`, pageWidth - margin, 11, { align: 'right' });
  };

  const drawTableHeader = (y) => {
    const headerH = 8;
    doc.setFillColor(22, 101, 52);
    doc.rect(margin, y, contentWidth, headerH, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);

    let x = margin;
    PARTICIPANT_EXPORT_HEADERS.forEach((h, i) => {
      const w = colWidths[i];
      const lines = doc.splitTextToSize(h, w - 2).slice(0, 2);
      const startY = lines.length > 1 ? y + 3.2 : y + 5;
      doc.text(lines, x + 1, startY);
      x += w;
    });
    return y + headerH;
  };

  const drawFooter = (pageNum) => {
    doc.setDrawColor(229, 231, 235);
    doc.line(margin, pageHeight - 9, pageWidth - margin, pageHeight - 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(107, 114, 128);
    doc.text('Tamil Nadu Volunteers • Official Event Participant Data Export', margin, pageHeight - 4.5);
    doc.text(`Page ${pageNum}`, pageWidth - margin, pageHeight - 4.5, { align: 'right' });
  };

  let pageNum = 1;
  drawPageHeader();
  drawFooter(pageNum);
  let y = drawTableHeader(22);
  const bottomLimit = pageHeight - 13;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);

  rows.forEach((row, rIdx) => {
    const wrappedCells = row.map((cell, cIdx) => {
      const text = String(cell ?? '');
      return doc.splitTextToSize(text, colWidths[cIdx] - 2);
    });
    const maxLines = Math.max(1, ...wrappedCells.map(c => c.length));
    const rowH = Math.max(6, maxLines * 2.7 + 2.5);

    if (y + rowH > bottomLimit) {
      doc.addPage();
      pageNum += 1;
      drawPageHeader();
      drawFooter(pageNum);
      y = drawTableHeader(22);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

    doc.setTextColor(31, 41, 55);
    let x = margin;
    wrappedCells.forEach((lines, cIdx) => {
      doc.text(lines, x + 1, y + 3.5);
      x += colWidths[cIdx];
    });

    y += rowH;
  });

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`TNV_${safeFilePrefix(evt)}_Participants_${stamp}.pdf`);
  return rows.length;
}
