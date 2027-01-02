# Mini-A Wiki Studio

See [optional Wiki integration](WIKI-INTEGRATION.md) for the administrator's
Ask mode, Wiki-wide Ontology and Discovery investigation queue.

Wiki Studio is a separate, local, single-operator application. It does not change
the chat UI or the oPack's main command. Markdown and Mini-A's engine artifacts
remain authoritative; Studio keeps its registry, jobs and snapshots outside wikis.

This first implementation provides the local filesystem workflows below. It is
**not full acceptance of every feature in the original Studio specification**.
Unsupported adapters/backends are explicitly disabled, and verification limits are
listed at the end rather than represented as working integrations.

## Start without a model

Requirements: an OpenAF installation with oJob, the JVM `jdk.httpserver` module,
POSIX filesystem permissions/file locks, and a supported modern browser. Node is
used only by development tests. No model or Internet connection is needed to
start, register wikis, edit, search, import text, build a structural graph or
preview maintenance. After sign-in, expand **Model availability** to see which
features each model setting enables. Disabled controls explain which setting they
need. Studio checks local configuration without contacting a provider. Restart
Studio after updating the environment. **Open wiki test in new tab** starts a
separate Mini-A Web server and requires `OAF_MODEL`.

Create dedicated parent directories for allowed wiki roots and run either form.

```sh
mkdir -p /private/tmp/studio-demo/wikis "/private/tmp/studio-demo/team wikis"

# JSON
ojob /path/to/mini-a/mini-a-wiki-studio.yaml \
  onport=8890 studiohome=/private/tmp/studio-demo/state \
  studioallowroots='["/private/tmp/studio-demo/wikis", "/private/tmp/studio-demo/team wikis"]'

# SLON
ojob /path/to/mini-a/mini-a-wiki-studio.yaml \
  onport=8890 studiohome=/private/tmp/studio-demo/state \
  studioallowroots='["/private/tmp/studio-demo/wikis" | "/private/tmp/studio-demo/team wikis"]'
```

If you mount a host directory with `-v "$PWD/__data:/data"`, both forms use
`studioallowroots='["/data"]'` for a single root. Register each wiki in its own
folder under `/data`. Other top-level directories require a dedicated subdirectory.

Use the absolute path to the installed oPack's job when launching outside its
directory. Libraries and assets are anchored to that job's bundle, even when a
different Mini-A version is installed. Updating the oPack requires restarting
Studio and reopening the browser; do not replace production files under workers.

For V2 wikis with a readable serving manifest, Studio keeps the published
language, shingles and character n-gram settings when writing or reindexing.
Set `OAF_MINI_A_WIKI_LEXICAL` in Studio's environment to select different
settings or to configure a new wiki. Studio's workers inherit that variable.
If a console opened with `wikiaccess=rw` reports `incompatible-generation`,
run `/wiki context` to see which fields differ. Run `/wiki reindex` from a
writable console started with your intended lexical settings to republish the
index. A difference in `analysisVersion` identifies a Lucene major or minor
version mismatch between the publisher and the console.

Open `http://127.0.0.1:8890`. A fresh 256-bit bearer token is printed once at
startup and is valid for that process. For a stable token, configure the trusted
`STUDIO_TOKEN` environment variable with at least 32 high-entropy characters.
Do not put credentials in arguments, URLs or bookmarks. The browser retains the
token in memory only; reload requires signing in again. Tokens are not saved in
the registry/configuration. Securely manage any local terminal output yourself.

Studio listens on `127.0.0.1` by default. Set `studiohost` to a local IPv4
address to select an interface. For a container, run the job with
`studiohost=0.0.0.0 openbrowser=false`, publish the Docker port with
`-p 127.0.0.1:8890:8890`, and open `http://localhost:8890` on the host.
For a different published port or hostname, set the exact browser origin,
for example `studioorigin=http://localhost:9000` with `-p 127.0.0.1:9000:8890`.
A TLS proxy must preserve the browser's Host header and use its HTTPS origin
as `studioorigin`.

Studio logs warnings for non-loopback listeners. The bearer token grants admin
access and Studio serves plain HTTP. Restrict network access to the listener.

## Architecture and persistent state

```mermaid
flowchart LR
  UI[Static browser UI] -->|Bearer headers| API[Versioned HTTP adapter]
  API --> Registry[Atomic registry and capability guards]
  API --> Pages[Short-lived MiniAWikiManager readers and edits]
  API --> Queue[Durable jobs and events]
  Queue --> Worker[Fixed isolated oJob worker]
  Worker --> Engines[MiniAWikiOps / ingest / absorb / dreams]
  API --> Graph[Existing utils/wikiGraph.yaml exporter]
  Worker --> Backups[Verified ZIP snapshots and restore journal]
```

The cohesive modules are `wiki-studio-{common,config,registry,api,pages,graph,
sources,jobs,operations,backups,ingestion,bootstrap}.js`. Both YAML entrypoints and
all production assets are included in `.package.yaml`. The canonical entrypoint
is the oJob; no `wikistudio=true` console-parser change is introduced.

State under `studiohome` includes `config.json`, `registry.json`,
`sources/records/<wikiId>/<sourceId>.json`, `sources/uploads/`,
`jobs/<UUID>/{job.json,events.ndjson,result.json,before.json,after.json,changes.json}`,
`graph-cache/`, `backups/<wikiId>/<backupId>/`, `locks/` and daily `audit/` files.
Directories are owner-only. JSON is written to a private temporary file, fsynced,
then atomically renamed. This covers process crashes; parent-directory fsync and
power-loss durability have not been established on all filesystems.

When upgrading from flat `sources/<wikiId>--<sourceId>.json` records, **stop
admitting requests, drain all old workers, then stop Studio before installing and
restarting this version**. Wiki locks now use `wiki-<wikiId>` names; mixed old/new
workers must never run concurrently because their locks do not coordinate.
Before starting its scheduler, Studio atomically copies legacy registrations using
their embedded wiki/source identifiers. Valid records already in the new layout
win, and an interrupted migration can restart. Legacy files and uploaded revisions
are retained. IDs, upload revisions and engine `ingestsourceid` provenance remain
unchanged. Review `sources/records/migration-report.json` and startup warnings:
registrations already overwritten by a legacy filename collision cannot be
reconstructed from that filename. Restore a verified record or register a fresh
upload; Studio reports missing registrations identified by upload seals without
guessing their contents.

## Wiki lifecycle and capabilities

Use **Add Wiki** to register an existing root or create a new directory. Roots must
be absolute, canonical, beneath an explicitly configured `studioallowroots`
directory, outside Studio state, and disjoint from registered roots. Registration
does not initialize existing content. Creation calls Mini-A's supported init.
Symlinks, hard-linked files, root identity changes and hidden page paths are
rejected. Use canonical paths on macOS (for example `/private/tmp`, not `/tmp`).

Existing registrations appear first, with their server folder and access. Expand **Add wiki** to register another. Next to **Absolute root**, **Browse…** opens a folder picker limited to the
configured `studioallowroots`. It shows only visible, non-linked sub-folders.
Folders already registered (or overlapping a registered wiki) are badged and
cannot be picked, and folders that already contain `index.md` are marked. **New
folder** only proposes a path: nothing is written until you click **Add wiki**,
which then creates the folder (and any missing parents) and initializes it, so
abandoned picks leave no empty directories. Studio decides between "register
existing" and "create" from whether the path exists. New folders require `rw`.
Choosing a folder fills an empty Stable ID and Display name from its name.
Before you add or re-point a wiki, the picker summarizes an existing folder by
name only: Markdown page and folder counts, and whether it already has
`index.md`, `AGENTS.md`, a search index or a graph. In the folder list,
Up/Down move, Right or Enter opens, Left or Backspace goes up a level, and
Home/End jump. The last browsed folder is remembered for the browser session
(`sessionStorage`) and used when the root field is empty.

**Change root** (in Settings, or on the dashboard when a wiki's folder is missing
or was replaced) re-points a registration at another existing folder beneath an
allowroot. Files are not moved or copied. Studio records the new filesystem
identity and keeps `previousRoot` in the registry entry. A wiki's own current
root never counts as an overlap, and new (virtual) folders are not offered.

### Search modes

On **Pages**, choose a **Search mode** next to the search box. Use **Search in** under **Advanced options** to search across all registered wikis.

- **Index**: the full-text search index (`wiki.search`), as before.
- **Graph**: pages that the knowledge-graph snapshot links to matching concepts
  or page metadata (`graph.retrieve`). This needs graph enabled in Settings and a
  built snapshot (Maintenance → build graph). Otherwise coverage reports
  `unavailable` with the reason; the request does not fail.
- **Combined**: both rankings merged by reciprocal rank fusion keyed on page
  path. Each hit is tagged `index`, `graph` or `index + graph`, and its graph
  explanations appear on hover. Raw scores from the two engines are never
  compared.

Graph and combined modes rank at most the top 200 pages per wiki, so paging
stops there. Change root is refused (423) while the wiki has queued or running
jobs, because jobs record the root when they are submitted.

Settings supports display-name and ro/rw changes. Unregister removes only the
registry entry; it never deletes wiki data. Graph enabled/disabled is also
available through PATCH. Lexical configuration editing is not exposed yet.

| Backend | Browse/search | Edit | Graph HTML | Ingest/dream/absorb/restore |
| --- | --- | --- | --- | --- |
| Registered fs directory, rw | Yes | Yes | Yes | Yes, with operation gates |
| Registered fs directory, ro | Yes | No | Yes, cache outside wiki | No |
| Archive, HTTP, S3, ES, mounts | Disabled in Studio | No | No | No |

Mini-A's CLI/MCP readers still support their existing non-fs backends and mounts.
Studio does not accept connection credentials or promote mounts into rw roots.
`/session` and each wiki response expose the supported capabilities and reasons.
One v1 token maps to admin. Central guards already distinguish viewer, editor and
admin; per-wiki ro overrides mutation privileges. Separate role tokens are not
configured in this release.

## Pages and graph

