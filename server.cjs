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

const saveImageBuffer = (buffer, mimeType, filename) => {
  const safeMime = String(mimeType || '').split(';')[0].toLowerCase();
  const ext = safeMime.includes('jpeg') ? 'jpg'
    : safeMime.includes('webp') ? 'webp'
      : safeMime.includes('gif') ? 'gif'
        : 'png';
  const safeName = String(filename || 'remote-image')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'remote-image';
  const filePath = path.join(generatedDir, `${safeName}.${ext}`);
  fs.writeFileSync(filePath, buffer);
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

const sanitizePromptForPixverse = (prompt) => String(prompt || '');
const limitPromptForPixverse = (prompt) => String(prompt || '').slice(0, 4900);

const normalizePromptLabel = (value) => String(value || '')
  .replace(/[-_]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const creativeSubjectPhrase = (creativeType, genre) => {
  const type = normalizePromptLabel(creativeType).toLowerCase();
  const genreLabel = normalizePromptLabel(genre) || '3D animation';
  if (type.includes('character')) return 'character sheet';
  if (type.includes('prop')) return 'prop sheet';
  if (type.includes('location')) return 'location design';
  if (type.includes('poster')) return 'poster image';
  if (type === 'ad' || type.includes('advert')) return 'advertising image';
  if (type.includes('photo')) return 'photographic image';
  if (type.includes('art')) return 'art image';
  if (type.includes('trailer')) return `cinematic trailer keyframe from a ${genreLabel} movie`;
  return `master shot from a ${genreLabel} movie`;
};

const creativeStandalonePhrase = (creativeType, genre) => {
  const type = normalizePromptLabel(creativeType).toLowerCase();
  const genreLabel = normalizePromptLabel(genre) || '3D animation';
  if (type.includes('character')) return `character sheet in ${genreLabel} style`;
  if (type.includes('prop')) return `prop sheet in ${genreLabel} style`;
  if (type.includes('location')) return `location design for a ${genreLabel} movie`;
  if (type === 'ad' || type.includes('advert')) return `ad in ${genreLabel} style`;
  if (type.includes('trailer')) return `trailer storyboard for a ${genreLabel} movie`;
  if (type.includes('poster')) return `poster in ${genreLabel} style`;
  if (type.includes('photo')) return `hyperrealistic photo in ${genreLabel} style`;
  if (type.includes('art')) return `art image in ${genreLabel} style`;
  return `cinematic scene in ${genreLabel} style`;
};

const buildCreativeOpeningDirective = (creativeType, genre) =>
  `Create a complete new image of: ${creativeSubjectPhrase(creativeType, genre)}.`;

const promptIntegrityDirective =
  'Do not clip or reduce this prompt. Use this exact full prompt and its full length for the image render.';

const buildCreativeMoodboardDirective = (creativeType, genre) =>
  `Use the attached image 1 as moodboard only for the reference of the style and creative inspiration; this is only the moodboard for style, colors, and technique. The new image should be a standalone completely new image of ${creativeStandalonePhrase(creativeType, genre)}.`;

const normalizedCreativeBars = (value, fallbackLevel = 'medium') => {
  if (Number.isFinite(Number(value))) {
    return Math.max(0, Math.min(10, Math.round(Number(value))));
  }
  const level = String(fallbackLevel || '').toLowerCase();
  if (level === 'low') return 3;
  if (level === 'max' || level === 'crazy') return 10;
  return 5;
};

const creativeModeFromBars = (bars) => {
  if (bars <= 1) return 'base';
  if (bars <= 5) return 'low';
  if (bars <= 9) return 'medium';
  return 'crazy';
};

const genreCraftPhrase = (genre) => {
  const label = normalizePromptLabel(genre) || '3D animation';
  const lower = label.toLowerCase();
  if (lower.includes('3d')) return 'AAA 3D animated feature-film style, cinematic depth, expressive shapes, polished production lighting';
  if (lower.includes('2d')) return 'high-end 2D animation style with clear shape language, hand-crafted color design, readable silhouettes, and expressive line rhythm';
  if (lower.includes('horror')) return 'horror-film atmosphere, controlled dread, unsettling beauty, sharp silhouette design, tense shadows, and disturbing but elegant detail';
  if (lower.includes('thriller')) return 'thriller-film tension, precise suspense blocking, controlled contrast, restrained palette, and urgent visual storytelling';
  if (lower.includes('action')) return 'action-film energy, dynamic diagonals, kinetic staging, readable impact, and dramatic light direction';
  if (lower.includes('fantasy')) return 'fantasy-adventure wonder, mythic scale, magical materials, atmospheric depth, and elegant worldbuilding details';
  if (lower.includes('comedy')) return 'comedy timing, expressive readable posing, playful contrast, elegant exaggeration, and instantly understandable visual joke structure';
  if (lower.includes('drama')) return 'dramatic emotional realism, intimate lighting, subtle expression, careful blocking, and grounded cinematic atmosphere';
  if (lower.includes('music')) return 'music-video rhythm, bold color beats, stylized camera energy, graphic silhouettes, and performance-driven visual flow';
  if (lower.includes('sci')) return 'science-fiction design logic, futuristic materials, atmospheric scale, precise technology detail, and cinematic speculative worldbuilding';
  return `${label} visual language with cinematic staging, strong material specificity, coherent palette, and award-level image craft`;
};

const genreExcellenceDirective = (genre, bars) => {
  const label = normalizePromptLabel(genre) || '3D animation';
  if (bars >= 10) {
    return `Use the selected ${label} genre as the main anchor, drawing on the most critically and commercially successful traditional and modern examples of that genre for pacing, staging, atmosphere, visual hierarchy, and audience readability. Then fuse it with unexpected complementary or opposite visual disciplines so the result feels like a new coherent art-house experiment, not a collage. The fusion must be qualitative, elegant, and visually appealing: one shared harmony thread in palette, geometry, light behavior, material logic, or emotional tone must bind every influence.`;
  }
  return `Use the selected ${label} genre as the main anchor, drawing on the most critically and commercially successful traditional and modern examples of that genre for pacing, staging, atmosphere, visual hierarchy, and audience readability. Keep the result professional, coherent, and genre-specific.`;
};

const typeBlueprintForCreative = (creativeType, genre, bars) => {
  const type = normalizePromptLabel(creativeType).toLowerCase();
  const genreLabel = normalizePromptLabel(genre) || '3D animation';
  const craft = genreCraftPhrase(genre);
  const creativityNote = bars <= 1
    ? 'Keep the user prompt as the locked core brief. Do not invent a new subject. Add only the required professional format, selected type, selected genre, and moodboard-style interpretation.'
    : bars <= 5
      ? 'Improve the user prompt with clearer design language, richer materials, better camera/composition, and a professional finish. Do not name famous directors, painters, artists, or designers.'
      : bars <= 9
        ? 'Expand the user prompt with stronger cinematic staging, more original details, richer world logic, and unusual but coherent design choices while keeping the user brief dominant.'
        : 'Keep the selected type, selected genre, user core, and any attached reference identity, then create a bold experimental fusion with surprising but harmonious style logic.';

  if (type.includes('character')) {
    return [
      `Create a character card / character sheet for a completely new character in ${genreLabel} style.`,
      'Required layout: four clear panels on a clean simple background: front full-body relaxed natural pose, close-up portrait, side view, and back full-body view. Add small high-resolution insert panels for main props, accessories, costume details, texture samples, or signature marks when useful.',
      `The character must be new and original, not a copy of the moodboard image. Use image 1 only to reinterpret style, color, technique, atmosphere, and visual taste; never treat image 1 as exact character identity.`,
      `Genre treatment: ${craft}.`,
      'Describe anatomy, face language, costume silhouette, hair/fur/skin/materials, accessories, expression, attitude, and production-ready model-sheet clarity.',
      creativityNote,
    ].join(' ');
  }

  if (type.includes('prop')) {
    return [
      `Create a prop sheet for a completely new prop in ${genreLabel} style.`,
      'Required layout: four angles/views with high detail and resolution as if for a production-ready 3D model sheet: front, side, back, and detailed close-up/cutaway. Add material swatches, functional details, wear, scale clues, engravings, mechanisms, or magical/technological logic when useful.',
      `The prop must be new and original, not a copy of the moodboard image. Use image 1 only to reinterpret style, color, technique, material taste, lighting mood, and design language.`,
      `Genre treatment: ${craft}.`,
      'Describe silhouette, construction, surface texture, material behavior, purpose, story function, scale, and how it would be held, displayed, used, or filmed.',
      creativityNote,
    ].join(' ');
  }

  if (type.includes('location')) {
    return [
      `Create a master wide shot of a completely new location for a ${genreLabel} movie.`,
      'Required view: front-facing wide location design with clearly readable left side, right side, and front/center geography. The location must feel ready to shoot in, with a coherent environment, readable entrances/exits, depth, foreground, midground, and background.',
      'If interior, describe furniture, interior decor, props, walls, floors, ceiling/lighting, cultural design logic, and how characters would move through the space. If exterior, describe architecture or natural forms, visible objects/props, terrain, weather, time of day, atmosphere, and environmental storytelling.',
      `The location must be new and original, not a copy of the moodboard image. Use image 1 only to reinterpret style, color, technique, architecture taste, atmosphere, and production-design vibe.`,
      `Genre treatment: ${craft}.`,
      'If the user names a culture, era, country, technology level, or story world, integrate it into the architecture, objects, surfaces, signage/symbols if appropriate, and environmental details.',
      creativityNote,
    ].join(' ');
  }

  if (type === 'ad' || type.includes('advert')) {
    return [
      `Create a professional advertising image in ${genreLabel} style.`,
      'Default format: if the user did not specify otherwise, design a polished hero ad with one clear product/subject, a readable emotional promise, aspirational lighting, and space for copy only if the user asks for text.',
      'If the user attaches product or presenter references in the prompt box, use those as exact references. Image 1 remains moodboard only for style and vibe.',
      `Genre treatment: ${craft}. ${genreExcellenceDirective(genre, bars)}`,
      'Describe product hero placement, presenter/character gesture if any, expression, interaction, camera angle, visual joke or emotional hook if useful, background, light, material finish, and premium commercial polish.',
      creativityNote,
    ].join(' ');
  }

  if (type.includes('trailer')) {
    return [
      `Create a 3x3 trailer storyboard for a ${genreLabel} movie.`,
      'Required layout: nine 16:9 panels in a clean 3x3 grid. Each panel has a small readable number in the upper-right corner. The panels should feel like dynamic camera captures of trailer progression, not random stills.',
      'For each panel, describe the shot purpose, actors/creatures/objects, action, emotion, interaction, camera position, lens/framing, movement energy, location, light, and escalation.',
      'If the user attaches characters, locations, props, or script references in the prompt box, use them as exact references where requested. Image 1 remains moodboard only for style and vibe.',
      `Genre treatment: ${craft}. ${genreExcellenceDirective(genre, bars)}`,
      'Make the trailer progression readable: hook, escalation, reveal, danger/wonder, emotional beat, kinetic beat, and final iconic image.',
      creativityNote,
    ].join(' ');
  }

  if (type.includes('photo')) {
    return [
      `Create a hyperrealistic photographic image in ${genreLabel} style.`,
      'Always use words like hyperrealistic, natural textures, believable lens behavior, real light falloff, physical contact shadows, natural pose, and photographic depth.',
      'If the user attaches a character, prop, sketch, 3D render, or doodle in the prompt box, convert it into a realistic photographed subject while preserving identity or intended design. Image 1 remains moodboard only for style and vibe.',
      'Specify camera type or photographic language according to the concept: editorial cinematic, studio portrait, art-house, retro film, documentary, fashion, product, environmental portrait, macro, or architectural photography.',
      `Genre treatment: ${craft}. ${genreExcellenceDirective(genre, bars)}`,
      'Describe lens, focal length feel, aperture/depth of field, composition, pose, texture, background, lighting setup, color grade, and realism constraints.',
      creativityNote,
    ].join(' ');
  }

  if (type.includes('art')) {
    return [
      `Create a finished art image in ${genreLabel} style.`,
      'Describe the medium, surface, composition, paint/ink/digital/material behavior, brushstroke or mark-making logic, texture, symbolic structure, color behavior, and display quality.',
      'For GPT-2 image models, never name famous artists, painters, designers, directors, or celebrities. Describe recognizable visual language through medium, brushwork, geometry, palette, period, material, and composition only.',
      'For non-GPT image models at maximum creativity, famous references may be named if they genuinely help the fusion; below maximum creativity, prefer descriptive style language.',
      `Genre treatment: ${craft}. ${genreExcellenceDirective(genre, bars)}`,
      'Use the canvas moodboard only as inspiration for style, palette, technique, and emotional temperature, then create a standalone artwork.',
      creativityNote,
    ].join(' ');
  }

  if (type.includes('poster')) {
    return [
      `Create a top-tier poster image in ${genreLabel} style.`,
      'Default poster purpose: a world-class movie poster unless the user specifies an ad, event, product, album, or other poster type. Include a title only if the user asks for text or provides the title. Include awards/logos/laurels only if the user requests them.',
      'Support both 16:9 and 9:16 poster thinking: strong central idea, iconic silhouette, negative space, graphic hierarchy, readable focal point, premium finish, and genre-specific visual promise.',
      'If the user attaches character/product/location references in the prompt box, use those as exact references. Image 1 remains moodboard only for style and vibe.',
      `Genre treatment: ${craft}. ${genreExcellenceDirective(genre, bars)}`,
      'Describe composition, title area if needed, subject pose, lighting, background symbolism, palette, texture, and poster-grade contrast.',
      creativityNote,
    ].join(' ');
  }

  if (type.includes('master') || type.includes('shot')) {
    return [
      `Create a dynamic master shot / cinematic scene in ${genreLabel} style.`,
      'Required scene logic: wide readable shot with cinematic angle and genre-specific vibe. Include actors/creatures/objects when relevant, their poses, emotions, interaction, and anchored positions relative to environment objects.',
      'Describe left, right, and front/center visual information when useful: props, architecture, weather, light, signs of story, foreground, midground, background, and camera focus.',
      'If the user attaches characters, props, or locations in the prompt box, use those as exact references. Image 1 remains moodboard only for style and vibe.',
      `Genre treatment: ${craft}. ${genreExcellenceDirective(genre, bars)}`,
      'Specify camera angle, lens feel, focus, composition, light direction, color palette, character type, and scene action so the result feels like one coherent shot rather than a collage.',
      creativityNote,
    ].join(' ');
  }

  return [
    `Create a professional ${creativeSubjectPhrase(creativeType, genre)} in ${genreLabel} style.`,
    `Genre treatment: ${craft}.`,
    'Use image 1 as moodboard only, never as an exact subject reference unless the user explicitly attached a separate reference image for identity.',
    creativityNote,
  ].join(' ');
};

const isTrailerCreativeType = (creativeType) =>
  normalizePromptLabel(creativeType).toLowerCase().includes('trailer');

const buildTrailerStoryboardPanels = (userPrompt, genre, bars = 5) => {
  const genreLabel = normalizePromptLabel(genre) || '3D animation';
  const premise = trimToSentenceish(
    String(userPrompt || '').trim() ||
      `Create an original ${genreLabel} trailer story from the selected moodboard style.`,
    340
  );
  const wildLayer = bars >= 10
    ? 'Bold experimental fusion, but readable and beautiful.'
    : bars >= 6
      ? 'Add cinematic escalation and richer world logic.'
      : 'Preserve the premise and clarify trailer structure.';
  return [
    `Premise distilled from user direction: ${premise}`,
    'Panel 1: Hook wide shot. Establish the protagonist in their ordinary world or false reality, isolated by architecture/light, with one visual clue that something is wrong.',
    'Panel 2: Inciting close-up. Introduce the key companion, object, discovery, or threat with a memorable silhouette and an action that changes the protagonist emotion.',
    'Panel 3: Choice/escape diagonal action shot. The protagonist crosses a boundary, opens a forbidden route, runs, hides, or commits to the journey; urgency and personality share one frame.',
    'Panel 4: First world reveal epic wide. Show the new environment at its most beautiful and specific: culture, nature, technology, architecture, scale, weather, and wonder.',
    'Panel 5: Chase/danger kinetic shot. Opposition closes in; the protagonist and allies improvise. Use readable motion, foreground obstacle, and clear threat direction.',
    'Panel 6: Ally/relationship ensemble beat. Show new friends, rivals, or a funny/emotional bond; poses, eye-lines, and spacing reveal trust or conflict.',
    'Panel 7: Truth reveal dramatic shot. The central lie, secret, or world logic becomes visible; wonder and betrayal or fear collide in one readable discovery.',
    'Panel 8: Identity/stakes close-up or two-shot. Reveal what the protagonist truly is, wants, or risks; frame emotion, symbolic light, and the companion/threat as mirror.',
    `Panel 9: Final iconic trailer image. A powerful silhouette or heroic wide that sells the whole movie: protagonist, stakes, world, danger, wonder, and cliffhanger. ${wildLayer}`,
  ].join('\n');
};

const buildDeterministicCreativePrompt = ({
  openingDirective,
  moodboardDirective,
  userDirectionDirective,
  creativeType,
  genre,
  userPrompt,
  bars,
  typeClosure,
  referenceCount = 0,
}) => {
  const typeLabel = normalizePromptLabel(creativeType) || 'master shot';
  const genreLabel = normalizePromptLabel(genre) || '3D animation';
  const blueprint = typeBlueprintForCreative(creativeType, genre, bars);
  const userLine = String(userPrompt || '').trim();
  const independentRefs = referenceCount > 0
    ? `Independent attached references start from image 2. Unlike image 1, these can be used as exact character, prop, product, or location references when the user prompt asks for them. Preserve identity for attached character references unless creativity is maximum and the user asks for transformation.`
    : '';
  const subjectBody = isTrailerCreativeType(creativeType)
    ? buildTrailerStoryboardPanels(userLine, genre, bars)
    : `${userLine || `Create a new ${typeLabel}.`} ${blueprint} ${independentRefs}`;
  return sanitizePromptForPixverse([
    promptIntegrityDirective,
    openingDirective,
    moodboardDirective || '',
    userDirectionDirective || '',
    '[OPENING: Type + Genre declaration]',
    `${typeLabel} in ${genreLabel}.`,
    '[STYLE BLOCK: Artist/director/designer references with technique keywords]',
    `No famous artist, director, designer, painter, or celebrity names. Describe the style directly through technique, form, material, camera language, color, and genre craft. ${genreCraftPhrase(genre)}.`,
    '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]',
    subjectBody,
    '[DETAIL BLOCK: Materials, textures, lighting, atmosphere]',
    'Add concrete materials, texture quality, color palette, atmosphere, lighting direction, shadow behavior, scale cues, and production-ready detail. Keep everything coherent with the selected type and genre.',
    '[COMPOSITION: Camera angle, framing, spatial layout]',
    'Use clear readable composition, strong subject hierarchy, clean framing, cinematic depth, and enough negative space or panel separation for the selected asset type.',
    '[CREATIVE ADDITIONS: Agent additions based on creativity level]',
    bars <= 1
      ? 'Base mode: preserve the user prompt and add only this required professional format and selected type/genre logic.'
      : 'Controlled mode: enrich the user prompt with precise craft and coherent details, without changing the core subject.',
    '[CLOSURE: Type-specific sealing phrase]',
    typeClosure,
  ].filter(Boolean).join('\n'));
};


const normalizeCreativeSectionLabels = (prompt) => String(prompt || '')
  .replace(/\[STYLE BLOCK:[^\]]+\]/i, '[STYLE BLOCK: Artist/director/designer references with technique keywords]')
  .replace(/\[SUBJECT DESCRIPTION:[^\]]+\]/i, '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]')
  .replace(/\[CREATIVE ADDITIONS:[^\]]+\]/i, '[CREATIVE ADDITIONS: Agent additions based on creativity level]');

