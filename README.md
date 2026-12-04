# Vela Studio

A free, self-hostable design and presentation studio. It combines Canva-style design (templates, drag and drop, a big free asset library) with PowerPoint-style presenting (click builds, transitions, Morph, presenter view) and After Effects-style animation (keyframes, motion paths, easing curves). It also has accounts, cloud saving, real-time collaboration and share links.

## Quick start

Requires **Node.js 22.13+**. The database uses Node's built-in `node:sqlite`, so there are no native modules to compile.

```bash
npm install
```

```bash
npm run dev
```

This starts the API on `http://localhost:8787` and the editor on **http://localhost:5173**. Create an account and start designing.

For production:

```bash
npm run build
```

```bash
npm start
```

The app is then served on **http://localhost:8787** (override with `PORT`).

### Docker

```bash
docker build -t vela-studio .
```

```bash
docker run -p 8787:8787 -v vela-studio-data:/app/data vela-studio
```

### Configuration

| Variable      | Default    | Purpose                                                                 |
|---------------|------------|-------------------------------------------------------------------------|
| `PORT`        | `8787`     | HTTP port                                                               |
| `DATA_DIR`    | `./data`   | SQLite database and uploaded files. Put this on a persistent disk.      |
| `TRUST_PROXY` | on         | Set to `0` if you are *not* behind a reverse proxy / load balancer.     |
| `SUPABASE_URL`, `SUPABASE_KEY`, `PERSIST_SECRET` | unset | Optional durable backup for hosts whose disk is wiped on restart (see below). |
| `APP_SECRET`  | generated  | Secret for encrypting users' Anthropic API keys. Set a long random value in production. |
| `KEEP_ALIVE`  | on         | On Render the server pings itself every 10 min so free instances never sleep. Set `0` to disable. |
| `GEMINI_API_KEY` | unset | Free Google AI Studio key: free cloud AI for everyone (first choice). |
| `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY` | unset | More free providers, tried in this order when the ones before are out of quota. |
| `GEMINI_MODEL`, `GROQ_MODEL`, `CEREBRAS_MODEL`, `OPENROUTER_MODEL` | `gemini-flash-latest`, `openai/gpt-oss-120b`, `gpt-oss-120b`, `openrouter/free` | Model used on each free provider. |
| `FREE_AI_ORDER` | `gemini,groq,cerebras,openrouter` | Order in which the free providers are tried. |
| `FREE_AI_USER_DAILY_REQUESTS` | `100` | Each person's daily share of free-provider requests (one assistant step is one request). |
| `SHARED_ANTHROPIC_KEY` | unset | Optional paid Anthropic API key, used for people without their own key when the free providers can't answer. Without any of these keys, people get free on-device AI. |
| `SHARED_AI_MONTHLY_USD` | `2` | Hard cap on the shared key's spending per calendar month (all users together). |
| `SHARED_AI_USER_DAILY_USD` | `0.05` | Each user's daily allowance on the shared key (an assistant answer already under way may finish up to 1.5× this). |
| `SHARED_AI_TIER` | `economy` | Model for the shared key: `economy` (Haiku 5.5), `balanced` (Sonnet 5.5) or `best` (Opus 5.5). |

Serve it over HTTPS in production.

### Free hosting (Render free plan + Supabase free tier)

`render.yaml` deploys the app on Render's free plan. The server pings itself to stay awake, so it opens instantly. The free plan's disk is wiped on every restart or deploy. To keep accounts, designs and uploads, back them up to a free Supabase project:

1. Create a Supabase project. In its SQL editor, run the following, replacing `CHANGE-ME` with a long random secret:

   ```sql
   create table public.presentationer_blobs (
     key text primary key,
     data text not null,
     gz boolean not null default false,
     size integer not null default 0,
     updated_at timestamptz not null default now()
   );
   alter table public.presentationer_blobs enable row level security;
   create policy "server with secret" on public.presentationer_blobs for all to anon
     using ((current_setting('request.headers', true)::json ->> 'x-app-secret') = 'CHANGE-ME')
     with check ((current_setting('request.headers', true)::json ->> 'x-app-secret') = 'CHANGE-ME');
   grant select, insert, update, delete on public.presentationer_blobs to anon;
   ```

2. On the Render service, set `SUPABASE_URL` (the project URL), `SUPABASE_KEY` (its publishable / anon key) and `PERSIST_SECRET` (the same secret).

