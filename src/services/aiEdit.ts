import type { CameraGuide, CanvasImage, EditReference } from '../store/useCanvasStore';

export const AI_EDIT_MODEL = 'gemini-3.1-flash';
const PIXVERSE_PROMPT_LIMIT = 4900;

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

export const readReferenceFiles = async (files: FileList | File[], max: number): Promise<EditReference[]> => {
  const selected = Array.from(files).filter(file => file.type.startsWith('image/')).slice(0, max);
  return Promise.all(selected.map(file => new Promise<EditReference>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      id: `ref_${Date.now()}_${file.name}`,
      name: file.name,
      url: String(reader.result || ''),
    });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  })));
};

export const buildInpaintPrompt = (userPrompt: string, refs: EditReference[]) => {
  const referenceSentence = refs.length
    ? 'Use the attached reference image(s) as the exact appearance guide for the replacement subject/object, but integrate that reference only inside the blue masked area.'
    : 'If no separate reference is attached, invent the replacement from the written instruction only.';

  return [
    'Use image 1 as the exact source image. Preserve the same composition, architecture, objects outside the mask, lighting direction, color palette, camera angle, lens feel, texture quality, depth of field, and 3D animated feature-film style.',
    'The semi-transparent blue marked area is the ONLY target to change.',
    `Change only the object/character/material inside the blue masked area according to this user instruction: ${userPrompt.trim() || 'replace the marked subject/object naturally and cinematically'}.`,
    referenceSentence,
    'The new swapped object/character must be seamlessly integrated into the background, matching surrounding pixels, light, shadows, color, perspective, contact points, and scene logic as if it was always there.',
    'Remove the blue guide mark completely. Do not redesign the image. Do not add new objects outside the marked area. Do not change any unmarked area. Return one clean 4K image.',
  ].join(' ');
};

const compassDirection = (angle: number) => {
  const normalized = ((angle % 360) + 360) % 360;
  const directions = [
    'east',
    'south-east',
    'south',
    'south-west',
    'west',
    'north-west',
    'north',
    'north-east',
  ];
  return directions[Math.round(normalized / 45) % directions.length];
};

const cameraStationAnchor = (x: number, y: number, width: number, height: number) => {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const px = Math.max(0, Math.min(0.999, x / safeWidth));
  const py = Math.max(0, Math.min(0.999, y / safeHeight));
  const col = Math.min(3, Math.floor(px * 4));
  const row = Math.min(2, Math.floor(py * 3));
  const colNames = [
    'far-left / west edge of the image',
    'left-center / west interior of the image',
    'right-center / east interior of the image',
    'far-right / east edge of the image',
  ];
  const rowNames = [
    'upper / north-back image zone',
    'middle / central-depth image zone',
    'lower / south-front image zone',
  ];

  return {
    code: `P${row + 1}${col + 1}`,
    col,
    row,
    xPercent: Math.round(px * 100),
    yPercent: Math.round(py * 100),
    label: `${rowNames[row]}, ${colNames[col]}`,
  };
};

const cameraVectorLanguage = (guide: CameraGuide, image: CanvasImage) => {
  const dx = guide.targetX - guide.cameraX;
  const dy = guide.targetY - guide.cameraY;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const horizontal = dx >= 0
    ? 'from the left/west side of the image toward the right/east side'
    : 'from the right/east side of the image toward the left/west side';
  const vertical = dy >= 0
    ? 'toward the lower/south-front image zone'
    : 'toward the upper/north-back image zone';
  const horizontalStraight = absDy <= Math.max(24, image.height * 0.08);
  const verticalStraight = absDx <= Math.max(24, image.width * 0.08);
  const diagonalDegrees = Math.round(Math.atan2(absDy, Math.max(1, absDx)) * 180 / Math.PI);

  if (verticalStraight && !horizontalStraight) {
    return `straight ${dy >= 0 ? 'down' : 'up'} view ${vertical}`;
  }
  if (horizontalStraight) {
    return `straight eye-level view ${horizontal}`;
  }

  const steepness = diagonalDegrees >= 58 ? 'steep' : diagonalDegrees <= 28 ? 'shallow' : 'clear';
  return `${steepness} diagonal view ${horizontal}, ${vertical}, about ${diagonalDegrees} degrees`;
};

