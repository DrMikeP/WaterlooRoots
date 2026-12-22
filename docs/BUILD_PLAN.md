# Build plan

Each phase ends with something deployed and clickable. Phases are sized as roughly one
focused working session each with Claude doing the coding and DrMike reviewing PRs.
Items marked **(DrMike)** need you; everything else Claude can do once access is set up.
Full click-by-click instructions for the (DrMike) items are in [SETUP.md](SETUP.md).

## Phase 0: Accounts and cloud setup (mostly DrMike, ~1 hour)

- [ ] **(DrMike)** Enable billing (Blaze) and add Firebase to the `waterlooroots` project
- [ ] **(DrMike)** Create Firestore, Storage, enable Auth email-link sign-in, register the web app
- [ ] **(DrMike)** Run the Cloud Shell bootstrap script for GitHub deploys (Workload Identity)
- [ ] **(DrMike)** Add the GitHub repository variables it prints
- [ ] **(DrMike)** Answer the open questions in PRODUCT_SPEC.md §8 (defaults are fine to start)
- [ ] Review and merge this planning PR

## Phase 1: Skeleton and deploy pipeline

Goal: a "hello world" page live at `https://waterlooroots.web.app`, deployed automatically.

- [x] Vite + React + TS app in `web/` with lint (Tailwind, React Router and tests arrive with Phase 2)
- [x] `firebase.json`, emulator config, placeholder rules that deny everything
- [x] Functions package in `functions/` with one health-check function
- [x] GitHub Actions: `ci.yml` (lint, typecheck, build) on PRs; unit and rules tests join in Phase 2
- [x] GitHub Actions: `deploy.yml` (deploy to live on `main`, preview channel on PRs)
- [ ] Verify the deploy works end to end

## Phase 2: Data model, seed data, public graph (first "wow" milestone)

Goal: the front page shows a real network, built from actual LinkedIn profiles that DrMike
shares, so the whole pipeline (profile → import → data → map) is proven end to end.
(DrMike's PixStream / Aeryon example notes are **not** used as map data.)

- [ ] Shared Zod schemas for Person, Company, Role, Hire
- [ ] Firestore rules for public collections + rules unit tests
- [x] **(DrMike)** Share a few real LinkedIn profiles (LinkedIn "Save to PDF" or pasted
      Experience text) from people who've agreed to be included (10 PDFs shared 2026-12-19;
      kept out of the repo, like everything parsed from them)
- [x] LinkedIn PDF parser (`functions/src/importer/`): reads the layout LinkedIn's
      "Save to PDF" produces (no AI needed for this format), company-name matching, graph
      builder with co-founder links, suggested co-founder / hired-by links (unconfirmed) and
      spin-outs; CLI `npm run import:linkedin`; unit tests on fictional fixtures
- [x] **Admin PDF upload on the web app**: an admin page where DrMike drops one or many
      LinkedIn PDFs; an `importLinkedinPdf` callable function runs the same parser, shows
      a review screen (roles, company matches, suggested links to confirm or reject), then
      saves to Firestore. The PDF is read once and deleted, never stored. Goose (Claude)
      handles pasted text and PDFs the parser can't read. Needs sign-in, so it lands with
      Phase 3's admin role; until then imports run from the CLI
- [ ] History import pipeline pulled forward from Phase 6b: text/PDF → proposed roles →
      review screen → saved data (admin-run until sign-in exists in Phase 3)
- [ ] Emulator test fixtures only (not production data) for unit and rules tests
- [ ] `buildPublicGraph` function → `graph.json`
- [x] First map view (SVG, d3-force layout, hull bubbles, founder ring arcs, link styles,
      hover highlight, person side panel) tested privately on the 10 shared profiles
- [ ] Graph component: canvas rendering, photos/initials, co-founder and hired-by link
      styles, pan/zoom/drag, hover highlight
- [ ] Layout (ARCHITECTURE §2.1): company anchor springs, company attraction by shared
      people, outsider push-out force, collision; precomputed positions in the snapshot
- [ ] Bubble Sets company bubbles; on-demand by default, "Always show" toggle (auto for
      small filtered views); layout quality score for tuning
