const express = require('express');
const cors = require('cors');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json({ limit: '200mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const generatedDir = path.join(__dirname, 'public', 'generated');
fs.mkdirSync(generatedDir, { recursive: true });

const readLocalEnvValue = (key) => {
  const candidates = [
    path.join(__dirname, '.env.local'),
    path.join(__dirname, '.env'),
    path.join(__dirname, '..', 'aisha-cannes-showcase', '.env.local'),
    path.join(__dirname, '..', 'aisha-cannes-showcase', '.env'),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!match || match[1] !== key) continue;
      return match[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return '';
};

const getPrivateEnvValue = (key) => process.env[key] || readLocalEnvValue(key);

const saveDataUrl = (dataUrl, filename) => {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const filePath = path.join(generatedDir, `${filename}.${ext}`);
  fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
  return filePath;
};

const resolveImageInput = (value, filename) => {
  if (!value) return null;
  if (typeof value !== 'string') return null;
  if (value.startsWith('data:image/')) return saveDataUrl(value, filename);
  if (/^https?:\/\//.test(value)) return value;
  if (value.startsWith('/generated/')) return path.join(generatedDir, path.basename(value));
  if (value.startsWith('/')) return value;
  return null;
};

const findImageUrl = (value) => {
  if (!value) return null;
  if (typeof value === 'string') {
    return /^https?:\/\//.test(value) || value.startsWith('/') ? value : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findImageUrl(item);
      if (found) return found;
    }
  }
  if (typeof value === 'object') {
    for (const key of ['url', 'imageUrl', 'outputUrl', 'assetUrl', 'downloadUrl']) {
      const found = findImageUrl(value[key]);
      if (found) return found;
    }
    for (const item of Object.values(value)) {
      const found = findImageUrl(item);
      if (found) return found;
    }
  }
  return null;
};

const mimeFromPath = (filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
};

const imageValueToGeminiPart = async (value, filename) => {
  if (!value || typeof value !== 'string') return null;
  if (value.startsWith('data:image/')) {
    const match = value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return null;
    return { inlineData: { mimeType: match[1], data: match[2] } };
  }

  const resolved = resolveImageInput(value, filename);
  if (!resolved) return null;
  if (/^https?:\/\//.test(resolved)) {
    const response = await fetch(resolved);
    if (!response.ok) return null;
    const arrayBuffer = await response.arrayBuffer();
    const mimeType = response.headers.get('content-type')?.split(';')[0] || 'image/png';
    return { inlineData: { mimeType, data: Buffer.from(arrayBuffer).toString('base64') } };
  }

  if (!fs.existsSync(resolved)) return null;
  return {
    inlineData: {
      mimeType: mimeFromPath(resolved),
      data: fs.readFileSync(resolved).toString('base64'),
    },
  };
};

const extractGeminiText = (data) => {
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  return candidates
    .flatMap((candidate) => candidate?.content?.parts || [])
    .map((part) => part?.text)
    .filter((text) => typeof text === 'string' && text.trim())
    .join('\n\n')
    .trim();
};

const sanitizePromptForPixverse = (prompt) => String(prompt || '').slice(0, 4900);

const IMAGE_MODEL_PRESETS = {
  'nano-banana-2': { model: 'gemini-3.1-flash', quality: '2160p' },
  'nano-banana-2-4k': { model: 'gemini-3.1-flash', quality: '2160p' },
  'gemini-3.1-flash': { model: 'gemini-3.1-flash', quality: '2160p' },
  'nano-banana-pro-2k': { model: 'gemini-3.0', quality: '1440p' },
  'nano-banana-pro': { model: 'gemini-3.0', quality: '1440p' },
  'gemini-3.0': { model: 'gemini-3.0', quality: '1440p' },
  'gpt2-2k-medium': { model: 'gpt-image-2.0', quality: '1440p', detailLevel: 'medium' },
  'gpt-image-2.0': { model: 'gpt-image-2.0', quality: '1440p', detailLevel: 'medium' },
};

const resolveModelPreset = (model) => {
  const key = String(model || 'gemini-3.1-flash');
  return IMAGE_MODEL_PRESETS[key] || { model: key, quality: '2160p' };
};

const runPixverseImage = (args) => new Promise((resolve, reject) => {
  execFile('npx', ['pixverse-cli', 'create', 'image', ...args], { timeout: 600000, maxBuffer: 1024 * 1024 * 12 }, (err, stdout, stderr) => {
    if (err) {
      const detail = (stderr || '').trim();
      const clean = detail || `PixVerse CLI failed${err.code ? ` with exit code ${err.code}` : ''}.`;
      const wrapped = new Error(clean);
      wrapped.code = err.code;
      wrapped.stderr = stderr;
      wrapped.stdout = stdout;
      reject(wrapped);
      return;
    }
    try {
      resolve(JSON.parse(stdout));
    } catch {
      resolve({ raw: stdout, stderr });
    }
  });
});

app.post('/api/generate', async (req, res) => {
  const {
    prompt,
    imageUrl,
    referenceImageUrls = [],
    models = ['gemini-3.1-flash'],
    aspectRatio = '16:9',
  } = req.body;
  if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

  const results = [];

  for (const requestedModel of Array.isArray(models) && models.length ? models : ['gemini-3.1-flash']) {
    const preset = resolveModelPreset(requestedModel);
    const stamp = Date.now();
    const imageInputs = [
      resolveImageInput(imageUrl, `generate-source-${stamp}`),
      ...referenceImageUrls
        .slice(0, 8)
        .map((url, index) => resolveImageInput(url, `generate-ref-${stamp}-${index + 1}`)),
    ].filter(Boolean);
    const imageArgs = imageInputs.length > 1
      ? ['--images', ...imageInputs]
      : imageInputs.length === 1
        ? ['--image', imageInputs[0]]
        : [];
    const cliArgs = [
      '--prompt', sanitizePromptForPixverse(prompt),
      ...imageArgs,
      '--model', preset.model,
      '--quality', preset.quality,
      '--aspect-ratio', aspectRatio,
      ...(preset.detailLevel ? ['--detail-level', preset.detailLevel] : []),
      '--json',
    ];
    console.log(`[generate] PixVerse image ${requestedModel}:`, cliArgs.slice(0, 10).join(' '));
    try {
      const result = await runPixverseImage(cliArgs);
      const url = findImageUrl(result);
      results.push({ model: preset.model, requestedModel, quality: preset.quality, url, result });
    } catch (error) {
      console.error('[generate] failed:', error);
      results.push({ model: preset.model, requestedModel, error: error.message });
    }
  }

  res.json({ ok: true, results });
});

app.post('/api/upload-image', async (req, res) => {
  const { dataUrl, name = 'upload' } = req.body;
  if (!dataUrl) return res.status(400).json({ ok: false, error: 'Missing dataUrl' });
  try {
    const safeName = String(name).replace(/[^a-z0-9._-]+/gi, '-').slice(0, 80) || 'upload';
    const filePath = saveDataUrl(dataUrl, `upload-${Date.now()}-${safeName}`);
    if (!filePath) return res.status(400).json({ ok: false, error: 'Expected a data:image URL' });
    res.json({
      ok: true,
      url: `/generated/${path.basename(filePath)}`,
      localPath: filePath,
    });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message || 'Upload failed' });
  }
});

app.post('/api/heal-background', async (req, res) => {
  const {
    guideImageUrl,
    prompt,
    model = 'gemini-3.1-flash',
    quality = '2160p',
    aspectRatio = '16:9',
  } = req.body;

  if (!guideImageUrl || !prompt) {
    return res.status(400).json({ error: 'Missing guideImageUrl or prompt' });
  }

  const stamp = `heal-guide-${Date.now()}`;
  const guidePath = saveDataUrl(guideImageUrl, stamp);
  if (!guidePath) {
    return res.status(400).json({ error: 'guideImageUrl must be a data:image URL' });
  }

  try {
    const cliArgs = [
      '--prompt', sanitizePromptForPixverse(prompt),
      '--image', guidePath,
      '--model', model,
      '--quality', quality,
      '--aspect-ratio', aspectRatio,
      '--json',
    ];
    console.log('[heal-background] PixVerse image repair:', cliArgs.slice(0, 8).join(' '));
    const result = await runPixverseImage(cliArgs);
    const url = findImageUrl(result);
    if (!url) {
      return res.status(502).json({ ok: false, error: 'PixVerse did not return an image URL', result });
    }
    res.json({ ok: true, url, result });
  } catch (error) {
    console.error('[heal-background] failed:', error);
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.post('/api/camera-agent-plan', async (req, res) => {
  const {
    sourceImageUrl,
    guideImageUrl,
    referenceImageUrls = [],
    basePrompt,
    userPrompt = '',
    model,
  } = req.body;

  if (!guideImageUrl || !basePrompt) {
    return res.status(400).json({ error: 'Missing guideImageUrl or basePrompt' });
  }

  const apiKey = getPrivateEnvValue('GEMINI_API_KEY') || getPrivateEnvValue('GOOGLE_API_KEY');
  if (!apiKey) {
    return res.status(200).json({ ok: false, skipped: true, analysis: '', error: 'Missing GEMINI_API_KEY or GOOGLE_API_KEY' });
  }

  try {
    const stamp = Date.now();
    const safeReferenceUrls = Array.isArray(referenceImageUrls) ? referenceImageUrls.slice(0, 6) : [];
    const imageParts = (await Promise.all([
      imageValueToGeminiPart(sourceImageUrl, `camera-agent-source-${stamp}`),
      imageValueToGeminiPart(guideImageUrl, `camera-agent-guide-${stamp}`),
      ...safeReferenceUrls.map((url, index) => imageValueToGeminiPart(url, `camera-agent-ref-${stamp}-${index + 1}`)),
    ])).filter(Boolean);

    if (!imageParts.length) {
      return res.status(400).json({ ok: false, error: 'No camera agent image parts could be prepared' });
    }

    const directorPrompt = [
      'You are Theo, an expert 3D animated feature-film cinematographer and continuity supervisor.',
      'You will receive image 1 as the clean source scene and image 2 as the same scene with a visible camera icon, violet line, and violet target/focus dot.',
      'Optional images 3 and onward are references. Use them only when the user input or source scene does not fully reveal identity, pose, location geography, camera-facing background, or off-screen continuity.',
      '',
      'Your job is NOT to generate an image. Your job is to write only the AI DIRECTOR ADDITIONAL PROMPT fragment for camera anchoring. The image model already sees image 1, so do NOT describe, caption, or summarize the whole source image.',
      'Any source summary is wrong. Never write broad setup sentences like "The scene is set...", "In the foreground...", "In the far background...", or long lists of what image 1 already contains. The final image model will see that directly.',
      'Describe only camera-specific changes and anchors: where the camera station is in relation to real subjects/set objects, where the lens points along the violet line, what the violet dot targets, shot type, target action/emotion/interaction, and what becomes newly framed, cropped, OTS, POV, hidden, or implied.',
      'Mention background only when the requested camera move or zoom changes what the camera would see behind/beside the target. If the visible source background stays the same, write one short sentence saying the image-1 background remains continuous from the new projection.',
      'Do not use bare screen-left/screen-right. If you mention image left/right, pair it with real anchors, for example "left side of the image near Aisha and the panther" or "right side near the ruined wall and hourglass".',
      'The camera icon is the camera station. The violet line shows where the lens looks. The violet dot is the exact target/focus point. Interpret all three together with the user input.',
      'Camera position language is not character movement. If the user did not explicitly ask to move a character/object, all characters and objects stay fixed in world space and only the virtual camera moves.',
      'Do not misread action: if a creature is flying, hovering, standing, running, lying, or sitting, name that exact action from the image. Never say a flying hawk/creature is sitting unless it is visibly perched.',
      '',
      'Background priority is mandatory ONLY when background changes because of camera angle, OTS/POV, target background, or zoom-out: first obey explicit user background instructions, second use reference images, third deduce unseen background from the fixed 3D set in image 1. If the background remains the same visible source background, do not list desert/sky/building details; just say it remains image-1 continuous from the new projection.',
      'Zoom priority is mandatory: if the coded prompt says zoom out / negative zoom, describe what newly appears beyond the current frame edges. If the coded prompt says zoom in / positive zoom, name the shot size: medium close-up, close-up, tight close-up, extreme close-up, OTS insert, profile two-shot, 2/3 view, wide shot, or establishing shot as appropriate.',
      'If the new camera angle would hide a currently visible character/object, explicitly say that it becomes out of frame or occluded due to the camera change; do not delete it from the world.',
      'For OTS or POV views, describe whose shoulder/back/side is in the foreground, their pose and emotion, who or what they are looking toward, and what remains visible beside and behind the target.',
      'Before answering, run this checklist internally: camera station anchored to real object/character/set detail, lens direction, target identity/location, target pose/action/emotion/interaction, important characters/creatures/props only as they appear in the NEW requested view, which anchors become cropped/occluded, background behind target only if needed, side anchors around target, shot type/framing, and preservation rule.',
      '',
      'Return plain text with these exact section labels. Do not add markdown fences. Start directly with CAMERA ANCHOR AND SHOT. Keep the answer useful and complete; no generic source-image summary:',
      'CAMERA ANCHOR AND SHOT: Say where the camera station is, anchored to real objects/characters/set detail, what direction the lens follows along the violet line, what the violet dot targets, camera height/angle, and shot type/framing.',
      'TARGET ACTING AND BLOCKING: Describe the target subject/object action, emotion, pose, interaction, and nearby visible anchors. Mention other characters/creatures/props only if they remain in the NEW camera view, become OTS/foreground/background, become cropped, or go out of frame.',
      'NEW VIEW BACKGROUND: Describe what is behind and beside the target only if camera angle/zoom makes it newly important or different. If unchanged, write one short sentence: background remains the continuous image-1 set, only seen from the new camera projection.',
      'FINAL CHECK: Confirm guide graphics disappear, source scene remains locked, and only camera projection/framing changes unless user explicitly requested subject/object repositioning.',
      '',
      `USER INPUT: ${userPrompt || '(none)'}`,
      '',
      `CODED CAMERA MAP FROM APP:\n${basePrompt || ''}`,
      '',
      'Use the coded camera map only as support; do not repeat it mechanically. Be concrete, cinematic, spatial, and useful for image generation.',
    ].join('\n');

    const geminiModel = String(model || getPrivateEnvValue('GEMINI_MODEL') || 'gemini-2.5-flash');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);
    const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { text: directorPrompt },
            ...imageParts,
          ],
        }],
        generationConfig: {
          temperature: 0.18,
          topP: 0.82,
          maxOutputTokens: 1800,
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const text = await upstream.text();
    let data = {};
    try {
      data = JSON.parse(text || '{}');
    } catch {
      data = { raw: text };
    }
    if (!upstream.ok) {
      return res.status(upstream.status).json({ ok: false, error: text || 'Gemini camera agent failed' });
    }

    const analysis = extractGeminiText(data);
    res.json({ ok: Boolean(analysis), analysis, model: geminiModel, raw: analysis ? undefined : data });
  } catch (error) {
    console.error('[camera-agent-plan] failed:', error);
    res.status(200).json({ ok: false, analysis: '', error: error.message || 'Camera agent failed' });
  }
});

app.post('/api/creative-plan', async (req, res) => {
  const {
    canvasImageUrl,
    referenceImageUrls = [],
    userPrompt = '',
    creativityLevel = 'medium',
    creativeType = 'master shot',
    genre = '3D animation',
    model,
  } = req.body;

  if (!canvasImageUrl) {
    return res.status(400).json({ ok: false, error: 'Missing canvasImageUrl' });
  }

  const apiKey = getPrivateEnvValue('GEMINI_API_KEY') || getPrivateEnvValue('GOOGLE_API_KEY');
  if (!apiKey) {
    const fallbackPrompt = sanitizePromptForPixverse([
      `[TYPE] ${creativeType}.`,
      `[GENRE FUSION] ${genre}, premium cinematic 3D animated feature-film design.`,
      '[STYLE REFERENCES] Use a coherent award-winning visual language with expressive lighting, rich material texture, and strong composition.',
      `[SCENE/SUBJECT DESCRIPTION] ${userPrompt || 'Create a beautiful, original composition from the canvas images.'}`,
      '[CANVAS IMAGE INSTRUCTIONS] Use image 1 as the exact canvas reference collage. Preserve the most important subjects, shapes, color relationships, and spatial blocking while integrating everything into one seamless new image.',
      '[TECHNICAL CLOSURE] Render one clean 4K 16:9 image, no guide marks, no UI, cohesive lighting, shadows, color palette, camera lens feel, and finished cinematic quality.',
    ].join('\n'));
    return res.json({ ok: true, prompt: fallbackPrompt, skipped: true });
  }

  try {
    const stamp = Date.now();
    const safeRefs = Array.isArray(referenceImageUrls) ? referenceImageUrls.slice(0, 9) : [];
    const imageParts = (await Promise.all([
      imageValueToGeminiPart(canvasImageUrl, `creative-canvas-${stamp}`),
      ...safeRefs.map((url, index) => imageValueToGeminiPart(url, `creative-ref-${stamp}-${index + 1}`)),
    ])).filter(Boolean);

    if (!imageParts.length) {
      return res.status(400).json({ ok: false, error: 'No creative canvas image could be prepared' });
    }

    const normalizedLevel = String(creativityLevel).toLowerCase() === 'max' ? 'crazy' : String(creativityLevel).toLowerCase();
    const strategy = normalizedLevel === 'low'
      ? 'LOW: follow the user closely, use all canvas images directly, add only practical cinematic improvements, and use 1-2 natural references from the same discipline.'
      : normalizedLevel === 'crazy'
        ? 'CRAZY: use at least 2 canvas images, combine 3-5 references from different disciplines, include at least one experimental or lesser-known artist, and invent beautiful-but-weird material/composition ideas without chaos.'
        : 'MEDIUM: use 70-100% of canvas images, combine 2-3 references from different disciplines, add unexpected but harmonious props, textures, lighting, camera language, and design details.';

    const closureByType = {
      character: 'Render as a single cohesive character portrait where anatomy, clothing, accessories, expression, and atmosphere fuse into one unified design.',
      prop: 'Render as a single object study where every surface, material, and detail integrates into one unified artifact with history, weight, and purpose.',
      location: 'Render as a single continuous environment where architecture, atmosphere, lighting, and surface detail merge into one place the viewer could step inside.',
      'master shot': 'Compose as a single cinematic frame where every character, prop, environment detail, and atmospheric element belongs in one unified moment, as if captured in one exposure of a world that always existed.',
      poster: 'Design as a finished poster image with iconic silhouette, strong negative space, and typography only if the user requested text.',
      ad: 'Design as a polished advertising image with a product or subject hero moment, aspirational lighting, and clean space for message only if requested.',
    };
    const typeKey = String(creativeType).toLowerCase();
    const typeClosure = closureByType[typeKey] || closureByType['master shot'];

    const directorPrompt = [
      'You are Theo, an award-winning creative director, 3D animated feature-film designer, cinematographer, and prompt architect for Aisha Cannes Canvas Creative Mode.',
      'You will receive image 1 as the current canvas/collage. Optional images 2 onward are extra style or subject references.',
      'Your task is to write ONE final PixVerse image-generation prompt, not commentary.',
      '',
      'Use this compulsory final prompt formula exactly, with section labels:',
      '[TYPE] + [GENRE FUSION] + [STYLE REFERENCES] + [SCENE/SUBJECT DESCRIPTION] + [CANVAS IMAGE INSTRUCTIONS] + [TECHNICAL CLOSURE]',
      '',
      'Creativity mixer rules from the project skill:',
      '- Always name at least one real artist, director, architect, fashion designer, photographer, studio, or visual creator and describe the TECHNIQUE, not just the name.',
      '- Include materials, lighting, surface texture, camera language, and production-quality closure.',
      '- Use canvas images according to the creativity level.',
      `- Current creativity level: ${normalizedLevel.toUpperCase()}. ${strategy}`,
      '- Low creativity uses thread matching. Medium can use thread matching or contrast fusion. Crazy can use contrast fusion or cross-pollination.',
      '- If style references are attached, low matches them directly, medium fuses their strongest elements, crazy treats them as creative catalysts.',
      '- The final result must be beautiful, coherent, and usable by an image model, never random noise.',
      '',
      'Reference vocabulary you may draw from when useful:',
      '3D animation: Pete Docter emotional staging, Dean DeBlois aerial cinematography, Alberto Mielgo painterly 3D, Spider-Verse print texture, Tonko House watercolor depth.',
      'Sci-fi/action: Denis Villeneuve monolithic scale, Ralph McQuarrie mythic blocking, Syd Mead reflective futurism, Moebius crystalline desert space, James Cameron bioluminescent ecosystem logic.',
      'Horror/thriller: Hitchcock suspense geometry, David Lynch uncanny red-curtain logic, Junji Ito ink-spiral dread, Ari Aster daylight horror, Fincher/Villeneuve controlled tension.',
      'Comedy/drama/music/ad: Wes Anderson symmetry, Edgar Wright kinetic montage, Wong Kar-wai neon atmosphere, Barry Jenkins intimate close-ups, Michel Gondry handmade spectacle, Apple product-light precision.',
      'Architecture/fashion/art: Gaudi organic architecture, Zaha Hadid fluid futurism, Tadao Ando light/concrete, Iris van Herpen kinetic couture, Klimt gold ornament, Turrell light chambers, Basquiat raw graphic energy.',
      '',
      'Canvas analysis requirements:',
      '- Analyze all visible images on the canvas.',
      '- Assign what each visible image contributes: character reference, prop reference, location/background, color palette, texture, mood, or abstract inspiration.',
      '- The final prompt can mention image numbers, e.g. "image 1 canvas reference", but should not over-describe UI or temporary canvas borders.',
      '- If the user input is vague, make a confident artistic decision matching the selected type and genre.',
      '- For poster/ad types, include text only if the user asks for text.',
      '',
      'Prompt constraints:',
      '- Return only the final prompt text. No markdown fences. No explanations.',
      '- Maximum 4900 characters.',
      '- Keep it image-generator ready, concrete, and cinematic.',
      `- Selected type: ${creativeType}`,
      `- Selected genre/fusion: ${genre}`,
      `- User direction: ${userPrompt || '(none)'}`,
      `- Mandatory type closure idea: ${typeClosure}`,
    ].join('\n');

    const geminiModel = String(model || getPrivateEnvValue('GEMINI_MODEL') || 'gemini-2.5-flash');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);
    const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { text: directorPrompt },
            ...imageParts,
          ],
        }],
        generationConfig: {
          temperature: normalizedLevel === 'low' ? 0.46 : normalizedLevel === 'crazy' ? 0.92 : 0.72,
          topP: normalizedLevel === 'crazy' ? 0.94 : 0.86,
          maxOutputTokens: 2200,
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const text = await upstream.text();
    let data = {};
    try {
      data = JSON.parse(text || '{}');
    } catch {
      data = { raw: text };
    }
    if (!upstream.ok) {
      return res.status(upstream.status).json({ ok: false, error: text || 'Gemini creative mixer failed' });
    }

    const prompt = sanitizePromptForPixverse(
      extractGeminiText(data)
        .replace(/```[a-z]*|```/gi, '')
        .replace(/^final prompt:\s*/i, '')
        .trim()
    );
    if (!prompt) {
      return res.status(502).json({ ok: false, error: 'Gemini returned an empty creative prompt', raw: data });
    }
    res.json({ ok: true, prompt, model: geminiModel });
  } catch (error) {
    console.error('[creative-plan] failed:', error);
    res.status(500).json({ ok: false, error: error.message || 'Creative mixer failed' });
  }
});

