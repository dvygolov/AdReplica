```
                              AdReplica
    _            __     __  _ _             __          __  _
   | |           \ \   / / | | |            \ \        / / | |
   | |__  _   _   \ \_/ /__| | | _____      _\ \  /\  / /__| |__
   | '_ \| | | |   \   / _ \ | |/ _ \ \ /\ / /\ \/  \/ / _ \ '_ \
   | |_) | |_| |    | |  __/ | | (_) \ V  V /  \  /\  /  __/ |_) |
   |_.__/ \__, |    |_|\___|_|_|\___/ \_/\_/    \/  \/ \___|_.__/
           __/ |
          |___/             https://yellowweb.top

If you like this script, PLEASE DONATE!
```

[Support this project](https://yellowweb.top/donate)


# AdReplica

Browser-side tool for Facebook Ads Manager campaign export, import, and cross-account cloning.

AdReplica runs inside the current Ads Manager tab. It can export campaign structure, import campaigns as drafts or real objects, clone campaigns between ad accounts, remap pages and pixels, upload media, preserve dynamic creatives, and handle catalog-aware draft flows.

## Install

Open the landing page, click the yellow `AdReplica` button to copy the bookmarklet, then create a browser bookmark and paste it into the bookmark URL field:

https://adreplica.pages.dev/

Then open Facebook Ads Manager and click the bookmark.

## Features

- Export campaign JSON and related media for repeatable imports and comparisons; media manifests carry real MIME names and SHA-256 hashes.
- Match imported media by file contents even after manual renaming, while keeping filename compatibility for older packages.
- Import into draft, paused, or active mode through Ads Manager Graph/draft flows.
- Clone source campaigns into another ad account without saving intermediate files.
- Remap Facebook Pages, Page Backed Instagram identities, pixels, catalogs, and product sets.
- Preserve dynamic creative, URL tags, videos/images, language customizations, and catalog ad settings where supported.
- Preserve iOS 14+ app campaign attribution and the promoted application in draft and direct imports.
- Use an OG-backed loader with SHA-256 verification and `localStorage` payload cache to work around Ads Manager CSP.

## Files

- `src/` is the editable AdReplica payload source.
- `adreplica.js` is the generated AdReplica payload. Do not edit it by hand; run `npm run build:payload`.
- `adreplica-loader.js` is the small bookmarklet loader.
- `adreplica-og-packager.js` builds the landing page, OG manifest/chunks, and deployable `dist` folder.
- `dist/` is the Cloudflare Pages static root.
- `target-current.png` is used as the landing screenshot source.

## Check

```powershell
npm run check
```

This runs ESLint, behavior and architecture tests, generated-payload parity, and Node syntax checks. Use Node.js 22 or newer. `npm test` runs the isolated regression suite without Facebook credentials.

## Source architecture

`src/main.mjs` only bootstraps the application. `src/app/create-services.mjs` explicitly composes service instances with their dependencies; the browser bundle remains one generated file.

- `ui/` owns controls, dialogs, mapping views and the downloadable operation report.
- `operations/` owns immutable selections, one-operation-at-a-time coordination, and the result journal.
- `workflows/` coordinates export, import and clone using an isolated operation state.
- `facebook/` owns browser transport, session discovery and Graph clients.
- `writers/` creates paused entities or transaction-owned draft fragments; `drafts/` validates and recovers drafts.
- `media/`, `creative/`, `identity/`, `catalog/`, `pixels/`, and `accounts/` contain their respective services.
- `domain/` contains pure transformations for package references, budgets, schedules and payloads.

An import freezes its account, mappings and package before asynchronous work. Non-idempotent writes are not automatically repeated after a lost response. ACTIVE imports create a paused hierarchy, verify every entity and activate the campaign last. Catalog selection reuses existing data; copying requires an explicit selection and confirmation, and never overwrites existing product-set filters. Reports distinguish complete, partial, cancelled, failed and uncertain outcomes.

See [the verification report](docs/refactor-verification.md) for tested behavior and live integration limitations.

## Payload Build

```powershell
npm run build:payload
```

The payload build uses `esbuild` to bundle and minify `src/main.mjs` into a single browser IIFE at `adreplica.js`. The payload version is taken from `package.json`.

## Build

```powershell
npm run build
```

This is the release build. It automatically bumps `package.json` to the next date-based build version (`ddmmyybN`), rebuilds `adreplica.js`, and regenerates `dist/`.

Equivalent direct command:

```powershell
npm run bump:build
npm run build:payload
node .\adreplica-og-packager.js --base-url=https://adreplica.pages.dev/adreplica
```

## Deploy

Deploy `dist` as the Cloudflare Pages root for project `adreplica`.

```powershell
npx wrangler pages deploy .\dist --project-name=adreplica --branch=main --commit-dirty=true
```

After deploying payload changes, refresh the Facebook OG scrape for:

- `https://adreplica.pages.dev/adreplica/latest/manifest.html`
- every generated `https://adreplica.pages.dev/adreplica/latest/og/chunk-*.html`

The current loader is configured with the stable latest manifest URL `https://adreplica.pages.dev/adreplica/latest/manifest.html`; it resolves the current Facebook OG object at runtime instead of pinning a manifest object ID into the bookmarklet. The client loader does not call `scrape=true`; the deploy/release flow is responsible for refreshing the latest manifest and chunk URLs in Facebook OG.

See `adreplica-hosting.md` for the loader architecture and CSP notes.