- [ ] Person and company side panels; `/p/:slug`, `/c/:slug` deep links
- [ ] Connection stats in the snapshot and on cards; "Size nodes by" (Most connected list done)
- [ ] Node encodings: sector-colored ring segments per company founded, tier ring styles,
      "Open to" glow, badges, legend, "Style by" menu (glow and sector colors need Phase 4 tags)
- [x] Search box with fly-to
- [ ] Filter framework: fade-not-remove, filters stored in the URL, reset, presets
      (company, founders-only, connected and presets done; hop slider still to do)
- [ ] Company cluster nodes when zoomed out, expand on click/zoom
- [ ] Filters: My network (hop slider), Who, Link type
- [x] Mobile layout check (bottom-sheet panel, collapsible options; keyboard-focusable nodes)

**Front page redesign (decided 2026-12-20; PRODUCT_SPEC §4.1).** The company family tree
replaces the people graph as the home page; the items above about bubbles, encodings and
filters now apply to the separate `/people` page.

- [x] Importer: lineage from *every* earlier employer of each founder (not just the last
      stop), with a `direct` flag; primary parent line; institutions and placeholder
      employers excluded
- [x] Importer: read the **Education** section of LinkedIn PDFs as `education` roles, so
      universities show as community connectors
- [x] Acquisitions and renames (editable on the admin Companies tab): `companyEvents` collection; importer suggestions (same jump
      by 2+ people with no gap into an existing company; "acquired by" wording); founder/admin
      review and an editable list on the company profile (pre-filled from public sources);
      fold acquisition-era roles into the original company before computing lineage; Exit
      badges, acquirer lists, timeline markers, single-tenure person entries
- [ ] Company `type` (company / institution), `isWaterlooArea`, `endYear`; admin screen to
      set them, with a starter list of known Waterloo institutions
- [x] Snapshot: `lineage`, `primaryParent`, `activeYears`, `connectors`, `featured`
- [x] Hide unconfirmed links from the public snapshot (members-only overlay)
- [x] Family tree view: Roots / focus / Branches columns, faces on links, outside employers
      as grey tags, "+N more", narration line, breadcrumb, slide transitions
- [x] "Around the same time" strip; kinship (Family, Sibling, Cousin with degree on hover,
      Friend, Same time)
- [x] (hidden since 2026-12-21, see ENABLED_VIEWS in web/src/lib/route.ts; Timeline and List tabs) Timeline view: grouped Gantt for a picked company; year slider listing all active
      companies
- [x] List view (text version of every view)
- [x] Person card, compact company card, community connector view; every name opens in
      the family tree
- [x] Short links `/:slug` for people and companies (shared slug namespace), personal-link
      banner, redirects from `/p/`, `/c/`, `?s=`; per-link social preview images
- [ ] Featured company rotating daily
- [x] Light theme default with dark switch; WCAG 2.2 AA check; keyboard and screen-reader
      pass; phone layout (vertical tree, bottom sheets)
- [x] Move the existing people map to `/people`

A clickable prototype built on the private test profiles exists in the project's shared
files (not in this repo, since it contains real profile data).

**Review checkpoint (DrMike):** does the graph read well? Adjust styles before building on it.

## Phase 3: Sign-in and membership

- [x] Email-link sign-in page; optional Google sign-in
- [ ] `beforeUserSignedIn` blocking function and member/admin custom claims
- [x] Bootstrap script to make DrMike the first admin member
- [ ] `people_private` collection + rules (members read)
- [ ] Signed-in header, account menu, sign-out
- [ ] Customize Firebase Auth email template

## Phase 3b: Viral sharing and the claim flow (approved by DrMike 2026-12-20)

Launch posture: until someone claims their profile, the public sees only company profiles
with a **headcount** ("PixStream: 9 people"). Names are public only for founders already
named in non-LinkedIn public sources. Real profiles are not on the live site until DrMike says so.

- [x] Share preview cards (Open Graph, 1200x630) per company and person: `/share/<slug>` serves
      the preview tags and sends people on to the page; `/og/<slug>.png` draws the card (a small
      family tree). Share button on company and person pages. Site card in `og-default.png`.
- [x] Claim links (admin creates them on the People tab; `/claim/<token>`; token hashed, 30 days, single use; claimed profiles are never overwritten by re-imports): an admin-imported profile gets a personal claim link; opening it shows a
      pre-filled career draft, visible only to that person, to confirm or fix before anything
      is public
