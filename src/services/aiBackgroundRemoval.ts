import { pipeline, env } from '@huggingface/transformers';

// Configure transformers to not look for local models to avoid errors in browser
env.allowLocalModels = false;

let segmenterInstance: any = null;
let segmenterDevice = 'webgpu';
const foregroundMaskCache = new Map<string, string>();

const getSegmenter = async () => {
  if (!segmenterInstance) {
    console.log('Loading MODNet model...');
    try {
      segmenterInstance = await pipeline('image-segmentation', 'Xenova/modnet', {
        device: 'webgpu',
      });
      segmenterDevice = 'webgpu';
    } catch (webGpuError) {
      console.warn('WebGPU background removal failed, falling back to WASM.', webGpuError);
      segmenterInstance = await pipeline('image-segmentation', 'Xenova/modnet', {
        device: 'wasm',
      });
      segmenterDevice = 'wasm';
    }
    console.log(`Model loaded successfully on ${segmenterDevice}!`);
  }
  return segmenterInstance;
};

const refineAlphaMask = (maskData: Uint8ClampedArray, width: number, height: number) => {
  const raw = new Uint8ClampedArray(width * height);
  const refined = new Uint8ClampedArray(width * height);
  for (let index = 0; index < raw.length; index += 1) {
    raw[index] = maskData[index * 4];
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      let maxNeighbour = raw[index];
      let sum = 0;
      let count = 0;
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const value = raw[ny * width + nx];
          maxNeighbour = Math.max(maxNeighbour, value);
          sum += value;
          count += 1;
        }
      }
      const softened = sum / Math.max(1, count);
      const expanded = Math.max(raw[index], maxNeighbour * 0.72, softened * 1.08);
      const alpha = Math.max(0, Math.min(255, (expanded - 5) * 1.18 + 8));
      refined[index] = alpha < 5 ? 0 : alpha > 248 ? 255 : alpha;
    }
  }
  return refined;
};

export const removeBackground = async (imageUrl: string): Promise<string> => {
  try {
    const segmenter = await getSegmenter();
    
    console.log('Processing image...');
    const result = await segmenter(imageUrl);
    
    let maskRaw: any;
    if (Array.isArray(result) && result.length > 0) {
      maskRaw = result.find(r => r.label === 'foreground' || r.label === 'background')?.mask || result[0].mask;
    } else {
      maskRaw = result;
    }
    
    const origImg = new window.Image();
    origImg.crossOrigin = "Anonymous";
    origImg.src = imageUrl;
    await new Promise((resolve, reject) => {
      origImg.onload = resolve;
      origImg.onerror = reject;
    });

    const canvas = document.createElement('canvas');
    canvas.width = origImg.width;
    canvas.height = origImg.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("No 2d context");

    ctx.drawImage(origImg, 0, 0);
    const origData = ctx.getImageData(0, 0, origImg.width, origImg.height);

    let maskCanvas;
    if (maskRaw.toCanvas) {
      maskCanvas = maskRaw.toCanvas();
    } else if (maskRaw.canvas) {
      maskCanvas = maskRaw.canvas;
    } else {
      throw new Error("Could not get mask canvas");
    }

    const tempMaskCanvas = document.createElement('canvas');
    tempMaskCanvas.width = origImg.width;
    tempMaskCanvas.height = origImg.height;
    const tempMaskCtx = tempMaskCanvas.getContext('2d');
    if (!tempMaskCtx) throw new Error("No mask 2d context");
    
    tempMaskCtx.filter = 'blur(1.1px)';
    tempMaskCtx.drawImage(maskCanvas, 0, 0, origImg.width, origImg.height);
    tempMaskCtx.filter = 'none';
    const scaledMaskData = tempMaskCtx.getImageData(0, 0, origImg.width, origImg.height);
    const refinedAlpha = refineAlphaMask(scaledMaskData.data, origImg.width, origImg.height);

    for (let i = 0; i < origData.data.length; i += 4) {
      origData.data[i + 3] = refinedAlpha[i / 4]; 
    }

    ctx.putImageData(origData, 0, 0);

    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(URL.createObjectURL(blob));
        else resolve(imageUrl);
      }, 'image/png');
    });
  } catch (error) {
    console.error('Error in background removal:', error);
    throw error;
  }
};

export const createForegroundMask = async (imageUrl: string): Promise<string> => {
  const cached = foregroundMaskCache.get(imageUrl);
  if (cached) return cached;

  const segmenter = await getSegmenter();
  const result = await segmenter(imageUrl);
  const maskRaw = Array.isArray(result) && result.length > 0
    ? result.find(r => r.label === 'foreground' || r.label === 'background')?.mask || result[0].mask
    : result;

  const image = new window.Image();
  image.crossOrigin = 'Anonymous';
  image.src = imageUrl;
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = reject;
  });

  const maskCanvas = maskRaw?.toCanvas ? maskRaw.toCanvas() : maskRaw?.canvas;
  if (!maskCanvas) throw new Error('Could not get foreground mask canvas.');

  const output = document.createElement('canvas');
  output.width = image.naturalWidth || image.width;
  output.height = image.naturalHeight || image.height;
  const ctx = output.getContext('2d');
  if (!ctx) throw new Error('Could not create foreground mask canvas.');

  ctx.drawImage(maskCanvas, 0, 0, output.width, output.height);
  const maskData = ctx.getImageData(0, 0, output.width, output.height);
  for (let offset = 0; offset < maskData.data.length; offset += 4) {
    const value = maskData.data[offset];
    maskData.data[offset] = value;
    maskData.data[offset + 1] = value;
    maskData.data[offset + 2] = value;
    maskData.data[offset + 3] = 255;
  }
  ctx.putImageData(maskData, 0, 0);
  const url = output.toDataURL('image/png');
  foregroundMaskCache.set(imageUrl, url);
  return url;
};