In **Pages**, select **Browse wiki** to open a separate read-only tab on the
same Studio server. It lists subfolders and Markdown pages, with breadcrumbs
and parent-folder navigation. The default URI is `/browse`. Set
`studiobrowseuri=/wiki/read` when starting Studio to use a different local URI.
The base URI lists registered wikis. Add `?wiki=<id>` to open a specific wiki.
A tab launched from Studio uses the existing login. Opening a browse link
directly or reloading it prompts for the Studio access token.

Pages offers a bounded collapsible folder tree, paginated path list, search, raw editor, safe preview, frontmatter,
outgoing links and backlinks. The textarea is deliberately dependency-free; this
release does not bundle CodeMirror. HTML is rendered as text, images/media are
not embedded, and only HTTP(S) links or resolved local page buttons are active.
The small renderer supports headings, code blocks and wiki/Markdown links; it is
not a full CommonMark renderer. Mount links show an unavailable message.

GET page returns **complete** UTF-8 content, SHA-256 of raw bytes and metadata,
or a size error; it never disguises a bounded agentic read as a complete page.
Saves require the expected revision and return 409 on mismatch. Local edits are
retained for comparison/merge. Typing can continue during a save; repeated keyboard
saves join that request. A successful response advances the server revision while
keeping newer text dirty and editable. Save again to publish those newer edits. Frontmatter comments and newline style survive
Studio writes through the manager's opt-in `preserveRaw` option. Other manager
callers retain existing serialization behavior. Invalid frontmatter blocks save.
Move/delete use manager semantics and create a full snapshot first. Moves preserve
existing link/index handling. Source-managed metadata is displayed where present;
future ingestion may conflict with manual edits and must not silently overwrite
them. Search preserves the engine's partial-coverage warnings: no result does not
establish absence. All-wiki search coordinates up to 20 registered wikis and reports per-wiki coverage, namespaced results and omitted wikis. Page history is not provided.

Graph uses `utils/wikiGraph.yaml`. Studio caches the HTML outside the wiki and
reuses it while the renderer, wiki identity, title, and graph inputs match.
When the graph exceeds the embedded viewer limit, choose **Generate in background**.
You can browse pages during the export or return to Graph later. **Open graph**
loads the interactive viewer, and **Download HTML** saves a standalone copy.
The browser still calculates the layout when you open it. Studio accepts background
snapshots and output files up to 64 MiB each. For larger files, run the offline
utility directly. Studio retains up to three recent exports of each kind per wiki.
Persisted snapshots are labelled knowledge graph; without one the exporter scans
Markdown links. Snapshot presence alone does not establish freshness or semantic
extraction. Graph rebuild defaults to `semantic=false`.

HTML is fetched with an auth header, converted to a Blob and displayed in an
`allow-scripts allow-downloads` sandbox with no same-origin permission. Its CSP
denies network connections. Fixed renderer script/style nonces satisfy the parent
CSP inherited by Blob documents. Node events carry a versioned schema; the parent
checks source window, opaque origin, document ID and safe Markdown path before
opening the page. Concept nodes do not navigate. The standalone exporter remains
offline-compatible. **Download offline HTML** and the Pages list are alternatives
when a browser blocks sandboxed Blob frames. The in-app browser used during this
implementation did not render the Blob iframe; no visual graph success there is
claimed. Exporter and simulated DOM node-navigation tests pass.

## Sources, uploads and incremental hydration

Select the destination wiki first. Sources supports browser directory selection
and ZIP upload, staged file inventory, stable source IDs, immutable upload
revisions and bounded lineage. Reuse the source ID for a later uploaded revision.
Registrations are scoped to the selected wiki and verify their embedded ownership
on reads. Publication and run-status updates share a source lock; an older job
cannot replace the status or revision of a newer registration. Upload quota checks
traverse file metadata without re-reading previous uploads. Sealing and ingestion
still hash all source bytes.

The **Wiki folder** box in step 3 sets where imported pages go. It defaults to the
stable source ID (not the internal upload directory name). Type a folder path such as
`talks/2026`, or use **Choose folder…** to pick or create one in the wiki tree. An
empty field uses the source ID; the wiki root cannot be used. Below the field, Studio
lists the expected page paths for new pages. **Preview changes** confirms them.
Source layout (Advanced options) preserves uploaded folder paths beneath that folder;
flat layout puts every page directly in it. The source name is a display label only.

For **YouTube captions**, the optional **Markdown file name** sets the page name
(default `youtube-<video id>.md`). It is lower-cased with the same slug rules
ingestion uses for page names (`My Talk` → `my-talk.md`). `index`, `log` and
`AGENTS` are reserved. Existing pages are not moved automatically; to keep updating
an older import under `files` (or `expanded` for ZIPs), explicitly use that section.

Stage first, then choose Preview or Apply; filenames never select a destination.
Preview is the ingestion engine's dry run, not a guaranteed model-generated diff.
Auto/normalize/raw/distill, source/flat layout, section, include/exclude, prune and
explicit semantic settings map to the existing bounded engine. Studio checks
the file-count limit against original source files before dispatch. Studio defaults to **Normalize** when the main model is
unavailable. **Raw** also skips distillation. For a mixed source, the preview lists
images that require a vision model. **Import eligible files** preserves existing
pages for skipped files and keeps a partially imported ad-hoc source available
for retry. If every selected file is skipped, Apply is unavailable. Configure
`OAF_VISUAL_MODEL` or a vision-capable `OAF_MODEL` to describe images.

If an imported `index.md` would replace a destination index, preview lists the
source and its destination. Select **Replace existing index** for each listed
conflict before choosing **Import into wiki**. A change to either revision
requires another preview. The previous index is saved in the ingestion backup;
the regular force option does not approve any replacement.

Upload Markdown (`.md`, `.markdown`), plain text (`.txt`), Word (`.doc`, `.docx`),
Excel (`.xls`, `.xlsx`), PowerPoint (`.ppt`, `.pptx`), RTF, PDF, PNG or JPEG as
individual files, from a folder, or in one ZIP. Office, RTF and PDF text extraction
uses the Tika oPack on the Studio server. Preinstall it with `opack install Tika`
for offline use. Scanned PDFs require OCR, which is disabled during ingestion.

Uploads stream one file per request to disk. Studio defaults to 128 MiB per
Word, Excel or PowerPoint file and 8 MiB per other file, with 256 MiB per
upload, expanded ZIP, or local snapshot. The same limits apply to worker
revalidation. To change the ceilings, restart Studio with
`studiomaxsourcebytes`, `studiomaxofficesourcebytes`, or `studiomaxbatchbytes`
in bytes. An explicit `studiomaxsourcebytes` also sets the Office ceiling
unless `studiomaxofficesourcebytes` is set.

The import inherits those per-format limits by default. **File size override
(bytes)** in **Advanced options** applies an explicit limit to all original
files, subject to their server ceilings. Existing saved overrides still apply.
Clear the field to use the inherited limits for one run, or clear it and save
the wiki defaults to use those limits for future imports.

For Excel, Word and PowerPoint documents, **Office extraction** in Advanced
options defaults to `auto`. It stages parts for Office files above 8 MiB or
when the ordinary text extractor reaches its character limit. Select `always`
for small documents you want to browse as an index with child pages. Select
`off` to use ordinary extraction. Office files that need the larger automatic
allowance are skipped in that mode. The CLI accepts the same `officeparts`
option. Structured pages preserve the original text and source locations and use
normalization for the Office parts.
Run Preview to inspect the proposed index and parts before applying.

### Automate an import

1. In **Import**, preview a source kept in the source library. For skills,
   open **Skills → Import skills**, preview the selection and choose which
   changes to include. For a batch, each source has its own command.
2. Expand **Automate this import** at the bottom. Open **Review command
   settings**, then copy **Preview**. Run the command as the local account
   that owns the Studio home and wiki.
3. Review the terminal output. Choose **Update** to preview and apply in one
   run, or **Daily crontab · 03:00** for a user crontab entry. Adjust the first
   five fields for the scheduler's local time. Monitor the exit status.
   Once you copy the command you can close Studio. Studio does not install
   a schedule.

The commands run `utils/wikiOps.yaml` directly. They need no Studio listener
or `STUDIO_TOKEN`. The oJob resolves `wiki` through the registry in
`studiohome` and uses the source directories, Git allowlist and local skill
roots saved in the private `config.json` on Studio startup. After upgrading,
launch Studio once with the approved paths and repositories to populate these
settings. Keep those same paths accessible to the scheduler. Supply any
required model configuration, cloud credentials or `MINIA_STUDIO_SOURCE_SECRET`
through its protected environment.

For a short cron line, select **Use a separate JSON settings file**. Download
the file and place it at the indicated path. Studio selects this option
automatically for long commands. For example, with the downloaded files
renamed to `docs.json` and `skills.json`, run these from the Mini-A directory.

```sh
ojob utils/wikiOps.yaml operation=ingest.run studiohome=/data/studio wiki=demo source=docs settingsfile="$HOME/docs.json"
ojob utils/wikiOps.yaml operation=skills.importApply studiohome=/data/studio wiki=demo settingsfile="$HOME/skills.json" wikiaccess=rw confirm=true
```

Inline `settings` carries the same JSON encoded as base64url. Keep either form
private. Content preview refreshes the library and leaves wiki pages untouched.
Content jobs retain Activity records and pre-update backups for review when
Studio reopens. Skill updates run a fresh `skills.importPreview` before applying.

**Content** follows the registered source ID and keeps the previewed destination,
filters, layout and tuning. Configured directories read the current files on disk.
Update a local checkout separately if it needs a pull. Git repositories resolve
the selected ref on each run. Webpages, public captions and S3 or Browse sources
with reusable access refresh automatically. For older registrations missing
acquisition details, use **Update source** once and copy a fresh command.
Uploads, MCP captures, captions requiring Google sign-in and connections without
reusable credentials use the latest staged revision. Update those manually.
Ad-hoc imports have no recurring command.

**Skills** supports installed skills, configured directories and Git selections.
A named Git selection must still match its saved ref, folder and layout. Each
run matches the reviewed names, source files and destination paths. It skips
identical skills, ignores new arrivals and stops for missing or moved entries.
Review copies and unsupported files manually. Browser uploads are one-time inputs.

