# Test Camera Director Skill

Use this skill for the camera-angle / character-positioning instrument in the Cinematic Image Editor test module.

## Purpose

Convert a source image plus visible camera guide overlay into a strict camera-reprojection prompt. The goal is not to redesign the scene. The goal is to move the virtual camera inside the same fixed 3D set, aim it at the marked violet target, and generate a clean 4K 16:9 projection with all guide graphics removed.

## Inputs

- Image 1: the master shot with the overlaid camera instruction.
- Camera icon: physical camera station.
- Violet line: direction the camera lens looks.
- Violet dot: exact camera-view target and focus point.
- User input: optional creative instruction, camera move, framing, pose, target, or background note.
- Reference images: optional identity, pose, prop, or off-screen background clues.

## Gemini Vision Rules

Gemini must not write a vague scene summary. It must return the labeled sections below and keep the whole analysis under 2300 characters, while still naming the real visible anchors.

1. `SCENE LOCK`
2. `CHARACTER AND PROP BLOCKING`
3. `CAMERA STATION AND AIM`
4. `TARGET AND BACKGROUND`
5. `FINAL CHECK`

Every line must contain real visible anchors: character names/descriptions, objects, props, architecture, dunes, wall, sky, doorway, table, floor, creature, or other fixed set details. Bare "left" or "right" is forbidden unless paired with an object, such as "image left near Aisha and the panther."

The analysis must say what each important visible character/creature/prop is doing, including pose, emotion, interaction, and whether that subject remains visible, becomes foreground, becomes background, is cropped, or becomes out of frame because of the camera change. If a creature is flying or hovering, do not describe it as sitting or perched.

For OTS or POV views, describe whose shoulder/back/side is in the foreground, where that person or creature is anchored, what they are looking toward, and what remains visible beside and behind the target.

## Background Priority

When describing the background behind the target:

1. Use the user's exact background instruction first.
2. If the user did not specify it, use attached reference images if they clarify the unseen side of the set.
3. If neither exists, infer the most likely background from the master shot, set geometry, light direction, and visible story logic.

## Camera Map

The app uses an invisible 12-point image map: three rows by four columns. It describes the camera station and target as physical positions inside or around the scene. Direction language must distinguish:

- Straight eye-level left-to-right or right-to-left views.
- Straight up or straight down views.
- Shallow, clear, or steep diagonal views, with approximate diagonal degrees.
- High angle, low angle, or eye-level height.
- Wide, medium, close-up, or telephoto framing.

## Final PixVerse Prompt Structure

Use this order:

1. Start tag.
2. Image-1 master shot and overlay instruction paragraph.
3. User input.
4. AI director additional prompt from Gemini vision.
5. Dynamic camera map from code.
6. Subject lock or subject reposition rule.
7. Reference rule.
8. Final preservation and clean-output rule.

The AI director analysis is protected first. If the full prompt approaches the PixVerse limit, compress the default preservation tail before shortening the AI analysis.

## Hard Lock

Only the camera changes unless the user explicitly asks to reposition a character/object. Preserve architecture, objects, characters, costumes, light direction, color palette, texture quality, depth of field logic, and 3D animated feature-film style. Remove the camera icon, violet line, violet dot, labels, and all guide graphics from the final image.