The database is snapshotted a few seconds after each change and on shutdown, and restored on boot. Uploads are mirrored as they arrive, up to 25 MB per file (change this with `PERSIST_MAX_UPLOAD_MB`). Session cookies are marked `secure` automatically when the request arrives over HTTPS.

## Features

### Design editor
- Any canvas size, with presets for slides, social posts, stories, reels, YouTube thumbnails, posters, A4/Letter, business cards, logos and banners. You can resize a design later and its content scales with it.
- Element types: text (rich text, lists, gradient and outlined text, shadows, highlight, curved text), more than 50 shapes (with text inside, gradient or image fills, borders, rounded corners and adjustable star points), images and videos (crop, 14 shape masks, filters, borders), lines and arrows (any number of points, each sharp, rounded or smooth with adjustable smoothness: drag the + on a selected line to add a bend, double-click a point to change its type, Delete removes it; 20 end styles including open and filled arrowheads, sharp arrows, half arrows, tails, circles, squares, diamonds, bars, crosses and a dotted end; each end can be a different style and size, with one-click presets and a swap button; curves and dashes), freehand drawing (pen, marker, highlighter), charts (column, bar, stacked, line, area, pie, donut, radar, progress ring, with a data editor and "grow in" animation), tables, QR codes and groups.
- **Background selection**: click the page background (a click, not a drag) to select it. You can then change its colour, gradient or image from the toolbar or panel, use it on all pages, or press Delete to reset it.
- **Text spacing**: letter spacing and line spacing sliders with Tight / Normal / Wide (or Loose) presets, in the properties panel and the floating toolbar.
- Precise controls:
  - numeric X/Y/W/H/rotation fields that you can drag to scrub and that accept maths such as `100*2`;
  - smart guides and snapping, plus an optional grid;
  - align and distribute, layer order, lock, hide and flip;
  - blend modes, drop shadows and filters;
  - copy/paste style, multi-select transforms, Alt-drag to duplicate, and nested groups (double-click to enter);
  - full undo/redo history and a keyboard shortcut for nearly everything (press `?`).
- Colour tools: HSV picker with alpha, eyedropper, document colours, recent colours, palettes, and gradient editing (linear, radial and conic) with draggable stops.

### Workspace layouts
- The layout button in the top bar has presets: **Canva-style** (the default for new users: a floating toolbar above the canvas with the most-used settings for whatever is selected, and a properties panel that opens only when you ask for it), **Classic** (properties panel always shown), **PowerPoint-style** (slide list beside the canvas), **Focus** (compact, bigger canvas) and **Mirrored** (properties left, tools right).
- Every panel can be resized:
  - drag the edge of the tools panel, the properties panel, the page thumbnails or the timeline;
  - double-click an edge to reset it;
  - or use the sliders in the menu.
- The **properties panel** can be searched ("Find a setting…"). Every section collapses, and the panel remembers which ones you closed. Chips at the top jump to each section.
- Pages can sit below or beside the canvas, tool labels can be hidden, and a compact mode tightens spacing. Any change is saved automatically as your own **Custom** layout on that device.

### Animation (the focus)
- **About 60 preset effects**, grouped as entrance, emphasis, exit and motion. Effects include fade, rise, pan, fly, pop, bounce, drop, elastic, spring, wipe, split, iris, blur, flip, swing, stomp, tumble, typewriter, pulse, shake, wobble, jello, float, breathe, colour cycle and more. Each has a live mini-preview, and hovering a tile previews it on the canvas.
- Every animation is tunable: delay, duration, easing (including springs, bounce, elastic, steps and custom `cubic-bezier`), direction, intensity, repeat count or loop, ping-pong, and text animation by line, word or letter with stagger.
- **PowerPoint-style sequencing**: each animation starts *On click*, *With previous*, *After previous* or *On trigger* (fired by an interaction). The animation order list can be reordered by dragging.
- **Keyframe timeline**: animate X, Y, width, height, rotation, opacity, scale, skew, blur, brightness, saturation, hue, fill colour, text colour and corner radius. Each keyframe has its own easing. Turn on Auto-key to record keyframes by dragging elements on the canvas, then drag diamonds and animation blocks on the timeline.
- **Motion paths**: built-in presets (arc, circle, wave, zigzag, figure 8, spiral, heart and others) or draw your own. Paths can be smoothed, closed and set to orient the element along the path, and their points can be edited on the canvas.
- **Element timing**: make elements appear and disappear at exact times.
- **Video timeline**: switch the timeline from *Page* to *Video* to edit the whole design like a video. Every page becomes a clip on one timeline. You can scrub and play across pages, transitions included, and drag a clip's right edge to change that page's length.
- **Pause points**: drop a pause on the timeline with *Pause here* (or press `M`). Playback freezes at that moment until you press a key or click: in the editor, when presenting, and in share links and embeds. Pauses can have a label, and you can drag them to move them. A video file can't wait for a key, so in exported MP4s each pause holds its frame for a time you choose (0 means no pause in the file).
- **Turn animations on and off while editing**:
  - The *Effects* switch on the timeline (or the `A` key) shows or hides animation effects on the canvas while you edit. Play always shows them.
  - Each animation also has its own on/off toggle, and "All off / All on" applies to the whole page. Animations that are turned off keep their settings but aren't played or exported.