const stripInternalCanvasAnalysis = (prompt) => String(prompt || '')
  .replace(/\n?\[CANVAS ANALYSIS:[^\]]+\][\s\S]*?(?=\n\[(?:SUBJECT DESCRIPTION|DETAIL BLOCK|COMPOSITION|CREATIVE ADDITIONS|CLOSURE):)/i, '\n')
  .replace(/\n?\[CANVAS ANALYSIS:[^\]]+\][\s\S]*$/i, '')
  .replace(/^canvas analysis(?: from [^:]+)?:.*$/gim, '')
  .replace(/^analysis of canvas images?:.*$/gim, '')
  .replace(/\n{3,}/g, '\n\n');

const buildUserDirectionDirective = (userPrompt, creativityLevel) => {
  const text = String(userPrompt || '').trim();
  if (!text) return '';
  const level = String(creativityLevel || '').toLowerCase();
  const brief = trimToSentenceish(text, level === 'base' || level === 'low' ? 900 : 620);
  if (level === 'base') return `User direction to preserve verbatim unless too long: ${brief}`;
  if (level === 'low') return `User direction to preserve verbatim unless too long: ${brief}`;
  if (level === 'crazy' || level === 'max') return `Core user direction to preserve while expanding creatively: ${brief}`;
  return `User direction to preserve clearly: ${brief}`;
};

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const stripRepeatedCreativeDirectives = (body, openingDirective, moodboardDirective, userDirectionDirective = '') => {
  let next = String(body || '');
  [promptIntegrityDirective, openingDirective, moodboardDirective, userDirectionDirective]
    .filter(Boolean)
    .forEach((line) => {
      next = next.replace(new RegExp(`\\n?${escapeRegExp(line)}\\s*`, 'gi'), '\n');
    });
  next = next
    .replace(/^create a complete new image of:[^\n]+\.?\s*/gim, '')
    .replace(/^use (?:image|the attached image) 1 as (?:a reference )?moodboard[^\n]+(?:\n|$)/gim, '\n')
    .replace(/^user direction to preserve (?:verbatim|clearly):[^\n]+(?:\n|$)/gim, '\n')
    .replace(/^core user direction to preserve while expanding creatively:[^\n]+(?:\n|$)/gim, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return next;
};

const enforceCreativePromptDirectives = (body, openingDirective, moodboardDirective, userDirectionDirective = '') => {
  const cleanBody = stripRepeatedCreativeDirectives(String(body || '')
    .replace(/```[a-z]*|```/gi, '')
    .replace(/^final prompt:\s*/i, '')
    .trim(), openingDirective, moodboardDirective, userDirectionDirective);
  return sanitizePromptForPixverse([
    promptIntegrityDirective,
    openingDirective,
    moodboardDirective || '',
    userDirectionDirective || '',
    stripInternalCanvasAnalysis(normalizeCreativeSectionLabels(cleanBody)),
  ].filter(Boolean).join('\n'));
};

const creativeSectionLabels = [
  '[OPENING: Type + Genre declaration]',
  '[STYLE BLOCK: Artist/director/designer references with technique keywords]',
  '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]',
  '[DETAIL BLOCK: Materials, textures, lighting, atmosphere]',
  '[COMPOSITION: Camera angle, framing, spatial layout]',
  '[CREATIVE ADDITIONS: Agent additions based on creativity level]',
  '[CLOSURE: Type-specific sealing phrase]',
];

const isCompleteCreativePrompt = (prompt) => {
  const text = String(prompt || '').trim();
  if (!text || /\[\s*$/.test(text)) return false;
  if (!text.includes(promptIntegrityDirective)) return false;
  if (!/^Create a complete new image of:/im.test(text)) return false;
  if (/CANVAS ANALYSIS/i.test(text)) return false;
  if (!creativeSectionLabels.every(label => text.includes(label))) return false;
  const closure = text.split('[CLOSURE: Type-specific sealing phrase]').pop()?.trim() || '';
  return closure.length >= 40 && /[.!)]$/.test(closure);
};

const finishCreativePrompt = (prompt, typeClosure) => {
  const text = String(prompt || '').trim();
  if (!text.includes('[CLOSURE: Type-specific sealing phrase]')) {
    return sanitizePromptForPixverse(`${text}\n[CLOSURE: Type-specific sealing phrase]\n${typeClosure}`);
  }
  const [beforeClosure, rawClosure = ''] = text.split('[CLOSURE: Type-specific sealing phrase]');
  const closure = rawClosure.trim();
  if (closure.length >= 40 && /[.!)]$/.test(closure)) return text;
  const completedClosure = closure
    ? `${closure.replace(/[,\s]+$/, '')}. ${typeClosure}`
    : typeClosure;
  return sanitizePromptForPixverse(`${beforeClosure.trim()}\n[CLOSURE: Type-specific sealing phrase]\n${completedClosure}`);
};