**Update** requires `wikiaccess=rw confirm=true`. Pruning content and replacing
changed skills require separate consent (`prune=true` or `replace=true`). Replacement
also covers local edits to those skills and their supporting pages. The oJob
exits nonzero on errors, stale selections, skipped files or index replacements
that need review. Check Activity and pending recovery before retrying an
interrupted content job. Review backups and clear old Activity history
periodically. Each content update creates two jobs and a backup.

### Import selected Office content

New Office imports in Studio group the whole document by default with the current Tika reader. Existing imports retain their layout until you select dividers. In **Preview and import**, choose **Choose Office content…** to inspect small or large documents. Select worksheets or Word headings by name, or enter slide ranges such as `2–6, 10–12`. Each range, sheet, or selected section gets a folder with a contents page and searchable text parts. Speaker notes stay with their slides. **Preview changes** lists writes and removals, including the conversion of a previously flat import. Divider selection requires the Tika oPack version 20261201 or later.

Studio remembers selections and moved groups. Deleted groups appear unchecked the next time you open the picker. Select one again to restore it. When a document revision changes, review its dividers again before applying a saved positional selection.

For printed DOCX pages, set `STUDIO_OFFICE_RENDER_IMAGE` in the Studio environment to a local Docker image containing LibreOffice Writer (`soffice`), fonts, `/bin/sh`, and `timeout`. The worker runs it offline with read-only storage and a bounded temporary directory. In the picker choose **Rendered pages**, download the PDF to inspect its pagination, then select page ranges. Fonts and LibreOffice can paginate differently from Word. Headings are available without Docker.

### Work with selected wiki pages

Mark files or folders in **Pages** and select **Work with pages…**. The preview expands folders recursively. Uncheck any pages to exclude before generating a draft.

- **Consolidate pages** uses the main model to draft a reference page with source links. Review and edit the draft, then save it to a new path. Keep the originals or preview an archive move or deletion.
- **Compare folders** takes a baseline and comparison folder from the same wiki. It reports changed text, metadata, additions, removals, and unambiguous exact moves. Optional decision-model matches can be edited before including them in the change report. Enable the main model for a narrative summary.
- **Build folder index** generates a linked directory by folder. Enable model descriptions when wanted.
- **Review duplicates** groups identical page bodies. Inspect metadata and incoming links, choose a keeper per group, then preview cleanup. The move/delete workflow takes a recovery snapshot.

The reader is `Tika.extractParts` from the Tika oPack (20261130 or newer; run
`opack update Tika` if Studio reports it missing). It needs Java 17 or newer;
a plain JRE, such as the one in the OpenAF container images, is enough. It runs in a
256 MiB heap with temporary files, and Preview and Apply reuse completed
parts when the source checksum and extraction configuration match. The
default staging budget is 256 MiB per import. Change it with
`studiomaxstagebytes` in Studio or `maxstagebytes` on the CLI. Some legacy
documents can exceed the reader heap before it emits their text.

ZIP limits include 20 MiB per archive, 2,000 entries, a 256 MiB expanded batch by default,
depth 16 and expansion ratio 100.
ZIP preflight rejects encrypted/special/symlink entries, traversal, duplicate
case-folded paths, unsupported members, ZIP64 and multipart archives. Extraction
checks actual byte counts and CRC. Imported scripts are never executed. Upload
resume/TTL cleanup is not implemented.

### Import an allowlisted server directory

Add `studiosourcedirs` to the Studio start command to offer existing local
folders or Git checkouts in **Sources**. Choose either format.

```sh
# JSON
studiosourcedirs='[{"id":"docs","path":"/data/source-checkout"}, {"id":"runbooks","path":"/data/team runbooks"}]'

# SLON
studiosourcedirs='[(id: "docs", path: "/data/source-checkout") | (id: "runbooks", path: "/data/team runbooks")]'
```

Each entry needs a unique `id` and a `path`. JSON separates entries with commas.
SLON separates array entries with `|` and fields within each map with commas.
A single directory uses the same array syntax with just one entry.

Each path must be an existing directory on the Studio server or inside its
container. Use a subdirectory of `/data` or a path with at least three components.
Paths inside Studio home, hidden path components and symlinks are rejected.

Sources then offers that named directory. The browser supplies only its ID, never
an arbitrary source path. Intake snapshots visible files in the same source formats
and skips hidden state, instructions and unsupported formats. It does not execute Git
hooks, update the checkout or infer a remote commit. Refresh the checkout outside
Studio, then create a new source revision with the same source ID.

**Webpage and YouTube-caption adapters** fetch from the Studio server using
`js/studio/wiki-studio-outbound.js`, a bounded transport: only `http`/`https` on ports 80/443,
no URL credentials, the host is resolved once and every answer must be a public
address (loopback, link-local/metadata, private, CGNAT, multicast, documentation and
mapped ranges are refused), the socket connects to that resolved IP (no second DNS
lookup, so rebinding cannot swap it) while TLS still verifies the original host name,
redirects are followed manually (max 5) and re-validated per hop, responses are
capped at 5 MiB, and the whole request has a 30 s deadline. Any public host is
allowed; there is no operator host allowlist. Pages are converted with the installed
`Tika` oPack (20261217 or newer) for HTML, with basic text conversion as a fallback.
Text and Markdown pass through. Studio combines the result into one Markdown file with
`Source:` and `Retrieved:` lines. YouTube retrieves existing captions only (manual
preferred, then automatic; no speech-to-text) from fixed YouTube hosts, mirroring
the `ytTranscript.yaml` recipe. Both are staged as a normal source revision
(`type: web|youtube`, with `origin`), and ingested only after Preview/Apply.
API: `POST /sources {id,name,type:"web",url}` or `{type:"youtube",video,lang}`.

### Google sign-in for YouTube captions

In **Import → Add source → YouTube captions**, choose **Download captions** first.
Mini-A reads public caption tracks from the watch page when available. If no
usable track matches the language, it can use the existing public player request.
It skips tracks marked as requiring proof and stops on a sign-in challenge.
Availability can vary between requests.

