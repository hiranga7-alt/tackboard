# Tackboard

An online whiteboard in the spirit of Miro: an infinite canvas with sticky notes, 14 shapes, text, frames, connection lines (straight, elbow, curved), pen, highlighter and eraser, comments, mind maps, images, 26 templates, a 48-colour palette with custom colours and opacity, and an **AI assistant** (Claude or ChatGPT) that builds what you describe. It has accounts, sharing and live co-editing, exports to PNG, JPG, PDF and JSON, and imports from Miro.

- **Next.js 16** (App Router) on **Vercel**
- **Neon Postgres** + **Drizzle ORM**: users, boards, members, share links, board snapshots
- **Auth.js v5**: sign in with GitHub, Google and/or an email magic link (Resend)
- **Liveblocks**: real-time sync, live cursors and per-user undo/redo
- **Canvas 2D renderer**: draws only what's on screen and skips unreadable text when zoomed out; tested at 60 fps with 5,000 sticky notes

There's also a no-login demo board at `/demo` that saves in the browser.

---

## Deploy to Vercel (about 15 minutes)

### 1. Import the repo
1. Go to <https://vercel.com/new> and import `tackboard` from GitHub.
2. Keep the defaults (Framework: Next.js). Don't deploy yet, or let the first deploy run and fail. That's fine.

### 2. Database: Neon
1. In your Vercel project → **Storage** → **Create Database** → **Neon** (Serverless Postgres) → connect it to the project. Vercel adds `DATABASE_URL` for you.
   *Or* create a project at <https://neon.tech> and copy its connection string into `DATABASE_URL` yourself.
2. Create the tables: open the Neon console → **SQL Editor**, paste [`db/schema.sql`](db/schema.sql) and run it.
   (Or locally: put `DATABASE_URL` in `.env.local` and run `npm run db:push`.)

### 3. Auth secret
Run `npx auth secret` (or `openssl rand -base64 32`) and add the value as `AUTH_SECRET`.

### 4. Sign-in providers (set up at least one)
Replace `YOUR-DOMAIN` with your Vercel domain, e.g. `tackboard.vercel.app`.

**GitHub**: <https://github.com/settings/developers> → *New OAuth App*
- Homepage URL: `https://YOUR-DOMAIN`
- Callback URL: `https://YOUR-DOMAIN/api/auth/callback/github`
- Add `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET`.