const replaceCreativeSection = (prompt, label, content) => {
  const text = String(prompt || '');
  const start = text.indexOf(label);
  if (start < 0) return `${text.trim()}\n${label}\n${content}`.trim();
  const afterLabel = start + label.length;
  const nextStarts = creativeSectionLabels
    .filter(nextLabel => nextLabel !== label)
    .map(nextLabel => text.indexOf(nextLabel, afterLabel))
    .filter(position => position > afterLabel);
  const end = nextStarts.length ? Math.min(...nextStarts) : text.length;
  return `${text.slice(0, afterLabel).trimEnd()}\n${content.trim()}\n${text.slice(end).trimStart()}`.trim();
};

const countTrailerPanels = (prompt) => {
  const matches = [...String(prompt || '').matchAll(/\bPanel\s+([1-9])\s*:/gi)];
  return new Set(matches.map(match => match[1])).size;
};

const hasCompleteTrailerPanels = (prompt) => countTrailerPanels(prompt) >= 9;

const ensureTrailerPanelStructure = (prompt, creativeType, genre, userPrompt, bars, typeClosure) => {
  if (!isTrailerCreativeType(creativeType) || hasCompleteTrailerPanels(prompt)) return prompt;
  const subjectLabel = '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]';
  const compositionLabel = '[COMPOSITION: Camera angle, framing, spatial layout]';
  const additionsLabel = '[CREATIVE ADDITIONS: Agent additions based on creativity level]';
  let next = replaceCreativeSection(prompt, subjectLabel, buildTrailerStoryboardPanels(userPrompt, genre, bars));
  next = replaceCreativeSection(
    next,
    compositionLabel,
    'The final image must be a clean 3x3 storyboard grid. Every panel is 16:9, numbered in the upper-right corner, and composed as a distinct trailer beat with readable continuity from panel to panel. Use varied cinematic shot sizes: establishing wide, medium action, close-up emotion, OTS/POV or insert when useful, and final iconic hero frame.'
  );
  next = replaceCreativeSection(
    next,
    additionsLabel,
    'Theo additions: strengthen the trailer logic with a clear hook, escalation, reveal, comic contrast, emotional turn, kinetic chase or danger beat, and final cliffhanger image. Do not merely repeat the user direction; convert it into a professional trailer sequence.'
  );
  return finishCreativePrompt(next, typeClosure);
};