- [x] Quick-add jobs with company autocomplete (on the claim page; new jobs wait for confirmation). A claimed person with no draft still needs a way in: comes with founder tagging
- [x] Founders tag team members (`/me/team`, confirmed founders of the company only); each tagged
      person gets a personal claim link the founder can share, or the founder enters an email and
      **one** referral email is queued in the founder's name (never a second to the same address,
      20 a day per founder). Existing members get a notice on `/me` and confirm in one tap.
      **The queued email is not sent yet**: the `outbox` collection is where the Resend sender plugs
      in once DrMike creates the key.
- [x] Public headcount-only view of unclaimed people (launch mode is the publish default; companies carry `stats.unclaimed`); names only for claimed people and founders an admin ties to a non-LinkedIn public source (People tab)
- [x] Member sign-in: after confirming, the person can email themselves a sign-in link (`/me`); presenting the claim token within 7 days ties the verified email to the profile (`personId` and `tier` claims, email in `people_private`). `/me` edits their own career with the same editor.
- [ ] LinkedIn data export / Save-to-PDF upload stays optional, as one way to fill the draft

## Phase 4: Profile editing and relationships

- [ ] `/me` profile editor: name, headline, bio, LinkedIn URL (normalized), photo upload with
      crop, social links, contact details, location
- [ ] Per-field visibility (Public / Founders / Only me), `saveProfile` function splitting
      fields across public / founders / private documents, rules tests, "View as…" preview
- [ ] My companies (create/pick company, founder/employee, years)
- [ ] People I hired / people who hired me (pick existing, or create unclaimed profile)
- [ ] Confirm/dispute flow for links involving another member (`onLinkWrite`)
- [ ] Company profile page `/c/<slug>` with links (website, LinkedIn, Wikipedia, ...),
      facts, story, logo upload, and derived people/spin-out sections
- [ ] Company editing by its confirmed founders (and admins), edit history with revert
- [ ] Nudge for start/end years on roles (feeds the time-lapse)
- [ ] "Open to" tags on profiles
- [ ] Graph rebuild on change; members see unconfirmed links dashed
- [ ] "Who hired you at <company>?" prompt on each role (added, imported or claimed), with
      importer possible-hires offered first; hirer confirms (PRODUCT_SPEC §4.1c)
- [ ] "Who did you work closely with at <company>?" prompt listing people whose years
      overlapped; `collaborations` collection + rules tests; one-tap confirm
- [ ] `promptAnswers` so answered or skipped prompts aren't repeated; "Help complete your
      view" on `/me`

**People view (added 2026-12-20; PRODUCT_SPEC §4.1c).** Built after the prompts above, so
there are real hire and team links to show.

- [ ] Route `/people/:slug` and a People tab; person card button "<Name>'s people view"
- [ ] Three columns: Hired by ← person → Hired (grouped by company), re-centre on any face,
      breadcrumb and back button
- [ ] Career lanes: worked-closely faces first, then overlapping colleagues (+N more)
- [ ] Hiring family generations; "How are we connected?" shortest path (hires, co-founders,
      worked-closely; colleague overlap only as a last resort)
- [ ] Narration sentence, list-view text version, phone layout, members-only dashed suggestions
- [ ] Snapshot adds confirmed `collaborations`; tests for overlap, generations and path

## Phase 4a: Ecosystem home page (decided 2026-12-21; PRODUCT_SPEC §4.0). First version built; phone layout built.

Comes before the investors work. A private prototype (v6) is in the project's shared files
under `ux-redesign/`.

