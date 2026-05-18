# Image Canvas Module

Interactive cinematic image editing canvas for the Aisha workflow.

## What It Includes

- React, Vite, TypeScript, Konva canvas editor
- Drag/drop image layers, crop, erase, restore, grouping, color adjustment, focus blur, shadows, lights, reflections
- Magic Grab and blue-mask inpaint workflows
- Camera reprojection guide with Gemini-assisted prompt planning
- PixVerse CLI backend routes for image edit, background heal, and camera edit
- Local uploaded/result image libraries for iteration

## Local Setup

```bash
npm install
npm run dev -- --host 0.0.0.0 --port 5175
node server.cjs
```

The frontend expects the backend at `http://localhost:3005`.

## Private Config

Do not commit API keys. Put local credentials in `.env.local` or shell environment variables.

Common variables:

```bash
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-2.5-flash
```

PixVerse requests are executed through the local `pixverse-cli` account/session on the machine.