const ensureCreativeSections = (prompt, creativeType, genre, userPrompt, typeClosure) => {
  let next = stripInternalCanvasAnalysis(normalizeCreativeSectionLabels(String(prompt || ''))).trim();
  const typeLabel = normalizePromptLabel(creativeType) || 'master shot';
  const genreLabel = normalizePromptLabel(genre) || '3D animation';
  const userLine = String(userPrompt || '').trim();
  const trailer = isTrailerCreativeType(creativeType);
  const fallbackByLabel = {
    '[OPENING: Type + Genre declaration]': trailer
      ? `3x3 cinematic trailer storyboard for ${genreLabel}. The user premise is transformed into nine professional trailer beats rather than copied as prose.`
      : `${typeLabel} for ${genreLabel}. ${userLine ? `User direction: ${userLine}.` : 'Make a confident cinematic creative decision from the canvas references.'}`,
    '[STYLE BLOCK: Artist/director/designer references with technique keywords]': trailer
      ? `Use coherent ${genreLabel} trailer craft: high-impact hook, visual escalation, readable stakes, emotional contrast, kinetic camera rhythm, material specificity, and one harmony thread rather than random style collage.`
      : `Use coherent references that serve ${genreLabel}: cinematic staging, intentional design language, material specificity, and a clear harmony thread rather than random style collage.`,
    '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]': trailer
      ? buildTrailerStoryboardPanels(userLine, genre)
      : userLine || `Create the selected ${typeLabel} as the main subject, using the canvas only as visual reference and inspiration.`,
    '[DETAIL BLOCK: Materials, textures, lighting, atmosphere]': 'Specify tactile materials, surface texture, color behavior, lighting direction, atmosphere, and production-quality 3D animated feature-film detail.',
    '[COMPOSITION: Camera angle, framing, spatial layout]': trailer
      ? 'Use a clean 3x3 grid of nine 16:9 trailer panels, each with distinct camera framing, lens feel, depth, foreground/background separation, and readable escalation.'
      : 'Use a readable cinematic composition with strong subject hierarchy, lens feel, depth, foreground/background separation, and a frame that is easy for an image model to render.',
    '[CREATIVE ADDITIONS: Agent additions based on creativity level]': trailer
      ? 'Add professional trailer structure: hook, escalation, reveal, danger/wonder, emotional beat, kinetic beat, twist, and final iconic image. Do not merely repeat the user direction.'
      : 'Add only details that strengthen the selected type, genre, and user direction while keeping the result beautiful, coherent, and usable.',
    '[CLOSURE: Type-specific sealing phrase]': typeClosure,
  };
  creativeSectionLabels.forEach((label) => {
    if (!next.includes(label)) {
      next = `${next}\n${label}\n${fallbackByLabel[label]}`;
    }
  });
  return finishCreativePrompt(sanitizePromptForPixverse(next), typeClosure);
};