- [ ] Redesign PR 1, truthful bars: a `status` field (operating/acquired/closed/unknown) set by an admin, founder or Goose; bars end only at an acquisition event or `endYear`, never at `activeYears.to`; unknown fades out; no faded "closed" logos; empty bands hidden (PRODUCT_SPEC §4.0 "Lifespan bars")
- [ ] Redesign PR 2, lanes and one window: family-ordered lane packing replaces the beeswarm; names beside logos, cut short to fit their lane; the map fills the window and fits to it (drag to pan, Fit, names pinned at the left edge); the zoom filter, "n of M" counts and +N badges are removed; the "Year unknown" grid becomes the shelf under the axis
- [ ] Redesign PR 3, threads and adding yourself: threads drawn at the year of each move, lane to lane; no names until people claim their profiles; an "Add yourself" button on every card, opening the claim flow already filled in
- [x] Redesign PR 4, phones: lanes turned vertical (time runs down, lanes are columns, names on tap, shelf at the bottom), pinch to zoom
- [ ] Goose: fill founding year and status for undated companies first
- [~] Replaced by the 2026-12-21 redesign (zoom no longer filters). Original: Zoom (PRODUCT_SPEC §4.0 "Zoom"): slider + Ctrl/⌘-scroll on desktop, pinch on phones; starts fully zoomed out for first-time visitors, remembered after; logo budget and family-first score; "+N" badges that zoom in; logos glide between zoom levels; long threads fade. Private prototype v7 in the project's shared files (`ux-redesign/`, `?data=stress` loads a synthetic 520-company set for testing the feel)
- [~] Replaced by redesign PR 1 (status field). Original: Lifespan bars: `endedYear` on companies (admin, founder or Goose), inferred end until set; arrow for still operating, square cap for acquired; newer on top
- [ ] Brand icons: logo A (amber W with roots on near-black) as favicon (svg + ico), apple-touch-icon, 192/512 and maskable icons and web manifest are in `web/public/` (added with this plan change)
- [x] Phone layout (under 700px): time runs top to bottom, three columns (capital, companies, community); first tap previews, second tap opens the panel (touch screens only); panel is a bottom sheet
- [x] Automated accessibility checks (`web/src/ecosystem/a11y.test.tsx`): landmark, real buttons with names, tab order capital → companies → community oldest first, phone layout switch. Focus previews are checked by hand.
- [x] Route `/` shows the ecosystem; `/<slug>` still opens the family tree; Ecosystem is the
      first view tab
- [~] Built differently: `funds` and `investments` are their own collections (funds are not companies,
      so the family tree is untouched; admin enters them on the Companies tab) and the snapshot
      carries `funds` and confirmed `investments`. Layers, years, sizes and threads are derived in
      the browser from the snapshot (tested in `web/src/ecosystem/layout.test.ts`); precomputing
      them in the snapshot is for when the data is large. Original wording: for each organization shown, its layer (fund / company /
      support), start year (founded year, else the earliest confirmed role), size value
      (peak headcount, else people on the map) and closed flag; `threads[]` = `{ from, to,
      people: [{ personId, year }], education: bool }` from consecutive confirmed career stops;
      precomputed beeswarm positions so the browser doesn't lay out
- [x] Rendering: HTML logo buttons (real logo or coloured initials) over one SVG thread layer
      (switch to canvas above ~2,000 threads); compressed pre-1995 axis; opens scrolled to now
- [x] People at funds (`fundRoles`): partners, angels and advisors are confirmed by an admin (Companies tab, Funds section), appear on the fund card and panel, and draw threads from the companies they came from into the fund
- [x] Hover intent for cards (80 ms dwell, anchored 8 px from the pointer, safe triangle toward the card, 400 ms grace, pinned on click with a close button, Escape returns focus to the logo). Browser test: `web/e2e/hover-intent.cjs` (`npm run e2e` against a running preview; needs Playwright, not part of CI)
- [x] Email sender (Resend): queued founder-tag referral emails go out from hello@mail.waterlooroots.ca right after tagging and every 30 minutes after that; one-click unsubscribe (`/u/<token>`) and a suppression list; held until the mailing address is set (`scripts/gcp/set-mail-address.sh`). Tests: `functions/test/mail.test.ts`, `functions/test-rules/outbox.test.ts`
- [x] Company lookups (Goose, first job): admin Companies tab → Lookups. Claude (with web search, 3 searches per company, 10 per click, 40 per day) suggests website, founded year and logo; an admin approves per field; logos are copied to our own storage (`/logo/<id>`, https and public addresses only, png/jpeg/webp, 600 KB) and shown on ecosystem logos; websites show in the organization panel. Tests: `functions/test/enrich.test.ts`, `functions/test-rules/enrich.test.ts`
- [x] Hover and focus previews; thread card with clickable people; company and fund hover
      light up threads or backed companies; click opens the existing panels; panel links go to
      the family tree
- [x] Education-threads toggle, list view, featured-company pin
- [ ] Phone layout (time runs down the page; today the picture scrolls sideways)
- [x] Tests: thread derivation, layer assignment, beeswarm with no overlaps. Still to do: automated a11y checks

