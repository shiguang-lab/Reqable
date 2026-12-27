export function downloadText(content: string, filename: string, mime = 'text/plain', isBase64 = false) {
  let blobPart: BlobPart = content;
  if (isBase64) {
    const raw = atob(content);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      bytes[i] = raw.charCodeAt(i);
    }
    blobPart = bytes;
  }
  const blob = new Blob([blobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