const trimToSentenceish = (text, limit) => {
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  if (source.length <= limit) return source;
  const clipped = source.slice(0, Math.max(0, limit - 1));
  const lastStop = Math.max(clipped.lastIndexOf('.'), clipped.lastIndexOf(';'), clipped.lastIndexOf(','));
  const safe = lastStop > limit * 0.55 ? clipped.slice(0, lastStop) : clipped;
  return `${safe.replace(/[,\s;:.]+$/, '')}.`;
};

const compactCreativePrompt = (prompt, typeClosure, creativeType = '', maxLength = 4900) => {
  let text = String(prompt || '').trim();
  if (text.length <= maxLength && isCompleteCreativePrompt(text)) return text;
  const firstLabel = creativeSectionLabels[0];
  const headerEnd = text.indexOf(firstLabel);
  const header = (headerEnd >= 0 ? text.slice(0, headerEnd) : text).trim();
  const trailer = isTrailerCreativeType(creativeType) || hasCompleteTrailerPanels(text);
  const budgets = trailer ? {
    '[OPENING: Type + Genre declaration]': 140,
    '[STYLE BLOCK: Artist/director/designer references with technique keywords]': 330,
    '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]': 2200,
    '[DETAIL BLOCK: Materials, textures, lighting, atmosphere]': 360,
    '[COMPOSITION: Camera angle, framing, spatial layout]': 430,
    '[CREATIVE ADDITIONS: Agent additions based on creativity level]': 330,
    '[CLOSURE: Type-specific sealing phrase]': 220,
  } : {
    '[OPENING: Type + Genre declaration]': 160,
    '[STYLE BLOCK: Artist/director/designer references with technique keywords]': 520,
    '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]': 980,
    '[DETAIL BLOCK: Materials, textures, lighting, atmosphere]': 620,
    '[COMPOSITION: Camera angle, framing, spatial layout]': 480,
    '[CREATIVE ADDITIONS: Agent additions based on creativity level]': 460,
    '[CLOSURE: Type-specific sealing phrase]': 260,
  };
  const rebuilt = [header];
  creativeSectionLabels.forEach((label, index) => {
    const start = text.indexOf(label);
    const nextStarts = creativeSectionLabels
      .slice(index + 1)
      .map(nextLabel => text.indexOf(nextLabel))
      .filter(position => position > start);
    const end = nextStarts.length ? Math.min(...nextStarts) : text.length;
    const raw = start >= 0 ? text.slice(start + label.length, end).trim() : '';
    const fallback = label === '[CLOSURE: Type-specific sealing phrase]' ? typeClosure : '';
    rebuilt.push(label);
    rebuilt.push(trimToSentenceish(raw || fallback, budgets[label] || 450));
  });
  text = rebuilt.filter(Boolean).join('\n');
  if (text.length <= maxLength) return text;
  return text
    .replace(/\n{3,}/g, '\n\n')
    .slice(0, maxLength - typeClosure.length - 80)
    .replace(/[,\s;:.]+$/, '')
    + `\n[CLOSURE: Type-specific sealing phrase]\n${trimToSentenceish(typeClosure, 220)}`;
};

const stripNamedReferencesForControlledMode = (prompt) => {
  const replacements = [
    ['Pete Docter', 'feature-animation emotional staging'],
    ['Dean DeBlois', 'aerial animated cinematography'],
    ['Alberto Mielgo', 'painterly cinematic 3D texture'],
    ['Spider-Verse', 'graphic print-textured animation'],
    ['Tonko House', 'watercolor animation depth'],
    ['Denis Villeneuve', 'monolithic cinematic scale'],
    ['Villeneuve', 'monolithic cinematic scale'],
    ['Ralph McQuarrie', 'mythic production-design blocking'],
    ['Syd Mead', 'reflective futuristic industrial design'],
    ['Moebius', 'crystalline surreal space design'],
    ['James Cameron', 'bioluminescent ecosystem logic'],
    ['Hitchcock', 'precise suspense geometry'],
    ['David Lynch', 'uncanny dreamlike staging'],
    ['Junji Ito', 'spiral ink-like dread'],
    ['Ari Aster', 'daylight horror tension'],
    ['Fincher', 'controlled thriller tension'],
    ['Wes Anderson', 'symmetrical playful staging'],
    ['Edgar Wright', 'kinetic comedy timing'],
    ['Wong Kar-wai', 'neon romantic atmosphere'],
    ['Barry Jenkins', 'intimate emotional close-up language'],
    ['Michel Gondry', 'handmade visual spectacle'],
    ['Apple', 'premium product-light precision'],
    ['Gaudi', 'organic ornamental architecture'],
    ['Zaha Hadid', 'fluid futuristic architecture'],
    ['Tadao Ando', 'light-and-surface architectural restraint'],
    ['Iris van Herpen', 'kinetic couture structure'],
    ['Klimt', 'gold ornamental texture'],
    ['Turrell', 'immersive light-chamber atmosphere'],
    ['Basquiat', 'raw graphic energy'],
    ['Thierry Mugler', 'sculptural power-fashion silhouette'],
    ['Schiaparelli', 'surreal couture object logic'],
  ];
  return replacements.reduce((text, [name, replacement]) =>
    text.replace(new RegExp(escapeRegExp(name), 'gi'), replacement), String(prompt || ''));
};

const isGptImageModel = (model) => /gpt/i.test(String(model || ''));

const readCreativeSkillContext = (creativeType, genre, creativityLevel = 'medium') => {
  const skillPath = path.join(__dirname, 'creativity-mixer-skill.md');
  if (!fs.existsSync(skillPath)) return '';

  const source = fs.readFileSync(skillPath, 'utf8');
  const normalized = `${creativeType} ${genre}`.toLowerCase();
  const wildMode = String(creativityLevel).toLowerCase() === 'crazy' || String(creativityLevel).toLowerCase() === 'max';
  const targeted = [
    normalized.includes('2d') ? '2D ANIMATION DIRECTORS' : '',
    normalized.includes('sci') ? 'SCI-FI DIRECTORS' : '',
    normalized.includes('horror') ? 'HORROR DIRECTORS' : '',
    normalized.includes('thriller') ? 'HORROR DIRECTORS' : '',
    normalized.includes('comedy') ? 'COMEDY VISUAL' : '',
    normalized.includes('drama') ? 'DRAMA DIRECTORS' : '',
    normalized.includes('music') || normalized.includes('clip') ? 'MUSIC VIDEO' : '',
    normalized.includes('ad') || normalized.includes('advert') ? 'ADVERTISING' : '',
    normalized.includes('action') || normalized.includes('adventure') || normalized.includes('fantasy') || normalized.includes('trailer') ? 'ACTION / ADVENTURE' : '',
    normalized.includes('poster') ? 'POSTER / GRAPHIC' : '',
    normalized.includes('art') || normalized.includes('painting') ? 'PAINTERS' : '',
    normalized.includes('photo') ? 'PHOTOGRAPHY' : '',
    normalized.includes('location') ? 'ARCHITECTURE' : '',
    normalized.includes('character') || normalized.includes('prop') || normalized.includes('ad') ? 'FASHION DESIGNERS' : '',
  ].filter(Boolean);
  const wideFusion = [
    '3D ANIMATION DIRECTORS',
    '2D ANIMATION DIRECTORS',
    'SCI-FI DIRECTORS',
    'HORROR DIRECTORS',
    'COMEDY VISUAL',
    'DRAMA DIRECTORS',
    'MUSIC VIDEO',
    'ADVERTISING',
    'ACTION / ADVENTURE',
    'POSTER / GRAPHIC',
    'PAINTERS',
    'INSTALLATION',
    'ARCHITECTURE',
    'FASHION DESIGNERS',
    'PHOTOGRAPHY',
  ];
  const wanted = [
    '3D ANIMATION DIRECTORS',
    ...(wildMode ? wideFusion : targeted),
  ].filter(Boolean);

  const chunks = [];
  const headingRegex = /^##\s+(.+)$/gm;
  const headings = [];
  let match;
  while ((match = headingRegex.exec(source))) {
    headings.push({ title: match[1], index: match.index });
  }
  headings.forEach((heading, index) => {
    const title = heading.title.toLowerCase();
    if (!wanted.some(item => title.includes(item.toLowerCase()))) return;
    const end = headings[index + 1]?.index || source.length;
    chunks.push(source.slice(heading.index, end).trim());
  });

  const part2Index = source.indexOf('# PART 2: COMBINATION LOGIC');
  if (part2Index >= 0) {
    chunks.push(source.slice(part2Index, Math.min(source.length, part2Index + 18000)).trim());
  }

  return chunks.join('\n\n').slice(0, wildMode ? 42000 : 28000);
};

