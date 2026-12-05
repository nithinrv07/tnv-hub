export function drawEventPass(ctx, template, qr, { eventTitle, name, mobile, members }) {
  const W = 896, H = 1172;
  ctx.drawImage(template, 0, 0, W, H);
  ctx.fillStyle = '#14533a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const font = (s) => `bold ${s}px "Plus Jakarta Sans", "Noto Sans Tamil", sans-serif`;

  // Wrap text, shrinking the font until it fits
  const fit = (text, maxW, size, maxLines) => {
    for (; size >= 16; size -= 2) {
      ctx.font = font(size);
      const lines = [''];
      for (const word of String(text).trim().split(/\s+/)) {
        const last = lines[lines.length - 1];
        const next = last ? `${last} ${word}` : word;
        if (last && ctx.measureText(next).width > maxW) lines.push(word);
        else lines[lines.length - 1] = next;
      }
      if (lines.length <= maxLines && lines.every(l => ctx.measureText(l).width <= maxW)) return { lines, size };
    }
    return { lines: [String(text)], size: 16 };
  };
  const write = (text, x, cy, maxW, size, maxLines = 1) => {
    const f = fit(text, maxW, size, maxLines);
    const gap = f.size * 1.2;
    f.lines.forEach((l, i) => ctx.fillText(l, x, cy + (i - (f.lines.length - 1) / 2) * gap, maxW));
  };

  write(eventTitle, 460, 392, 760, 46, 2);        // title box
  ctx.drawImage(qr, 270, 527, 356, 356);          // QR box
  ctx.textAlign = 'left';
  write(name, 185, 990, 520, 44);                 // next to the person icon
  if (mobile) write(`Mobile: ${mobile}`, 185, 1046, 460, 30);
  if (members !== null) write(`Accompanying Members: ${members}`, 185, 1090, 430, 30);
}

const load = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not load pass image'));
  img.src = src;
});

export async function composeEventPass({ qrDataUrl, ...details }) {
  const [template, qr] = await Promise.all([
    load('/id-card/event-pass-template.png'),
    load(qrDataUrl)
  ]);
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 896;
  canvas.height = 1172;
  drawEventPass(canvas.getContext('2d'), template, qr, details);
  return canvas.toDataURL('image/png');
}