When public retrieval fails and Google OAuth is configured, Studio highlights
**Sign in with Google and download** and keeps the form filled in. Click it
to start consent in a popup. You can also choose it directly. The authorized
download uses the YouTube Data API exclusively. Choose a channel with
[permission to edit the video's captions](https://developers.google.com/youtube/v3/docs/captions/download).
Being able to watch a video or view its transcript does not grant this permission.
For other videos, you can import a transcript you have saved as a text file.

1. In [Google Cloud](https://console.cloud.google.com/), enable **YouTube Data API v3**.
   Configure the OAuth consent screen and add your account as a test user if the app is in testing.
2. Create a [Web application OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server).
   Register the exact redirect URI `http://127.0.0.1:8890/oauth/youtube` for the
   default listener. For a different port or a trusted HTTPS proxy, use the exact
   Studio browser origin plus `/oauth/youtube`. Set `studioorigin` to that origin
   and preserve the Host and Origin headers. Plain HTTP is supported only on
   127.0.0.1 or localhost. Exclude callback query strings from proxy access logs.
3. Download the web client JSON from Google Cloud after registering the redirect.
   For the default Studio home, install it with owner-only permissions.

   ```sh
   mkdir -p "$HOME/.openaf-mini-a/wiki-studio"
   install -m 600 /path/to/client_secret.json "$HOME/.openaf-mini-a/wiki-studio/youtube-oauth.json"
   ```

   With a custom `studiohome`, place `youtube-oauth.json` there instead. Studio
   checks the exact callback against `web.redirect_uris` and ignores linked,
   oversized or shared files. Alternatively, inject `STUDIO_YOUTUBE_CLIENT_ID`
   and `STUDIO_YOUTUBE_CLIENT_SECRET` into the server environment and restart.
   Setting either value disables file lookup to avoid mixing clients. Keep the
   file outside source control, wiki roots and public directories. Each deployment
   uses its own credentials. Studio requires OpenAF with `ow.server.oauth.__exchange`
   (tested with OpenAF 20261225).
4. Open Studio at the configured origin. Enter a source name, video and language,
   allow the sign-in popup, and approve the requested permission. Review the
   staged Markdown before importing. If access is denied, check channel permissions,
   API enablement and quota. Studio does not retry through the public endpoint.

Google's [caption API](https://developers.google.com/youtube/v3/docs/captions/list)
requires the broad `https://www.googleapis.com/auth/youtube.force-ssl` scope.
Studio only reads track listings, video metadata and the selected published
caption track. Consent uses a one-time authorization code with PKCE. The server
exchanges it for this download, without storing Google tokens or requesting offline
access. Each subsequent authorized download starts a new sign-in. Google may
remember consent, which you can revoke in your Google account. The staged
transcript remains in the wiki source library unless you use an ad-hoc import
or delete the source. CLI and scheduled imports do not use browser authorization.

### Git repository revisions

Set `STUDIO_GIT_REPOSITORIES` to a JSON array of exact, trusted HTTPS URLs or pass `studiogitrepositories` when starting either interface. An explicit parameter takes precedence over the environment. Pass `studiogitrepositories='[]'` to disable Git imports for that launch. The parameter also accepts the spelling `STUDIO_GIT_REPOSITORIES`.

```sh
ojob mini-a-wiki-studio.yaml studioallowroots='["/data/wikis"]' studiogitrepositories='["https://git.example.org/team/docs.git"]'
mini-a wikiman=true wikiroot=/data/wikis/team wikiaccess=rw studiogitrepositories='["https://git.example.org/team/docs.git"]'
```

In Studio, choose **Import → Add source → Git repository** for content or **Skills → Import skills → Git repository** for skills. Browse branches and tags, then browse the folders at that revision. You can also enter a ref and relative folder directly. Leave the folder blank to import from the repository root.

WikiMan offers the same selection under **Ingestion & absorption → Ingest sources** and **Skills → Import skills**. Both interfaces resolve the selected tree to a commit. File paths in the import are relative to the selected folder.

For automation, Studio's source creation API accepts `type: "repository"`, `repository`, `ref`, optional `folder` and optional expected `commit`. Administrators can POST `{ "repository": "…" }` to `/api/v1/wikis/<id>/git/refs`, then POST the repository and ref to `git/folders` to get the folder list and commit.
Git must be installed. The server fetches one shallow revision into a temporary
bare repository with redirects, prompts, global credentials and submodule
checkout disabled. This uses Git's HTTPS transport and DNS settings separately
from Studio's pinned webpage transport. Only configure destinations trusted
for direct server access. The feature is off when the list is empty. If the
value is invalid, administrators can still sign in and see a warning under **Add source**.

Studio copies up to 2,000 supported regular files, applies exclusions and
records the commit SHA. A transfer has a two-minute deadline and the Studio
batch limit applies to staged files. Discovery citations include the commit
and relative path. A later branch update requires another snapshot.

#### Save a selection and check for updates

1. Choose a repository, branch or tag, and folder. Open **Save named selection**, enter a name and choose **Save selection**. In WikiMan choose **Save named selection** in the Git import menu. The name follows the ref on subsequent visits.
2. Reopen **Git repository** and pick the name under **Saved selections** or **Repository or saved selection**. Studio and WikiMan share names for the same local wiki. The current repository allowlist applies each time.
3. Choose **Check for updates** to compare the current commit with the last successful import of that repository, ref and folder. Content and skills have separate histories. The report lists added, modified and removed paths. A supporting file change also identifies its skill. For an existing Studio content source, use **Source library → Check for updates** to keep its source ID.
4. Proceed with **Prepare revision** for content or **Preview import** for skills. In WikiMan choose **Use selection**. If the ref moves, check again. Content uses the usual preview and prune controls, and skills use their existing conflict choices.

**Check all for updates** is available in both Git import pickers and in Studio’s **Source library**. The content picker compares documents and the skills picker compares skills and their supporting files. Each checks all saved names currently allowed for the wiki. Results show which selections changed, are up to date, have no previous import, or failed to load. A failed check leaves the other results available.

In Studio expand any result to inspect the paths, then choose **Review** for the selection you want to import. Matching library sources keep their source IDs and exclusions. If several sources match, choose the destination by ID. In WikiMan choose a result, then **Back to results** to inspect another or **Use selection** to continue. Each re-import uses its own preview and confirmation for the reviewed commit.

#### Review and re-import multiple changes

For skills, set **Wiki destination folder** and **Skill layout** in the Git
importer before saving the name. New imports default to **Preserve source
hierarchy**, which keeps grouping folders relative to the selected Git folder.
Choose **Flatten hierarchy** to omit those groups. **Check all for updates**
uses each saved layout independently, including older flat selections.
New skills and copies go under that destination. Existing skills update
where they are. [Examples and folder filters](VIRTUAL-SKILLS.md#organize-imported-skills-by-folder)

To run skill checks from a terminal or scheduler, see [Ingest skills and check for updates with oJobs](VIRTUAL-SKILLS.md#ingest-skills-and-check-for-updates-with-ojobs). The jobs use the same local wiki and Git import history as Studio and WikiMan.

1. Choose **Check all for updates** in the content or skill importer. In Studio tick the changed names or use **Select all changed**, then choose **Review selected changes**. In WikiMan choose **Review selected changes** and enter comma-separated numbers or `*` for all changed selections.
2. Review each pinned revision. For content, Studio asks before staging revisions in the source library and runs a preview for each. Check the destination folders and re-run any preview whose settings you edit. WikiMan asks for destination, layout and index policy per selection. For skills choose which additions to include and whether to skip, copy or replace conflicts.
3. In Studio clear **Re-import** on any selection to leave it out, then choose **Re-import reviewed selections**. In WikiMan review the ready list. Confirm the batch to start sequential imports. Each result is reported separately. A failed or skipped import can be reviewed again without repeating successful imports. Cancelling after staging keeps the prepared Studio source revisions.

**Ignore non-skill folders** limits Git skill browsing, checks and imports to folders with a recognized template (`SKILL.md`, `skill.md`, `SKILL.yaml`, `SKILL.yml` or `SKILL.json`). Collection folders containing those templates remain browsable. Supporting files below a template, including nested examples and scripts, still go through skill validation. Standalone files outside those folders are excluded. In WikiMan choose the filter before checking or browsing. For browser folder uploads, Studio skips unrelated files before uploading. For local checkouts use the same checkbox in Studio or **Local directory / checkout · skill folders only** in WikiMan.

#### Manage saved selections

To manage a name in Studio, choose it under **Saved selections** and open **Manage saved selection**. Edit the repository, ref or folder above and choose **Save selection changes**, or choose **Rename selection** or **Delete selection**. In WikiMan, choose the saved name and then **Edit selection**, **Rename selection** or **Delete selection**. Both interfaces ask for confirmation before deleting. Renaming keeps the same update history. Editing uses the history for the newly selected repository, ref and folder. Deleting a name keeps imported pages, skills and their history.

Under `/api/v1/wikis/<id>/`, use `GET git/selections` to list names and `POST git/selections` with `{ "name": "Team docs", "selection": { "repository": "…", "ref": "refs/heads/main", "folder": "docs" } }` to save one. For update reports, send the selection to `POST git/updates` for content or wrap it in `{ "git": … }` for `POST skills/gitUpdates`. The report includes both commit IDs and the file and skill changes. A null previous commit indicates a first comparison.

For an edit or rename, send `PUT git/selections` with `expected` set to the full saved entry from the list, the desired `name`, and the desired `selection`. To delete, send `DELETE git/selections` with the full `expected` entry and its name as `confirmation`. A stale entry or a name collision returns HTTP 409.

For skill layouts, include `"destination":"skills/engineering","preserveHierarchy":true`
inside `selection`. Pass the same values inside `git` for skill preview and apply.
The defaults are `skills` and `false`. Content imports keep their own destination settings.

The first check labels the current inventory when there is no recorded import. Studio can also compare an older retained content source whose current revision is marked ingested. For Git skills that already match the wiki, **Record matching revision** establishes a baseline after verification. Skipped new or changed skills stay pending. Checking alone never removes wiki pages or advances a baseline.

Apply snapshots the destination first and uses a stable namespaced
`ingestsourceid`. The engine retains conflicts, receipts, journals and incremental
ownership. A partially blocked import is reported partial. Prune is always opt-in;
empty-source destructive authorization is not exposed. No force-overwrite option
is exposed. Ingestion recovery list/resume/discard is available through the
ingestions endpoint with `action` and optional `recoveryId`; discard is not rollback.

### Explore a staged revision

Choose **Explore with Discovery** in the source library or immediately after
staging. Select files and review the public evidence scope before preparing
the snapshot. This works before the first import. See [staged Discovery,
limits and revision history](WIKI-DISCOVERY.md#investigate-staged-files-before-import).

### Import an MCP tool result

In **Import → Add source**, choose **MCP tool call**. Studio lists the connections supplied with `mcp=` and servers from enabled Mini-A plugins. For example, start Studio with `mcp='(id:math,type:ojob,options:(job:mcps/mcp-math.yaml))'`. The picker shows the configured name, job filename or another connection hint. Selecting a connection adds its advertised server title or name when available. Give connections stable IDs so saved sources can find them after a configuration change.

Choose a connection and tool, fill in the required arguments, and tick **Include** for each optional argument you want to send. **Call tool** runs immediately and can affect the connected system. After a timeout, check the connected system before calling again.

Choose the whole result or tick fields to keep. Selecting fields beneath a list applies that selection to every item in order. Structured results use the same Markdown formatting as oafp’s `out=md`, with headings, lists and tables. In a table, a blank cell represents a missing field or an empty string, while `null` is shown explicitly. **Use this result** stages one Markdown file named for the source ID (reserved names get a `source-` prefix) and opens the normal import review. Preview and import reuse that document. Studio holds unused captures in memory for 15 minutes. A library update restores the connection, tool and field selection and prompts for fresh arguments. For a one-time import, enable the existing ad-hoc option.

For API clients, the wiki-scoped base is `/api/v1/wikis/<wiki-id>/mcp/`. Use the Studio bearer token and reuse one random UUID in `X-Studio-Session` for the three POST operations.

| Request | Purpose |
| --- | --- |
| `GET connections` | List connection IDs and display labels. |
| `GET tools?connection=<id>` | List tool names, descriptions and input schemas. |
| `POST call` | Send `connection`, `tool` and an `arguments` object. A successful call returns a `resultId`, available field paths and a Markdown preview. |
| `POST preview` | Send `resultId` and `selection`. Use `null` for the whole result or a list of paths from `fields` for a projection. |
| `POST stage` | Send the same selection, source `id`, display `name`, optional `adhoc`, and `expectedRevision`. Use `null` for a new source or the current revision for an update. Successful staging consumes the capture. |

## Absorption

Absorb selects other registered fs wikis and optional paths/tags/topic/exclusions.
Studio constructs the source roots; clients cannot send absorbspec roots. Plan,
show, status, apply, resume, delete and cancel use the existing saved-plan engine.
Inspect the plan/job result before apply. Applying/resuming requires explicit
confirmation, a Studio-generated completed plan and a verified destination
snapshot. Source identities are rechecked and source Studio locks held. The
engine enforces stale-plan checks, skill preservation and journal recovery.
Deleting/cancelling a saved plan never undoes pages already written. Plan may
need a configured model; apply reuses the saved plan rather than regenerating it.
Real-model synthesis was not tested by this implementation.

## Exporting a wiki

Maintenance → **Export** creates a ZIP of the wiki's pages plus the validated search index and graph for use on other Mini-A instances (for example, unzip it and upload everything to an S3 prefix; see [Exporting a wiki to a ZIP](WIKI.md#exporting-a-wiki-to-a-zip)). By default the index is one nested `mini-a-wiki-index.zip`; tick *Keep index folders loose* to store the index folders directly instead. Exports are admin-only, work on read-only wikis, never change the wiki, and need a published index (reindex first) and no pending ingestion.

The job writes to `<studio home>/exports/<wiki>/<job>/` and the UI downloads it through an authenticated streaming route. The five most recent exports per wiki are kept; others can be deleted from the same tab.

- `POST /api/v1/wikis/{id}/exports` body `{"nobundle":false}` (Idempotency-Key required) → job
- `GET /api/v1/wikis/{id}/exports`, `DELETE /api/v1/wikis/{id}/exports/{exportId}` with `{"confirmation":"{exportId}"}`
- `GET /api/v1/wikis/{id}/exports/{exportId}/download` → `application/zip` (bearer header; the token is never accepted in the URL)

## Dreams, backups and recovery

| Mode | Meaning | Studio safeguards |
| --- | --- | --- |
| plan | Model-free maintenance diagnostics | Read-only manager; full file-manifest equality checked; semantic rejected |
| auto | Existing diagnose/repair engine | Preview default; snapshot before mutating run |
| apply | Repair/navigation/index/graph maintenance | Snapshot; semantic off by default |
| repair | Existing lint repair | Snapshot |
| indexes | Regenerate directory index.md pages | Snapshot even though the utility default does not cover this mode |
| reindex | Rebuild search artifacts | Exclusive Studio lock |
| rebuild | Entire search index and graph from existing Markdown | Explicit cost acknowledgement; external processes stopped; verified snapshot; resumable graph checkpoints |
| graph | Structural graph, optional semantics | Semantic off by default |
| reorg | Live LLM structural changes | Admin confirmation; verified snapshot; all existing reorg gates |

In **Maintenance → Dream tasks**, select **Preserve existing pages** to skip
repairs and structural edits during this visit. **Save as wiki default** shares
the preference with CLI and console Dream runs. Studio records the effective
policy when queuing a job. See [Dream write policy](WIKI.md#dream-write-policy)
for index ownership and scope.

With `wikiontology=true`, **Maintenance → Dream tasks → Refresh ontology** updates typed
relationships from all changed pages and lists what needs review. Studio suggests it when pages
changed since the last update. It takes no backup because pages are not changed. The option to
update cached model proposals appears only when Studio starts with `wikiontologyadvisor=true`,
and each run asks for confirmation. Use **Review in Ontology** in the finished job to decide.

Choose **Maintenance → Dream tasks → Fully rebuild graph and index** for an expensive reconstruction from existing wiki pages. Model enrichment defaults off; select `auto` to permit model calls, with per-run call/time budgets. **Start / resume full rebuild** resumes pending graph work. Keep the same model-enrichment selection when resuming; choosing `off` completes only the deterministic graph. Interrupted index publication restarts atomically. Source edits invalidate the previous index checkpoint. Partial or cancelled runs remain visible in Activity; repeat the task to resume. Each Studio run first creates a verified snapshot. The same engine is available in `wikiman=true` and batch Dream with `dreamwikimode=rebuild`.

Reorg is not an immutable plan/apply contract. Maintenance plan must never be
described as its exact preview. Configure trusted `OAF_MODEL` in the server
environment only for model-dependent work; credentials are inherited by workers,
not persisted in jobs. Per-operation model presets/cost estimates are not offered;
the supported explicit model step budget is 1–100. No cost is invented.

Mutating batch dreams/imports/absorption/restore cannot start without a verified
backup. Mini-A's ZIP helper includes the full wiki, including hidden engine state;
Studio adopts the archive into its protected backup inventory only after
archive/member SHA-256 verification and unchanged-root checks. It does not produce
another automatic utility backup. The archive is a snapshot, never an editable
reorg plan. Before/after manifests report created/deleted/modified paths, hashes,
bounded unified replacement hunks and equal-hash move **candidates**. Large-file
diffs are explicitly truncated. Failed pre-finalization work may have no finalized
comparison; inspect the snapshot and engine journal locally.

Snapshots allow up to 1 GiB of uncompressed hidden wiki files by default,
including search indexes and graph state. If the reported total exceeds that
limit, restart Studio with `studiomaxbackupinternalbytes=2147483648` for a 2 GiB
limit, or use a byte limit that covers the reported total. The same setting
applies when creating, verifying and restoring snapshots.

Restore requires the selected wiki's backup ID, current full-tree fingerprint and
explicit offline confirmation. It creates a pre-restore snapshot, verifies and
extracts into a sibling directory, checks the extracted manifest, then renames
the live root aside and activates the validated tree. The former live tree remains
as `.studio-replaced-<jobId>` for local recovery; it is never silently deleted.
The registry inode is updated only after activation. Check search/graph health and
reopen all readers afterwards. File modes are not fully preserved; private
directories protect restored content. Snapshots cannot roll back external models,
services or remote data.

A process crash between the two renames can leave a restore journal requiring
manual recovery. Stop Studio and all external processes. Inspect
`jobs/<jobId>/restore.json` and the tracked pre-restore backup. If the original
root is absent and `replaced` exists, rename `replaced` back to the registered
root. If both exist before registry finalization, preserve the activated root at
another unused sibling path and put `replaced` back. This restores the original
root identity. Never overwrite/delete either tree to make the error disappear.
Validate the recovered content before restarting. Automated crash-interrupted
restore recovery is not implemented; successful restore and failed preflight are
tested, but crash-injection across every rename boundary is not.

## Jobs, locks, health and limits

Jobs are acknowledged only after persistent state/events. Two isolated workers
can progress across distinct wikis; each wiki has one exclusive Studio OS lock.
Short readers close their managers. Queued/running maintenance blocks Studio page
reads/edits; offline compaction/restore holds the lock for the whole operation.
Absorption also locks its sources. These locks do not stop arbitrary external
CLI processes. **Stop external readers/writers before compaction, restore and
structural operations.** Pending known ingest/absorb journals block manual saves.

State progresses through queued, acquiring-lock, preflight, backup, running,
refreshing and terminal completed/partial/failed/recovery-required. Server restart
marks nonterminal jobs interrupted; it never automatically replays them. An old
worker may still finish while holding its OS lock. Inspect engine recovery before
explicitly submitting a new job. Cancellation immediately cancels a queued job;
active engines lack safe abort checkpoints, so only a cancellation request is
recorded and they may complete with writes. There is no force-stop UI or claim of
undo. Child process stdout/stderr is discarded; structured engine callback logs
are retained/redacted. This is not a promise to capture every library print.

The processing banner offers **Cancel requests**, including while request details
are collapsed. Expand the details to cancel an individual request. Queued requests
are removed before sending; active requests and uploads stop waiting in the browser.
Server work already started may continue, and cancellation does not undo writes.
Check Activity before retrying a change whose response was cancelled. Background
jobs have a **Request cancellation** button beside **View activity** and in their
details; this uses the job cancellation behavior described above.

Events use authenticated finite SSE replay responses with cursor/Last-Event-ID
and a heartbeat comment; the UI fetches/reconnects and deduplicates sequences.
There is no EventSource URL token. Each event log is capped at 1 MiB, result at
approximately 1 MiB, browser event display at 100,000 characters. Terminal status
is calculated from the complete engine result before retention truncation; stored
summaries keep outcome fields, so partial and cancelled runs remain distinct and
recovery-dependent history remains protected. Job inventory
stops at 1,000 records. Wiki scans stop at 20,000 files/512 MiB/16 MiB per file;
editor pages at 1 MiB; embedded graphs at 5,000 nodes/30,000 edges/8 MiB output.
These are fixed v1 bounds, not a configurable quota/retention UI.

Overview/Health shows actual engine context/lint, published-index presence,
graph statistics/source, full revision fingerprint and known pending journals.
Missing freshness/semantic/model metrics remain unknown. Dreams provides manual
reindex, graph, directory-index regeneration and explicitly offline compaction.
Jobs/Sources/Backups show persistent history. No automatic health repair runs.

Audit covers authenticated mutation attempts without bodies/query secrets. Daily
audit files stop at 8 MiB. Graph cache evicts old exports; other jobs, backups and
staging are deliberately not automatically deleted, so recovery references cannot
expire silently. Stop workers and archive terminal job/staging/audit directories
locally after checking backup/journal references. Configurable retention, global
disk quotas, abandoned-upload cleanup and a reviewed cleanup UI remain follow-up
work. Secure state and backup locations like the wikis themselves.

## HTTP API examples

All data endpoints require `Authorization: Bearer <STUDIO_TOKEN>` and return JSON
UTF-8 or the documented HTML/SSE type. Errors use
`{error:{code,message,details?},requestId}` with status codes. Lists use bounded
offset/limit, normally at most 200. There is no shell or generic oJob endpoint.
Job creation requires an `Idempotency-Key`; same key/wiki/operation/payload returns
the original job, while a different payload conflicts. Registration/page creation
uses ID/path conflicts rather than persistent idempotency replay.

```sh
curl -H 'Authorization: Bearer <STUDIO_TOKEN>' http://127.0.0.1:8890/api/v1/wikis
curl -H 'Authorization: Bearer <STUDIO_TOKEN>' \
  'http://127.0.0.1:8890/api/v1/wikis/example/page?path=index.md'
curl -X POST -H 'Authorization: Bearer <STUDIO_TOKEN>' \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: example-plan-001' \
  -d '{"mode":"plan","options":{"semantic":false}}' \
  http://127.0.0.1:8890/api/v1/wikis/example/dreams
```

Routes: `/health`, `/session`, `/wikis` (GET/POST), `/wikis/:id`
(GET/PATCH/DELETE unregister); under a wiki: `/overview`, `/tree`, `/pages`,
`/page`, `/pages/move`, `/folders` (POST, creates `<path>/index.md`), `/selection/{preview,move,delete}`, `/search`, `/backlinks`, `/lint`, `/graph/stats`,
`/graph/related`, `/graph/html`, `/graph/rebuild`, `/sources`, `/ingestions`,
`/absorptions`, `/dreams`, `/maintenance`, `/backups`, `/backups/:id/restore`,
`/changes?jobId=...`; globally `/uploads`, `/jobs`, `/jobs/:id`,
`/jobs/:id/events`, `/jobs/:id/cancel`, `/audit`. Methods match their read/write
purpose. Upload uses raw file bytes with `X-Upload-ID: <UUID>` and percent-encoded
relative `X-Upload-Path`, then a source registration seals the batch. This is a
streamed-file protocol, not multipart or resumable upload.

## Walkthrough and validation

Follow [the two-wiki walkthrough](../examples/wiki-studio/README.md). The default
walkthrough makes no model calls. Optional reorg requires your configured model,
explicit confirmation, stopped external processes and verified backup. Inspect
actual changes and exercise a restore on disposable data first.

Tests: `ojob tests/wikiStudio.yaml`, `python3 tests/wikiStudioHttp.py`,
`python3 tests/wikiStudioPackage.py`, `python3 tests/wikiGraph.py`, and existing wiki/ingest/absorb/dream/graph/utility
suites. The HTTP test creates disposable directories, clears model variables and
launches real child workers from an unrelated working directory. It accepts
`--base /path/to/extracted-opack` for package smoke testing. Unit tests include an
injected deterministic restructuring engine, not live-provider quality evidence.

Implemented milestones: M0 baseline; M1 authenticated server/registry; M2 pages;
M3 exporter bridge/cache; M4 jobs/staging; M5 local hydration/absorption adapters;
M6 verified snapshots/dream safeguards/restore; M7 local UI/docs/package tests.
Remaining original acceptance items include remote adapters, connected non-fs
readers, configurable model references and
budgets, richer freshness dashboards, automatic retention, seamless interrupted
restore recovery and full browser/provider absorption/reorg coverage. The in-app
browser Blob-frame limitation is reported above. CRDT, scheduling, a new database
and an exact LLM reorg pre-approval plan are intentional non-goals.

### Manage virtual skills

Open **Skills** to search and validate the library, create or edit a skill, or
try a task without a model. Use **Convert to skill** in Pages for existing
Markdown. Administrators can import and export batches with supporting files.
For the installed skill picker, set `wikilocalskillroots` at Studio startup to a
JSON array of dedicated directories. The default list is empty. See the
[Studio and WikiMan guide](VIRTUAL-SKILLS.md#manage-skills-in-wiki-studio-and-wikiman)
for the import review, duplicate handling, recovery and local formats.

To [move skills between folders](VIRTUAL-SKILLS.md#move-skills-between-folders),
select skills across pages or use **Select all matching → Move selected**.
Choose an existing wiki folder or enter a new path. Administrators can also
open **Update saved Git destinations** and check the selections that should
use this folder for new skills and copies. Unchecked selections retain their
current destinations. Editors can move skills in a writable local wiki.

Click **Preview move** to review supporting files, references, saved Git
changes and empty directories before **Apply move → Confirm**. Mini-A removes
empty subfolders and the old skill folder if empty. The parent collection
and folders containing files such as `index.md` stay in place. Re-imports
update matching skills in place and preserve each saved hierarchy setting.

### Test a wiki in Mini-A Web

**Test mode** defaults to **Automatic** in Overview and **Build web command**.
A recognized skill in any selected wiki enables **Wiki + Skills**. Other wikis
default to **Wiki only**. Select either mode explicitly or choose **Skills only**
to test discovery without the ordinary wiki tool.

| Selection | Utility allowlist | Location |
| --- | --- | --- |
| Wiki only | `wiki` | `wikiroot` or `wikimounts` |
| Wiki + Skills | `wiki,skillwiki` | The same wiki manager serves both tools |
| Skills only | `skillwiki` | `skillwikiroot` or `skillwikimounts` |

Both skills modes set `useskillswiki=true`. The model decides whether to consult
the library. For a direct check, copy the explicit `$wiki:` prompt from Skills.
Administrator requests to `POST /api/v1/wikis/{id}/test` accept `mode` values
`auto`, `wiki`, `both` and `skills`. The response reports the effective mode.
Stop a running test before changing tools or tuning.

The wiki Overview enables **Open wiki test in new tab** when Studio can resolve `OAF_MODEL`. **Enable Advanced view** is an explicit, unchecked opt-in for trusted console controls. The child server inherits model configuration and opens the selected wiki with `wikiaccess=ro`, retrieval v2 enabled, and `useshell=false`. Each wiki/view-mode pair reuses its running test server; child servers stop when the Studio process exits normally. Allow browser pop-ups for Studio. Startup reports an error if the server does not listen within 30 seconds.

**Build web command**, available on the wiki dashboard and Overview, opens a command-preview wizard even without a configured model. Select one or more registered wikis, choose a port and mode (`webini` by default), and optionally enable Advanced view. A single wiki uses its root and multiple wikis use named read-only mounts. The copyable `ojob` command uses this installation's `mini-a-web.yaml` and quotes arguments for macOS/Linux shells. Run it in a terminal with `OAF_MODEL` configured. Generating or copying the command does not execute it.


## Task-oriented workspace

Opening a wiki starts in **Pages**. Expand folders in the Explorer-style sidebar,
select a file to read it, and choose **Edit** to change Markdown. Arrow keys,
Home/End, Enter and type-ahead navigate the tree. Folder contents load in pages of
100, including empty folders. Search results retain the tree and offer **Reveal
in tree**. The Graph viewer is available from the Pages toolbar.
Drag the divider between the tree and the page view to resize the sidebar (or
focus it and use Left/Right, Shift for larger steps, Home/End for min/max,
Enter or double-click to reset). The width is remembered per browser.

The main navigation starts with **Overview**, **Pages** and **Import**.
When enabled, **Discovery**, **Ontology** and **Ontology Families** appear
before **Maintenance**, **Activity** and **Settings**. Overview shows counts
and current activity. Maintenance groups health findings, engine tasks,
backups and recovery.
Technical records remain available in expandable details. Local Chart.js renders
category comparisons with equivalent data tables when charts are unavailable.

### Discovery

Administrators can configure each local wiki from Studio. Start with a private
directory outside the allowroots.

```sh
ojob mini-a-wiki-studio.yaml studioallowroots='["/data/wikis"]' \
  wikidiscoverydir=/data/operator/discovery
```

Under **Discovery → Configure → Add source**, select an **MCP** connection
from `mcp=` or a **Template catalog** ID from `MINIA_DISCOVERY_CONNECTIONS`.
Launch connections without an explicit grant have editable **Discovery defaults**.
[Automatic writes](WIKI-DISCOVERY.md#authorize-automatic-writes-in-studio)
require separate permission for each tool. When a tool needs generated
arguments and the server explicitly marks it read-only, Discovery may use
different inputs on successive calls. Restrict permissions on the server.
[Review tools and save per-wiki defaults](WIKI-DISCOVERY.md#configure-a-connection-in-studio).
For model-guided discovery across the wiki and MCP connections, see
[Autonomous exploration](WIKI-DISCOVERY.md#autonomous-exploration).

Behind an authenticated gateway, set `mcpheaders=X-Gateway-Credential` to
require that header for Discovery. Configure the gateway to replace any
client-supplied values for the configured headers and
`X-Mini-A-Session-Id` with its own credential values and a stable lowercase
session UUID. The MCP server must accept the configured gateway headers. Studio
uses its own `Authorization` header for the administrator sign-in.

Gateway mode forwards credentials to explicit HTTP connections from `mcp=`.
It keeps managed profiles, tool grants, approvals and run evidence in the
verified session's scope. Use the same session UUID and credentials to resume.
A changed identity needs its own session and grants. Scoped evidence stays in
Discovery and carries an opaque `authorizationScope`. Publication, ontology
merging and remote Discovery workers do not receive that evidence or the
session's credentials. The existing model recipient consent still applies.
When the host requires per-action HITL review, that review is required in
addition to any run approval.

Register the wiki with write access. Open **Discovery → Configure**, keep
**Current wiki**, select the scope and exclusions, and review execution limits.
Use **Validate** and **Save and activate**. **Settings → Discovery & ontology**
opens the same editor. Profile downloads and rollback are under **Advanced options**.
Choose sources, enter an optional goal, preview the scope, then confirm
**Start discovery**. Review disputed claims
and open the cited lines in **Findings**. See the [interactive guide](WIKI-DISCOVERY.md#configure-discovery-interactively)
for import, rollback, private audiences, reindexing and optional model consent.

An explicit operator-managed profile takes precedence on its bound root.
For example,

```sh
ojob mini-a-wiki-studio.yaml studioallowroots='["/data/wikis"]' \
  wikidiscoveryprofile=/data/operator/discovery-profile.yaml
```

(`MINIA_DISCOVERY_PROFILE` works too; both must agree.) The **Ontology** tab
needs `wikiontology=true`. Add `wikidiscoverygaps=review` for investigations.
`wikiontologyingest`, `wikiontologydream` and `wikiunifiedretrieval` are also
accepted. Launch flags apply to every registered wiki. Use
[`MINIA_WIKI_INTEGRATION`](WIKI-INTEGRATION.md#configuration) to bind them to
one root. **Settings → Discovery & ontology** explains why either tab is off.
When the profile for this root is rejected, it shows the error code, for example
`directory_required` or `scope_denied`. Without either startup setting it offers a sample to
preview, copy or download. See
[Create a starter profile](WIKI-DISCOVERY.md#create-a-starter-profile).

With a [matching public profile](WIKI-DISCOVERY.md#configure-an-isolated-pilot),
administrators can open **Discovery** and choose **New run**. Select
sources and preview the permitted reads. Confirm **Start discovery** to
collect evidence. Once a run is saved, **Run overview** shows progress and unresolved questions.
Use **Findings** to inspect citations, **History** to review corrections and
**Actions** to manage runs or download results. See the
[operator guide](WIKI-DISCOVERY.md#operator-interfaces) for limits and controls.

For a draft goal, select sources, expand **Goal suggestions**, choose an available `OAF_LC_MODEL` or
`OAF_MODEL` under **Goal model** and click **Suggest goal**. This sends source
metadata to the displayed provider in a separate call. **Use goal** copies the
suggestion into the editable goal field. Review it before previewing, especially
when the selected sources allow automatic writes.

The **Run** selector opens the newest saved run for this wiki and active profile.
Links to a specific run and approved imports keep their target. When there are
no runs, Studio prepares the first draft automatically. **New run** generates
an ID locally. To name it yourself, use **Advanced options → Custom run ID**.
Previewing does not save a run. Use **Refresh evidence** to add a snapshot to
an existing run. To extract relationships from an existing snapshot, open
**Run overview → Reprocess saved evidence**. Confirm a fresh model budget.
Studio keeps existing findings and skips MCP inventory and tool calls.
Review the batch progress and claim rejection reasons in **Run overview**.
Graph → **Explore discovery evidence** uses the same selector.

**Delete run** permanently removes the selected run's saved findings,
corrections and snapshots after confirmation. The ID remains reserved.
Published pages, import approvals and downloads remain. Finish or cancel active
runs first. Studio protects unresolved reservations, pending publication and
runs bound to automation or wiki integrations.

### Ontology

When Discovery is enabled, open **Ontology** beside **Discovery**. Choose a saved
run in **Run**, or use **Open in ontology** on a relationship in
**Discovery → Findings**. **Snapshot** switches between the current assessment
and retained generations of the same run. Source, relationship and status filters
apply to the tree and graph. A source filter includes links in either direction.

#### Merge Discovery objects

With both scopes enabled on a writable wiki, choose a completed public run and
open **Merge into wiki-wide…**. Choose **All eligible objects**, **Current
filtered results** or **Selected objects**. To build a selection as you browse,
click a node or relationship in the tree or graph and use **Select for merge**
in Evidence. Changing the run or snapshot clears that selection.

In **Selected objects** mode, use **Search objects** and choose **Select matching
relationships** or **Select matching nodes** to add the matching items as a
batch. **Deselect matching** removes those explicit selections and any
mappings for the removed nodes. Picks outside the search stay selected. Clear
the search to act on the full list.

* Relationships include both endpoints and required proof dependencies.
  Selecting a node alone creates a manual declaration. Enable connected
  relationships to include its immediate links. An explicit mapping adds a
  manual relationship and keeps the original identities distinct.
* **Preview merge** lists required assertions, duplicates, exclusions and
  conflicts. Skip competing relationships or explicitly keep both as disputed.
  Cycles and missing dependencies block the batch. Tentative claims require
  opt-in and stay tentative. Historical snapshots must still have matching
  current evidence.
* **Apply merge** saves the reviewed batch independently of live links in
  **Ontology sources**. No model or source tool is called. The **Origin**
  filter and Evidence panel show the contributions in **Wiki-wide**.
* **Merge history** shows the objects in each batch. **Undo merge** removes
  that contribution from the active view. Other batches, linked sources and
  edit history remain. Edits whose anchors disappear become inactive.

Merged assertions and their provenance remain in the wiki after a run is
deleted, including the audit history of undone batches. Raw source responses
stay in Discovery. If evidence becomes unavailable, a merged assertion can
still be inspected as stale but cannot support a cited answer.

#### Browse the consolidated model

With **Wiki-wide** scope, open **Consolidated model** to see one model of all pages,
completed Discovery runs and reviewed edits. Browse classes, concepts, taxonomy,
instances, relations, rules and issues, open an entry to read its evidence, or download Turtle
or JSON. See [Consolidated ontology](WIKI.md#consolidated-ontology).
**Changes** in the consolidated model lists what the last refreshes added, removed or retyped.
**Connect to another entry** in an open entry finds the shortest route between the two.
When adding an independent relationship, **Link to existing entries** selects the
entries it describes by page. Otherwise the **Issues** view lists equal names to resolve.

#### Give classes one name

**Class vocabulary** needs write access. Enter classes as YAML, JSON or Turtle, or open a file,
then choose **Preview import**. The preview shows the effect on the model and every skipped row.
Enter a reviewer and a reason to import. **Undo last import** returns to the previous version.
When Studio starts with `wikiontologyadvisor=true`, **Suggest classes** asks for confirmation,
then puts the model's suggestion in the editor for you to correct.
See [Class vocabulary](WIKI.md#class-vocabulary) for the format and its effects.

#### Import another ontology

**Import ontology** needs write access. Choose **Open ontology file** and pick a JSON or Turtle file from
**Export**, or OWL or SKOS Turtle from another tool. The preview lists what the file adds, which entries it
joins and what it leaves out. **How to use this file** decides whether it adds to the ontology or
becomes [the basis that pages fit into](WIKI.md#use-an-import-as-the-basis). For a basis, the preview
also lists differences from your pages, renamed labels and statements your edits overrule. Enter a reviewer and a name or reason, then choose **Save import**.
Each import is listed with its own **Undo import**. Pages stay unchanged.
See [Import an ontology](WIKI.md#import-an-ontology) for the rules and limits.

#### Maintain the page projection

With **Wiki-wide** scope and write access, **Update from pages** refreshes
changed pages while keeping investigation decisions. When a local ontology
exists, expand **Restart or delete** to access two additional actions.

- **Restart ontology** discards the saved projection and investigation decisions,
  then extracts relationships from current indexed pages. Each pass handles up
  to 100 pages. Choose **Update from pages** while pages remain pending.
- **Delete ontology** removes the saved projection and decisions. A later update
  or configured automatic maintenance can recreate it.

**Warning** — Both actions are irreversible and require confirmation. Previously
reviewed questions may return. Studio refuses changes during a reserved
investigation or if the saved revision has changed. Wiki pages, the search
index, graph data, merged objects and Discovery runs remain intact. Linked runs can still
supply relationships. A single-run ontology comes from that run's evidence
and has no separate saved projection to delete.

- **Explorer** groups concepts by domain and source. Expand a class or search for
  an instance or alias. Only documented parent relationships form branches.
  A class with two parents appears under both with the same identity. The arrow
  keys navigate the tree and Enter selects a concept. Expand an owner to see
  its members. For example, expanding `orders` reveals `customer_id` alongside
  its other columns.
- **Semantic graph** centres on the selection. Choose another node to explore its
  neighbours, or select an arrow label to inspect the claim. Drag nodes or the
  background, zoom, fit or expand. **Graph key** explains the shapes, source
  colours and line styles. Nodes grow or wrap to show their full names and
  sources. Equal names from different sources remain separate.
- **Evidence** lists the selected concept’s claims. Open a claim for its status,
  citations, counterevidence, constraints, dependencies and recorded changes.
  Following a related claim outside the current filters clears the filters.
  For a current claim, **Review in Discovery** opens the existing History
  workflow where you can propose or review a correction.

Studio groups members when a documented `partOf`, `memberOf`, `fieldOf`,
`attributeOf`, `propertyOf`, `componentOf` or `columnOf` relationship identifies
one owner in the same source and domain. Ambiguous or cyclic relationships
stay available for inspection without creating branches. When the member's
identifier starts with the owner's name and a hyphen, the graph and evidence
use a dotted label such as `orders.customer_id`. Search accepts both this label
and the original `orders-customer_id`. **Technical details** retains the original
values and IDs. A hyphen alone never establishes ownership.

On narrow screens use **Explorer**, **Graph** and **Evidence** to switch panels.
Browsing is read-only and uses [retained evidence](WIKI-DISCOVERY.md#query-the-typed-ontology).
It does not run source tools or change the Pages tree, graph or Markdown.

### Ontology Families

When the host enables [Ontology Families](WIKI-FAMILIES.md), select one or
more approved bases or use **Suggest bases** to find a match. Expand
**Modules and source labels** to narrow the selection. Choose **Preview**
to compare it with the current selection before applying changes. On a
phone, the preview appears below the controls.

Changing the inputs clears the preview. Use **Dependencies and revisions**
to check the impact of a base, restore an earlier revision or detach
existing bases when your permissions allow it.

### Import workflow

```mermaid
flowchart LR
  A[Choose source method] --> B[Download or upload]
  B --> C[Prepare source revision]
  C --> D[Preview changes]
  D --> E[Review results]
  E --> F[Import into wiki]
  E --> G[Change options]
  G --> D
```

Webpage and YouTube inputs each have their own adjacent download action. Source
name/ID are part of the selected method. Choose **Update source** in the library
to create another revision of an existing source, or **Delete** to remove it
from the library (`DELETE /api/v1/wikis/<id>/sources/<sourceId>` with
`{"confirmation": "<sourceId>"}`). Deletion removes the source record and all
its staged upload revisions; pages already imported stay in the wiki. It is
refused while an import of that source is queued or running. Tick **Ad-hoc
import** when adding a source to import it once without keeping it: it goes
through the same preview and import, and after a successful import its record
and staged files are discarded (API: `"adhoc": true` on `POST .../sources`).
A failed or abandoned ad-hoc source stays in the library, marked ad-hoc, until
it is imported or deleted. Preview estimates engine
changes; it is not a guarantee of identical future model output. Changing
options invalidates the preview. Application checks that the source revision is
still current. Advanced options retain modes, layout, filters, pruning and
semantic extraction. Import from another wiki retains saved Absorb plans and
all their lifecycle controls.

With a [Discovery grant for a retained source](WIKI-DISCOVERY.md#review-a-studio-import),
choose **Review for Discovery** in the source library or completed import.
Select statements on an unchanged page or propose a tentative relationship
from a numbered line. Approve the selection, then preview and start the run
in Discovery. This uses the imported copy without fetching the source again.

Submissions show background progress without replacing the current form. Open
activity details to inspect results, changed pages and processing logs. Import
forms remain in memory when moving between sections; credentials and form drafts
are not persisted to browser storage.

### History and snapshot cleanup

Activity supports individual, selected and all-eligible history deletion within
the current wiki. Confirmation lists the eligible count and protected exclusions.
Deleting history removes logs/results and frees the 1,000-job inventory limit;
it leaves wiki files, source revisions, saved plans, snapshots and audit logs.
Small receipts outside the live job inventory prevent an old request from
executing again and retain the authorization required to apply a saved Absorb
plan. A replay of a deleted request returns `410 job_history_deleted`.

Active jobs and unresolved recovery are protected. Resolve engine journals or
restore a snapshot, inspect the result, then **Mark recovery reviewed** in the job
details. This acknowledgment does not repair the wiki or delete engine journals;
the server refuses it while work or pending journals remain.

Backups lists manual/automatic origin separately from automatic verification at
creation. Both kinds can be deleted, except while active work or unresolved
recovery depends on them. Deleting the last verified backup requires an explicit
acknowledgment. Restore continues to verify the archive and create a pre-restore
backup. No automatic retention policy is enabled.

Additional HTTP interfaces (same authentication and path protections):

- `PATCH /api/v1/wikis/:id` with `{"root":"/abs/existing/folder"}`: Change root. This is the one request that skips the identity check, so a moved wiki can be repaired. `GET /api/v1/wikis` items carry `rootState` (`ok`, `missing`, `changed`, `unavailable`).
- `GET /api/v1/wikis/:id/search?q=&mode=index|graph|combined` and `GET /api/v1/search?q=&mode=...`: graph/combined hits carry `matchedBy`, `ranks`, `fused`, `explanations`. Per-engine `coverage` is included.
- `GET /api/v1/roots/browse?path=&for=<wikiId>`: `for` excludes that wiki's own root from overlap checks (Change root). `current.contents` summarizes an existing folder.
- `GET /api/v1/roots/browse?path=`: root picker. With no `path`, lists `allowRoots`. With a path beneath one, returns `current` plus up to 500 visible child directories (`items`), each with `exists`, `looksLikeWiki`, `registeredAs`, `selectable` and `reason`. Paths that do not exist are reported, never created.
- `GET /api/v1/wikis/:id/children?path=&limit=100&offset=0`: immediate folder/file entries, folders first.
- `DELETE /api/v1/jobs/:id`: `{wikiId, confirmation:"delete-history"}`.
- `DELETE /api/v1/jobs`: `{wikiId, ids:[...], confirmation:"delete-history"}`; exact IDs are confirmed, with eligibility rechecked under locks.
- `POST /api/v1/jobs/:id/review-recovery`: `{confirmation:"<job-id>"}`.
- `DELETE /api/v1/wikis/:id/backups/:backupId`: `{confirmation:"<backup-id>", acknowledgeLast:false}`; use `true` only after confirming last-backup deletion.

Job and snapshot listings include `deletion: {allowed, reason}`. Cleanup requires
an administrator. Snapshot deletion also requires an editable wiki. Existing
state needs no migration; receipts and origin metadata are written when history
is removed. A process interruption during deletion may leave disposable files
under `studiohome/deleted-history`, outside the scheduler inventory.

### Redesign verification

Run `oaf -f tests/run.js -- wikiStudioUI` for tree keyboard/read/edit behavior, import
control grouping, draft retention, preview invalidation and chart fallback.
`ojob tests/wikiStudio.yaml` additionally covers cleanup permissions, recovery
protection, request replay, last-backup acknowledgment, folder pagination and
saved-plan application after deleting history. `python3 tests/wikiStudioHttp.py`
and `python3 tests/wikiStudioPackage.py` exercise real HTTP workers and packaged
assets. Browser acceptance should include dark/light themes, narrow layouts,
200% zoom, keyboard focus and external edit conflicts. Real model-driven
reorganization and live remote downloads require separate configured checks.

### Graph build controls

Graph exposes structural/semantic extraction, off/automatic model assistance, incremental/full/resume strategy, force, presets, custom budgets, and shared saved defaults. See [Graph builds](GRAPH-BUILDS.md). Semantic extraction works without models. `GET /graph/settings` displays effective defaults; `PUT /graph/settings` saves them for a writable wiki. `POST /graph/rebuild` accepts the shared build options. Graph cancellation checkpoints completed work and stops scheduling calls; an in-flight request uses its configured timeout.

Opening a wiki shows the last selected page in this session, or its root index when available. On phones, **Back to pages** returns to the Explorer and the current search. The desktop reader keeps the Explorer alongside the page.

**Overview → Review wiki health** opens the finding groups. In **Activity**, previews and imports identify the source. Open **Details** to inspect changed paths, or **Manage history** to select eligible records for cleanup. In **Import from another wiki**, select a saved plan to inspect it or see its available actions.

**Pages → Graph** opens the available visualization. **Build or update graph** reveals the build controls. On phones use **Filters** and **Node details** to open or close either panel. Select a document node and choose **Open page** to read it.

## Organizing pages and folders

The Pages explorer works like a file manager:

- **New folder** creates a section (`<folder>/index.md`), so it appears in tree and browse on every backend. Use the toolbar, the folder panel, the context menu or the picker's *New folder here…*.
- **Select** pages and folders with the checkboxes, Ctrl/Cmd-click (toggle), Shift-click (range), Space (toggle), Ctrl/Cmd+A (siblings) and Esc (clear). `index.md` pages are never selectable; selecting a folder covers its content. A selection bar offers **Move to…**, **Delete…** and **Clear**.
- **Move to…** opens a folder picker. You can also **drag** the focused or selected items onto a folder (or the *wiki root* strip that appears while dragging), or use **Move N selected here** in a folder panel.
- **Right-click**, Shift+F10, the Menu key or the `⋯` button open a context menu: Open, New page/folder here, Rename / move…, Move to…, Delete…. The reader groups rename, move and delete under **Page actions**.
- A **single page** uses the page endpoints (any writable backend). **Several items, or anything containing a folder,** run one previewed selection job: `selection/preview` lists every `from → to`, the surviving incoming links and a revision; `selection/move` and `selection/delete` need that revision (deletion also needs the typed confirmation `delete N items`), take a verified recovery snapshot, rewrite links once and publish indexes once. Selection jobs need a local filesystem wiki and an administrator, like folder jobs.

## Recursive folder operations

Select a folder in **Pages** to use **Move/rename folder** or **Delete folder**.
These administrator actions support registered local writable filesystem wikis.
Moving or renaming a folder containing a virtual `skill.md` opens the
[skill move review](VIRTUAL-SKILLS.md#move-skills-between-folders). This also
works for drag and drop and marked items. The skill and its declared resources
move together. Unrelated files stay behind. Review the exact paths, updated
references and empty directories, optionally update saved Git destinations,
then choose **Apply move**. A rename keeps the skill name and ID.

When you move or rename a parent collection, all nested files, attachments
and empty directories move together. The preview lists nested skills and
updated references. Choose **Update saved Git destinations** to see saved
names pointing to that collection or its subfolders. Check the names that
should follow the move and click **Preview move**. For example, renaming
`teams` to `staff` takes a checked `teams/tools` to `staff/tools`. Each
collection in a marked move keeps its own subfolders. Review the destination
changes and choose **Apply move**. Unchecked selections stay unchanged.

**Delete folder** includes the entire tree and keeps saved Git destinations.
The preview identifies affected skills and incoming links. A folder operation that
would separate a resource from its skill is blocked. Select the whole skill folder.
To delete, review the entire contents and type the exact source path.

An ordinary folder move requires an existing destination parent and an unused destination name.
Folders are never merged or overwritten, and no redirect pages are created.
Moves rewrite internal links, incoming links, relative attachment references and
ingestion ownership. Deletion preserves links in surviving Markdown so **Lint**
can report them. Root paths, protected engine state, symlinks, mounts and
read-only or unsupported backends cannot be changed.

Studio queues one durable, deduplicated background job for each operation.
The worker rechecks the preview revision under the shared wiki writer lock,
creates verified recovery snapshots, changes the subtree and publishes the final
navigation/search/graph indexes. If another edit makes the preview stale, the job
fails without changing content; preview again. On success Explorer opens the
moved folder or selects the deleted folder's parent.

Use **Activity** for progress, errors, changes and the associated snapshot.
An interrupted write or failed index/graph publication requires recovery and
blocks new maintenance. Stop other readers and writers before restoring the
verified Studio snapshot. Snapshot restoration restores the entire wiki, not
just the selected folder. The engine also retains a verified directory snapshot
beside the wiki and a pending journal inside `.mini-a-wiki-folders`; Wiki Manager's
**Restore pending folder snapshot** can roll it back using the exact recovery ID.
Reopen readers after restoration. Do not delete pending recovery files; successful
engine directory snapshots are retained until an operator removes them.


### Advanced workflow options

Studio keeps technical tuning in **Advanced options**, closed when a task opens.
The ordinary workflow works with the existing defaults. Opening Advanced exposes
numeric limits, explanations, and explicit **Save defaults for this wiki**,
**Reset to saved defaults**, and **Restore built-in defaults** actions. Defaults
are isolated by wiki and workflow; submitted jobs keep their effective settings.

- Graph builds and Dream graph share call, estimated total-token and elapsed-time
  budgets, presets, model assistance and force extraction. Graph defaults remain
  managed by the existing graph settings.
- Imports expose file count/size, chunk characters, concurrency, force reprocessing,
  distillation calls per source, estimated operation tokens and prompt tokens.
  Calls include retries/synthesis: zero permits the initial call but disables split
  recovery. Operation tokens use -1 for unlimited and zero to defer model work.
  Prompt tokens use zero for automatic context-overflow handling. These are estimates,
  not provider billing guarantees. Force is a per-run choice.
- Absorption planning exposes maximum pages and estimated aggregate model-input
  tokens. Applying or resuming a saved plan retains that plan's original settings.
- Dream Auto exposes model steps; Reorganization also exposes context tokens,
  context guard, inline tool-result size and read-result match limits.
- Search exposes results per page; all-wiki searches still inspect at most 100 hits
  per wiki. Test launches and generated commands expose consecutive non-success
  steps and context tokens. Blank test limits inherit runtime defaults. Stop an
  existing test server before launching with changed limits.

Saved defaults contain tuning only, never source selectors, approvals or model
credentials. Restoring built-in values changes the form; use Save defaults to
persist them. Required confirmations remain visible outside Advanced.

## Graph reconciliation and upgrades

Maintenance → Rebuild graph keeps **Advanced options** collapsed. Advanced controls
include lexical/hybrid reconciliation, independent model validation, candidate/page/
membership limits and separate validation/embedding budgets. **Save defaults**
also applies these settings to ordinary imports and Dream finalization. Import
advanced controls can explicitly override reconciliation/validation or use saved
settings. Activity distinguishes pending enrichment from completed processing.

**Preview graph upgrade** calls `POST /graph/preview` without providers or writes.
The explicit expensive upgrade selection enables **Upgrade complete graph** and
**Resume graph upgrade**, via `POST /graph/upgrade` and `/graph/resume`.
`POST /graph/embeddings` refreshes only vectors, while `/graph/reconcile` runs
incremental grounding. `GET /graph/stats?detailed=true` powers **Inspect meaningful
connectivity**. These routes retain existing role/access/job permissions and
primary-wiki scope. See [Wiki Graph v2](WIKI-GRAPH-V2.md) for recovery and costs.