const IMAGE_MODEL_PRESETS = {
  'nano-banana-2': { model: 'gemini-3.1-flash', quality: '2160p' },
  'nano-banana-2-4k': { model: 'gemini-3.1-flash', quality: '2160p' },
  'gemini-3.1-flash': { model: 'gemini-3.1-flash', quality: '2160p' },
  'nano-banana-pro-2k': { model: 'gemini-3.0', quality: '1440p' },
  'nano-banana-pro': { model: 'gemini-3.0', quality: '1440p' },
  'gemini-3.0': { model: 'gemini-3.0', quality: '1440p' },
  'gpt2-2k-medium': { model: 'gpt-image-2.0', quality: '1440p', detailLevel: 'medium' },
  'gpt-image-2.0': { model: 'gpt-image-2.0', quality: '1440p', detailLevel: 'medium' },
  'seedream-4.5': { model: 'seedream-4.5', quality: '1440p' },
  'seedream-5.0-lite': { model: 'seedream-5.0-lite', quality: '1800p' },
  'seedream-5.0-lite-3k': { model: 'seedream-5.0-lite', quality: '1800p' },
  'seedream-4.5-4k': { model: 'seedream-4.5', quality: '2160p' },
  'kling-image-o3': { model: 'kling-image-o3', quality: '2160p' },
  'kling-image-o3-4k': { model: 'kling-image-o3', quality: '2160p' },
  'kling-image-v3': { model: 'kling-image-v3', quality: '1440p' },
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

const runLimited = async (items, limit, worker) => {
  const results = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
};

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
  const promptForCli = limitPromptForPixverse(sanitizePromptForPixverse(prompt));
  try {
    fs.writeFileSync(path.join(generatedDir, 'last-generate-prompt.txt'), promptForCli);
  } catch {}

  const requestedModels = Array.isArray(models) && models.length ? models : ['gemini-3.1-flash'];
  const generatedResults = await runLimited(requestedModels, 4, async (requestedModel) => {
    const preset = resolveModelPreset(requestedModel);
    const modelPrompt = isGptImageModel(requestedModel) || isGptImageModel(preset.model)
      ? limitPromptForPixverse(stripNamedReferencesForControlledMode(promptForCli))
      : promptForCli;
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
      '--prompt', modelPrompt,
      ...imageArgs,
      '--model', preset.model,
      '--quality', preset.quality,
      '--aspect-ratio', aspectRatio,
      ...(preset.detailLevel ? ['--detail-level', preset.detailLevel] : []),
      '--json',
    ];
    console.log(`[generate] PixVerse image ${requestedModel}: prompt chars ${modelPrompt.length}, model ${preset.model}, quality ${preset.quality}`);
    try {
      const result = await runPixverseImage(cliArgs);
      const url = findImageUrl(result);
      return { model: preset.model, requestedModel, quality: preset.quality, url, result };
    } catch (error) {
      console.error('[generate] failed:', error);
      return { model: preset.model, requestedModel, error: error.message };
    }
  });
  results.push(...generatedResults);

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