**Google**: <https://console.cloud.google.com/apis/credentials> → *Create credentials → OAuth client ID → Web application*
- Authorized redirect URI: `https://YOUR-DOMAIN/api/auth/callback/google`
- Add `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.

**Email link (optional, also sends invite emails)**: create an API key at <https://resend.com>, verify a sending domain, then add `AUTH_RESEND_KEY` and `EMAIL_FROM` (e.g. `Tackboard <boards@yourdomain.com>`).

### 5. Live co-editing: Liveblocks
Create a free project at <https://liveblocks.io>, copy the **secret** key (`sk_…`) and add it as `LIVEBLOCKS_SECRET_KEY`.

> Why Liveblocks? Vercel functions can't hold the long-lived WebSocket connections that live editing needs, so a realtime service handles that part. Permissions still come from your Neon database: `/api/liveblocks-auth` checks each person's role before they can join a board, and viewers get read-only access.

### 6. Image uploads: Vercel Blob (optional, recommended)
In your Vercel project → **Storage** → **Create** → **Blob** → connect it. Vercel adds `BLOB_READ_WRITE_TOKEN`.
Without it, uploaded images are compressed (≈300 KB) and stored inside the board.

### 7. AI assistant (optional)
Add `ANTHROPIC_API_KEY` (Claude, from console.anthropic.com) and/or `OPENAI_API_KEY` (ChatGPT, from platform.openai.com). With both, people choose in the panel. Optional: `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`), `OPENAI_MODEL` (default `gpt-5`), `AI_REQUESTS_PER_HOUR` (default 60 per person). Usage is billed to those keys.

### 8. Deploy
In **Deployments**, redeploy. Open your domain. If anything is missing, the home page lists the variables still needed.

---

## Desktop app (offline .exe)

Tackboard also runs as a standalone app for **Windows, macOS and Linux**: one executable that starts a small local server and opens the board in your browser. No accounts, database or internet needed; boards are saved as files on the computer.

- **Windows:** double-click `Tackboard-windows-x64.exe`. SmartScreen may warn the first time (unsigned app): *More info → Run anyway*. Boards live in `%APPDATA%\Tackboard`.
- **macOS:** right-click `Tackboard-macos-arm64` (Apple Silicon) or `Tackboard-macos-x64` (Intel) → *Open* → *Open*. Boards live in `~/Library/Application Support/Tackboard`.
- **Linux:** `./Tackboard-linux-x64`. Boards live in `~/.local/share/tackboard`.

The AI assistant works in the desktop app too: open **AI → settings** (gear) and paste an Anthropic and/or OpenAI API key. Keys are saved only in that computer's data folder (`config.json`) and sent only to the provider you pick; the assistant needs internet.

A console/Terminal window stays open while it runs; click **Quit** on the boards page or close that window to stop. Opening the app again while it's running just opens another browser tab. Everything else works offline, including image upload, export to PNG/JPG/PDF/JSON and Miro `.rtb` import; "Import from a Miro board link" needs internet.

The server only listens on `127.0.0.1` and rejects requests from other websites, so nothing on the network can reach your boards. Settings: `TACKBOARD_PORT` (default 7420), `TACKBOARD_DATA` (data folder), `--no-open`.

**Build it yourself:** `npm ci && npm run desktop:build` writes all four executables to `release/` (or `npm run desktop:build -- windows`). Or run the **Desktop builds** workflow in GitHub Actions; pushing a tag such as `v1.0.0` also publishes the downloads on a GitHub Release.

Code: `desktop/server.ts` (local server and file storage), `desktop/client/main.tsx` (boards list and board page), `desktop/build.mjs` (bundling and compiling with esbuild + Bun).

## Run locally

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run db:push              # or run db/schema.sql in Neon
npm run dev                  # http://localhost:3000
```
For local OAuth, register `http://localhost:3000/api/auth/callback/github` (or `/google`) as an extra callback URL.

## Environment variables

| Variable | Required | What it's for |
|---|---|---|
| `DATABASE_URL` | yes | Neon Postgres connection string |
| `AUTH_SECRET` | yes | Encrypts sessions |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | one sign-in method | GitHub sign-in |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | one sign-in method | Google sign-in |
| `AUTH_RESEND_KEY`, `EMAIL_FROM` | optional | Email magic-link sign-in and invite emails |
| `LIVEBLOCKS_SECRET_KEY` | yes | Real-time sync and cursors |
| `BLOB_READ_WRITE_TOKEN` | optional | Stores uploaded and imported images in Vercel Blob |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | optional | Turns on the AI assistant (Claude / ChatGPT) |
| `ANTHROPIC_MODEL` / `OPENAI_MODEL` / `AI_REQUESTS_PER_HOUR` | optional | Model overrides and a per-person hourly limit |
| `AUTH_MICROSOFT_ENTRA_ID_ID` / `_SECRET` / `_ISSUER` | optional | Microsoft 365 (Entra ID) single sign-on. Issuer: `https://login.microsoftonline.com/<tenant-id>/v2.0` |
| `AUTH_GOOGLE_HD` | optional | Limits Google sign-in to one Google Workspace domain (e.g. `acme.com`) |
| `ALLOWED_EMAIL_DOMAINS` | optional | Only these email domains can sign in, whatever the provider (comma-separated) |
| `ADMIN_EMAILS` | optional | People who can open `/admin` (comma-separated) |
| `NEXT_PUBLIC_TURN_URL` / `_USERNAME` / `_CREDENTIAL` | optional | A TURN relay for calls on strict company networks |

## How sharing works

