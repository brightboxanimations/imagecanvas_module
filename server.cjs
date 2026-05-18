const express = require('express');
const cors = require('cors');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json({ limit: '80mb' }));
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
  const { prompt, imageUrl, maskUrl, models } = req.body;
  if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

  // Simulate generating images for the requested models
  // Models can be an array like ['nano-banana-pro', 'nano-banana-2', 'gpt2-medium']
  const results = [];
  
  for (const model of models) {
    const attachPath = imageUrl ? path.join(__dirname, 'public', imageUrl) : '';
    const imageArgs = attachPath && fs.existsSync(attachPath) ? ['--image', `"${attachPath}"`] : [];
    
    // Inpainting specific args
    const maskArgs = maskUrl ? ['--mask', `"${maskUrl}"`] : [];
    const commandType = maskUrl ? 'inpaint' : 'image';

    const args = ['npx', 'pixverse-cli', 'create', commandType, '--prompt', JSON.stringify(prompt), ...imageArgs, ...maskArgs, '--model', model, '--json'];
    
    console.log(`[generate] CLI cmd for ${model}:`, args.join(' ').substring(0, 200));
    
    // For this prototype, we'll just mock the response to avoid blocking if the CLI isn't installed.
    // In a real environment, you'd execute it like:
    /*
    try {
      const result = await new Promise((resolve, reject) => {
        exec(args.join(' '), { timeout: 300000 }, (err, stdout) => {
          if (err) return reject(err);
          try { resolve(JSON.parse(stdout)); } catch { resolve({ url: 'mock_result.jpg' }); }
        });
      });
      results.push({ model, result });
    } catch (e) {
      console.error(e);
      results.push({ model, error: e.message });
    }
    */
    results.push({ model, result: { url: imageUrl, msg: 'Generated simulated image for ' + model } });
  }

  res.json({ ok: true, results });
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