- **Magic animate**: animate a whole page in one click using 12 styles.
- **Previews on your own items**:
  - The effect tiles show the selected item itself animating.
  - Hovering a tile loops the effect on every selected item on the canvas.
  - *Preview* plays an item's animations or the whole page.
  - *Live preview* replays an animation whenever you change one of its settings.
- **18 page transitions**, including Morph (smart-animates elements that match between pages), 3D cube and flip, iris, push, stack and glitch.

### Layouts
- 15 built-in PowerPoint-style layouts: title, title & content, two columns, comparison, section header, image left/right, full image, quote, big number, three points, agenda, team, closing and blank. They adapt to portrait designs and pick up your page colours and brand fonts.
- Applying a layout **moves your existing text and images into its placeholders** instead of deleting them. Content the layout has no slot for stays where it is.
- **Custom layouts**: mark elements as layout slots (title, subtitle, body, image, caption, number), then use "Save this page as a layout". Saved layouts belong to your account, work in every design, and keep their animations. A layout saved at one size is scaled to fit any other.

### AI (free for everyone with an account)
- **Which AI you get**, in this order:
  1. **Your own Claude key**, if you connected one in **AI settings**: no daily limit, model tier of your choice, your own monthly budget.
  2. **Free cloud AI services**, through their official free plans: Google Gemini first, then Groq, Cerebras and OpenRouter, whichever the site has keys for. When one is out of quota (or failing) it's skipped for a while and the next one answers, so their free allowances add up. Each person gets a fair daily share (`FREE_AI_USER_DAILY_REQUESTS`). The assistant's conversation is translated to each provider's format, so a chat can move between providers, and Gemini's thought signatures are passed back as it requires. Free plans may use prompts to improve their models; the AI settings say so.
  3. **Claude paid by the site** (optional): Claude Haiku 5.5 on the site's shared key (`SHARED_ANTHROPIC_KEY`), with a daily allowance per person and a hard monthly cap for the whole site. It's only used when the free services can't answer.
  4. **Free on-device AI**: when none of the above is available, AI runs in the browser with an open-source model (Qwen 2.5 3B, or 1.5B "Light") through [WebLLM](https://github.com/mlc-ai/web-llm). It asks before its one-time download (about 1.9 GB, or 1 GB), is then cached by the browser, and needs WebGPU (recent Chrome or Edge on a computer). It's private and unlimited but slower and simpler: the assistant makes one plan per request (new slides, theme, text edits, deletions, animation style) instead of working step by step.
- The AI panel shows which one is in use and how much of today's free allowance is left. AI settings explains the options and lets you pick the on-device model.
- **Setting up free cloud AI on your server** (all free, no card needed):
  1. Google Gemini: sign in at aistudio.google.com, choose **Get API key**, create a key, and set it as `GEMINI_API_KEY` (on Render: the service → Environment).
  2. Optional backups: create free keys at console.groq.com (`GROQ_API_KEY`), cloud.cerebras.ai (`CEREBRAS_API_KEY`) and openrouter.ai (`OPENROUTER_API_KEY`).
  3. Problems with a provider (wrong key, quota) are logged on the server as `[ai] free <provider> failed: …`.
- **Using a paid Claude key for everyone instead** (optional): add credit to an Anthropic account at platform.claude.com, create an API key, and set it as `SHARED_ANTHROPIC_KEY` (on Render: the service → Environment). Set a spend limit in the Anthropic console too for a second safety net. If the account runs out of credit, everyone falls back to on-device AI for 15 minutes before cloud AI is tried again.
- **AI design assistant**: in the **AI** tab, or with **Create with AI** on the dashboard, describe what you want and Claude builds it on the canvas while you watch.
  - **Create a whole presentation**: Claude writes the content and picks a layout for each slide. It adds stock photos, a theme (colours and fonts), speaker notes, animations and transitions.
  - **Edit what you have**: rewrite or shorten text, restyle (themes, fonts, colours), move or resize things, add or delete elements and pages, change layouts or backgrounds, add animations, translate, or fix spelling.
  - **How it works**:
    - Each request includes the current design as text (pages, element ids, positions, text, styles).
    - Claude works through 7 tools: `create_slides`, `edit_elements`, `add_elements`, `edit_pages`, `animate`, `set_theme` and `get_design`.
    - The browser runs each tool call on the live design. The server makes one Claude call per step, so the API key stays on the server.
    - A whole answer is one undo step.
  - Uses the tier chosen in the panel. Economy (Haiku 5.5) costs well under a cent for a typical deck, and Balanced and Best give stronger writing and design choices.
  - The system prompt, tools and conversation are prompt-cached, and the monthly budget cap applies.
- **Your own key (optional)**: connect an Anthropic API key (from platform.claude.com) in **AI settings**. The key is verified with a free Models API call and stored AES-256-GCM encrypted.
- **Magic write**: headings, paragraphs, bullet points, captions, quotes, button text, or a whole slide (title and bullets placed into a layout).
- **Rewrite**: shorter, longer, formal, casual, fun, simpler or persuasive, or continue writing. **Translate** into 14 languages.
- **Spelling & grammar**: check a single element, the current page or every page, then review the changes before applying them.
- **Low credit use**:
  - Claude Haiku 5.5 is the default model, with low effort and extended thinking off.
  - Only plain text is sent, and a whole page is proofread in one request.
  - Identical requests are cached for 24 hours.
  - A monthly budget (default $1) stops AI use when it's reached, and usage and estimated cost are shown in the settings.
  - Sonnet 5.5 and Opus 5.5 can be selected for higher quality.
- **On-device AI image tools**: free, private, no credits. Claude reads images but can't edit them, so these use open-source models that run in your browser (WebGPU when available, otherwise WebAssembly via ONNX Runtime). Each model downloads once and is then cached.
  - **Background remover**:
    - *Fast*: Silueta, a compact U²-Net (44 MB).
    - *Best quality*: BiRefNet, which handles hair and fine edges better (224 MB).
    - The server streams these from the rembg GitHub releases and keeps a copy, since GitHub doesn't allow browsers to download them directly.
  - **Upscaling**:
    - *AI 2× / 4×*: Swin2SR models from Hugging Face. Images up to 1600 px go in, results are capped at 4096 px, and the work is done in tiles.
    - *Fast 2× / 4×*: instant resampling plus sharpening. AI upscaling falls back to this if its model can't be downloaded.
  - "Restore the original image" undoes any AI edit.

### Embeds (websites, Google Maps, videos, documents)
- Use the **Embed** tab, or paste a link straight onto the canvas.
- **Google Maps**:
  - Works with place, search, directions and coordinate links, short `maps.app.goo.gl` links, and pasted "Embed a map" `<iframe>` code.
  - You can also just type a place ("Eiffel Tower") to get a map.
  - Change the place, zoom, or map / satellite view in the panel. No API key is needed.
- OpenStreetMap links work too.
- **Video, audio and design tools**: YouTube (including Shorts and `?t=` start times), Vimeo, Loom, Spotify, Figma, CodePen.
- **Google Docs, Sheets, Slides, Forms and Drive files.**
- **Any website**:
  - The server checks whether the site allows being shown inside other sites (`X-Frame-Options` / CSP `frame-ancestors`), and reads its title, description and preview image.
  - Sites that refuse are added as a **link card** that opens the site.
- **How embeds behave in different places**:
  - **When presenting and in share links**: they're live and usable.
  - **In the editor**: double-click one to scroll, pan or play it; Esc stops.
  - **In thumbnails and downloads**: they show a link card, which is clickable in PDFs.
  - **Safety**: frames are sandboxed and only https pages are loaded.

### Buttons and interactivity
- **Buttons**: the Elements panel has 8 button styles (pill, rounded, outline, soft, gradient, square, glass and circle) and one-click buttons that already do something: next page, back, go to page, home, toggle animation, play animation, show / hide an item, continue, open a website, play / pause a video and replay page. Any element can also act as a button.
- **Button actions** (on click, double-click, mouse enter or mouse leave):
  - go to the next, previous, first or last page, or a page you pick;
  - **toggle an item's animation**: the first click plays it, the next click plays it backwards from wherever it is, and looping animations start and stop;
  - play (or replay) an item's animation;
  - show, hide or toggle an item;
  - continue after a pause point or play the next click step;
  - open a website, play or pause a video, or replay the page.
- For animations, you pick the item and then one of its animations, or all of them. "Wait for button" makes an animation start only when the button is pressed.
- **Test buttons without leaving the editor**: press `I` (or the pointer button under the canvas, or *Test buttons* in the Interact tab). The canvas runs the design live: buttons, pause points and click steps work, and the panels follow the page you're on so you can tweak and test again. Esc goes back to editing.
- Buttons still work while playback is stopped at a pause point, so you can build quizzes and reveals that wait for the audience. Animations started by buttons keep running in real time during a pause.
- Links to websites or pages, plus hover effects (grow, lift, glow, tilt and others). Buttons work when presenting and in view links and embeds.

### Presenting
- Full-screen presentation with click builds, keyboard and click navigation, a laser pointer, black or white screen, a slide grid, and jumping to a slide by typing its number and pressing Enter.
- **Presenter view** opens in a second window with speaker notes, a timer, and the current and next slide. It stays in sync over `BroadcastChannel`.
- Autoplay mode plays the design like a video, with loop and auto-advance. Pause points wait for a key press or click before continuing.

### Free asset library
- About **50,000 open-source icons, stickers, illustrations and logos are bundled offline**, searchable server-side. Sets include Lucide, Tabler, Phosphor, Material Design, Carbon, Font Awesome, IconPark, Game Icons, Health Icons, Fluent Emoji, Streamline, Flat Color, Circle Flags, Logos and Simple Icons. Each set's licence is shown in the panel.
- Optional online search across more than 200,000 icons (Iconify).
- Free photo search via Openverse (Creative Commons) and Wikimedia Commons, plus a curated Unsplash set from Lorem Picsum. Credits are saved with each image, and imported photos are copied to your uploads so designs keep working.
- More than 250 Google Fonts, plus upload your own fonts (TTF/OTF/WOFF).
- Generated mesh gradients, patterns, gradients and palettes.
- 20 built-in templates (pitch deck, keynote, quarterly review, lesson and quiz, project status, portfolio, animated intro, kinetic type, app launch reel, logo reveal, social posts and stories, poster, invitation, business card, resume, certificate). Most come with animations already applied.
- A brand kit (colours, fonts and logos) that follows you across designs.

### Accounts, saving and sharing
- Email and password accounts (scrypt-hashed passwords, httpOnly session cookies, rate-limited login).
- Autosave with version checks, plus version history: automatic snapshots, named versions, preview and restore.
- Dashboard with search, folders, starred designs, a "shared with you" view and trash.
- **Share links**: view, edit (no account needed), comment, present, template ("use as a copy") and embed (iframe). Each link can have a password, an expiry date and a download permission, and shows a view count. You can regenerate a link's URL or revoke it.
- Invite collaborators by email as editor, commenter or viewer.
- **Real-time collaboration**: live presence (avatars, and other people's selections shown on the canvas) and automatic three-way merging of concurrent edits.
- Comments with replies, element and page anchors, and resolving.

### Export
- PNG (optionally transparent), JPG, WebP, a ZIP when exporting several pages, PDF (with clickable links), **MP4 video** of every animation and transition (WebCodecs, rendered in your browser, with a WebM fallback), and a JSON project file you can import again.

## Architecture

```
server/            Express + node:sqlite
  auth.js          accounts & sessions
  designs.js       designs, versions, links, collaborators, comments, realtime endpoints
  access.js        permission resolution (owner / collaborator / share link)
  uploads.js       uploads, URL import and an image proxy for exports (SSRF-safe)
  assets.js        offline icon search, photo search proxy, brand kit
  realtime.js      Server-Sent Events hub (updates, presence, comments)
src/
  lib/             document model, shapes, fills, fonts, easing, 3-way merge, templates, export
  lib/animation/   effect presets, scheduler, keyframes and motion paths
  render/          PageView (the single renderer used by the editor, viewer, presenter and exports),
                   transitions incl. Morph, and the Player
  editor/          canvas, inspector panels, timeline, asset panels, dialogs, sync
  pages/           landing, auth, dashboard, viewer/share pages, presentation & presenter view
```

The editor, the viewer, presentation mode and the exporters all use the same React renderer and animation engine. What you see while editing is exactly what gets presented and exported.

## Notes

- Online photo and icon search runs from the user's browser. If the server also has internet access, imported photos are copied into uploads.
- Video export happens on the client. Chrome or Edge give the best results; Safari 16.4+ works.