- **Owner** creates the board. Only the owner manages sharing and can delete the board.
- **Invite by email**: adds the address as *Can edit*, *Can comment* or *Can view*. The person gets access when they sign in with that email, using any provider. If Resend is set up, they also get an email.
- **Share link**: off, or anyone signed in with the link can *view*, *comment* or *edit*. Opening the link adds the person as a member. **Reset** makes a new link; turning the link **off** also removes people who joined through it. Under *Password and expiry* you can require a password and set a date when the link stops working.
- Viewers can pan, zoom, select and export, but not change anything. Commenters can also add comments, replies and reactions. This is enforced on the server (Liveblocks room permissions, and comments from commenters are checked and written by the server), not just in the UI.
- **Slack / Microsoft Teams**: in the share dialog, paste an incoming-webhook address to post comments, mentions and edits to a channel.
- **Notifications**: the bell shows mentions, invites and comments on your boards; with Resend set up they're emailed too. *⋮ → Board → Activity* lists what happened on a board.

## Toolbar

Select · Templates (retro, kanban, SWOT, flowchart, mind map, weekly plan) · Connection line (straight / elbow / curved, arrowheads none / end / both) · Text · Shapes (rectangle, rounded, ellipse, triangle, diamond, pentagon, hexagon, star, parallelogram, trapezoid, cylinder, speech bubble, block arrow, cross) · Sticky notes (9 colours) · Pen / highlighter / eraser (colours and thickness) · Comment · Frame (custom, 16:9, A4, square, phone, desktop) · Mind map (Tab = child, Enter = sibling) · Upload image (also drag & drop or paste) · More · Undo / redo.

Select something to change its colour, fill, shape, line style, arrowheads, dashes, thickness, text size or stacking order.

## AI assistant

Click **AI** in the top bar and describe what you want: *"flowchart of a user signing up"*, *"mind map about our Q3 launch"*, *"network diagram with a firewall, two switches and a NAS"*, *"kanban for the website redesign"*. It can also work with what's on the board: select some stickies and ask it to *"group these into themes"*, *"turn this into a flowchart"* or *"rewrite these as user stories"*. Each answer is one undo step, with an **Undo** link in the chat.

How it works: the request plus a compact JSON view of the board (or the selection) goes to Claude (Messages API with a forced tool call) or ChatGPT (Chat Completions with a JSON schema). The model returns a *plan* (nodes, links, groups, and edits to existing items) and Tackboard lays it out itself (flow layering, mind-map trees, columns, grids), so diagrams come out tidy. Code: `src/lib/ai.ts` (providers and schema), `src/board/aiLayout.ts` (layout), `src/board/AiPanel.tsx` (panel).

## Formats, shapes library and board menu