const guideDistanceLabel = (distance: number, image: CanvasImage) => {
  const diagonal = Math.hypot(image.width, image.height);
  const ratio = distance / Math.max(1, diagonal);
  if (ratio < 0.16) return 'very close to the target, intimate close framing';
  if (ratio < 0.32) return 'near the target, medium-close framing';
  if (ratio < 0.52) return 'medium distance from the target, natural coverage';
  return 'farther from the target, wider establishing coverage';
};

const cameraZoomLanguage = (zoom = 0) => {
  const rounded = Math.round(zoom);
  if (rounded <= -70) {
    return `zoom out ${rounded}%: extreme wide-angle / expanded establishing view. The final image should reveal substantially more of the fixed set beyond the current frame edges; infer newly visible left, right, upper, and lower environment from user instructions first, reference images second, and source-scene logic third.`;
  }
  if (rounded <= -35) {
    return `zoom out ${rounded}%: wide-angle view showing more surrounding space than image 1. Extend the camera view outward and describe/preserve plausible side background continuity around the original frame.`;
  }
  if (rounded <= -10) {
    return `zoom out ${rounded}%: slightly wider lens than image 1, revealing a little more scene around the original composition.`;
  }
  if (rounded < 10) {
    return `zoom ${rounded}%: keep close to the original image scale and natural lens coverage.`;
  }
  if (rounded < 38) {
    return `zoom in +${rounded}%: medium-close framing, slightly tighter than image 1 while preserving scene continuity.`;
  }
  if (rounded < 70) {
    return `zoom in +${rounded}%: close-up framing on the violet target with stronger lens compression and less surrounding environment visible.`;
  }
  return `zoom in +${rounded}%: tight close-up / extreme close-up on the violet target, with only necessary contextual background visible.`;
};

const explicitRepositionRequested = (userPrompt: string) => {
  const text = userPrompt.toLowerCase();
  if (!text.trim()) return false;
  const cameraIntent = /\b(camera|view|viewpoint|lens|framing|frame|shot|angle|perspective|pov|focus|zoom|dolly|orbit|pan|tilt|look|looking|toward|towards)\b/.test(text);
  const subjectWords = '(character|subject|object|prop|animal|person|figure|aisha|dora|niura|panther|hawk|camel|creature|prince|seller|guard|girl|boy|woman|man|actor)';
  const moveVerbs = '(move|reposition|relocate|place|put|shift|bring|send|stand|sit|walk|run|turn|pose)';
  const explicitSubjectMove =
    new RegExp(`\\b${moveVerbs}\\b[^.]{0,90}\\b${subjectWords}\\b`).test(text)
    || new RegExp(`\\b${subjectWords}\\b[^.]{0,90}\\b${moveVerbs}\\b`).test(text)
    || new RegExp(`\\b${moveVerbs}\\s+(her|him|it|them)\\b`).test(text);

  if (cameraIntent && !explicitSubjectMove) return false;
  return explicitSubjectMove;
};

export const describeCameraGuide = (guide: CameraGuide, image: CanvasImage) => {
  const angle = Math.atan2(guide.targetY - guide.cameraY, guide.targetX - guide.cameraX) * 180 / Math.PI;
  const distance = Math.hypot(guide.targetX - guide.cameraX, guide.targetY - guide.cameraY);
  const zoomLabel = cameraZoomLanguage(guide.zoom);
  const heightLabel = guide.height === 'low' ? 'low angle'
    : guide.height === 'high' ? 'top-down / high angle'
      : 'eye-level angle';
  const cameraAnchor = cameraStationAnchor(guide.cameraX, guide.cameraY, image.width, image.height);
  const targetAnchor = cameraStationAnchor(guide.targetX, guide.targetY, image.width, image.height);
  const vectorLanguage = cameraVectorLanguage(guide, image);

  return [
    'DYNAMIC CAMERA MAP:',
    `- Invisible 12-point map: camera station ${cameraAnchor.code} is ${cameraAnchor.label}, approximately ${cameraAnchor.xPercent}% image width and ${cameraAnchor.yPercent}% image height. Treat this as the physical camera position inside or around the set, not as a subject marker.`,
    `- Violet target dot: target ${targetAnchor.code} is ${targetAnchor.label}, approximately ${targetAnchor.xPercent}% image width and ${targetAnchor.yPercent}% image height. The lens must look toward this exact target.`,
    `- View direction: ${vectorLanguage}; compass direction ${compassDirection(angle)} from camera station to target.`,
    `- Height and framing: ${heightLabel}; ${zoomLabel}; ${guideDistanceLabel(distance, image)}; camera roll/tilt guide ${Math.round(guide.angle)} degrees.`,
  ].join('\n');
};