app.post('/api/ai-edit', async (req, res) => {
  const {
    guideImageUrl,
    referenceImageUrls = [],
    prompt,
    model = 'gemini-3.1-flash',
    quality = '2160p',
    aspectRatio = '16:9',
  } = req.body;

  if (!guideImageUrl || !prompt) {
    return res.status(400).json({ error: 'Missing guideImageUrl or prompt' });
  }

  const stamp = Date.now();
  const imageInputs = [
    resolveImageInput(guideImageUrl, `ai-edit-guide-${stamp}`),
    ...referenceImageUrls
      .slice(0, 6)
      .map((url, index) => resolveImageInput(url, `ai-edit-ref-${stamp}-${index + 1}`)),
  ].filter(Boolean);

  if (!imageInputs.length) {
    return res.status(400).json({ error: 'No usable edit image was provided' });
  }

  try {
    const imageArgs = imageInputs.length > 1
      ? ['--images', ...imageInputs]
      : ['--image', imageInputs[0]];
    const cliArgs = [
      '--prompt', sanitizePromptForPixverse(prompt),
      ...imageArgs,
      '--model', model,
      '--quality', quality,
      '--aspect-ratio', aspectRatio,
      '--json',
    ];
    console.log('[ai-edit] PixVerse image edit:', cliArgs.slice(0, 10).join(' '));
    const result = await runPixverseImage(cliArgs);
    const url = findImageUrl(result);
    if (!url) {
      return res.status(502).json({ ok: false, error: 'PixVerse did not return an image URL', result });
    }
    res.json({ ok: true, url, result });
  } catch (error) {
    console.error('[ai-edit] failed:', error);
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.listen(3005, () => {
  console.log('Server running on http://localhost:3005');
});
