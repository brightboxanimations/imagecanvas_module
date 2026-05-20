export const readFileAsDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

export const saveImageFileToServer = async (file: File) => {
  const dataUrl = await readFileAsDataUrl(file);
  return saveDataUrlToServer(dataUrl, file.name);
};

export const saveDataUrlToServer = async (dataUrl: string, name = 'image.png') => {
  const response = await fetch('http://localhost:3005/api/upload-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataUrl, name }),
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok || !payload.url) {
    throw new Error(payload.error || 'Image upload failed');
  }
  const url = String(payload.url);
  return url.startsWith('/') ? `http://localhost:3005${url}` : url;
};

export const importRemoteImageToServer = async (url: string, name = 'generated-image') => {
  if (!/^https?:\/\//.test(url) || url.startsWith('http://localhost:3005/')) return url;
  const response = await fetch('http://localhost:3005/api/import-image-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, name }),
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok || !payload.url) {
    throw new Error(payload.error || 'Image import failed');
  }
  const localUrl = String(payload.url);
  return localUrl.startsWith('/') ? `http://localhost:3005${localUrl}` : localUrl;
};

export const loadImageElement = (url: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const image = new window.Image();
  image.crossOrigin = 'Anonymous';
  image.onload = () => resolve(image);
  image.onerror = reject;
  image.src = url;
});
