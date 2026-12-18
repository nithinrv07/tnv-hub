
/**
 * Compiles a comprehensive TNV Event Completion Report into a clean, print-ready A4 PDF.
 * Wraps all text columns strictly within bounds and uses Latin-1/ASCII-safe typography
 * so long names, departments, ratings, and feedback never overflow or collide.
 */
export async function generateEventReportPdf({ event, report }) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2; // 182mm
  const bottomMargin = 16;

  function drawHeader() {
    doc.setFillColor(20, 83, 45);
    doc.rect(0, 0, pageWidth, 22, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('TAMIL NADU VOLUNTEERS (TNV)', margin, 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(250, 204, 21);
    doc.text('OFFICIAL FIELD DRIVE COMPLETION REPORT', margin, 17);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    const dateStr = new Date().toLocaleDateString('en-GB');
    doc.text(`Generated: ${dateStr}`, pageWidth - margin, 14, { align: 'right' });
  }

  function drawFooter(pageNo) {
    doc.setDrawColor(229, 231, 235);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text('Tamil Nadu Volunteers - State Headquarters, Chennai - www.tamilnaduvolunteers.org', margin, pageHeight - 7);
    doc.text(`Page ${pageNo}`, pageWidth - margin, pageHeight - 7, { align: 'right' });
  }

  let y = 30;
  function ensureSpace(neededHeight) {
    if (y + neededHeight > pageHeight - bottomMargin) {
      drawFooter(doc.internal.getNumberOfPages());
      doc.addPage();
      drawHeader();
      y = 30;
      return true;
    }
    return false;
  }

  drawHeader();

  // Event Title Banner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(31, 41, 55);
  const titleLines = doc.splitTextToSize(String(event?.title || 'Civic Action Drive'), contentWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 6.5 + 3;

  // Event Details 3-Column Grid (wrapped inside exact column widths so long values never overflow)
  const colGap = 4;
  const colW = (contentWidth - colGap * 2 - 8) / 3; // ~55.3mm per column
  const colXs = [
    margin + 4,
    margin + 4 + colW + colGap,
    margin + 4 + (colW + colGap) * 2
  ];

  const metrics = report?.metrics || {};
  const row1Values = [
    `${event?.district || 'Statewide'} - ${event?.venue || 'TNV Center'}`,
    `${event?.start_date || 'N/A'} (${event?.start_time || '09:00'} - ${event?.end_time || '17:00'})`,
    event?.department || event?.wing || 'Operations Wing'
  ];
  const row2Values = [
    event?.organizer_name || 'TNV District Lead',
    `${metrics.checked_in || 0} Checked-In / ${metrics.total_registered || 0} Registered`,
    report?.submitted_by || 'Event Organiser'
  ];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  const r1Wrapped = row1Values.map(v => doc.splitTextToSize(String(v || 'N/A'), colW));
  const r2Wrapped = row2Values.map(v => doc.splitTextToSize(String(v || 'N/A'), colW));
  const r1Lines = Math.max(1, ...r1Wrapped.map(l => l.length));
  const r2Lines = Math.max(1, ...r2Wrapped.map(l => l.length));

  const lineH = 3.8;
  const row1BlockH = 5 + r1Lines * lineH;
  const row2BlockH = 5 + r2Lines * lineH;
  const boxH = 5 + row1BlockH + 4 + row2BlockH + 4;

  ensureSpace(boxH + 4);
  doc.setFillColor(249, 250, 251);
  doc.setDrawColor(209, 213, 219);
  doc.roundedRect(margin, y, contentWidth, boxH, 2, 2, 'FD');

  const r1Labels = ['District / Location:', 'Date & Time:', 'Department / Wing:'];
  const r2Labels = ['Lead Organiser:', 'Attendance Summary:', 'Report Submitter:'];

  const row1Y = y + 6;
  r1Labels.forEach((lbl, i) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(107, 114, 128);
    doc.text(lbl, colXs[i], row1Y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(17, 24, 39);
    doc.text(r1Wrapped[i], colXs[i], row1Y + 4.3);
  });

  const row2Y = row1Y + 4.3 + r1Lines * lineH + 3.5;
  r2Labels.forEach((lbl, i) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(107, 114, 128);
    doc.text(lbl, colXs[i], row2Y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(20, 83, 45);
    doc.text(r2Wrapped[i], colXs[i], row2Y + 4.3);
  });

  y += boxH + 7;

  // Organisers
  if (Array.isArray(event?.organisers) && event.organisers.length > 0) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 83, 45);
    doc.text('Official Event Organisers', margin, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(55, 65, 81);
    event.organisers.forEach(org => {
      const text = `- ${org.name || 'Organiser'} (${org.designation || 'Coordinator'}) - Contact: ${org.phone || 'N/A'}`;
      const lines = doc.splitTextToSize(text, contentWidth - 4);
      ensureSpace(lines.length * 4.2 + 2);
      doc.text(lines, margin + 2, y);
      y += lines.length * 4.2 + 1;
    });
    y += 3;
  }

  // Distinguished Guests
  if (Array.isArray(event?.guests) && event.guests.length > 0) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 83, 45);
    doc.text('Distinguished Guests', margin, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(55, 65, 81);
    event.guests.forEach(gst => {
      const text = `- ${gst.name} - ${gst.designation}${gst.organization ? ` (${gst.organization})` : ''}`;
      const lines = doc.splitTextToSize(text, contentWidth - 4);
      ensureSpace(lines.length * 4.2 + 2);
      doc.text(lines, margin + 2, y);
      y += lines.length * 4.2 + 1;
    });
    y += 3;
  }

  // Narrative Overview
  ensureSpace(16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(20, 83, 45);
  doc.text('Executive Overview & Field Outcomes', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(55, 65, 81);
  const overviewText = String(report?.overview || event?.description || 'The field drive was successfully executed.');
  const overviewLines = doc.splitTextToSize(overviewText, contentWidth);
  overviewLines.forEach(line => {
    ensureSpace(5);
    doc.text(line, margin, y);
    y += 4.3;
  });
  y += 5;

  // 4 Event Photos (2x2 Grid)
  const photos = Array.isArray(report?.photos) ? report.photos.filter(Boolean) : [];
  if (photos.length > 0) {
    ensureSpace(58);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 83, 45);
    doc.text(`Event Photo Documentation (${photos.length} Photos)`, margin, y);
    y += 5;

    const imgW = (contentWidth - 6) / 2;
    const imgH = 42;
    const count = Math.min(4, photos.length);

    for (let row = 0; row < Math.ceil(count / 2); row++) {
      ensureSpace(imgH + 6);
      for (let col = 0; col < 2; col++) {
        const i = row * 2 + col;
        if (i >= count) break;
        const posX = margin + col * (imgW + 6);
        try {
          const photoStr = String(photos[i] || '');
          const isPng = photoStr.includes('image/png');
          doc.addImage(photos[i], isPng ? 'PNG' : 'JPEG', posX, y, imgW, imgH);
        } catch (_e1) {
          try {
            doc.addImage(photos[i], posX, y, imgW, imgH);
          } catch (_e2) {
            doc.setFillColor(243, 244, 246);
            doc.roundedRect(posX, y, imgW, imgH, 1, 1, 'F');
            doc.setFontSize(7.5);
            doc.setTextColor(156, 163, 175);
            doc.text(`[Photo ${i + 1}]`, posX + imgW / 2, y + imgH / 2, { align: 'center' });
          }
        }
      }
      y += imgH + 4;
    }
    y += 3;
  }

  // Verified Attendees & Feedback Roster Table
  // Column widths sum to contentWidth = 182mm exactly
  const colDefs = [
    { label: 'Participant Name', width: 46 },
    { label: 'Phone', width: 30 },
    { label: 'Check-in', width: 22 },
    { label: 'Checkout / Rating', width: 36 },
    { label: 'Feedback', width: 48 }
  ];

  const drawRosterHeader = () => {
    const hdrH = 7;
    doc.setFillColor(20, 83, 45);
    doc.rect(margin, y, contentWidth, hdrH, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    let x = margin;
    colDefs.forEach(c => {
      doc.text(c.label, x + 2, y + 4.7);
      x += c.width;
    });
    y += hdrH;
  };

  const attendees = Array.isArray(report?.attendees) ? report.attendees : [];
  if (attendees.length > 0) {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 83, 45);
    doc.text(`Verified Attendees & Feedback Roster (${attendees.length} participants)`, margin, y);
    y += 5;

    drawRosterHeader();

    attendees.forEach((att, idx) => {
      const cells = [
        String(att.name || 'Volunteer'),
        String(att.phone || 'N/A'),
        att.checked_in ? 'Present' : 'Absent',
        att.checked_out ? `Checked Out (${att.rating || 5}/5)` : 'Pending',
        String(att.feedback || '-')
      ];

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      const wrappedCells = cells.map((val, cIdx) =>
        doc.splitTextToSize(val, colDefs[cIdx].width - 4)
      );
      const maxLines = Math.max(1, ...wrappedCells.map(l => l.length));
      const rowH = Math.max(6, maxLines * 3.4 + 2.6);

      if (ensureSpace(rowH)) {
        drawRosterHeader();
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(229, 231, 235);
      doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

      doc.setTextColor(17, 24, 39);
      let x = margin;
      wrappedCells.forEach((lines, cIdx) => {
        doc.text(lines, x + 2, y + 3.9);
        x += colDefs[cIdx].width;
      });

      y += rowH;
    });
  }

  drawFooter(doc.internal.getNumberOfPages());
  return doc;
}
