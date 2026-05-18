const HEAL_PROMPT = `Use image 1 as the exact source image. Preserve the same composition, architecture, objects, lighting direction, color palette, camera angle, lens feel, texture quality, and 3D animated feature-film style. The violet translucent marked area is the target to delete. Delete completely the object/character in the marked area so that only the background is left: seamless continuous background, matching the surrounding pixels and scene logic as if the removed subject was never there. Remove the violet guide mark completely. Do not redesign the image, do not add new objects anywhere outside the marked area, do not change the unmarked areas. Return one clean image with only the deleted object marked by the violet overlay removed and restored background underneath. Deduce to the best of your logic and capabilities what should be behind the deleted object/area so the background feels natural and seamless as if the deleted object/character was never there.`;

const firstUrl = (value: any): string | null => {
  if (!value) return null;
  if (typeof value === 'string') {
    return /^https?:\/\//.test(value) || value.startsWith('data:image') || value.startsWith('/') ? value : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstUrl(item);
      if (found) return found;
    }
  }
  if (typeof value === 'object') {
    for (const key of ['url', 'imageUrl', 'outputUrl', 'assetUrl', 'downloadUrl']) {
      const found = firstUrl(value[key]);
      if (found) return found;
    }
    for (const item of Object.values(value)) {
      const found = firstUrl(item);
      if (found) return found;
    }
  }
  return null;
};

export const requestAiBackgroundHeal = async (guideImageUrl: string) => {
  const response = await fetch('http://localhost:3005/api/heal-background', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      guideImageUrl,
      prompt: HEAL_PROMPT,
      model: 'gemini-3.1-flash',
      quality: '2160p',
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Heal request failed with ${response.status}`);
  }

  const data = await response.json();
  const url = firstUrl(data);
  if (!url) throw new Error('Heal finished without an image URL.');
  return url;
};
