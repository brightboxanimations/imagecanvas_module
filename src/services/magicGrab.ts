import type { CanvasImage, EraserLine } from '../store/useCanvasStore';
import { AutoProcessor, env, RawImage, SamModel } from '@huggingface/transformers';

env.allowLocalModels = false;

type GrabResult = {
  cutoutUrl: string;
  healedUrl: string;
  healGuideUrl: string;
  maskUrl: string;
  sourceWidth: number;
  sourceHeight: number;
  bbox: { x: number; y: number; width: number; height: number };
};

type MaskPreviewResult = {
  previewUrl: string;
  maskUrl: string;
  sourceWidth: number;
  sourceHeight: number;
};

type MaskTint = {
  r: number;
  g: number;
  b: number;
  a?: number;
};

const MAGIC_PURPLE: MaskTint = { r: 178, g: 74, b: 255, a: 118 };
export const INPAINT_BLUE: MaskTint = { r: 80, g: 190, b: 255, a: 122 };

const loadImage = async (url: string) => {
  const image = new window.Image();
  image.crossOrigin = 'Anonymous';
  image.src = url;
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = reject;
  });
  return image;
};

let samModelPromise: Promise<any> | null = null;
let samProcessorPromise: Promise<any> | null = null;

const getSam = async () => {
  if (!samModelPromise) {
    samModelPromise = SamModel.from_pretrained('Xenova/slimsam-77-uniform', { quantized: true } as any);
  }
  if (!samProcessorPromise) {
    samProcessorPromise = AutoProcessor.from_pretrained('Xenova/slimsam-77-uniform');
  }
  const [model, processor] = await Promise.all([samModelPromise, samProcessorPromise]);
  return { model, processor };
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const drawBrushSeeds = (
  lines: EraserLine[],
  width: number,
  height: number,
  scaleX: number,
  scaleY: number,
) => {
  const seedCanvas = document.createElement('canvas');
  seedCanvas.width = width;
  seedCanvas.height = height;
  const seedCtx = seedCanvas.getContext('2d');
  if (!seedCtx) throw new Error('Could not create selection seed canvas.');

  seedCtx.fillStyle = 'black';
  seedCtx.strokeStyle = 'black';
  seedCtx.lineCap = 'round';
  seedCtx.lineJoin = 'round';

  lines.forEach(line => {
    const points = line.points;
    const radius = Math.max(5, (line.strokeWidth * (scaleX + scaleY)) / 4);
    if (points.length <= 2) {
      seedCtx.beginPath();
      seedCtx.arc(points[0] * scaleX, points[1] * scaleY, radius, 0, Math.PI * 2);
      seedCtx.fill();
      return;
    }

    seedCtx.lineWidth = Math.max(8, line.strokeWidth * ((scaleX + scaleY) / 2));
    seedCtx.beginPath();
    seedCtx.moveTo(points[0] * scaleX, points[1] * scaleY);
    for (let i = 2; i < points.length; i += 2) {
      seedCtx.lineTo(points[i] * scaleX, points[i + 1] * scaleY);
    }
    seedCtx.stroke();
  });

  return seedCtx.getImageData(0, 0, width, height).data;
};

const getSeedGeometry = (lines: EraserLine[]) => {
  const points: [number, number][] = [];
  lines.forEach(line => {
    for (let index = 0; index < line.points.length; index += 2) {
      const x = line.points[index];
      const y = line.points[index + 1];
      if (Number.isFinite(x) && Number.isFinite(y)) points.push([x, y]);
    }
  });
  if (!points.length) throw new Error('Paint or click on the object first.');
  const minX = Math.min(...points.map(point => point[0]));
  const minY = Math.min(...points.map(point => point[1]));
  const maxX = Math.max(...points.map(point => point[0]));
  const maxY = Math.max(...points.map(point => point[1]));
  return {
    points,
    box: { minX, minY, maxX, maxY },
  };
};

const createSourceLayerCanvas = async (image: CanvasImage) => {
  const source = await loadImage(image.url);
  const crop = image.crop || { left: 0, right: 0, top: 0, bottom: 0 };
  const cropWidth = Math.max(1, Math.round(source.naturalWidth * Math.max(0.03, 1 - crop.left - crop.right)));
  const cropHeight = Math.max(1, Math.round(source.naturalHeight * Math.max(0.03, 1 - crop.top - crop.bottom)));
  const maxGrabPixels = 5_000_000;
  const sourceScale = Math.min(1, Math.sqrt(maxGrabPixels / Math.max(1, cropWidth * cropHeight)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cropWidth * sourceScale));
  canvas.height = Math.max(1, Math.round(cropHeight * sourceScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create image canvas.');
  ctx.drawImage(
    source,
    source.naturalWidth * crop.left,
    source.naturalHeight * crop.top,
    cropWidth,
    cropHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return {
    canvas,
    scaleX: canvas.width / image.width,
    scaleY: canvas.height / image.height,
  };
};

const scaleSelectionLines = (lines: EraserLine[], scaleX: number, scaleY: number) => (
  lines.map(line => ({
    ...line,
    points: line.points.map((value, index) => value * (index % 2 === 0 ? scaleX : scaleY)),
    strokeWidth: Math.max(2, line.strokeWidth * ((scaleX + scaleY) / 2)),
  }))
);

const maskNeighbourCount = (mask: Uint8Array, x: number, y: number, width: number, height: number) => {
  let count = 0;
  for (let oy = -1; oy <= 1; oy += 1) {
    for (let ox = -1; ox <= 1; ox += 1) {
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (mask[ny * width + nx]) count += 1;
    }
  }
  return count;
};

const colorDistance = (data: Uint8ClampedArray, offset: number, color: number[]) => {
  const dr = data[offset] - color[0];
  const dg = data[offset + 1] - color[1];
  const db = data[offset + 2] - color[2];
  return Math.sqrt(dr * dr * 0.72 + dg * dg + db * db * 0.82);
};

const dilate = (mask: Uint8Array, width: number, height: number, passes: number) => {
  let current = mask;
  for (let pass = 0; pass < passes; pass += 1) {
    const next = new Uint8Array(current);
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const index = y * width + x;
        if (current[index]) continue;
        if (
          current[index - 1] ||
          current[index + 1] ||
          current[index - width] ||
          current[index + width]
        ) {
          next[index] = 1;
        }
      }
    }
    current = next;
  }
  return current;
};

const erode = (mask: Uint8Array, width: number, height: number, passes: number) => {
  let current = mask;
  for (let pass = 0; pass < passes; pass += 1) {
    const next = new Uint8Array(current);
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const index = y * width + x;
        if (!current[index]) continue;
        if (
          !current[index - 1] ||
          !current[index + 1] ||
          !current[index - width] ||
          !current[index + width]
        ) {
          next[index] = 0;
        }
      }
    }
    current = next;
  }
  return current;
};

