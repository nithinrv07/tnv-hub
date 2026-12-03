// Reads an image file and returns a smaller data URL (keeps the aspect ratio).
// PNG keeps transparency, which logos often need; photos use JPEG.
export function compressImage(file, { maxWidth = 480, maxHeight = 600, type = 'image/jpeg', quality = 0.88 } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.onload = event => {
      const img = new Image();
      img.onerror = () => reject(new Error('This file is not an image we can read.'));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxWidth || h > maxHeight) {
          const ratio = Math.min(maxWidth / w, maxHeight / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL(type, quality));
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// Extract Google Drive file ID from common share/view/open/uc/thumbnail/lh3 URLs
export function extractGoogleDriveFileId(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:')) return null;

  const fileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch) return fileMatch[1];

  const lh3Match = trimmed.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i);
  if (lh3Match) return lh3Match[1];

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.includes('drive.google.com') || parsed.hostname.includes('docs.google.com')) {
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) return idParam;
    }
  } catch (_e) {}

  return null;
}

// Convert public Google Drive share links into direct embeddable image URLs
export function normalizeEventImageUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  const fileId = extractGoogleDriveFileId(trimmed);
  if (fileId) {
    return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`;
  }
  return trimmed;
}

export function getGoogleDriveFallbackUrl(url) {
  const fileId = extractGoogleDriveFileId(url);
  if (!fileId) return null;
  if (String(url).includes('lh3.googleusercontent.com')) {
    return `https://drive.google.com/uc?export=view&id=${fileId}`;
  }
  return `https://lh3.googleusercontent.com/d/${fileId}`;
}

export function handleEventImageError(e, originalSrc) {
  const img = e?.currentTarget;
  if (!img) return;
  const step = Number(img.dataset.fallbackStep || '0');
  const fileId = extractGoogleDriveFileId(originalSrc || img.src);
  if (fileId && step === 0) {
    img.dataset.fallbackStep = '1';
    img.src = `https://lh3.googleusercontent.com/d/${fileId}`;
    return;
  }
  if (fileId && step === 1) {
    img.dataset.fallbackStep = '2';
    img.src = `https://drive.google.com/uc?export=view&id=${fileId}`;
    return;
  }
  img.style.display = 'none';
}