## Phase 4c: Admin redesign (decided by DrMike 2026-12-21; PRODUCT_SPEC §4.8 "Layout")

Do this next to the ecosystem redesign. Each step ships on its own, and existing panels keep
working as they move.

- [ ] 1. Shell: left sidebar (Home, Companies, People, Investors, Research, Publish, Settings) with count badges; Home; Settings (admins, test email); the "N changes aren't live yet" bar
- [ ] 2. Publish page: live now → after publishing counts, change list with sources, Publish N changes, history; Research API approvals (and auto-approve keys) stop publishing by themselves
- [ ] 3. Research: one Review queue in one fact format (Research API, file upload and LinkedIn imports), per-fact tick boxes plus select-all over the whole batch, true "Approve ticked (N)"; Add data (Copy research brief, Upload a research file, Import LinkedIn PDFs); Research API page (keys, auto-approve); remove the "Look up the next 10" and "Run Goose research" buttons
- [ ] 4. Companies and Investors: directory tables with side panels; an "On the public map" switch on companies; events and investments edited inside each record
- [ ] 5. People: Named / Counted / Hidden switch; "Requests to be added" tab with Invite to claim, Match to existing person and Dismiss
- [ ] Later: "Leave out" single changes at publish time; "Roll back" to an earlier publish

## Phase 4b: Investors and funds (decided 2026-12-20; trimmed 2026-12-21)

Starts after the ecosystem home page. The Investors tab, career seasons and visible rain are
dropped for now (PRODUCT_SPEC §4.1d update).

- [ ] Company types `fund`, `angel-network`, `capital-program` and `collective`; the importer
      flags capital roles from titles and suggests types; admin confirms. Lineage skips capital
- [ ] `investments` collection and rules tests: no amounts; angel entries need opt-in and a
      founder's confirmation; suggestions are members-only
- [ ] "Who backed you?" picker on the company page; partner portfolio paste with suggestions
      to founders; Goose investment suggestions (with Phase 8 enrichment)
- [ ] Snapshot: `capital`, `givesBack` and `seasons`; outside-capital rule (backs a
      Waterloo-connected company and has a network partner)
- [ ] "Backed by" row on the company card; "Its people now invest through"; "After the
      exit, N people went on to invest"
- [ ] Fund panel and fund page (Rain from | fund | Falls on) at `/<fund-slug>`
- [ ] Ecosystem: hovering a fund lights up its confirmed investments
- [ ] Waterloo-connection suggestion for `isWaterlooArea` (a founder studied or worked in
      Waterloo first)

## Phase 5: Invitations

- [ ] Email provider set up (Resend) with key in Secret Manager **(DrMike creates account/key)**
- [ ] `/join` form with App Check, `submitJoinRequest`
- [ ] Voucher email with one-click yes/no (`respondToVouch`)
- [ ] Admin queue in `/admin` with approve/reject (`decideJoinRequest`)
- [ ] Invitation email; claim an existing unclaimed profile on first sign-in
- [ ] Expiry and reminder schedule

## Phase 6: Member directory and message board

- [ ] `/members` directory with emails, search, filters by company, sort by Connections or Roots of
- [ ] `/board` threads, replies, +1 reactions, Markdown, edit/delete
- [ ] Moderator role: hide/restore, lock, mute, report button, moderator queue, action log
- [ ] Code of conduct pinned post
- [ ] Notification preferences; instant and daily digest emails; unsubscribe links

## Phase 6b: Seeding sprint (before the soft launch)

Goal: the map looks full and accurate on the day the first invitations go out.

- [ ] **(DrMike)** Anthropic API key in Secret Manager (SETUP.md §L), moved up from Phase 8
- [ ] "Import my history": paste LinkedIn Experience text → Goose proposes roles → member
      reviews and saves (`importHistory` function)
- [ ] PDF upload option for the import (LinkedIn "Save to PDF")
- [ ] **(DrMike)** LinkedIn developer app (SETUP.md §M)
- [ ] "Connect LinkedIn" on the profile page: pulls name and photo with consent, name-mismatch
      warning