const buildSmartMask = (
  imageData: ImageData,
  seedData: Uint8ClampedArray,
) => {
  const { width, height, data } = imageData;
  const total = width * height;
  const seedPixels: number[] = [];
  const seedColors: number[][] = [];
  const seedBox = { minX: width, minY: height, maxX: 0, maxY: 0 };

  for (let index = 0; index < total; index += 1) {
    if (seedData[index * 4 + 3] === 0) continue;
    const offset = index * 4;
    if (data[offset + 3] < 8) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    seedPixels.push(index);
    if (seedColors.length < 192 || index % Math.ceil(seedPixels.length / 192) === 0) {
      seedColors.push([data[offset], data[offset + 1], data[offset + 2]]);
    }
    seedBox.minX = Math.min(seedBox.minX, x);
    seedBox.minY = Math.min(seedBox.minY, y);
    seedBox.maxX = Math.max(seedBox.maxX, x);
    seedBox.maxY = Math.max(seedBox.maxY, y);
  }

  if (!seedPixels.length) throw new Error('Paint or click on the object first.');

  const mean = seedColors.reduce(
    (acc, color) => [acc[0] + color[0], acc[1] + color[1], acc[2] + color[2]],
    [0, 0, 0],
  ).map(value => value / seedColors.length);

  const variance = seedColors.reduce((sum, color) => {
    const dr = color[0] - mean[0];
    const dg = color[1] - mean[1];
    const db = color[2] - mean[2];
    return sum + Math.sqrt(dr * dr + dg * dg + db * db);
  }, 0) / seedColors.length;

  const prototypes = seedColors.filter((_, index) => index % Math.max(1, Math.floor(seedColors.length / 48)) === 0);
  const tolerance = clamp(34 + variance * 0.92, 30, 82);
  const seedWidth = Math.max(1, seedBox.maxX - seedBox.minX + 1);
  const seedHeight = Math.max(1, seedBox.maxY - seedBox.minY + 1);
  const localPadding = Math.round(clamp(Math.max(seedWidth, seedHeight) * 2.2 + Math.max(width, height) * 0.035, 30, Math.max(width, height) * 0.22));
  const bounds = {
    minX: Math.max(0, seedBox.minX - localPadding),
    minY: Math.max(0, seedBox.minY - localPadding),
    maxX: Math.min(width - 1, seedBox.maxX + localPadding),
    maxY: Math.min(height - 1, seedBox.maxY + localPadding),
  };
  const maxArea = Math.floor((bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1) * 0.72);
  const mask = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const queue = [...seedPixels];
  let head = 0;
  let selectedCount = 0;

  seedPixels.forEach(index => {
    visited[index] = 1;
    mask[index] = 1;
  });

  while (head < queue.length && selectedCount < maxArea) {
    const index = queue[head];
    head += 1;
    selectedCount += 1;
    const x = index % width;
    const y = Math.floor(index / width);
    const neighbours = [
      x > 0 ? index - 1 : -1,
      x < width - 1 ? index + 1 : -1,
      y > 0 ? index - width : -1,
      y < height - 1 ? index + width : -1,
    ];

    for (const nextIndex of neighbours) {
      if (nextIndex < 0 || visited[nextIndex]) continue;
      visited[nextIndex] = 1;
      const offset = nextIndex * 4;
      if (data[offset + 3] < 8) continue;
      const nx = nextIndex % width;
      const ny = Math.floor(nextIndex / width);
      if (nx < bounds.minX || nx > bounds.maxX || ny < bounds.minY || ny > bounds.maxY) continue;
      const meanDistance = colorDistance(data, offset, mean);
      const prototypeDistance = prototypes.reduce(
        (best, color) => Math.min(best, colorDistance(data, offset, color)),
        Number.POSITIVE_INFINITY,
      );
      if (meanDistance <= tolerance || prototypeDistance <= tolerance * 0.9) {
        mask[nextIndex] = 1;
        queue.push(nextIndex);
      }
    }
  }

  return erode(dilate(mask, width, height, 2), width, height, 1);
};

