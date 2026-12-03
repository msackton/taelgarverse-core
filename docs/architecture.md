# Architecture and maintenance

TaelgarVerse renders vault Markdown for a selected in-world date and campaign.
The same application runs locally in Node and on Cloudflare Workers. Website
code, published vault content, and the Taelgarverse Obsidian plugin have
independent release paths.

## Documentation map

| Document | Owns |
| --- | --- |
| [Deploy](deploy.md) | Human instructions for publishing content, credentials, local previews, and recovery. |
| [Publishing pipelines](publishing-pipelines.md) | Node Dataview, bundle acquisition, and publication cleanup. |
| [Architecture](architecture.md) | Component boundaries, code map, and maintenance rules for agents. |
| [Vault usage](vault.md) | Which vault files and fields are consumed, rendering semantics, and limitations. |
| [Cloudflare](cloudflare.md) | Current hosted topology, bindings, storage layout, and operational behavior. |
| [Bot protection handoff](bot-protection.md) | Rollout status, pending zone controls, required access, verification, and rollback for crawler blocking. |
| [Search publication](search.md) | Production D1 compiler, visibility rules, revision staging, readiness, and rollback contract. |
| [Agent plugin releases](obsidian-releases.md) | Agent-driven change review, version policy, release notes, local/BRAT testing, and GitHub publication. Discovered through root `AGENTS.md`. |

[Roadmap](roadmap.md) is a planning artifact. Keep its proposals distinct from
implemented behavior.