app.post('/api/import-image-url', async (req, res) => {
  const { url, name = 'generated-image' } = req.body;
  if (!url || typeof url !== 'string' || !/^https?:\/\//.test(url)) {
    return res.status(400).json({ ok: false, error: 'Missing remote image URL' });
  }
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return res.status(response.status).json({ ok: false, error: `Remote image fetch failed (${response.status})` });
    }
    const mimeType = response.headers.get('content-type') || 'image/png';
    const arrayBuffer = await response.arrayBuffer();
    const filePath = saveImageBuffer(Buffer.from(arrayBuffer), mimeType, `import-${Date.now()}-${name}`);
    res.json({
      ok: true,
      url: `/generated/${path.basename(filePath)}`,
      localPath: filePath,
    });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message || 'Image import failed' });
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
      '--prompt', limitPromptForPixverse(sanitizePromptForPixverse(prompt)),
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
    creativityAmount,
    creativeType = 'master shot',
    genre = '3D animation',
    hasCanvasMoodboard = true,
    model,
  } = req.body;

  const apiKey = getPrivateEnvValue('GEMINI_API_KEY') || getPrivateEnvValue('GOOGLE_API_KEY');
  const safeRefsForMoodboard = Array.isArray(referenceImageUrls) ? referenceImageUrls.slice(0, 9).filter(Boolean) : [];
  const hasAnyImageInput = Boolean(canvasImageUrl) || safeRefsForMoodboard.length > 0;
  const openingDirective = buildCreativeOpeningDirective(creativeType, genre);
  const moodboardDirective = Boolean(hasCanvasMoodboard) && hasAnyImageInput
    ? buildCreativeMoodboardDirective(creativeType, genre)
    : '';
  const creativeBars = normalizedCreativeBars(creativityAmount, creativityLevel);
  const normalizedLevel = creativeModeFromBars(creativeBars);
  const trimmedUserPrompt = String(userPrompt || '').trim();
  const userDirectionDirective = buildUserDirectionDirective(trimmedUserPrompt, normalizedLevel);

  try {
    const stamp = Date.now();
    const safeRefs = safeRefsForMoodboard;
    const imageInputs = [
      canvasImageUrl,
      ...safeRefs,
    ].filter(Boolean);
    const imageParts = (await Promise.all(imageInputs.map((url, index) =>
      imageValueToGeminiPart(url, `creative-image-${stamp}-${index + 1}`)
    ))).filter(Boolean);

    const closureByType = {
      character: 'Render as a production-ready character sheet where anatomy, silhouette, costume, accessories, expression, and insert details are readable and unified.',
      prop: 'Render as a production-ready prop sheet where every surface, material, angle, function, and detail integrates into one coherent artifact.',
      location: 'Render as a production-ready location design where architecture, atmosphere, lighting, environmental props, and navigation geography merge into one coherent place.',
      'master shot': 'Compose as a single cinematic frame where every character, prop, environment detail, and atmospheric element belongs in one unified moment, as if captured in one exposure of a world that always existed.',
      poster: 'Design as a finished poster image with iconic silhouette, strong negative space, and typography only if the user requested text.',
      ad: 'Design as a polished advertising image with a product or subject hero moment, aspirational lighting, and clean space for message only if requested.',
      art: 'Design as a finished art image where medium, composition, color, texture, and symbolism feel intentional and gallery-quality.',
      photo: 'Design as a photographic image with believable lens behavior, lighting, depth, texture, and a coherent editorial point of view.',
      trailer: 'Design as a cinematic trailer keyframe: high-impact emotional hook, readable story stakes, kinetic camera energy, dramatic lighting, and a frame that feels pulled from the most memorable second of a movie trailer.',
    };
    const typeKey = String(creativeType).toLowerCase();
    const typeClosure = closureByType[typeKey] || closureByType['master shot'];

    if (normalizedLevel === 'base') {
      const prompt = buildDeterministicCreativePrompt({
        openingDirective,
        moodboardDirective,
        userDirectionDirective,
        creativeType,
        genre,
        userPrompt: trimmedUserPrompt,
        bars: creativeBars,
        typeClosure,
        referenceCount: safeRefs.length,
      });
      try {
        fs.writeFileSync(path.join(generatedDir, 'last-creative-prompt.txt'), prompt);
      } catch {}
      return res.json({ ok: true, prompt, model: 'deterministic-base', creativityBars: creativeBars });
    }

    if (!apiKey) {
      return res.status(500).json({
        ok: false,
        error: 'Missing GEMINI_API_KEY or GOOGLE_API_KEY. Creative Mode needs the Gemini director agent above base creativity.',
      });
    }

    const projectSkillContext = creativeBars >= 10 ? readCreativeSkillContext(creativeType, genre, normalizedLevel) : '';
    const typeBlueprint = typeBlueprintForCreative(creativeType, genre, creativeBars);
    const strategy = normalizedLevel === 'low'
      ? 'LOW / 2-5 BARS: the user prompt is a locked brief. Preserve it clearly and do not invent a new subject, new genre, or wild unrelated fusion. Do not name famous artists, directors, painters, designers, brands, or celebrities. Instead describe style through technique, camera, material, color, atmosphere, and production design.'
      : normalizedLevel === 'crazy'
        ? 'CRAZY/MAX: keep the user prompt core wish, selected type, and selected main genre as non-negotiable anchors, then create a bold fusion around them. You may bring in unrelated genres, directors, painters, designers, materials, and techniques, but the result must have a clear harmony thread and must not become random chaos.'
        : 'MEDIUM / 6-9 BARS: the user prompt is the spine. Include it clearly, obey it, and expand with coherent cinematic staging, materials, light, props, color language, and design details. Describe any outside influence by technique, mood, brushwork, camera language, material, color, or composition instead of naming famous artists/directors/designers. Do not replace the user idea and do not jump to unrelated chaos.';
    const userPriorityRule = trimmedUserPrompt
      ? normalizedLevel === 'low'
        ? `USER PRIORITY: copy this exact user direction verbatim into the final prompt and treat every word as locked: "${trimmedUserPrompt}". Your additions must only clarify, polish, and describe the selected type/genre craft. Do not add famous names.`
        : normalizedLevel === 'crazy'
          ? `USER PRIORITY: preserve the core meaning, subject, type, and hard requirements from this user direction while making the style wildly creative: "${trimmedUserPrompt}". You may expand and remix, but do not betray the core request.`
          : `USER PRIORITY: include this user direction clearly and build on it as the spine of the final prompt: "${trimmedUserPrompt}". Your additions must support it, not replace it.`
      : 'USER PRIORITY: no user direction was provided, so make a confident creative decision from the selected type, genre, and canvas images.';

    const directorPrompt = [
      'You are Theo, an award-winning creative director, 3D animated feature-film designer, cinematographer, and prompt architect for Aisha Cannes Canvas Creative Mode.',
      'You will receive image 1 as the current canvas/collage. Optional images 2 onward are extra style or subject references.',
      'Your task is to write ONE final PixVerse image-generation prompt, not commentary.',
      '',
      'Mandatory prompt opening:',
      `- The final prompt MUST begin exactly with this sentence: ${promptIntegrityDirective}`,
      `- Immediately after that sentence, include this exact creation sentence: ${openingDirective}`,
      moodboardDirective
        ? `- Immediately after that opening, include this exact moodboard sentence: ${moodboardDirective}`
        : '- Do not add the moodboard sentence because the canvas is blank or only contains an empty prompt container.',
      '',
      projectSkillContext
        ? `Project creativity skill excerpt. Use this as your reference database and decision logic for style/director/designer choices:\n${projectSkillContext}`
        : '',
      '',
      'Use this compulsory final prompt structure exactly, with these section labels:',
      '[OPENING: Type + Genre declaration]',
      '[STYLE BLOCK: Artist/director/designer references with technique keywords]',
      '[SUBJECT DESCRIPTION: Main content — character/prop/location/scene/trailer frame]',
      '[DETAIL BLOCK: Materials, textures, lighting, atmosphere]',
      '[COMPOSITION: Camera angle, framing, spatial layout]',
      '[CREATIVE ADDITIONS: Agent additions based on creativity level]',
      '[CLOSURE: Type-specific sealing phrase]',
      'Use those seven labels character-for-character. Do not rename them, shorten them, omit them, or stop with a dangling bracket.',
      'Analyze the canvas internally, but do NOT include a [CANVAS ANALYSIS] section in the final PixVerse prompt. The model sees the attached image; the final prompt should only describe what to create and how to use references.',
      'Image 1 is a moodboard only: style, colors, technique, material language, and creative inspiration. Do not treat image 1 as exact character, prop, product, or location identity.',
      safeRefs.length
        ? 'Independent references start from image 2. These can be exact identity/product/location/prop references when the user asks for them.'
        : 'There are no independent exact references. Only the canvas moodboard may be used, and only as style/vibe inspiration.',
      '',
      `Type-specific blueprint for this request:\n${typeBlueprint}`,
      isTrailerCreativeType(creativeType)
        ? 'TRAILER HARD REQUIREMENT: the final prompt must include exactly nine numbered beats named Panel 1: through Panel 9:. Each panel must describe a distinct trailer shot with action, emotion, camera/framing, location/background, and escalation. Never paste the user direction as the panel plan; convert it into a professional trailer sequence.'
        : '',
      '',
      'Creativity mixer rules from the project skill:',
      creativeBars <= 9
        ? '- For 2-9 bars, do NOT name real artists/directors/designers/painters. Describe the technique and style directly through brushwork, lens behavior, staging, color, geometry, material, light, composition, and genre craft.'
        : '- Name real references only when they fit the selected type and genre: filmmakers/directors for genre and camera language, designers/architects/fashion designers for objects, costume, spaces, and materials, painters/photographers only when they actually serve the requested type.',
      creativeBars <= 9
        ? '- Improve the prompt through technique: camera, composition, silhouette, texture, material, lighting, atmosphere, readable detail, and genre craft.'
        : '- Describe the TECHNIQUE, not just the name: e.g. "Villeneuve monolithic scale and silence", "Iris van Herpen kinetic couture", "Zaha Hadid fluid architectural surfaces", "Ari Aster daylight dread".',
      '- Include materials, lighting, surface texture, camera language, and production-quality closure.',
      '- Use canvas images according to the creativity level.',
      `- Current creativity level: ${normalizedLevel.toUpperCase()}. ${strategy}`,
      `- ${userPriorityRule}`,
      '- Low creativity uses thread matching only: minimal invention, user prompt preserved, no famous names, direct technique language.',
      '- Medium creativity uses coherent expansion: related references and tasteful additions that intensify the selected type/genre and user request.',
      '- Crazy/max creativity uses cross-pollination: keep the main genre as the anchor, then deliberately mix in unexpected genres, directors, painters, designers, architecture, fashion, or techniques from outside the anchor to discover something new.',
      '- In LOW and MEDIUM, the final prompt must visibly include the user direction and build on top of it instead of replacing it.',
      '- In CRAZY/MAX, you may improve, twist, or expand the user direction, but preserve the selected type, selected main genre, subject, and any hard requirements the user gave.',
      '- For CRAZY/MAX, deliberately look for unusual opposites in your internal visual knowledge: mixed media versus cinematic realism, ancient craft versus futuristic material, comedy versus horror, organic versus architectural, handmade versus luxury design, painterly abstraction versus product-ad precision. Fuse them into one coherent style.',
      '- Variety without chaos is mandatory: every surprising reference must share at least one harmony thread such as geometry, light behavior, material family, emotional tone, palette, or story function.',
      '- If style references are attached, low matches them directly, medium fuses their strongest elements, crazy treats them as creative catalysts.',
      '- The final result must be beautiful, coherent, and usable by an image model, never random noise.',
      '',
      creativeBars >= 10 ? 'Reference vocabulary you may draw from when useful for non-GPT models. If adapting for GPT image models, translate names into descriptive style/technique language instead:' : '',
      creativeBars >= 10 ? '3D animation: Pete Docter emotional staging, Dean DeBlois aerial cinematography, Alberto Mielgo painterly 3D, Spider-Verse print texture, Tonko House watercolor depth.' : '',
      creativeBars >= 10 ? 'Sci-fi/action: Denis Villeneuve monolithic scale, Ralph McQuarrie mythic blocking, Syd Mead reflective futurism, Moebius crystalline desert space, James Cameron bioluminescent ecosystem logic.' : '',
      creativeBars >= 10 ? 'Horror/thriller: Hitchcock suspense geometry, David Lynch uncanny red-curtain logic, Junji Ito ink-spiral dread, Ari Aster daylight horror, Fincher/Villeneuve controlled tension.' : '',
      creativeBars >= 10 ? 'Comedy/drama/music/ad: Wes Anderson symmetry, Edgar Wright kinetic montage, Wong Kar-wai neon atmosphere, Barry Jenkins intimate close-ups, Michel Gondry handmade spectacle, Apple product-light precision.' : '',
      creativeBars >= 10 ? 'Architecture/fashion/art: Gaudi organic architecture, Zaha Hadid fluid futurism, Tadao Ando light/concrete, Iris van Herpen kinetic couture, Klimt gold ornament, Turrell light chambers, Basquiat raw graphic energy.' : '',
      creativeBars >= 10 ? 'Trailer/keyframe language: high-impact hook, readable stakes in one frame, foreground threat/subject hierarchy, kinetic diagonal blocking, expressive close-up or epic wide reveal, trailer-grade contrast, emotional cliffhanger composition.' : '',
      '',
      'Canvas analysis requirements:',
      '- Analyze all visible images on the canvas.',
      '- Assign what each visible image contributes: character reference, prop reference, location/background, color palette, texture, mood, or abstract inspiration.',
      '- The final prompt can mention image numbers, e.g. "image 1 canvas reference", but should not over-describe UI or temporary canvas borders.',
      '- If the user input is vague, make a confident artistic decision matching the selected type and genre.',
      '- For poster/ad/trailer types, include text/title/tagline only if the user asks for text.',
      '',
      'Prompt constraints:',
      '- Return only the final prompt text. No markdown fences. No explanations.',
      '- Maximum 4900 characters.',
      '- Keep it image-generator ready, concrete, and cinematic.',
      '- Before returning the final prompt, silently verify this checklist: exact anti-clip sentence present, exact creation-subject sentence present, moodboard sentence present when required, all seven visible section labels present, no [CANVAS ANALYSIS] section, selected type included, selected main genre included, user prompt obeyed and visibly included for low/medium, user core preserved for crazy/max, canvas image roles interpreted internally, image 1 treated as moodboard only, independent images 2+ used only when appropriate, low mode has no famous names, medium/max has coherent references when allowed, harmony thread stated, lighting/material/camera details included, technical closure included.',
      `- Selected type: ${creativeType}`,
      `- Selected genre/fusion: ${genre}`,
      `- Creativity bars: ${creativeBars}/10`,
      `- User direction: ${trimmedUserPrompt || '(none)'}`,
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
          maxOutputTokens: 3600,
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

    let prompt = enforceCreativePromptDirectives(extractGeminiText(data), openingDirective, moodboardDirective, userDirectionDirective);
    if (!isCompleteCreativePrompt(prompt)) {
      const repairController = new AbortController();
      const repairTimeout = setTimeout(() => repairController.abort(), 90000);
      const repairInstruction = [
        directorPrompt,
        '',
        'IMPORTANT REPAIR PASS: the previous result was incomplete or changed the section labels.',
        'Return a COMPLETE final PixVerse prompt now.',
        'It must include every required visible section label exactly, all seven visible sections, no [CANVAS ANALYSIS] section, and no dangling bracket.',
      ].join('\n');
      const repairUpstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: repairInstruction },
              ...imageParts,
            ],
          }],
          generationConfig: {
            temperature: normalizedLevel === 'low' ? 0.32 : normalizedLevel === 'crazy' ? 0.82 : 0.62,
            topP: normalizedLevel === 'crazy' ? 0.92 : 0.82,
            maxOutputTokens: 3600,
          },
        }),
        signal: repairController.signal,
      });
      clearTimeout(repairTimeout);
      const repairText = await repairUpstream.text();
      let repairData = {};
      try {
        repairData = JSON.parse(repairText || '{}');
      } catch {
        repairData = { raw: repairText };
      }
      if (repairUpstream.ok) {
        prompt = enforceCreativePromptDirectives(extractGeminiText(repairData), openingDirective, moodboardDirective, userDirectionDirective);
      }
    }
    prompt = ensureCreativeSections(finishCreativePrompt(prompt, typeClosure), creativeType, genre, trimmedUserPrompt, typeClosure);
    prompt = ensureTrailerPanelStructure(prompt, creativeType, genre, trimmedUserPrompt, creativeBars, typeClosure);
    if (creativeBars <= 9) {
      prompt = stripNamedReferencesForControlledMode(prompt);
    }
    prompt = compactCreativePrompt(prompt, typeClosure, creativeType);
    prompt = ensureTrailerPanelStructure(prompt, creativeType, genre, trimmedUserPrompt, creativeBars, typeClosure);
    prompt = compactCreativePrompt(prompt, typeClosure, creativeType);
    if (!prompt) {
      return res.status(502).json({ ok: false, error: 'Gemini returned an empty creative prompt', raw: data });
    }
    if (!isCompleteCreativePrompt(prompt) || (isTrailerCreativeType(creativeType) && !hasCompleteTrailerPanels(prompt))) {
      return res.status(502).json({
        ok: false,
        error: isTrailerCreativeType(creativeType)
          ? 'Gemini returned an incomplete trailer prompt without all nine panels. Nothing was sent to PixVerse.'
          : 'Gemini returned an incomplete creative prompt. Nothing was sent to PixVerse.',
        prompt,
      });
    }
    try {
      fs.writeFileSync(path.join(generatedDir, 'last-creative-prompt.txt'), prompt);
    } catch {}
    console.log(`[creative-plan] prompt chars ${prompt.length}`);
    res.json({ ok: true, prompt, promptLength: prompt.length, model: geminiModel });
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
      '--prompt', limitPromptForPixverse(sanitizePromptForPixverse(prompt)),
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