export const buildCameraPrompt = (
  userPrompt: string,
  guide: CameraGuide,
  refs: EditReference[],
  image: CanvasImage,
  cameraAgentAnalysis = '',
) => {
  const shouldMoveSubject = explicitRepositionRequested(userPrompt);
  const rawAgentAnalysis = cameraAgentAnalysis.trim();
  const refSentence = refs.length
    ? 'REFERENCE IMAGES: use attached images 2 through 7 only for requested identity, pose, prop, design, or likely off-screen background continuity. Do not let references replace the locked source scene unless the user explicitly asks.'
    : 'REFERENCE IMAGES: no extra reference images are provided; follow only image 1, the user input, the AI director anchors, and the visible camera guide.';
  const subjectRule = shouldMoveSubject
    ? 'SUBJECT REPOSITION RULE: the violet target dot may mark the new requested position or focus of the explicitly mentioned character/object. Move only the requested character/object if the user asked for that movement; keep all other characters and props fixed in 3D space.'
    : 'SUBJECT LOCK: the violet target dot is only the camera aim/focus point. Do not move, remove, or redesign any character, object, prop, animal, or architectural element. Only the camera viewpoint/framing changes.';

  const makeCoreSections = (agentAnalysis: string) => [
    'START TAG: 4K cinematic 3D animated feature movie scene.',
    'Use image 1 as a master shot with overlaid visual instructions: the small camera icon marks the new camera position, the violet line marks the exact direction the camera lens looks, and the violet dot marks the exact camera-view target and focus point. Interpret these visual instructions together with the user input and the AI director additional prompt. Delete the camera icon, violet line, violet dot, labels, and all guide overlays from the new generated image.',
    `USER INPUT: ${userPrompt.trim() || 'change only the camera viewpoint, camera focus, and framing according to the visible camera guide'}.`,
    ...(agentAnalysis
      ? [`AI DIRECTOR ADDITIONAL PROMPT:\n${agentAnalysis}`]
      : []),
    describeCameraGuide(guide, image),
  ];

  const defaultTail = [
    subjectRule,
    refSentence,
    'Only the camera changes its position, focus, lens projection, zoom, and framing, targeting the specifically marked point. Preserve the fixed set, architecture, visible objects, lighting direction, color palette, texture quality, perspective physics, cinematic depth of field, and 3D animated feature-film style. The background may change only as a natural result of the new camera projection, parallax, crop, or wider/narrower framing already described above.',
    'Use the guide to understand the camera icon position, the violet line direction, and the violet target dot. Produce one clean new 4K 16:9 projection with realistic light and shadows, cinematic depth of field, and premium 3D animated movie quality.',
  ];

  const compactTail = [
    subjectRule,
    refSentence,
    'Only camera position, focus, lens projection, zoom/framing, scale, parallax, and visible background angle may change. Keep the same fixed set, characters, objects, architecture, lighting direction, palette, texture, and 3D animated feature-film style. Remove all guide graphics. Return one clean 4K 16:9 cinematic image.',
  ];

  const build = (analysis: string, tail: string[]) => [...makeCoreSections(analysis), ...tail].join('\n\n');
  let prompt = build(rawAgentAnalysis, defaultTail);
  if (prompt.length <= PIXVERSE_PROMPT_LIMIT) return prompt;

  const fixedPrompt = build('', defaultTail);
  const availableForAgent = Math.max(0, rawAgentAnalysis.length - (prompt.length - PIXVERSE_PROMPT_LIMIT) - 80);
  const fittedAgentAnalysis = rawAgentAnalysis.slice(0, availableForAgent).trim();
  prompt = build(fittedAgentAnalysis, defaultTail);
  if (prompt.length <= PIXVERSE_PROMPT_LIMIT) return prompt;

  prompt = build(fittedAgentAnalysis, compactTail);
  if (prompt.length <= PIXVERSE_PROMPT_LIMIT) return prompt;
  if (fixedPrompt.length <= PIXVERSE_PROMPT_LIMIT) return fixedPrompt;
  return prompt.slice(0, PIXVERSE_PROMPT_LIMIT);
};