- [ ] Admin bulk tools: CSV import of companies and rosters, quick "add person + roles" form
- [ ] **(DrMike)** Pick ~5 founders from different company families for a sprint session;
      together enter histories and hire links (target: 100+ people, 30+ companies)
- [ ] Data-quality pass: merge duplicates, fill founded years, check sectors

## Phase 7: Network (alumni) tier

- [ ] `/network` self sign-up with App Check; claim unclaimed profiles
- [ ] Pending jobs and one-click confirm emails to founders/confirmed coworkers
- [ ] 30-day timeout to admin queue
- [ ] `tier` custom claim; rules so Network members can't reach the board or emails
- [ ] Graph: founders-plus-hire-paths by default, "Show everyone" toggle, zoom-aware bubbles
- [ ] "Request founder status" upgrade flow

## Phase 8: AI host (Goose)

- [ ] Anthropic API key already set up in Phase 6b
- [ ] `aiHost/config` in admin console: on/off per duty, instructions, monthly budget
- [ ] Screening on every post (structured output) → spam auto-hidden, borderline flagged
- [ ] Welcome posts, weekly conversation starter, long-thread summaries, digest intro
- [ ] `@goose` answers with read-only graph tools
- [ ] Usage/cost tally and budget stop; "AI" badge; members can mute Goose
- [ ] **Company enrichment** (`enrichCompany` function, Claude API with web search and
      fetch): links (website, LinkedIn, Wikipedia, Crunchbase), logo copied from the
      company site or Wikipedia into Storage, founded/end years, status, acquisitions and
      renames; Wikipedia and the Wayback Machine for defunct companies. Runs on new
      companies, on request, and as a monthly sweep. Results go to `companySuggestions`
      for a founder or admin to accept; review screen on the company profile and in admin.
      Can start earlier than the board duties, since it doesn't need the board
- [ ] Privacy page update

## Phase 8b: Admin analytics

- [ ] Cookie-free traffic analytics (Plausible or Umami) **(DrMike picks and creates account)**
- [ ] `events` logging from Functions at key moments (sign-up, profile complete, invite,
      job confirmed, search, path lookup, time-lapse play, embed view, posts, Goose chats)
- [ ] Nightly `rollupStats` into `stats/daily-*`; raw events kept 13 months
- [ ] `/admin/analytics`: tiles, funnel, viral loop, engagement, content, top lists,
      date range + period comparison, CSV export; admin-only in app and rules

## Phase 9: Polish and launch

- [ ] "How are we connected?" shortest path
- [ ] Company lineage ("family tree") view and Company family filter
- [ ] Era slider, Sector/status chips, Open to filter (data fields added in Phase 4)
- [ ] Company stats (alumni, founder factory score, family size) and the public
      Founder factories leaderboard / list view
- [ ] Time-lapse: play/pause/scrub/speed on the Era slider, stable pre-computed layout,
      animated appearance of companies, people and links, event captions, filter-aware,
      reduced-motion fallback
- [ ] Admin: merge duplicates, audit log, resolve disputes
- [ ] Privacy and terms pages; "this is me, remove" flow for unclaimed profiles
- [ ] Open Graph share images for `/p/:slug`
- [ ] **(DrMike)** Custom domain DNS records, email sender domain DNS records
- [ ] Backups: scheduled Firestore export to a Storage bucket
- [ ] Invite the first 10–20 founders, gather feedback (this can happen right after
      Phase 6b; Phases 7–8 don't block a soft launch)

## Phase 10: Embeddable map (right after launch)

- [ ] `/embed` route with view/filter/theme/autoplay parameters, framing allowed only there
- [ ] "Embed" button that generates the snippet; optional auto-resize script
- [ ] "Powered by Waterloo Roots · join" link; opt-outs respected
- [ ] Per-site counters, admin list of embedding sites, block a site
- [ ] Outreach: offer embeds to Communitech, Velocity, UW, Laurier

## Later ideas

- Time-lapse export to video/GIF; "Year in review" playback
- 3D / VR "explore" mode (see PRODUCT_SPEC "3D and VR explore mode")
- **On hold:** "Mentored" and "Invested in" link types (Endeavor's multiplier-effect idea)

## How we'll work

- One branch and PR per phase (or smaller). Every PR gets a live preview URL.
- `main` is always deployable; merge = deploy.
- Claude keeps this checklist up to date as phases complete.