[Generated Taelgar bio block](shared-taelgar-blocks-plan.md) records the narrow
implementation scope. Syntax and behavior belong in [vault usage](vault.md#generated-bio-block).

## Components and flow

```mermaid
flowchart LR
    V[taelgar vault] --> F[Copy working vault]
    F --> Q[Plain Dataview in Node]
    Q --> X[Omit closed DataviewJS blocks]
    X --> P[Node content preparation]
    V --> S[Homepage and menu Markdown]
    S --> P
    P --> R[R2 snapshots and assets]
    P --> D[D1 revision-matched search index]
    C[taelgarverse-core main] --> T[GitHub tests and package check]
    T -->|success| B[GitHub deployment job]
    B --> W[Worker and static application assets]
    R --> W
    W --> U[Browser / API client]
    V --> N[Local Node renderer]
```

- **`taelgar`** owns Markdown, media, homepage text, menu structure, campaign identity, display metadata,
  and the old static workflow's CLI bridge. Publishing works on copies of the source notes.
- **`taelgarverse-core`** owns rendering, routing, navigation behavior, browser assets, the
  publisher, the Taelgarverse Obsidian plugin source, and the maintained shared
  header core. The deployment job needs this repository and its dependencies;
  it does not need a vault checkout or Obsidian. The preceding test job uses
  frozen core fixtures and must pass before deployment starts.
- **`taelgarverse` / the older static publishing pipeline** are independent of
  this application. Their MkDocs output and materialized static headers are not
  inputs to the dynamic renderer.

| Code | Responsibility |
| --- | --- |
| `obsidian/taelgarverse/features/session-review.mjs`, `obsidian/taelgarverse/features/session-review-index.mjs`, `obsidian/taelgarverse/features/session-review-python.mjs`, `obsidian/taelgarverse/features/session-review-process.mjs`, `src/browser/session-review.mjs`, `src/browser/entity-review.mjs` | Focused entity-map table and human-review queue, explicit confirmation of changed transcript/session fingerprints, native session discovery, Python executable resolution, and bounded asynchronous process transport with normalized Windows launch paths. Vault-note content hashes do not guard processing. The vault entity review helpers own durable feedback JSON, recoverable map/history writes, and exclusive empty staging-note creation with campaign-folder and name-collision checks; guarded regeneration preserves human decisions. Their shared source reader opt-in permits actual transcript SHA inspection without weakening other workflows' default checks. Transcript corrections and finalization use the vault skills. See [session review](session-review.md). |
| `obsidian/taelgarverse/python-runtime.mjs` | Shared Python executable discovery and Windows launch-path normalization for session review and Photoshop layer loading/export. Skips non-executable Windows aliases; callers retain their own transport, progress and cancellation behavior. |
| `scripts/publish-content.mjs` | Git checkpoint, working vault copy, Node Dataview, Markdown cleanup, image optimization, upload, and activation. |
| `scripts/materialize-website-dataview.mjs`, `src/dataview-node/`, `scripts/website-working-vault.mjs` | Copy source inputs and original file timestamps, filter vault secrets before materialization, prune excluded files and folders, index the article store's files, and evaluate DQL in Node using a pinned Dataview bundle. No desktop process. |
| `src/dataview-node/bundle.mjs`, `scripts/cache-dataview.mjs` | Exact GitHub release pin, checksum verification, atomic local dependency-cache downloads, offline reuse and explicit bundle validation. The Node default never reads the vault's Dataview installation/settings. |
| `scripts/publication-progress.mjs` | Phase status, elapsed time, optional local timing records, and ten-second progress reminders around publishing operations; timers stop on success or failure. |
| `scripts/upload-content.mjs`, `scripts/cloudflare-client.mjs` | Separate incremental asset and snapshot transfers, bounded retries, request pacing, and shared refreshable Cloudflare credentials. Used by full and manual publication. |
| `scripts/dev.mjs`, `scripts/test.mjs`, `.github/workflows/tests.yml` | Public development/test entry points, live-vault watching, full local publication preview, plugin installation, and GitHub test/package gates. |
| `.github/workflows/website.yml` | Reuse CI tests, then deploy Worker/static assets on `main`. Serialize production pipelines; deployment credentials are available only in the deployment step. See the one-time cutover in [Deploy](deploy.md#one-time-github-website-deployment-setup). |
| `scripts/prepare-cloudflare.mjs`, `src/publication-markdown.mjs`, `src/markdown-fences.mjs`, `src/markdown-blocks.cjs` | Materialize DQL and remove unsupported fences and empty sections, then package metadata, Markdown shards, homepage/menu Markdown, and hashed assets into a revision. Runtime header generation uses the native callouts authored in vault notes. |
| `scripts/compile-runtime.mjs`, `src/runtime-format.mjs` | Compile versioned lookups, availability, campaign contexts, navigation views, parsed notes and separate route manifests during publication. No HTML prerendering. |
| `scripts/derivative-cache.mjs` | R2 recipe catalog for responsive images/map pyramids, output inventory validation, and publication of reusable records after successful asset uploads. Local/offline consumers retain filesystem generation. |
| `scripts/build-images.mjs` | Responsive-image recipes, bounded parallel generation, cache-reuse counts, and deterministic asset registration. See [image delivery](images.md#publication-and-caching). |
| `scripts/compile-search.mjs`, `src/search-text.mjs` | Compile deduplicated whole-note text versions and date/campaign/DM visibility rules. |
| `scripts/search-index.mjs`, `scripts/search-database.mjs`, `scripts/search.mjs` | Immutable D1 staging, verification, remote/local adapters, and explicit staging CLI. |
| `scripts/content-retention.mjs`, `scripts/maintain-content.mjs` | Coordinated R2/D1 retention of active plus one previous good snapshot; shared publication lock, orphan cleanup and verified rollback. Local R2 inventories are serialized inside the emulator to avoid blocking Node on native object proxies. |
| `scripts/hostname-firewall.mjs` | Adds validated publication/rollback hosts to the enabled, separately provisioned Taelgar WAF allowlist before remote pointer activation. Preserves existing entries and leaves other destinations/local previews untouched. See [hostname protection](hostname-protection.md#automatic-additions-during-publication). |
| `src/search.mjs`, `src/search-types.mjs`, `src/local-search.mjs`, `src/search-view.mjs` | Read-only context/revision/type-filtered D1 queries, metadata-based exact-name ranking and type classification, identical local SQLite search, page-name fallback, and escaped result/excerpt rendering. See [search](search.md). |
| `src/store.mjs`, `src/content-store.mjs` | Local filesystem scan, YAML parsing, page/asset lookup, shared availability rules. |
| `src/folder-exclusions.mjs` | Share path eligibility between the working copy and article store, and discover original-vault `.nopublish` markers for local indexing, packaging, and publication fingerprints. |
| `src/runtime-snapshot.mjs` | Load the compiled format-2 manifest and verify and cache route data, prepared notes and asset partitions on demand. |
| `src/runtime-io.mjs`, `src/snapshot-cache.mjs` | Bounded storage waits and stream cleanup, request phase timings, and hash-verified immutable snapshot caching in the Workers Cache API. See [runtime performance](cloudflare.md#runtime-deadlines-caching-and-timings). |
| `src/page-cache.mjs` | Worker-only HTML response caching, keyed by publication/build identity and full URL; browser ETag revalidation. |
| `src/crawler-policy.mjs`, `public/robots.txt`, `public/_headers` | Worker crawler rejection before content/cache access, static crawler exclusions, and no-index responses. Hosted behavior and limits belong in [Cloudflare](cloudflare.md#what-happens-when-someone-opens-a-page). |
| `src/routes.mjs`, `src/application.mjs` | The route table names each endpoint, its snapshot data and its timing category. Node and the Worker dispatch the match to the shared Fetch API handlers. |
| `src/render-engine.mjs` | Resolve context/page, generate explicit header callouts, filter comments, render Markdown and page shell. |
| `src/article-layout.mjs` | Shell-only prose grouping and semantic media breakouts, retaining float contexts and embedded-note boundaries. |
| `src/homepage.mjs`, `public/homepage.css`, `public/images/home-map.webp` | Homepage composition, entry buttons, responsive layout, and decorative map asset. Introductory content remains in the vault's `_website/home.md`. |
| `src/contexts.mjs`, `src/navigation.mjs` | Session-derived dates and context-filtered navigation. |
| `src/backlinks.mjs` | Index authored incoming links and filter them by source availability and visible comment states. |
| `src/campaign-blocks.mjs`, `src/campaign-source.mjs`, `src/campaign-records.mjs`, `src/campaign-roster.mjs`, `src/campaign-dates.mjs`, `src/campaign-view.mjs`, `src/vault-campaign-records.mjs`, `src/vault-campaign-sessions.mjs`, `src/snapshot-campaigns.mjs`, `obsidian/taelgarverse/features/campaign-blocks.mjs` | Shared loader, records, and views for campaign rosters and sessions. Obsidian supplies local sources and native links. Website publication compiles from the source vault independently of article visibility. The Worker loads revision-scoped campaign records as the fences render. See [campaign roster and sessions](vault.md#campaign-roster-and-sessions). |
| `src/mapped-sessions.mjs`, `src/recap-parser.mjs`, `src/session-interactions.mjs`, `src/campaign-interactions.mjs`, `src/campaign-ownership.mjs`, `src/interaction-view.mjs`, `src/browser/interactions.mjs`, `src/browser/interaction-groups.mjs` | Node-only map validation and artifact discovery, shared recap fallback parser, campaign ownership, session model, and dot/passage controls. The website ingests maps; the Obsidian adapter retains recap discovery. See [campaign interactions](campaign-interactions.md). |
| `src/embeds.mjs` | Expand visible note/heading/block embeds, bound recursion, preserve source-relative rendering, and isolate anchors/popups. |
| `src/maps.mjs`, `src/map-distance.mjs`, `src/map-path.mjs`, `src/browser/map-view.mjs`, `src/browser/map-measurement.mjs`, `src/browser/map-tools.mjs`, `src/map-sketch.mjs` | Map rendering, calibration, flat measurement routes, common website/Obsidian/room controls and gestures, optional shared-host ping pulses, and DOM-free selection/erasing/conditional history patches. Hosts own ping authentication and transport. See [maps](maps.md). |
| `src/map-catalogue.mjs`, `packages/maps/`, `scripts/build-map-package.mjs` | Public, context-filtered map catalogue and resolved configurations; versioned viewer/tools/geometry package built from the same maintained sources. See [package and API](maps.md#reusable-viewer-and-map-catalogue). Room membership, live annotations and encounter tokens belong to the character manager. |
| `scripts/map-export/`, `src/map-geometry.json`, `src/map-core.mjs`, `src/map-square-grid.mjs`, `src/browser/map-baseline.mjs`, `scripts/preview-map-baseline.mjs` | Map baseline: native Photoshop export, square grid and atlas addresses, numeric latitude conversion, native-coordinate translation, manifest validation, and shared adaptive grid rendering and crop bounds. `src/store.mjs` discovers `.map.json`; `src/maps.mjs` resolves definitions; `scripts/build-maps.mjs` decodes PNG dimensions and prepares shared tiles. Validated metadata survives snapshot compilation. See [baseline progress](map-baseline-progress.md). |
| `src/map-block.mjs`, `src/map-locator-record.mjs`, `src/map-place.mjs`, `obsidian/taelgarverse/maps/` | Guarded source edits, versioned place locators and shared display records. The Obsidian placement tab indexes place notes. Publication compiles drawable records, then filters by date and crop at render time. Both hosts use the same symbol and label renderer. See [map editor](map-editor.md#place-poi-or-label). |
| `src/map-presentation.mjs`, `src/map-presentation-edit.mjs`, `src/browser/map-focus.mjs`, `src/browser/map-number-markers.mjs`, `obsidian/taelgarverse/maps/block-view.mjs` and `block-editor.mjs` | Per-block crop, focus and numbered-marker editing. The tab guards the selected Markdown fence. Both readers share focus rendering, marker priority and the crop-filtered key. See [Edit this map](map-editor.md#edit-this-map). |
| `src/map-layers.mjs`, `src/browser/map-regions.mjs`, `obsidian/taelgarverse/maps/regions.mjs`, `obsidian/taelgarverse/maps/region-persistence.mjs` | Shared region-file validation, image-aligned vector borders, viewer visibility controls and guarded Obsidian region authoring. The store and publication pipeline preserve validated layer metadata; see [region layers](map-layers.md). |
| `obsidian/taelgarverse/maps/create-map.mjs`, `obsidian/taelgarverse/maps/create-map-files.mjs` | Standalone PNG-to-map command/dialog, bounded static-PNG decode validation, safe creation of new image/manifest/note files, and recovery reporting. Existing assets are never overwritten. See [create map](map-editor.md#create-a-map-from-an-image). |
| `obsidian/taelgarverse/maps/create-photoshop-map.mjs`, `obsidian/taelgarverse/maps/photoshop-runner.mjs`, `obsidian/taelgarverse/maps/bundled-exporter.mjs`, `scripts/map-export/dropbox_link.py` | Desktop Photoshop creation dialog, configured Python child process, cancellation and temporary output ownership; Python handles layer inventory/compositing and source revision checks. The build embeds the maintained exporter sources, recipe, requirements and geometry in main.js; each job unpacks its own temporary copy. Dropbox module owns public shared-link downloads, redirect restrictions and HTTP-revalidated local caches. No API account-path or credential integration remains. PSDs and shared URLs stay outside published map data. See [setup and limits](map-editor.md#create-a-map-from-photoshop). |
| `src/map-details.mjs`, `src/browser/map-details.mjs`, `obsidian/taelgarverse/maps/detail-editor.mjs` | Regional artwork footprint/dimension validation, lazy zoom-dependent raster overlays, editor template downloads and guarded per-map attachment saves. `src/store.mjs` discovers `.map-detail.json`; publication validates full PNGs and preserves metadata in the compiled snapshot. See [regional artwork](map-editor.md#regional-artwork). |
| `obsidian/taelgarverse/maps/tracing-image.mjs` | Temporary local PNG tracing references in the editor: decode validation, Photoshop alignment, opacity, clipping and blob-URL cleanup. No vault writes or publication fields; see [tracing images](map-editor.md#trace-an-existing-photoshop-layer). |
| `src/map-feature-path.mjs`, `src/browser/map-feature-paths.mjs`, `obsidian/taelgarverse/maps/paths.mjs`, `obsidian/taelgarverse/maps/path-persistence.mjs` | River/road note references, geometry validation, importance-based display, live editor drawing and guarded note/file persistence. `src/map-path-files.mjs` resolves local geometry inputs; working-copy/publication stages preserve validated geometry on note entries without public asset URLs. `src/maps.mjs` resolves published paths against note availability before serializing geometry; see [rivers and roads](map-editor.md#rivers-and-roads). |
| `scripts/map-export/extract_symbols.py`, `public/images/map-symbols/`, `src/map-symbols.json`, `src/map-symbols.mjs` | Native Photoshop location-symbol extraction, source provenance, embedded PNG assets and supported symbol names. Both hosts resolve explicit and automatic POI symbols; see [symbol provenance](../public/images/map-symbols/README.md). |
| `obsidian/taelgarverse/maps/photoshop-pois.mjs`, `scripts/map-export/refresh_pois.jsx` | World POI exchange. Obsidian resolves saved note pins into a native-coordinate JSON file. Photoshop rebuilds the generated tier artwork in the full world document. See [the author workflow](map-editor.md#refresh-world-pois-in-photoshop). |
| `obsidian/taelgarverse/`, `scripts/build-obsidian.mjs`, `scripts/install-obsidian.mjs`, `scripts/release-obsidian.mjs` | Unified desktop plugin with Maps and opt-in Images. Features share core modules and own their Component cleanup; plugin `images.css` owns inline image placement and sizing, scoped by the Images feature. Self-contained releases go to `msackton/taelgarverse-obsidian` for BRAT; installed artifacts stay outside vault Git. See the [plugin guide](../obsidian/taelgarverse/README.md). |
| `src/browser/image-viewer.mjs`, `src/browser/image-controls.mjs`, `src/browser/images.mjs`, `public/image-viewer.css` | Shared website/Obsidian image viewer, per-image controls and cleanup. The website entry point is bundled by `scripts/build-browser.mjs`; the Obsidian adapter owns Reading View roots and its host-provided CodeMirror Live Preview extension. See [image delivery](images.md). |
| `scripts/prepare-obsidian-release.mjs` | Read published source provenance, report changes for agent review, prepare version/compatibility/notes files, and validate offline. No Git writes or publication; the uploader also validates the release-note version heading. |
| `src/comments.mjs`, `src/markdown.mjs`, `src/dm.mjs` | Conditional prose, Obsidian syntax, link handling, Behind the Curtain notes. |
| `src/engine.mjs`, `src/server.mjs` | Node initialization and HTTP adapter, using the same header core as the Worker. |
| `src/header-core/` | Maintained dates, names, whereabouts, affiliations, templates, encounters and header output. `createHeaderSnapshot` freezes shared inputs. `createHeaderContext` creates request-local services. `renderHeaderCallout` renders the information component in website or Obsidian mode. |
| `obsidian/taelgarverse/services/snapshots.mjs`, `obsidian/taelgarverse/services/dates.mjs`, `obsidian/taelgarverse/services/indexes.mjs` | Plugin-owned lazy metadata snapshots, native link resolution, bounded index-query caching, date selection and change notifications. All consumers share one date polling bridge for legacy APIs; snapshot invalidation and subscriptions belong to service/consumer Component lifecycles. |
| `src/header-callout.mjs`, `obsidian/taelgarverse/features/headers.mjs` | Top-level header-callout boundaries and one Obsidian postprocessor shared by Reading view and native Live Preview callouts (no competing header decoration). The host selects the date and resolves links; titles and pronunciation remain authored Markdown. See the [legacy review](header-callout-migration.md). |
| `obsidian/taelgarverse/services/note-queries.mjs` | Versioned read-only Obsidian script access to origin and note resolution, backed by the plugin snapshot. See [note query API](vault.md#obsidian-note-query-api). |
| `src/header-rewrite.mjs`, `src/header-tool.mjs`, `scripts/header-tool.mjs`, `obsidian/taelgarverse/header-tool.mjs` | Pure approved-format source rewriting with shared H1 naming/article rules, targeted editor commands, preview-first standalone/bulk tooling, and extraction of the embedded CLI into the installed plugin folder. Build/install keep the Node CLI self-contained without adding a BRAT runtime asset. See [saved header commands](deploy.md#saved-header-commands). |
| `obsidian/taelgarverse/features/interactions.mjs`, `obsidian/taelgarverse/features/interaction-data.mjs` | Native vault metadata/link adapter, cached recap index, explicit interaction blocks, automatic Reading View footer and host-owned CodeMirror Live Preview widget. Known-to pages get a campaign picker; no note writes or website requests. |
| `src/indexes.mjs`, `src/index-affiliations.mjs`, `src/index-columns.mjs`, `src/index-rows.mjs`, `src/index-view.mjs`, `src/index-images.mjs`, `src/website-indexes.mjs` | Inline index queries, metadata filtering, shared table columns and row formatting and sorting, card presentation, image resolution, and website visibility. See [generated indexes](vault.md#generated-indexes). |
| `src/event-time.mjs`, `src/inline-dates.mjs`, `src/event-sources.mjs`, `src/events.mjs`, `src/website-events.mjs`, `scripts/compile-events.mjs` | Shared calendar-hour intervals, source diagnostics, inline markup, and [timeline queries](vault.md#event-timelines). Obsidian's events service supplies both the timeline and the date review. Publication caches extraction against the calendar definitions. The Worker reads the revision's index on demand. |
| `src/campaign-calendar.mjs`, `src/campaign-calendar-context.mjs`, `src/calendar-events.mjs`, `src/lunar.mjs`, `src/browser/campaign-calendar.mjs`, `src/browser/calendar-moon.mjs`, `public/calendar.css`, `obsidian/taelgarverse/features/calendar.mjs` | The [campaign calendar](vault.md#campaign-calendar-prototype) uses the same one-off, annual, and lunar occurrence reader as timeline queries. Month browsing uses metadata alone until a lifecycle or inline layer is enabled. The date API serves headers, indexes, and CustomJS. |
| `src/worker.mjs`, `src/worker-handler.mjs`, `src/runtime-snapshot.mjs` | Worker adapter, content snapshot loading and shared-core initialization. |
| `tests/helpers/legacy-headers/` | VM adapter and checked-in generated reference for historical, date-boundary, and index comparisons. |
| `tests/helpers/full-header-rendering.mjs` | Assembles complete historical headers around the maintained callout body and reproduces saved-header replacement for fixture comparisons. |
| `scripts/build-icons.mjs`, `public/icons/`, `src/icons.mjs` | Build the checked-in icon table used by website Markdown. The content publisher fingerprints the generated table. |
| `scripts/header-core-revision.mjs` | Fingerprint the maintained header core for publication diagnostics. |
| `public/`, `src/browser/`, `scripts/build-browser.mjs` | Application styles/scripts and the generated Leaflet/Mermaid browser assets; Wrangler builds these before packaging. |
| `public/search-overlay.js` | Search suggestions attached to the original query field, context/type preservation, keyboard controls, and stale-request cancellation. |
| `public/quiet-library.css`, `public/site-ui.js`, `public/appearance.js` | Quiet Library layout, responsive dialogs and scroll controls, and browser-local System/Light/Dark appearance. |
| `src/release-footer.mjs`, `public/release.js`, `scripts/build-core-release.mjs` | Version footer, copy behavior, and core provenance captured by Wrangler's custom build. |
| `experiments/dataview/` | [Local DQL comparison harness](../experiments/dataview/README.md): Node/plugin comparisons using the same maintained Node Dataview adapter as publication. Captured-index replay isolates engine compatibility from filesystem metadata differences; timeline corpus excluded. |

## Calendar date backend

The vault owns the calendar registry in `Background/Calendar Definitions.json`. Its `clock` selects the universal calendar, CY in Taelgar, and `defaultCalendar` selects the reckoning for bare dates, DR. The [portable engine](../src/calendar-engine.mjs) builds an independent backend per registry. The [Node entry point](../src/calendar-backend.mjs) loads the configured vault on first use. Call `loadCalendarBackend(vaultDir)` to read another vault or get a fresh snapshot after an edit. An adapter can instead call `readVaultCalendar(readText)` with its own vault-relative reader.

A bare integer or numeric date string uses the default calendar. Prefix a string with a calendar ID to select the reckoning explicitly. Years, months, days, and ordinals begin at 1. Month and day fields have at least two digits, and hours use `00` through `23`. Fixed calendars accept both month/day and ordinal forms. `CY 299/166` is `CY 299-03-20`, and `DR 1749/3` is `DR 1749-01-03`. An hour on a complete date uses ` HH:00` or `THH:00`. A regnal date uses the civil calendar's month and day and adds the monarch after the numeric fields, as in `7 Robert I`, `7-02 Robert I`, or `SR 7-02-02 09:00 Robert I`.

- `resolveDate(value)` returns the original value, source calendar, precision and matching hours. A continuous result has half-open CY bounds `[startHour, endHourExclusive)`. Each match for an explicit hour has width one. A source date wholly outside its calendar or reign is invalid.
- `dateAtHour(cyHour, calendar = 'CY')` returns `{year, month, day, hour}` when the label is unique. Regnal dates also include `monarch`, and dynastic dates include `dynasty`. A day outside the months has `dayOfYear` in place of `month` and `day` in a fixed calendar. In a regnal conversion it has `civilDayOfYear`, its day number in the underlying civil year. The result is `null` outside coverage or when more than one label fits. `dateCandidatesAtHour` takes the same arguments and returns every possible label, with an empty array outside coverage.
- `convertDate(value, target)` keeps the source precision. Within each continuous range, `first` and `last` give the target labels of the inclusive endpoints when unique. `coveredHours` gives the overlap with the target's lifetime. The status is `ok` for a fully determined single interval, `partial` for incomplete coverage, `unavailable` for an empty overlap and `ambiguous` for multiple possible periods or uncertain historical boundaries. Malformed inputs, unknown calendar IDs, and hours outside the numeric domain raise errors.
- `projectRange({startHour, endHourExclusive}, target)` applies the same target coverage and endpoint rules to an existing clock interval. Obsidian uses this to format DR event ranges and secondary calendar labels.

Hour 0 opens CY 1-01-01. Each year has 365 days of 24 hours. The anchor is DR 1748-03-17 at 00:00 = CY 5881-01-01 at 00:00. DR uses familiar month lengths with 28 days in February. Each CY year has five 73-day cycles. In a numeric CY date the month field selects cycle 01–05, and the day field selects day 01–73. For example, `convertDate('1748-03', 'CY')` runs from CY 5880-05-58 at 00:00 through CY 5881-01-15 at 23:00.

The [fixed-year calendar implementation](../src/fixed-year-calendar.mjs) uses an inclusive first hour and an optional exclusive end hour. The backend uses exact JavaScript integers, with `Number.MAX_SAFE_INTEGER` as the largest representable exclusive endpoint.

The [regnal implementation](../src/regnal-calendar.mjs) uses the month, day and hour of the civil calendar named in the registry. A regnal year turns on the anniversary of its effective start. A successor takes over at 00:00 and can cut the previous ruler's final year short. The vault defines the following modern Sembaran starts.

| Monarch | First day of regnal year 1 in DR |
| --- | --- |
| Cece I | 1648-12-11 |
| Robert I | 1713-09-12 |
| Elaine II | 1720-03-26 |
| Arryn III | 1745-08-06 |

SR coverage begins with Cece I. Arryn's reign is open-ended in this chronology. DR 1748-06-15 falls in 3 Arryn III and DR 1748-08-06 opens 4 Arryn III. A reign recorded only to the month or year can produce ambiguous labels. Such a projection returns `status: 'ambiguous'` and candidate lists for the first and last hours.

An SR source supplies `ranges`, the ordered, disjoint CY intervals that match the input. Use these for date queries. One interval also fills the ordinary `startHour` and `endHourExclusive` fields. With multiple intervals both fields are null, and conversion supplies one target projection per interval in `segments`. For example, `1-09 Robert I` matches September 12–30, 1713 and September 1–11, 1714. A complete month and day such as `1-09-20 Robert I` selects a single day. The source flag `uncertain` records whether the unknown accession affects which hours match. A conversion with that uncertainty returns `ambiguous`, even if all possible hours fit into one interval.

### Calendar definition fields

Edit the vault file's `calendars` object. Each key is a calendar ID written in uppercase ASCII letters and becomes a recognized date prefix. Both `clock` and `defaultCalendar` refer to fixed calendars.

| Fixed calendar field | Meaning |
| --- | --- |
| `type` | Required. `"fixed"`. |
| `monthLengths` | Required. Positive integer lengths in month order. These lengths plus any days outside months must total 365. |
| `anchor` | Required on every fixed calendar except the clock. Contains a complete local `date` and an `equals` object with a target `calendar` ID and complete `date` in that fixed calendar. Both dates mean midnight. |
| `lastDate` | Optional on a non-clock calendar. The last complete local date, inclusive through the end of the day. |
| `monthNames` | Optional. One label per month in the same order as `monthLengths`. |
| `weekdays` | A month grid requires an ordered list of distinct weekday names. Its length determines the number of columns. |
| `weekdayAnchor` | Required with `weekdays`. Contains a complete local `date` and its `weekday` name. The date must participate in the weekday cycle. |
| `daysOutsideMonths` | Optional. One-based ordinals of standalone days. They occur at the start or end of a year or between months. They are part of the year range. |
| `daysOutsideWeek` | Optional. One-based ordinals excluded from the weekday cycle. They may be inside or outside a month. The next participating day takes the next weekday. |
| `dayLabels` | Optional. An object mapping an ordinal in either list to a display label. These labels do not define events. |

DR's anchor is `{"date":"1748-03-17","equals":{"calendar":"CY","date":"5881-01-01"}}`. The clock's first day starts at hour zero. The [compiler](../src/calendar-registry.mjs) resolves references by ID in any declaration order and rejects unknown references and cycles.

For `type: "regnal"`, name a fixed `civilCalendar` and give an ordered `reigns` array. Each entry has a unique `monarch` and a `start` in that civil calendar, such as `{"monarch":"Arryn III","start":"1745-08-06"}`. Each successor bounds the previous reign. A bare regnal name is sufficient when one calendar owns it. Supply the calendar prefix if two use the same name.

For `type: "dynastic"`, give `monthLengths` totaling 365, optional `monthNames`, and an ordered `dynasties` array. Each entry has a unique `name` and a `yearOne` object with a fixed `calendar` ID and complete `date`. That date is the first New Year after the dynasty takes power. The first entry establishes the New Year boundary. Subsequent entries must fall on that boundary, so each dynasty starts with Year 1 and the preceding dynasty ends after a full year. The latest dynasty remains open-ended.

Dunmari reckoning uses dynasty-first dates. `Nayan 192` selects a whole year, and `DN Nayan 192-11-01` selects the first day of its eleventh month, DR 1749-11-16. The calendar prefix is optional when the dynasty name is unique. The month covers the 35 days from the Feast of the Harvest Veil through DR December 20. Pralakar covers the 33 days from DR December 21 through January 22. Four 29-day placeholder months preserve the July 22 month end marked by Jaankar and the November 16 start of the harvest month.

The fixture in `tests/fixtures/calendar-vault` supports isolated CI tests. Runtime consumers read the active vault.

## Configuration

The page shell uses Quiet Library typography with the Sage & stone palette.
`src/header.mjs` owns header controls, dialogs, and search suggestion markup; `src/navigation.mjs`
renders context-filtered section links and the lazy navigation tree.
`public/navigation.js` fits desktop breadcrumbs to one line and keeps collapsed
ancestors accessible through a disclosure (see [navigation](vault.md#links-navigation-and-media)).
Browser code moves navigation and context controls into dialogs below 1100px. Search
uses the original field with a nonmodal suggestions dropdown; its phone icon
reveals the field in the header. Backlinks use the right sidebar even without a contents list, and remain
accessible below the article on mobile. Material CSS still provides article
components; the Quiet Library stylesheet overrides its colors with shared light/dark tokens.
Appearance defaults to the operating system, is applied before styles load, and
explicit choices persist in `localStorage` under `taelgarverse-appearance`.
This preference does not alter content context or server caching.

The shell allows up to 2000px including navigation, page navigation, and gutters.
Article prose stays within 80ch; consecutive ordinary blocks share a flow root
so floated portraits still wrap with their associated text. Semantic maps, heroes,
galleries, large figures, and Mermaid diagrams use the available article column.
Small diagrams retain their intrinsic size. The homepage keeps its separate
composition, and API article fragments retain their original structure.
Authoring and the exceptional `layout: wide` override are specified in
[vault usage](vault.md#article-width).

The homepage route passes the rendered, context-filtered `home.md` through
`src/homepage.mjs` before the shared page shell. Its heading and lead paragraph
form the banner; remaining prose is kept intact below the three entry links.
The entry destinations use indexed metadata for visibility and URL context,
without fetching extra article bodies. Search requests (`/?q=`, including an
empty query) retain the page-finder layout. Homepage CSS loads only for the
homepage. The decorative WebP is a 1600px derivative of the existing TaelgarVerse
`overrides/assets/images/banner-map.png` reference asset; it is checked into core
and served through the theme asset allowlist, independently of vault snapshots.

`config.json` owns shared vault/content defaults. `loadSettings()` automatically
applies the ignored `config.local.json` when present; local files need only changed
values. An explicit filename (the publisher's `--config`) or `TAELGARVERSE_CONFIG`
selects an alternative to the local file, in that order of priority. Defaults
still apply. Resolve each path relative to the file that supplies it, so a file
in another directory cannot accidentally relocate inherited paths.

`vault_dir` selects the original vault for content and metadata. Default tests
use frozen core fixtures; only explicit `--live-vault` checks read working-vault
content. Production header logic lives in core.
The optional `source_dir` selects different Markdown/media for exported previews;
when omitted or null, it follows the resolved vault. The publisher's `--vault`
overrides `vault_dir` before checking filesystem paths, then the export step
supplies its temporary `source_dir`. For compatibility, the loader converts old
`runtime_dir` keys to `vault_dir` within each settings file before merging them.
The application uses only `vault_dir` and the resolved `source_dir`.

The default `nav_source` and `home_source` follow the resolved `vault_dir` to
`_website/navigation.md` and `_website/home.md`. They always come from the original
vault, including during export packaging. Explicit overrides resolve relative
to their settings file; missing files fail configuration loading. Explicit null
selects directory navigation or the old page-finder homepage, respectively.
The publisher fingerprints both files so changes cannot be skipped as unchanged.
`src/website-sources.mjs` also discovers opted-in `_website/<name>.md` files
from the original vault, using an explicit `subdomain` or the filename as the
host label and rejecting duplicates. `src/campaign-sites.mjs` validates their campaign
selections and dates and selects sites by hostname. Sources enter the publication fingerprint, image-usage
scan, and optional `campaignHomes` revision-index field. The shared application
enforces the hostname's context per request without mutating the cached engine.
See [campaign landing pages](campaign-sites.md) for authoring and routing.

Cloudflare account/resource settings remain in `wrangler.json` and the optional
`wrangler.local.json`; they are independent of the vault settings. The supported
keys and examples belong in [deploy](deploy.md#configuration-settings). Changes
to file selection, merging, or path resolution must update that guide and the
configuration tests in `tests/config.test.mjs`.

## Runtime boundaries

Each render resolves a date/campaign and checks page availability before loading
the body. It then renders explicit header callouts, filters comments/conditional blocks,
and renders HTML. Search, navigation, and internal-link availability use the same
metadata rules for birth/creation and activity. Search applies
these rules before pagination. Date, campaign and DM choices stay request-local
and never mutate the shared engine.
These rules are specified in [vault usage](vault.md).

Person campaign histories use authoritative recap Cast `met` membership to select
one encounter per session, with supplementary backlinks from non-session
campaign-folder articles. Session notes supply display metadata and optional
full-session links; sessions without a recap use explicit links
in the official session note as separately labeled session references. Original
`_sessions` files remain outside the article store; only session-header fallback
metadata and resolved Cast membership enter the revision index. Beats, Short/Long
text, and transcripts are ignored. The Worker reads the compiled session
interaction projection without fetching session bodies.
See [campaign interactions](campaign-interactions.md).

`RenderEngine.renderHome()` applies the shared comment and Markdown renderer to
the authored homepage, without generating an article header or indexing it as a
note. The root route uses it unless a `q` parameter requests search. Homepage and
menu sources are compiled into renderer and navigation data. The publisher reads both
website source files explicitly. The normal underscore-folder exclusion stays in place.

Header calculations need metadata from the whole indexed vault for names,
locations, and relationships. The adapters share frozen metadata but create fresh
date, name, location, affiliation, template and output services per render.
Snapshot alias indexes preserve native resolution and stable alias order without
repeated vault scans. A reverse affiliation index narrows leadership queries; the maintained affiliation
service applies the query date. Unexpected affiliation shapes fall back to a
full scan. The core needs no app/Dataview shim, global calendar or CustomJS state.

Routine header tests cover current callouts, dates and complex relationship
histories. `npm test -- --historical-headers` compares the former generators
with saved output in both formats, including every captured vault `testcase`
page. Fixture updates and known pre-existing defects are described in the
[refactoring test baseline](shared-taelgar-blocks-plan.md#refactoring-test-baseline).

Generated indexes cache immutable candidate/path lookups on the metadata
snapshot. Dated relationships and website visibility remain query-local. For
`scope: ever`, location indexes check the dates when recorded whereabouts can
change along reachable containment chains. Each chain uses the same date
throughout, and `whereabouts` normalization is reused across probes. The
Obsidian adapter additionally retains up to 32 author-view queries per snapshot,
keyed by date, source and all query options. Renders receive independent
result copies, and metadata changes replace the snapshot and its cached queries.
Website and Obsidian inline blocks share the dated query engine. Candidate note bodies are unnecessary.

The Obsidian snapshot service supplies the host's link resolver to the shared header
runtime, then reads the destination's frozen snapshot metadata. This preserves
Obsidian's disambiguation when location and homepage filenames overlap; Node and
Worker retain their published-content lookup rules.

Node, Worker and Obsidian all import the maintained shared core. The legacy VM
adapter uses `node:vm` only in reference tests; it is not a sandbox for arbitrary
scripts. Circular location/organization chains produce a clear header error,
including when a type filter would otherwise prevent the depth limit advancing.

`src/markdown-blocks.cjs` uses Markdown-it block rules to identify fences and
indented code with original source offsets. Comment protection, website query
selection, publication cleanup, and map editing share these
boundaries. Source rewrites retain list markers on the first line and quote/list
continuation prefixes afterward. Inline-code protection remains in `comments.mjs`.

Body Dataview/JavaScript is not executed by either renderer. Supported
Dataview queries are materialized during publication and do not rerun when a
visitor changes context.

The publisher copies source files into a working vault, materializes plain DQL in Node,
and removes unsupported fences and empty sections before image discovery, backlinks, search, and
runtime compilation. The cleanup report lists each omitted block. Authored native
indexes remain dynamic at render time.
The publisher downloads an exact pinned GitHub Dataview release on first DQL
use and verifies/reuses its core-local cache offline. It uses built-in settings
without reading the vault's Dataview installation. `--dataview-directory` is an
explicit bundle/settings override that bypasses downloading. Neither cache
availability nor its machine path changes the default fingerprint; the release
pin and settings policy do. Obsidian need not be installed or running.
The publisher uses esbuild's dependency graph to fingerprint local imports from
`scripts/publish-content.mjs`. It hashes repository-relative filenames and
line-ending-normalized contents in sorted order, plus the dependency lockfile.
The pre-activation check discovers the graph again so it can detect edits made
during preparation.
Direct `prepareContent` calls use the same ordering and can supply a materialization
callback; without one, DQL remains unavailable at render time.

Inline `taelgar-index` fences query frozen header metadata. Both hosts use the
same parser and query engine for whereabouts and affiliation. Relationship
traversal resolves references in the source note's context and checks reader
visibility before including results. Rows, counts, and images use metadata.
Generated rows are excluded from search and backlinks. Transcluded blocks
use the containing note as their source. Header callouts render the bio.

Obsidian registers shared snapshot and date services before rendering features.
The snapshot service lazily coalesces metadata reads, replaces cached inputs on
metadata/create/rename/delete or registry/display-metadata changes, and prevents
in-flight stale reads from restoring an invalidated snapshot. Headers, indexes,
and relationships use this service without depending on
the Headers feature. Native index query caches live in the shared adapter and
expire with the immutable snapshot. Interactions retains its separate recap and
reference cache.

The date service preserves override/note/campaign/external-calendar/fallback
precedence. Calendar publishes its existing context event; consumers subscribe
through the service. A single two-second polling bridge detects legacy global
calendar/CustomJS changes, starts with the first subscriber and stops with the
last. Date-only interaction refreshes reuse their data snapshot. Calendar keeps
its metadata-only campaign-context builder and does not require header display
metadata. Unloading a rendering feature releases its subscriptions, leaving
shared services available to other consumers.

The Worker reads the R2 publication pointer on content requests. Successful
article and homepage HTML can then be served from Cloudflare's Cache API before
initializing the snapshot. Cache keys include the exact URL, content revision,
activation metadata, and website build identity; browser responses revalidate
with ETags. Cache misses replace snapshot state when the revision changes.
New publications include a small runtime
manifest: health and contexts need no article data; assets load a partitioned
asset index; search uses compact metadata; articles initialize the renderer from
compiled lookups and header indexes, reusing those entries for navigation without
loading search metadata. Runtime format 2 uses shared note-shard descriptors,
revision-local numeric page IDs in target-grouped backlink shards, and deduplicated
navigation bitmaps. Prepared notes contain parsed bodies rather
than requiring request-time YAML parsing. Backlink loading is asynchronous and
request-local; the synchronous Node renderer still uses its full backlink index.
Artifact hashes are verified on load. Pending reads are coalesced within each
request, and completed data is shared in a bounded 16-object cache. Navigation
compiles named-context visibility by date; custom views are calculated on
demand in a bounded 32-view cache. Request context and active-page selection stay
separate from shared visibility data. Node reads a filesystem snapshot at startup and must restart
after vault, runtime, settings, homepage, or menu changes. Node responses remain
uncached. HTML is rendered on demand; publication does not prerender pages.
The `dev` supervisor restarts Node after vault/source changes; full preview
uses a prepared snapshot and must be rerun after vault edits.
[Cloudflare](cloudflare.md) owns the hosted storage/request details.

## Relationship explorer

The opt-in Obsidian relationship explorer owns its workspace view, lazy prose
reads, native link resolution, and event cleanup in
`obsidian/taelgarverse/features/relationships.mjs`. It reuses the immutable
shared vault snapshot and affiliation/location services. Social relationships accumulate
through the cutoff; the spatial view uses current/last-known whereabouts. The shared comment parser exposes source spans
for date-aware prose evidence without changing website comment visibility.
The author-only graph
includes unpublished local notes; it does not serve website requests.

`src/relationship-graph.mjs` owns typed nodes/edges, prose evidence, and filtering;
`src/relationship-layout.mjs` owns deterministic network placement and organization
enclosures. `src/place-tree.mjs` owns canonical, cycle-safe containment and implicit Material Plane roots;
`src/browser/place-boxes.mjs` owns expandable boxes, contained people, paging, and responsive schematic route lines.
`src/place-routes.mjs` extracts explicit road/river endpoints from typed map metadata;
route edges never establish containment.
`src/place-appearance.mjs` maps structured place types to icons and color accents.
`src/browser/relationship-explorer.mjs` and
`public/relationships.css` own the view, its full-window dialog lifecycle, and on-demand details. The UI
always follows the active campaign date and uses network for People and nested containment boxes
for Places; connection depth and per-organization traversal switches control reach. Styles are bundled only
into the plugin.
See the [explorer guide](relationship-explorer.md) for authoring, behavior, and
prototype limitations. The offline preview script uses synthetic data.
Inline `taelgar-relationship` blocks share the feature lifecycle and cached
prose reads. `src/relationship-block.mjs` validates their options and selects
rows for the [inline table](relationship-explorer.md#inline-tables), which uses
the shared index table renderer and row formatter. `src/browser/relationship-list.mjs`
owns the compact list presentation.

## Change and release rules

| Change | Required release action |
| --- | --- |
| Vault Markdown/media, session notes, registry, `.obsidian/metadata.json` | Run the content publisher. |
| Add or remove a folder's `.nopublish` marker | Republish content; the publisher fingerprints the original-vault markers and excludes matching exported subtrees before packaging and search compilation. |
| Structured session recap fields used by campaign interactions | Republish content; recap projections are revision-bound, and parsed source fields participate in the publisher fingerprint. |
| `_website/home.md`, `_website/navigation.md`, `home_source`, `nav_source`, `default_date`, materializer, packaging, image settings | Republish content; use `--force` if the change is outside the publisher's fingerprint. A core merge alone does not refresh the published homepage or menu. |
| Renderer, routes, CSS/browser scripts, dependencies, Worker configuration | Merge core changes to `main`; GitHub deploys to Cloudflare after CI passes. |
| Taelgarverse plugin or shared map code used by it | Test both consumers, bump the plugin's own version, then explicitly release to the BRAT distribution repository. A website deployment does not release the plugin. |
| Maintained shared header core | Test Node, Worker and Obsidian; use the website code release path and a separate explicit plugin release. Content publication does not deploy header code. |
| Historical header fixtures | Run the historical comparisons and review any reference changes against the [recorded provenance](../tests/fixtures/legacy-vault/README.md). |
| Snapshot schema or publication/availability policy | Update producer and consumers together; determine a compatible deployment order and whether existing snapshots must be republished. |
| Search compiler, visibility rules, or index format | Republish content to compile/stage D1 before activation; retain active plus one previous good generation in R2/D1 and collect orphaned assets/text. See [search publication](search.md). |

Default tests resolve `tests/fixtures/test-config.json` through
`tests/helpers/test-settings.mjs`, bypassing personal config and environment
overrides. Legacy source provenance and hashes live in
`tests/fixtures/legacy-vault/source.json`. The runner never rebuilds that reference
from a vault. `npm test -- --live-vault` selects only explicit live-note and
installed-plugin checks; the ordinary and emulator suites need only core.
See [test modes and fixtures](../tests/README.md).

The [historical comparisons](../tests/README.md#historical-header-comparisons)
use checked-in fixtures. Application and plugin builds bundle `src/header-core/`.
Run `node scripts/build-icons.mjs` after updating `public/icons/` and commit the
resulting `src/icons.mjs` alongside the SVGs.
`public/generated/` is ignored and rebuilt from the pinned browser dependencies.
Core provenance is also generated locally under `.generated/` by Wrangler before
packaging. Content source commits travel with snapshots, while publication dates
come from their activation pointers; see [footer provenance](cloudflare.md#how-updates-reach-the-site).

Image cache maintenance is also mandatory: any generation algorithm, output
format, or compression-logic change in `scripts/build-images.mjs` must bump the
recipe `version` in its cache-key calculation in the same change. This includes
changes to shared helpers that affect generated images. Apply the same rule to
the separate recipe version in `scripts/build-maps.mjs` for map tiles. Settings
values and source bytes already participate in these keys; code edits do not.
The publication fingerprint and `--force` trigger a build but do not bypass these
derivative caches. Comment-only edits and scheduling/logging changes that
preserve generated bytes and recipes do not require a recipe bump.
The R2 catalog uses those same recipe keys. Keep cache metadata out of the
published index, verify referenced output keys and sizes before reuse and upload,
and save records under the publication lock only after their assets exist.
Cache records must not become retention roots. See [asset caching](deploy.md#incremental-assets-and-interrupted-uploads).

Agents must update the relevant core docs in the same change:

- Update **deploy** for changed commands, prerequisites, authentication, flags,
  checkpoint/recovery behavior, or release steps. Verify examples against
  `package.json` and the scripts; distinguish local commands from remote writes.
- Update **cloudflare** for changed resource names, bindings, domains, build
  configuration, object layout, caching, or observability. Cite code for configured
  behavior and dated live evidence for deployed facts. Mark unverified dashboard
  settings as such; never record credentials or infer a completed deployment.
- Update **vault** for changed file selection, metadata, contexts, comment syntax,
  links, query handling, or media support. Check both export and request behavior.
- Update **architecture** when ownership, module boundaries, or the release rules
  change. Link to the owning doc instead of copying its detailed rules. Remove
  superseded prose and repair inbound links. Leave the roadmap untouched unless
  changes to it are requested.

For the Photoshop POI round trip, run the [disposable-document smoke test](../tests/photoshop-poi-smoke.jsx)
from **File → Scripts → Browse** in desktop Photoshop. It checks placement and
refresh after saving and reopening a layered PSD.

For behavior changes, run the relevant tests in `tests/`; use `npm test` for shared
rendering changes and `node scripts/cloudflare.mjs check` for the Worker package.
Default tests use frozen repository inputs and need no working vault. Publisher storage changes also have the local
`node --test tests/publish-r2.integration.mjs` check. Use `node scripts/smoke-worker.mjs` only against
a Worker serving equivalent content/settings to the local reference. Documentation
edits need link/example checks; they do not require publishing content.