export const createCameraGuideImage = async (image: CanvasImage, guide: CameraGuide) => {
  const source = await loadImage(image.url);
  const crop = image.crop || { left: 0, right: 0, top: 0, bottom: 0 };
  const cropWidth = Math.max(1, Math.round(source.naturalWidth * Math.max(0.03, 1 - crop.left - crop.right)));
  const cropHeight = Math.max(1, Math.round(source.naturalHeight * Math.max(0.03, 1 - crop.top - crop.bottom)));
  const maxPixels = 5_000_000;
  const sourceScale = Math.min(1, Math.sqrt(maxPixels / Math.max(1, cropWidth * cropHeight)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cropWidth * sourceScale));
  canvas.height = Math.max(1, Math.round(cropHeight * sourceScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create camera guide canvas.');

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

  const sx = canvas.width / image.width;
  const sy = canvas.height / image.height;
  const cx = guide.cameraX * sx;
  const cy = guide.cameraY * sy;
  const tx = guide.targetX * sx;
  const ty = guide.targetY * sy;
  const size = Math.max(26, Math.min(canvas.width, canvas.height) * 0.045);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(176, 96, 255, 0.95)';
  ctx.fillStyle = 'rgba(176, 96, 255, 0.34)';
  ctx.lineWidth = Math.max(4, size * 0.09);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(tx, ty);
  ctx.stroke();

  const arrowAngle = Math.atan2(ty - cy, tx - cx);
  const arrow = size * 0.34;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - Math.cos(arrowAngle - 0.55) * arrow, ty - Math.sin(arrowAngle - 0.55) * arrow);
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - Math.cos(arrowAngle + 0.55) * arrow, ty - Math.sin(arrowAngle + 0.55) * arrow);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(tx, ty, size * 0.23, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.95)';
  ctx.stroke();

  ctx.translate(cx, cy);
  ctx.rotate((guide.angle * Math.PI) / 180);
  ctx.fillStyle = 'rgba(14, 16, 28, 0.78)';
  ctx.strokeStyle = 'rgba(248, 217, 120, 0.94)';
  ctx.lineWidth = Math.max(3, size * 0.07);
  ctx.beginPath();
  ctx.roundRect(-size * 0.42, -size * 0.28, size * 0.84, size * 0.56, size * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(size * 0.42, -size * 0.16);
  ctx.lineTo(size * 0.78, -size * 0.36);
  ctx.lineTo(size * 0.78, size * 0.36);
  ctx.lineTo(size * 0.42, size * 0.16);
  ctx.closePath();
  ctx.fillStyle = 'rgba(248, 217, 120, 0.28)';
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  return canvas.toDataURL('image/png');
};

const imageBounds = (image: CanvasImage) => ({
  x: image.x,
  y: image.y,
  width: image.width,
  height: image.height,
});

export const boundsIntersect = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => (
  a.x < b.x + b.width
  && a.x + a.width > b.x
  && a.y < b.y + b.height
  && a.y + a.height > b.y
);

export const unionBounds = (items: CanvasImage[]) => {
  const first = imageBounds(items[0]);
  return items.slice(1).reduce((bounds, item) => {
    const next = imageBounds(item);
    const minX = Math.min(bounds.x, next.x);
    const minY = Math.min(bounds.y, next.y);
    const maxX = Math.max(bounds.x + bounds.width, next.x + next.width);
    const maxY = Math.max(bounds.y + bounds.height, next.y + next.height);
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }, first);
};

export const createStitchReferenceImage = async (
  items: CanvasImage[],
  bounds: { x: number; y: number; width: number; height: number },
) => {
  const maxPixels = 5_000_000;
  const scale = Math.min(1, Math.sqrt(maxPixels / Math.max(1, bounds.width * bounds.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bounds.width * scale));
  canvas.height = Math.max(1, Math.round(bounds.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create stitch reference canvas.');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const item of items) {
    const source = await loadImage(item.url);
    const crop = item.crop || { left: 0, right: 0, top: 0, bottom: 0 };
    const sx = source.naturalWidth * crop.left;
    const sy = source.naturalHeight * crop.top;
    const sw = source.naturalWidth * Math.max(0.03, 1 - crop.left - crop.right);
    const sh = source.naturalHeight * Math.max(0.03, 1 - crop.top - crop.bottom);
    const centerX = (item.x - bounds.x + item.width / 2) * scale;
    const centerY = (item.y - bounds.y + item.height / 2) * scale;
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);
    ctx.drawImage(
      source,
      sx,
      sy,
      sw,
      sh,
      -item.width * scale / 2,
      -item.height * scale / 2,
      item.width * scale,
      item.height * scale,
    );
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
};

export const buildStitchPrompt = (userPrompt = '') => [
  'Use image 1 as the exact reference collage and rough blocking for the final image.',
  'Preserve the same characters, architecture, objects, character positions, object positions, background, foreground, camera angle, lighting direction, color palette, lens feel, texture quality, and 3D animated feature-film style.',
  'This image is a collage stitched from multiple layers, so it may contain contour artifacts, mismatched lighting, missing contact shadows, scale mismatches, or unnatural cutout edges.',
  'Only heal and integrate the pasted characters and objects so the whole scene becomes one seamless 4K cinematic 3D animated movie frame.',
  'Correct cutout contours, unnatural poses, bad contact points, light mismatch, shadow mismatch, color mismatch, and any visible pasted-layer artifacts.',
  'Do not redesign the composition. Do not invent new characters, objects, architecture, or camera angle unless required to hide collage artifacts.',
  'The final result must look as if all characters and objects were originally photographed/rendered together in the same scene with coherent depth, contact shadows, cinematic light, and unified palette.',
  userPrompt.trim() ? `Additional user direction: ${userPrompt.trim()}` : '',
].filter(Boolean).join(' ');

export const createCameraSourceImage = async (image: CanvasImage) => {
  const source = await loadImage(image.url);
  const crop = image.crop || { left: 0, right: 0, top: 0, bottom: 0 };
  const cropWidth = Math.max(1, Math.round(source.naturalWidth * Math.max(0.03, 1 - crop.left - crop.right)));
  const cropHeight = Math.max(1, Math.round(source.naturalHeight * Math.max(0.03, 1 - crop.top - crop.bottom)));
  const maxPixels = 5_000_000;
  const sourceScale = Math.min(1, Math.sqrt(maxPixels / Math.max(1, cropWidth * cropHeight)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cropWidth * sourceScale));
  canvas.height = Math.max(1, Math.round(cropHeight * sourceScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create camera source canvas.');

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

  return canvas.toDataURL('image/png');
};

export const requestCameraAgentPlan = async (payload: {
  sourceImageUrl: string;
  guideImageUrl: string;
  basePrompt: string;
  userPrompt: string;
  references?: EditReference[];
}) => {
  try {
    const response = await fetch('http://localhost:3005/api/camera-agent-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        referenceImageUrls: (payload.references || []).map(ref => ref.url),
      }),
    });
    const data = await response.json();
    if (!response.ok || !data.ok || !data.analysis) return '';
    return String(data.analysis || '').trim();
  } catch (error) {
    console.warn('Camera agent skipped', error);
    return '';
  }
};

export const requestCreativeMixerPlan = async (payload: {
  canvasImageUrl: string;
  userPrompt: string;
  creativityLevel: 'low' | 'medium' | 'max';
  creativityAmount?: number;
  creativeType: string;
  genre: string;
  references?: EditReference[];
  hasCanvasMoodboard?: boolean;
}) => {
  const response = await fetch('http://localhost:3005/api/creative-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      canvasImageUrl: payload.canvasImageUrl,
      userPrompt: payload.userPrompt,
      creativityLevel: payload.creativityLevel,
      creativityAmount: payload.creativityAmount,
      creativeType: payload.creativeType,
      genre: payload.genre,
      referenceImageUrls: (payload.references || []).map(ref => ref.url),
      hasCanvasMoodboard: Boolean(payload.hasCanvasMoodboard),
    }),
  });
  const text = await response.text();
  let data: any = {};
  try {
    data = JSON.parse(text || '{}');
  } catch {
    data = { error: text };
  }
  if (!response.ok || !data.ok || !data.prompt) {
    throw new Error(data.error || text || 'Creative mixer did not return a prompt.');
  }
  return String(data.prompt || '').slice(0, PIXVERSE_PROMPT_LIMIT);
};

export const requestAiEditImage = async (payload: {
  guideImageUrl: string;
  prompt: string;
  references?: EditReference[];
  model?: string;
}) => {
  const response = await fetch('http://localhost:3005/api/ai-edit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      guideImageUrl: payload.guideImageUrl,
      prompt: payload.prompt.slice(0, PIXVERSE_PROMPT_LIMIT),
      referenceImageUrls: (payload.references || []).map(ref => ref.url),
      model: payload.model || AI_EDIT_MODEL,
    }),
  });
  const text = await response.text();
  let data: any = {};
  try {
    data = JSON.parse(text || '{}');
  } catch {
    data = { error: text };
  }
  if (!response.ok || !data.ok || !data.url) {
    throw new Error(data.error || text || 'AI edit did not return an image.');
  }
  return data.url as string;
};