const getMaskBox = (mask: Uint8Array, width: number, height: number) => {
  const box = { minX: width, minY: height, maxX: 0, maxY: 0 };
  let count = 0;
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
    count += 1;
  }
  if (!count) throw new Error('Could not find an object contour from that selection.');
  return {
    x: Math.max(0, box.minX - 3),
    y: Math.max(0, box.minY - 3),
    width: Math.min(width - box.minX, box.maxX - box.minX + 7),
    height: Math.min(height - box.minY, box.maxY - box.minY + 7),
  };
};

const createCutout = (imageData: ImageData, mask: Uint8Array, bbox: GrabResult['bbox']) => {
  const { width, data } = imageData;
  const cutoutCanvas = document.createElement('canvas');
  cutoutCanvas.width = bbox.width;
  cutoutCanvas.height = bbox.height;
  const cutoutCtx = cutoutCanvas.getContext('2d');
  if (!cutoutCtx) throw new Error('Could not create cutout canvas.');
  const cutout = cutoutCtx.createImageData(bbox.width, bbox.height);

  for (let y = 0; y < bbox.height; y += 1) {
    for (let x = 0; x < bbox.width; x += 1) {
      const sourceX = bbox.x + x;
      const sourceY = bbox.y + y;
      const sourceIndex = sourceY * width + sourceX;
      const targetOffset = (y * bbox.width + x) * 4;
      if (!mask[sourceIndex]) {
        cutout.data[targetOffset + 3] = 0;
        continue;
      }
      const sourceOffset = sourceIndex * 4;
      cutout.data[targetOffset] = data[sourceOffset];
      cutout.data[targetOffset + 1] = data[sourceOffset + 1];
      cutout.data[targetOffset + 2] = data[sourceOffset + 2];
      const neighbours = maskNeighbourCount(mask, sourceX, sourceY, width, imageData.height);
      const edgeFeather = neighbours < 9 ? 0.58 + (neighbours / 9) * 0.42 : 1;
      cutout.data[targetOffset + 3] = Math.round(data[sourceOffset + 3] * edgeFeather);
    }
  }

  cutoutCtx.putImageData(cutout, 0, 0);
  return cutoutCanvas.toDataURL('image/png');
};