- **Formats and flows** (toolbar, under Select): tables (simple, project tracker, product backlog, dependency tracker), timelines (simple, roadmap, Gantt chart), kanbans (simple, task board, bug tracker, content pipeline), matrices (2×2, Eisenhower, impact/effort, SWOT), journey map, doc, slides, diagram with AI, mind map.
- **Tables** are real tables: double-click a cell to type, Tab / Enter move on (and add rows), and the selection bar adds or removes rows and columns.
- **Shapes and icons**: the shapes pop-up has lines, arrows, elbow and curved connectors plus common shapes; *More shapes and icons* opens a searchable library with 18 shapes, flowchart and callout sets, and 2,000+ icons ([Lucide](https://lucide.dev), ISC licence) grouped as network, devices, cloud & data, security, people & business, communication and arrows. Click to insert or drag onto the board; double-click an icon to label it. Upload your own SVG or image too.
- **Board menu (⋮ next to the name)**: *Board* (new, duplicate, export, background colour, delete), *Edit* (undo, redo, select all, find, commands), *View* (dots / lines / no grid, fit, zoom to selection, present), *Preferences* (mouse-wheel behaviour, smart alignment guides, snap to grid), *Accessibility* (single-key shortcuts, reduce motion, laser pointer).
- **Find** (Ctrl+F), **command palette** (Ctrl+K), **present frames as slides** (Shift+P), **laser pointer** (G; collaborators see it live), **smart guides** while dragging (hold Alt to ignore).

## Colours and templates

Selected items get a colour button with a 48-colour palette, a custom colour picker, recently used colours and an **opacity** slider (shapes, stickies, frames and mind nodes fade their fill and keep text readable; lines, drawings, text and images fade as a whole). Connector lines can carry a label: double-click a line to type one.

**Templates** opens a gallery laid out like Miro's: *All templates*, *My templates*, eight use cases (meetings & workshops, ideation & brainstorming, research & design, agile workflows, strategy & planning, diagramming & mapping, presentations & slides, wireframing & prototyping), **Blueprints** and **Format templates** (prototypes, diagrams, tables, timelines, kanban, matrices, documents, slides). Search, sort by recommended or name, hover a card for *Use template* / *Preview*. Over 100 templates, from retros (4 Ls, sailboat, mad/sad/glad, start/stop/continue), standups, Crazy Eights, affinity and lotus diagrams, SCAMPER and six thinking hats to RACI, RAID, RICE, MoSCoW, risk matrix, PEST, five forces, stakeholder map, PI planning, value stream map, ERD, UML class and sequence, BPMN, sitemap, user flow, cloud architecture, slide layouts, pitch deck, and mobile, web and dashboard wireframes (the mobile one is click-through in present mode).

- **My templates**: save the board (or the selection) as your own template; it's available on every board. On the web they're stored per account, on the desktop in the data folder.
- **Blueprints** create a whole space of boards at once (project workspace, roadmap planning, UX research, scrum team, product discovery, go-to-market).
- **Show when creating a board**: new blank boards open the gallery (turn it off with the checkbox).

## Engage, history and organising

- **Timer and voting** (clock button in the top bar): a countdown everyone on the board sees (with a sound at the end), and dot voting: set votes per person, everyone clicks items, end the session to see ranked results with badges on the board.
- **Talktrack** (More tools → Record a Talktrack): records your screen and voice and adds the video to the board as a card anyone can play. On the web this needs Vercel Blob storage.
- **Version history** (⋮ → Board → Version history): a version is saved automatically every ~10 minutes while the board changes; name and save one any time; restore with one click (undoable).
- **Catch up**: when you reopen a board, a chip shows how many items were added or changed since your last visit, with a list to jump to each.
- **Status** (In progress, In review, Approved, Archived) and **Details** (⋮ → Board).
- **Prototype links**: select an item → Link → pick a frame or a web address. Ctrl+click follows a link; while presenting (Shift+P) a click does, so linked frames work as a clickable prototype (Formats → Prototype inserts a starter).
- **Groups**: Ctrl+G / Ctrl+Shift+G; clicking one item selects its group.
- **Home page**: a *Create* menu (Board · Format · Space from a blueprint or blank · Import · Explore templates), a "search or ask anything" box that finds boards or, with AI set up, builds a new board from what you type, *Start something new* with picks for your role (engineering, product, project management, design, agile coach), and *Jump back in* as a list (name, space, last opened, modified, owner) or grid. The sidebar has Home, Starred, Shared with me, Templates and Spaces.
- **Inside a board**: a boards sidebar (button left of the board name) to jump between boards, an AI prompt bar ("Where shall we start?") with starter ideas (hide it from ⋮ → View), and *Embed a link or video* in Formats & flows (YouTube links show the thumbnail).
- **Accessibility** (⋮ → Accessibility): precise selection, colour names on items (differentiate without colour), and an accessibility checker (low contrast, small text, unlabelled images and icons).

> **Updating an existing web deployment:** run `db/schema.sql` again in the Neon SQL editor (it's safe to re-run). It adds the newer tables (`board_version`, `board_star`, `user_template`, `notification`, `activity`, `api_token`) and columns.

## Importing from Miro

**From a board link (full import).** *Import / Export → From a Miro board link.* Paste the board's link and a Miro access token (Miro → Settings → Your apps → Create new app → tick `boards:read` → *Install app and get OAuth token*). It uses Miro's official REST API and keeps:

- exact positions, sizes and **rotation**, including items inside nested frames;
- sticky notes in Miro's colours with **auto-fitting text**, alignment and tags;
- shapes with fill and border colour, opacity, border width and dashed/dotted style, font, size, colour and alignment;
- **formatted text** (bold, italic, underline, strikethrough, colours, links, bullet and numbered lists);
- connectors with their **exact attachment points**, straight/elbow/curved style, every Miro end cap (arrows, diamonds, circles, ERD crow's feet), dashes and captions at their positions;
- frames, **groups**, cards (title, description, due date, colour), mind maps, documents/embeds (preview image or title + link) and images at **original resolution**.

After the import a report lists what came across, what was approximated (for example how elbow connectors bend between their end points) and anything Miro's API doesn't expose (such as Miro tables). Tick *keep Miro's raw data* to download exactly what Miro returned, which is useful for reporting a difference. The token is used for that request only and is never stored.

**From a `.rtb` backup (images only).** *Import / Export → Miro backup (.rtb)*, or drop the file on the board. A `.rtb` file is a zip archive, but Miro **encrypts** the board layout inside it (`canvas.json`), so it can't be read by other apps. Tackboard brings in what isn't encrypted: the board's name and every embedded image, laid out in a grid inside a frame. For everything else, use the board-link import.

## Importing from other tools

*Create → Import* on the home page:

| From | What to export there | What comes across |
| --- | --- | --- |
| Visio | the `.vsdx` (or older `.vdx`) file | shapes matched to the nearest Tackboard shape, text, fills, borders, rotation, groups, connectors glued to their shapes, pictures; each page becomes a frame |
| Lucidchart | *File → Export → Visio (VSDX)* (best), or CSV | as for Visio; the CSV gives notes and lines |
| OmniGraffle | *File → Export → Visio* | as for Visio |
| Lucidspark, Mural | *Export → CSV* | sticky notes with text and colour, grouped into frames by area; lines when the export has them. CSV has no positions, so notes are laid out in a grid |
| Conceptboard | export the board as an image | the picture (Conceptboard has no editable export format) |
| Images, Tackboard `.json`, Miro `.rtb` | | as described above |

## Where data lives

- Board content syncs through Liveblocks. Editors' browsers also save a copy to Neon (`board.snapshot`) a few seconds after changes stop. That copy seeds the room if it's ever empty and powers the dashboard previews, so your boards are never only in Liveblocks.
- **Export → Board file (.json)** downloads a full copy any time; **Export → Open board file** loads one back in.

## Project layout

```
src/
  auth.ts                     Auth.js config (providers, Drizzle adapter)
  app/
    page.tsx                  Landing + sign in
    boards/page.tsx           Dashboard: your boards and shared boards
    b/[id]/page.tsx           Board page: access check, share-link join
    demo/page.tsx             No-login local demo
    actions.ts                Server actions: create/rename/delete, sharing
    api/liveblocks-auth/      Grants Liveblocks room access from DB roles
    api/boards/[id]/snapshot  Saves board copies to Neon
  board/
    engine.ts                 Canvas engine: tools, pointer, keyboard, rendering loop
    draw.ts                   Drawing, geometry, hit-testing (shared with export)
    store.ts                  LiveStore (Liveblocks) and MemoryStore (demo)
    export.ts                 PNG / JPG / PDF / JSON export
    Toolbar.tsx               Left tool rail and option fly-outs
    templates.ts              Built-in templates
    images.ts                 Image resizing and upload
    importRtb.ts              Miro .rtb backup import (images)
    BoardCanvas.tsx           Toolbars, context bar, menus, dialogs
    LiveBoard.tsx             Liveblocks connection, presence, autosave
    ShareDialog.tsx           Invite people, roles, share link
  lib/miro.ts                 Miro REST API → Tackboard conversion
  app/api/import/miro         Runs the Miro import
  app/api/upload              Image uploads to Vercel Blob
  lib/                        db, schema, access rules, helpers
db/schema.sql                 Tables for Neon
```

## Keyboard shortcuts

`V` select · `H` hand (or hold Space) · `N` sticky · `T` text · `S` shapes · `C` connection line · `P` pen · `I` highlighter · `E` eraser · `K` comment · `F` frame · `M` mind map · `Enter`/double-click edit · `Ctrl+Z`/`Ctrl+Shift+Z` undo/redo · `Ctrl+D` duplicate · `Ctrl+C`/`V` copy/paste · `Delete` · arrows nudge · `Shift+1` fit · `+`/`-` zoom.

## Diagrams, data and layers

- **Smart connectors**: elbow connectors route around shapes instead of through them, and keep their attachment points.
- **Lock** (🔓 in the selection bar, or Ctrl+Shift+L): locked items can't be moved, resized, edited or deleted; dragging from one draws a selection box instead.
- **Layers** (⋯ → Manage layers, or Ctrl+K → Layers): new items go on the highlighted layer; hide a layer to declutter or lock it. ⋯ → Move to layer moves the selection.
- **Data fields** (Data in the selection bar): IP address, VLAN, model, owner… on any item, optionally shown under it. *Import / Export → Data / inventory (.csv)* exports every item's fields for a spreadsheet; *Update data from CSV* reads them back (matched by Id or Label).
- **Tidy up** (⋯ with several items selected, or Ctrl+K → Tidy up): auto-layout top-to-bottom or left-to-right; frames move with their contents.
- **Diagram from code** (Formats & flows, or Import / Export): paste Mermaid (flowchart, sequence diagram, mind map) or PlantUML (sequence, component, use case) and get editable shapes and connectors.

## Comments, reactions and facilitation

- **Comments** (💬 in the top bar): threads with replies, **@mentions** (with suggestions), resolve/reopen, and a filter for open or resolved threads. Resolved comments are hidden on the board unless you choose to show them.
- **Reactions** (🙂 in the selection bar) and **stamps** (Engage panel).
- **Private mode** (Engage panel): everything people add is hidden from others until you reveal it.
- **Bring everyone to you** (Engage panel, web): everyone's view follows yours until you stop or they stop following.
- **Calls** (web): 📞 bottom-left starts an audio or video call with the people on the board, browser to browser, for small groups (about 6).

## Export and live embeds

Export as PNG, JPG, PDF, **SVG**, **Visio (.vsdx)**, **frames as PDF pages** or **frames as PNG images (.zip)**, or a board file. Embedded links to Figma, Google Docs / Sheets / Slides / Drive, YouTube, Vimeo, Loom, Miro and Microsoft 365 get **▶ Preview**, a live view over the board.

## Phones, tablets and installing

The board works with touch: one finger pans (or moves what you touch), two fingers zoom, double-tap edits. With an Apple Pencil or stylus, strokes follow pen pressure and fingers never draw (palm rejection). In a browser, use *Install* / *Add to Home Screen* to install Tackboard as an app.

## Desktop backups and sync

*Backups & sync* on the desktop home page:

- A backup zip is made automatically once a day and kept for 14 days (`backups` in the data folder); *Back up now* makes one any time. Recordings aren't included in daily backups.
- *Export everything* downloads all boards, templates, pictures and recordings as one zip; *Restore from a file* adds boards from a backup or export without overwriting anything.
- *Sync with the Tackboard website*: on the website open **Settings → Desktop app sync**, create a token, and paste the website address and token in the desktop app. *Upload all my boards* puts them in your account (the same desktop board always updates the same web board, and pictures are uploaded once); *Download* brings a web board to the desktop (the previous version stays in its history).

## Admin

People listed in `ADMIN_EMAILS` get **/admin**: number of people, active people and boards this week, activity per day for 30 days, busiest boards, new boards per week, a searchable list of people (joined, boards, last active) with **Turn off / Turn on** for accounts, a CSV download, and an overview of which sign-in options and integrations are set up. For company-only sign-in, set `ALLOWED_EMAIL_DOMAINS`, and optionally Microsoft single sign-on or `AUTH_GOOGLE_HD`.

## Languages

Menus, buttons and messages are available in English, Spanish, German, Japanese, Chinese (Simplified and Traditional), Bahasa Indonesia, Bahasa Melayu and Sinhala. The first visit follows the browser's language; anyone can change it from the globe menu on the home page, the sign-in page, **Settings**, or the board menu → **Preferences**. The choice is remembered per browser (and per computer in the desktop app).

Board content is never translated: board names, sticky notes, comments, people's names and the contents of templates stay as written.

How it works: `src/i18n/i18n.ts` watches the page and swaps English interface text for the chosen language, using the dictionaries in `src/i18n/locales/`. Anything marked `translate="no"` (user content) is left alone; text drawn on the canvas uses `t()`. To change or add a translation, edit the files in `scripts/i18n/` (`<lang>.tsv`, plus `extra.tsv`) and run `python3 scripts/build-locales.py`.

## Ideas for next steps

A minimap, more stencil libraries, and two-way automatic sync between the desktop app and the website.
