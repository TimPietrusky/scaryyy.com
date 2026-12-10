# Scaryyy

A small browser horror game. You sit in a house at night; something moves through it, live, and
you never know where it will be.

**Play:** https://scaryyy.com (contains jump scares and sudden loud sounds)

## How it is built

- **Path-traced rooms.** Every room is rendered offline in Blender (Cycles) and shipped as
  pictures, so the light is film-quality without a GPU budget in the browser.
- **Live characters.** The ghost and the residents are real meshes drawn live in WebGL2 on top,
  lit to match the baked rooms. The ghost moves freely, never on fixed spots.
- **Strict CSP.** The page runs under `default-src 'none'` with only `'self'` scripts, so it
  works inside locked-down hosts. No external requests at runtime.

## Layout

- `site/`: the checked, published build. This is exactly what is served.
- `scripts/proof/`: the tools that make the game's assets and check it (Blender scripts,
  packers, headless browser checks).
- `scripts/publish/`: the publish checks.
- `docs/`: design, plan, queue, perf budget, and the agent and skill notes used to build it.

## Run it locally

Serve `site/` with any static server, for example:

```sh
npx serve site
# or
python3 -m http.server -d site 8080
```

## Deploys

Pushes to `main` deploy to production on Vercel (root directory `site/`, no build step).
`site/vercel.json` sets the CSP headers. Only builds that pass the checks are pushed here.

## Licence

MIT, see `LICENSE`. Third-party parts and generated media: see `THIRD_PARTY.md`.