const createMaskUrl = (mask: Uint8Array, width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create mask canvas.');
  const imageData = ctx.createImageData(width, height);
  for (let index = 0; index < mask.length; index += 1) {
    const offset = index * 4;
    const value = mask[index] ? 255 : 0;
    imageData.data[offset] = value;
    imageData.data[offset + 1] = value;
    imageData.data[offset + 2] = value;
    imageData.data[offset + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
};

const createMaskPreviewUrl = (
  mask: Uint8Array,
  width: number,
  height: number,
  tint: MaskTint = MAGIC_PURPLE,
) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create mask preview canvas.');
  const imageData = ctx.createImageData(width, height);
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    const offset = index * 4;
    imageData.data[offset] = tint.r;
    imageData.data[offset + 1] = tint.g;
    imageData.data[offset + 2] = tint.b;
    imageData.data[offset + 3] = tint.a ?? 118;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
};

const createColoredGuide = (imageData: ImageData, mask: Uint8Array, tint: MaskTint) => {
  const { width, height } = imageData;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create edit guide canvas.');
  ctx.putImageData(imageData, 0, 0);

  const guideMask = dilate(mask, width, height, Math.max(2, Math.round(Math.max(width, height) * 0.004)));
  const output = ctx.getImageData(0, 0, width, height);
  const alpha = clamp((tint.a ?? 122) / 255, 0.18, 0.58);
  for (let index = 0; index < guideMask.length; index += 1) {
    if (!guideMask[index]) continue;
    const offset = index * 4;
    output.data[offset] = Math.round(output.data[offset] * (1 - alpha) + tint.r * alpha);
    output.data[offset + 1] = Math.round(output.data[offset + 1] * (1 - alpha) + tint.g * alpha);
    output.data[offset + 2] = Math.round(output.data[offset + 2] * (1 - alpha) + tint.b * alpha);
  }
  ctx.putImageData(output, 0, 0);
  return canvas.toDataURL('image/png');
};

const createHealGuide = (imageData: ImageData, mask: Uint8Array) => {
  const { width, height } = imageData;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create heal guide canvas.');
  ctx.putImageData(imageData, 0, 0);

  const guideMask = dilate(mask, width, height, Math.max(3, Math.round(Math.max(width, height) * 0.006)));
  const output = ctx.getImageData(0, 0, width, height);
  for (let index = 0; index < guideMask.length; index += 1) {
    if (!guideMask[index]) continue;
    const offset = index * 4;
    output.data[offset] = Math.round(output.data[offset] * 0.62 + 178 * 0.38);
    output.data[offset + 1] = Math.round(output.data[offset + 1] * 0.62 + 74 * 0.38);
    output.data[offset + 2] = Math.round(output.data[offset + 2] * 0.62 + 255 * 0.38);
  }
  ctx.putImageData(output, 0, 0);
  return canvas.toDataURL('image/png');
};

const healBackground = (imageData: ImageData, mask: Uint8Array) => {
  const { width, height } = imageData;
  const healedCanvas = document.createElement('canvas');
  healedCanvas.width = width;
  healedCanvas.height = height;
  const healedCtx = healedCanvas.getContext('2d');
  if (!healedCtx) throw new Error('Could not create healed canvas.');

  const output = new ImageData(new Uint8ClampedArray(imageData.data), width, height);
  const data = output.data;
  const healMask = dilate(mask, width, height, 4);
  const known = new Uint8Array(width * height);
  const queued = new Uint8Array(width * height);
  const queue: number[] = [];

  const enqueueIfBoundary = (index: number) => {
    if (!healMask[index] || known[index] || queued[index]) return;
    const x = index % width;
    const y = Math.floor(index / width);
    const neighbours = [
      x > 0 ? index - 1 : -1,
      x < width - 1 ? index + 1 : -1,
      y > 0 ? index - width : -1,
      y < height - 1 ? index + width : -1,
      x > 0 && y > 0 ? index - width - 1 : -1,
      x < width - 1 && y > 0 ? index - width + 1 : -1,
      x > 0 && y < height - 1 ? index + width - 1 : -1,
      x < width - 1 && y < height - 1 ? index + width + 1 : -1,
    ];
    if (neighbours.some(next => next >= 0 && known[next])) {
      queued[index] = 1;
      queue.push(index);
    }
  };

  for (let index = 0; index < known.length; index += 1) {
    known[index] = healMask[index] ? 0 : 1;
  }
  for (let index = 0; index < known.length; index += 1) enqueueIfBoundary(index);

  let head = 0;
  while (head < queue.length) {
    const index = queue[head];
    head += 1;
    if (known[index]) continue;

    const x = index % width;
    const y = Math.floor(index / width);
    const neighbours = [
      x > 0 ? index - 1 : -1,
      x < width - 1 ? index + 1 : -1,
      y > 0 ? index - width : -1,
      y < height - 1 ? index + width : -1,
      x > 0 && y > 0 ? index - width - 1 : -1,
      x < width - 1 && y > 0 ? index - width + 1 : -1,
      x > 0 && y < height - 1 ? index + width - 1 : -1,
      x < width - 1 && y < height - 1 ? index + width + 1 : -1,
    ].filter(next => next >= 0 && known[next]);

    if (!neighbours.length) continue;
    const color = neighbours.reduce(
      (acc, next) => {
        const offset = next * 4;
        acc[0] += data[offset];
        acc[1] += data[offset + 1];
        acc[2] += data[offset + 2];
        acc[3] += data[offset + 3];
        return acc;
      },
      [0, 0, 0, 0],
    );
    const offset = index * 4;
    data[offset] = color[0] / neighbours.length;
    data[offset + 1] = color[1] / neighbours.length;
    data[offset + 2] = color[2] / neighbours.length;
    data[offset + 3] = color[3] / neighbours.length;
    known[index] = 1;

    const nextCandidates = [
      x > 0 ? index - 1 : -1,
      x < width - 1 ? index + 1 : -1,
      y > 0 ? index - width : -1,
      y < height - 1 ? index + width : -1,
    ];
    nextCandidates.forEach(enqueueIfBoundary);
  }

  healedCtx.putImageData(output, 0, 0);
  return healedCanvas.toDataURL('image/png');
};

const makeSamPrompt = (lines: EraserLine[], width: number, height: number) => {
  const { points, box } = getSeedGeometry(lines);
  const pad = clamp(Math.max(width, height) * 0.08, 22, Math.max(width, height) * 0.24);
  const inputBox = [
    clamp(box.minX - pad, 0, width - 1),
    clamp(box.minY - pad, 0, height - 1),
    clamp(box.maxX + pad, 0, width - 1),
    clamp(box.maxY + pad, 0, height - 1),
  ];
  const center: [number, number] = [
    points.reduce((sum, point) => sum + point[0], 0) / points.length,
    points.reduce((sum, point) => sum + point[1], 0) / points.length,
  ];
  const stride = Math.max(1, Math.floor(points.length / 5));
  const positive = [center, ...points.filter((_, index) => index % stride === 0).slice(0, 5)];
  const inputPoints = positive.map(point => [
    clamp(point[0], 0, width - 1),
    clamp(point[1], 0, height - 1),
  ]);
  return {
    input_points: [inputPoints],
    input_labels: [inputPoints.map(() => 1)],
    input_boxes: [[inputBox]],
  };
};

const maskFromSamTensor = (maskTensor: any, scoresTensor: any) => {
  const dims: number[] = maskTensor.dims;
  const width = dims[dims.length - 1];
  const height = dims[dims.length - 2];
  const channelCount = dims.length >= 3 ? dims[dims.length - 3] : 1;
  const scores = Array.from(scoresTensor?.data || []) as number[];
  const bestIndex = scores.length
    ? scores.reduce((best, score, index) => score > scores[best] ? index : best, 0)
    : 0;
  const chosen = Math.min(bestIndex, Math.max(0, channelCount - 1));
  const plane = width * height;
  const start = chosen * plane;
  const mask = new Uint8Array(plane);
  for (let index = 0; index < plane; index += 1) {
    mask[index] = maskTensor.data[start + index] ? 1 : 0;
  }
  return { mask, width, height };
};

const magicGrabWithSam = async (
  image: CanvasImage,
  selectionLines: EraserLine[],
): Promise<GrabResult> => {
  const sourceLayer = await createSourceLayerCanvas(image);
  const layerCanvas = sourceLayer.canvas;
  const ctx = layerCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not create SAM layer canvas.');
  const imageData = ctx.getImageData(0, 0, layerCanvas.width, layerCanvas.height);
  const { model, processor } = await getSam();
  const rawImage = await RawImage.read(layerCanvas.toDataURL('image/png'));
  const scaledSelection = scaleSelectionLines(selectionLines, sourceLayer.scaleX, sourceLayer.scaleY);
  const prompt = makeSamPrompt(scaledSelection, layerCanvas.width, layerCanvas.height);
  const inputs = await processor(rawImage, prompt);
  const outputs = await model(inputs);
  const processedMasks = await processor.post_process_masks(
    outputs.pred_masks,
    inputs.original_sizes,
    inputs.reshaped_input_sizes,
  );
  const { mask, width, height } = maskFromSamTensor(processedMasks[0], outputs.iou_scores);
  if (width !== layerCanvas.width || height !== layerCanvas.height) {
    throw new Error('SAM returned an unexpected mask size.');
  }
  const refinedMask = erode(dilate(mask, width, height, 1), width, height, 1);
  const bbox = getMaskBox(refinedMask, width, height);
  return {
    cutoutUrl: createCutout(imageData, refinedMask, bbox),
    healedUrl: healBackground(imageData, refinedMask),
    healGuideUrl: createHealGuide(imageData, refinedMask),
    maskUrl: createMaskUrl(refinedMask, width, height),
    sourceWidth: layerCanvas.width,
    sourceHeight: layerCanvas.height,
    bbox,
  };
};

const selectionMaskWithSam = async (
  image: CanvasImage,
  selectionLines: EraserLine[],
) => {
  const sourceLayer = await createSourceLayerCanvas(image);
  const layerCanvas = sourceLayer.canvas;
  const ctx = layerCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not create SAM layer canvas.');
  const imageData = ctx.getImageData(0, 0, layerCanvas.width, layerCanvas.height);
  const { model, processor } = await getSam();
  const rawImage = await RawImage.read(layerCanvas.toDataURL('image/png'));
  const scaledSelection = scaleSelectionLines(selectionLines, sourceLayer.scaleX, sourceLayer.scaleY);
  const prompt = makeSamPrompt(scaledSelection, layerCanvas.width, layerCanvas.height);
  const inputs = await processor(rawImage, prompt);
  const outputs = await model(inputs);
  const processedMasks = await processor.post_process_masks(
    outputs.pred_masks,
    inputs.original_sizes,
    inputs.reshaped_input_sizes,
  );
  const { mask, width, height } = maskFromSamTensor(processedMasks[0], outputs.iou_scores);
  if (width !== layerCanvas.width || height !== layerCanvas.height) {
    throw new Error('SAM returned an unexpected mask size.');
  }
  return {
    imageData,
    mask: erode(dilate(mask, width, height, 1), width, height, 1),
    width,
    height,
  };
};

const selectionMaskWithFallback = async (
  image: CanvasImage,
  selectionLines: EraserLine[],
) => {
  const sourceLayer = await createSourceLayerCanvas(image);
  const canvas = sourceLayer.canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create preview image canvas.');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const scaledSelection = scaleSelectionLines(selectionLines, sourceLayer.scaleX, sourceLayer.scaleY);
  const seedData = drawBrushSeeds(scaledSelection, canvas.width, canvas.height, 1, 1);
  return {
    imageData,
    mask: buildSmartMask(imageData, seedData),
    width: canvas.width,
    height: canvas.height,
  };
};

const createSelectionMask = async (
  image: CanvasImage,
  selectionLines: EraserLine[],
) => {
  try {
    return await selectionMaskWithSam(image, selectionLines);
  } catch (samError) {
    console.warn('SAM selection mask failed, using local fallback.', samError);
    return selectionMaskWithFallback(image, selectionLines);
  }
};

export const previewMagicGrabSelection = async (
  image: CanvasImage,
  selectionLines: EraserLine[],
  tint: MaskTint = MAGIC_PURPLE,
): Promise<MaskPreviewResult> => {
  try {
    const { mask: refinedMask, width, height } = await selectionMaskWithSam(image, selectionLines);
    return {
      previewUrl: createMaskPreviewUrl(refinedMask, width, height, tint),
      maskUrl: createMaskUrl(refinedMask, width, height),
      sourceWidth: width,
      sourceHeight: height,
    };
  } catch (samError) {
    console.warn('SAM preview failed, using local preview fallback.', samError);
    const { mask, width, height } = await selectionMaskWithFallback(image, selectionLines);
    return {
      previewUrl: createMaskPreviewUrl(mask, width, height, tint),
      maskUrl: createMaskUrl(mask, width, height),
      sourceWidth: width,
      sourceHeight: height,
    };
  }
};

export const createMarkedGuideFromSelection = async (
  image: CanvasImage,
  selectionLines: EraserLine[],
  tint: MaskTint = INPAINT_BLUE,
) => {
  const { imageData, mask, width, height } = await createSelectionMask(image, selectionLines);
  return {
    guideUrl: createColoredGuide(imageData, mask, tint),
    previewUrl: createMaskPreviewUrl(mask, width, height, tint),
    maskUrl: createMaskUrl(mask, width, height),
    sourceWidth: width,
    sourceHeight: height,
  };
};

export const magicGrabFromSelection = async (
  image: CanvasImage,
  selectionLines: EraserLine[],
): Promise<GrabResult> => {
  try {
    return await magicGrabWithSam(image, selectionLines);
  } catch (samError) {
    console.warn('SAM Magic Grab failed, using local fallback.', samError);
  }

  const sourceLayer = await createSourceLayerCanvas(image);
  const canvas = sourceLayer.canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create image canvas.');

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const scaledSelection = scaleSelectionLines(selectionLines, sourceLayer.scaleX, sourceLayer.scaleY);
  const seedData = drawBrushSeeds(scaledSelection, canvas.width, canvas.height, 1, 1);
  const mask = buildSmartMask(imageData, seedData);
  const bbox = getMaskBox(mask, canvas.width, canvas.height);

  return {
    cutoutUrl: createCutout(imageData, mask, bbox),
    healedUrl: healBackground(imageData, mask),
    healGuideUrl: createHealGuide(imageData, mask),
    maskUrl: createMaskUrl(mask, canvas.width, canvas.height),
    sourceWidth: canvas.width,
    sourceHeight: canvas.height,
    bbox,
  };
};
