# Product spec: Waterloo Roots

Tagline (chosen by DrMike): *"The family tree of Waterloo tech."* Use only that line, no subline.

Status: draft for review · Owner: DrMike

## 1. Purpose

Waterloo's tech ecosystem is a family tree. People who were hired at one startup went on to
found the next one, and they hired the people who founded the one after that. That history
lives in people's heads. This app makes it visible: one shared, interactive map of the
founders, the companies they built, and the hiring and co-founding links between them.

It is deliberately small and exclusive:

- **Public** can look at the map and click through to a founder's LinkedIn.
- **Members** (verified Waterloo founders, by invitation only) can edit their own
  connections, see each other's email addresses, and talk on one private message board.

### The motivating example

```
PixStream (co-founders: Marc Morin, Brad Siim, Steve Bacso)
 ├─ hired DrMike  (hired by Marc Morin)
 └─ hired Mate Prgin ──────────────► founded VideoLocus

Aeryon Labs (co-founders: DrMike, Dave Kroetsch, Steffen Lindner)
 ├─ hired Ryan Gariepy ────────────► co-founded Clearpath Robotics (with Matt Rendall)
 └─ hired Pablo Molina ────────────► co-founded Avidbots
```

This example is the seed data set (`docs/seed/example-network.json`) and the acceptance test
for the graph view: if this reads clearly on screen, the design works.

## 2. Users and roles

| Role | Who | Can do |
|---|---|---|
| Visitor | Anyone on the internet | View the graph, search names, open a person's card, follow the LinkedIn link, request an invitation, sign up as Network |
| Network member | Anyone who worked at a company on the map (self sign-up, no invitation) | Sign in, edit own profile, add jobs and who hired them (each job pending until confirmed, see §4.3). **Cannot** invite or vouch, see emails, or use the founders' board |
| Founder member | An approved Waterloo founder (invitation + vouch) | Everything a Network member can, plus: add people and companies, confirm Network members' jobs at their companies, see the member directory with emails, read and post on the message board, vouch for invitation requests |
| Moderator | Founder members appointed by an admin | Everything a founder can, plus: hide/restore posts, lock threads, review the AI host's flags, warn or mute a member on the board |
| Admin | DrMike (plus anyone he promotes) | Everything a moderator can, plus: approve or reject requests, edit or merge any person or company, promote moderators and admins, configure the AI host |
| AI host (Goose) | An AI account on the board, clearly labeled as AI | Welcomes new members, posts conversation starters, summarizes threads, answers `@goose` questions, flags posts for moderators (see §4.9). Cannot see emails or take admin actions |

Throughout this doc, "member" with no qualifier means **founder member**.

## 3. Core concepts (the data, in plain words)

- **Person.** Anyone on the map. A person is either a **member** (has an account) or an
  **unclaimed profile** (added by a member, e.g. Marc Morin before he joins). When that person
  later joins, they *claim* the existing profile instead of creating a duplicate.
- **Company.** A startup or employer (PixStream, Aeryon Labs, Clearpath...). Has a name,
  optional logo, website, founded year, and status (active / acquired / closed).
- **Role.** A person's relationship to a company: `founder` or `employee`, with optional start
  and end years and title. Co-founders are simply two or more people with a `founder` role at
  the same company. This avoids storing co-founder links separately.
- **Hire.** "Person A hired person B at company C." This is the directed, weaker link.
  Hiring at a company implies B had an `employee` role at C.
- **Worked closely with.** "A and B worked closely together at company C" (same team or
  project), with optional years. Undirected, and added by one and confirmed by the other.
  This is the people view's strongest colleague link (§4.1c).
- **Colleagues (derived).** Two people whose roles at the same company overlap in years.
  Nobody enters this; it is shown as "at <company> at the same time", never as "worked
  together", because overlap alone doesn't mean they knew each other.
- **Spin-out / lineage (derived).** Nobody enters this by hand; it falls out of the roles.
  Company X is a **root** of company Y when any founder of Y worked at X before founding Y,
  not only at their last job. Each company also has one **primary parent line**: the
  Waterloo-area company most of its founders worked at *last* before founding it (ties go
  to the most recent), which drives the kinship words (§4.1). The other roots are listed as "also has roots in".
- **Acquisition or rename.** When a company is acquired (PixStream by Cisco; Aeryon Labs by
  FLIR, later renamed Teledyne FLIR) or renamed, the people who stayed did not change jobs.
  Their roles under the new owner fold back into the original company as one continuous
  tenure ("Stayed at PixStream after Cisco acquired it"). The acquirer is never a root or
  branch through those people, and the original company stays on the map, active for as long
  as people stayed. A company is still a root of anything its people founded after the deal.
- **Waterloo connection.** A company belongs on the map when it is in Waterloo Region, or
  when one of its founders studied or worked here first. For example, Wattpad is a Toronto
  company, but co-founder Ivan Yuen is a UW engineering grad. The `isWaterlooArea` flag
  (§4.5c) is set by an admin; this rule only suggests it.
- **Capital (the rain).** Venture funds, angel networks, public capital programs (MaRS IAF,
  Communitech's capital programs) and founder collectives. Like institutions, they are never
  roots or branches: Garage Capital is not a branch of Vidyard, it is where Vidyard's
  founders give back. A role at a capital organization, or a capital-titled role at a
  connector ("Director, Start & Scale Capital" at Communitech), counts as **investing**.
- **Investment.** "Fund F (or angel A) backed company C", with an optional year. No amounts,
  rounds or valuations, ever. A founder of C confirms it. Angel investments are opt-in only
  (§4.1d).
- **Institution (community connector).** Universities, colleges, accelerators and community
  organisations (University of Waterloo, Laurier, Communitech, Conestoga...) are never roots
  or branches. They show as connectors: who passed through them and which companies they link.

Every role and hire records who added it. If a member adds a link that involves another
member, that member is notified and can **confirm** or **dispute** it. Unconfirmed links show
with a subtle dashed style for members; admins resolve disputes.

## 4. Features

### 4.0 Home page: the ecosystem (decided 2026-12-21)

The home page (`/`) is one wide picture of the whole Waterloo ecosystem, made to be shared by
partners such as Communitech, the Accelerator Centre, Velocity and UW. Personal and company
links (`/<slug>`) still open straight into the family tree (§4.1), and every name on this page
leads there.

**Redesign (decided by DrMike 2026-12-21 19:55Z; replaces the beeswarm, semantic zoom and
inferred bars).** Plan with reasons: "Ecosystem view: review and improvement plan" (Claude Doc);
private prototype v8 in the project's shared files (`ux-redesign/`).

**One window that fits.** The map fills everything below the header: no card, no inner
scrollbars, and the home page itself doesn't scroll. It opens fitted, with the whole timeline
across the width and the lanes sharing the height, and it refits on resize. The controls sit
in a floating pill at the top right (−, slider, +, Fit, Schools toggle), with a one-line intro at
the top left. Time runs left to right, with the years before 1995 compressed (the axis says so).

**Bands.** Capital at the top (shown only when there are funds), companies in the middle,
community organizations at the bottom. Each band has a quiet label.

**One lane per organization.**

- Each organization gets a horizontal lane. Its logo sits at its founding year, its name sits
  just right of the logo on the lane (never under it), and the lane line is its lifespan bar.
- Lane order follows families. Roots are placed oldest first, and each spin-off goes into the
  first free lane below its primary parent (§4.1), so the threads between them stay short.
- Lanes are reused. An organization can share a lane with one that ended (plus room for its
  name) before it starts. Packing is done once, at fit width, so lanes never reshuffle when
  zooming.
- Names never collide, because nothing else lives on that stretch of the lane. A name that
  doesn't fit before the next logo in its lane is cut short with "…"; the full name shows on
  hover and focus. When a lane is under 14 px tall, names are hidden until you zoom in.
- Logo size: log scale of peak headcount (fallback: people on the map), capped by the lane
  height. Every organization is always shown. Tiny ones are small coloured squares with no
  initials.
- Lane height comes from the available height divided by the lane count, between 10 px and
  64 px. If 10 px lanes still don't fit, the map also pans up and down, in the same window.

**Zoom never hides anything.** Zooming (slider, +/−, Ctrl/⌘ + scroll or trackpad pinch at the
pointer; pinch on phones) only stretches time sideways, up to 6×, so more names fit. You move
around by dragging, by swiping sideways on a trackpad, or with the mouse wheel. Fit returns to
the whole picture. When a logo scrolls off the left edge, its name stays pinned there
("‹ BlackBerry"). There are no counts like "n of M", no +N badges and no size cut-off.

**Lifespan bars come from status, never from people's job years.** Companies get a `status`
field: operating, acquired, closed or unknown. It is set by an admin or founder, or suggested
by Goose and approved by an admin.

| Status | Bar |
|---|---|
| operating | Runs to today and ends in an arrow |
| acquired | Ends at the acquisition year (from the acquisition event) with a square end cap; the hover card says "acquired by Teledyne, 2011". The bar ends there even if the brand lives on. |
| closed | Ends at `endYear` with a square end cap |
| unknown | Fades out a short way after the start, so the map makes no claim |

Bars are 2–5 px, translucent, in the organization's colour. Newer organizations draw on top.
Logos are never faded for being closed.

**People threads.** A thread leaves the first organization's lane at the year of the move and
curves into the second organization's lane, so reading left to right shows when people
moved. Line weight shows how many people made the move. Names stay hidden until the people
have claimed their profiles. Education threads follow the Schools toggle.

**Founding year unknown.** These go on a slim shelf under the axis: "Founding year not known
yet (N). Know one? Add it." Clicking one opens its card, with a field to suggest the year.
Goose research fills these first.

**Interaction**

- **Hover or focus a company or support organization:** its threads light up, and a preview
  card shows its name, founded year, acquisition, roots and branches count, and founders as
  faces.
- **Hover or focus a fund:** the companies it backed (confirmed investments, §4.1d) light up
  and the rest fade. The preview says "Backed Vidyard, Clearpath and 3 more". This is the
  only place the rain shows.
- **Hover a thread:** a card titled "BlackBerry → Vidyard · 1 person made this move". It lists
  faces, names and years only for people who have claimed their profiles. The card stays while
  the pointer moves onto it, and clicking a person opens their person panel.
- **Click any logo:** opens the existing details panel (company, fund or connector card).
  Clicking any company or person there opens the family tree centred on it.

**Add yourself.** Every hover card ends with an "Add yourself" button: "Worked here? Add
yourself" on organizations, and "Made this move? Add yourself" on threads ("2 people made this
move around 2021. Names appear once people claim their profiles."). It opens the claim flow
already filled in with that company or move.

**Accessibility and phones.** Logos are real buttons in time order. Focus shows the same card
and lights the threads. "List view" gives the same content as text. On phones, the same lanes
are turned on their side: time runs down the page, lanes become narrow columns, pinch zooms,
and a tap acts as the hover. Only confirmed roles and investments are used.

### 4.1 Company family tree (opened from any link or click)

Decided with DrMike on 2026-12-20, from a UX review of the first map. The front page tells
one company's story at a time and lets visitors explore step by step, instead of showing
every person and link at once. The whole-network people graph moves to its own page (§4.1b).

**Principles**

1. Start with one story, not the whole network; grow only when the visitor asks.
2. Position means something: left is earlier (roots), right is later (branches).
3. Say it in words: a one-sentence narration replaces the legend; every link has a sentence
   on hover and for screen readers.
4. Facts in public, guesses in private: **unconfirmed links never appear on the public map.**
   Members see them as "Is this right?" prompts.
5. Companies are the nouns (cards), people are the faces on them.
6. Accessible by default: WCAG 2.2 AA contrast, full keyboard use, a text (List) version of
   every view, reduced motion respected. Built from HTML cards, not a canvas.
7. Every view is a link, and previews well on LinkedIn.

**Layout**

- Header: site name, one line on what the site is, search ("Find a person or company"),
  light/dark switch, "Request an invitation". **Light theme is the default.**
- Narration line: e.g. "Aeryon Labs was founded in 2007 by ..., who came from VideoLocus.
  People from Aeryon Labs went on to found Clearpath and ...". Breadcrumb of where the
  visitor has been; browser Back works.
- View switcher: **Family tree | Timeline | List**.
- **Family tree:** three columns. **Roots ←** (Waterloo-area companies its founders came
  from, as cards; outside employers such as Apple or Cisco as small grey tags under
  "Also worked at"), the **focus company** card in the centre (name, years, founders as
  faces, others who worked there, "Connected through" institution chips), and
  **→ Branches** (companies its people went on to found). Curved lines join the cards, with
  the faces of the people who made the jump on each line. Up to five cards per column,
  then "+N more". Phones stack the columns vertically.
- Clicking a company card moves it to the centre (slides in from the side it came from).
- **Around the same time** strip under the tree: the top siblings, cousins and friends
  active during the focus company's years, with a link to the Timeline.

**Opening view**

- From the ecosystem home page (§4.0) or any link. When the tree is opened with no company
  chosen, it shows the **featured company**, rotating daily among companies with a story on both
  sides (admins can pin one). Breadcrumb reads "Today's featured company".
- Short links use clean paths: `waterlooroots.ca/aeryon-labs` opens on that company;
  `waterlooroots.ca/<person-slug>` opens on that person's current company (most recent
  founder role, else current job; they can choose another in their profile), rings their
  face, opens their card, and shows a banner "<Name> shared their Waterloo roots" with a
  "Find yours" button. People and companies share one slug namespace (clashes get a
  suffix); `/p/<slug>`, `/c/<slug>` and `?s=<slug>` redirect to the short path. Hidden
  profiles get no personal link and fall back to the home page silently.
- Each short link has its own social preview image: the three-column tree for that company,
  with the person's face ringed.

**Kinship (who's related to whom)**

Computed on the **primary parent line** (§3), restricted to Waterloo-area companies:

| Label shown | Meaning | Precise degree (hover text) |
|---|---|---|
| Family | The focus company's own roots and branches | Parent / child |
| Sibling | Shares a parent company | Sibling |
| Cousin | Shares a grandparent or older ancestor | "first cousin", "second cousin once removed, through PixStream", ... |
| Friend | No shared ancestor, but someone worked at both | Names the person |
| Same time | Overlapping active years only | Years of overlap |

Institutions never create kinship. Only two kinship words (Sibling, Cousin) appear on
screen; the exact degree is in the hover text for those who enjoy it.

**Timeline view (zoomed out)**

- A Gantt chart: company names in a fixed left column, one bar per Waterloo-area company on
  a shared year axis, from first to last active year (a fading end = still active).
- With a company picked: only it and its related companies, grouped under headings
  (Family, Siblings, Cousins, Friends), each row saying why it's there; the "Same time"
  companies collapse behind one button. The picked company's years are shaded; arrows mark
  where family members grew out of each other.
- With nothing picked: a year slider lists every company active that year
  ("14 companies active in 2010").
- Institutions are not shown.

**Acquisitions and renames on screen**

- Company card and focus card: an "Exit" badge, e.g. "Exit: acquired by FLIR Systems (2019),
  renamed Teledyne FLIR (2021)". Exits are something founders are proud of, so the badge
  is prominent.
- An acquirer's card lists "Acquired: <company> (year)" with links.
- Timeline: the bar keeps going after the deal, with a thin marker at each acquisition or
  rename year, labelled with the new owner.
- Person card: one entry for the whole tenure ("Stayed at Aeryon Labs after FLIR acquired
  it"), not separate jobs.
- Renames are one company with `formerNames`; the card shows the best-known name and
  "formerly …" or "now …".

**How acquisitions are found** (the importer suggests, a person confirms once)

1. **The same jump by several people at once:** two or more people end their role at A and
   start at B within a year of each other, with no gap, and B already existed (they did not
   found it). This is a spin-out if they became B's founders, so that case is excluded.
2. **Wording on the profile:** company names or titles such as "PixStream (later acquired
   by Cisco)" or "CEO - company acquired by Geotab".
3. **A curated list:** founders and admins can add or edit acquisitions on the company
   profile, pre-filled from public sources (Wikipedia, Crunchbase) where available.

Suggestions from 1 and 2 go to an admin or a founder of the acquired company, who confirms
the acquirer and year once. Until then nothing changes on the public map.

**Cards**

- **Person card** (side panel; bottom sheet on phones): photo, headline, "Show <name> in the
  family tree", career timeline (founded / co-founded with / worked at / studied or worked
  at), confirmed "hired by" sentences, LinkedIn button. Every company or person name in it
  opens that company or person in the family tree.
- **Company card:** three big numbers (people, roots, branches), "Show in the family tree",
  founders, others as faces, then Roots and Branches as compact rows (name, year, faces of
  the people who made the jump; full sentence on hover). No paragraphs.
- **Institution (connector) view:** a "Community connector" card with the people who passed
  through and a grid of the Waterloo companies they connect.

### 4.1b Whole-network people map (separate page)

Kept for people who want the big picture of individuals. Everything below describes this
page; its unconfirmed-link styles are members-only, like the rest of the site.

The people map is a full-screen page with a small header (site name, search box,
"Request an invitation", "Member sign in").

**Default visual language** (your proposal, refined):

| Element | Look |
|---|---|
| Person node | Circle with photo (or initials avatar), name label below. Ring and other details per "Node encodings" below. |
| Company node (clustered view) | Rounded square with logo, so companies never look like people. |
| Co-founder link | Thick solid line, colored by the company's sector. |
| Hired-by link | Thin line with an arrowhead pointing from hirer to hire, grey. |
| Company bubble | A soft, translucent rounded hull drawn behind everyone who worked at the company (founders and employees), labeled with the company name. |

**Node encodings** (what a person's circle tells you)

| Attribute | Encodes | Detail |
|---|---|---|
| **Ring segments** (default on) | Companies founded, colored by each company's sector | One arc per company founded, like a small pie chart around the photo, in founding order clockwise from 12 o'clock. A serial founder across robotics and AI shows, say, two blue arcs and one purple. Hover an arc to see the company; click to jump to it. This replaces a single fill color, which can't show founders in several sectors |
| **Ring style** (default on) | Tier | Founders: the segmented ring above (they always have at least one company). Network members: thin grey ring. People not yet on the site: dashed grey outline |
| **Size** (default: Connections) | Connections or Roots of, or off | See "Connection stats" |
| **Glow** (default on) | "Open to" | Soft halo for anyone open to advising, investing, co-founding, or hiring. Members-only unless the person made their tags public |
| **Photo vs. initials** | Claimed profile | Natural signal; no extra styling |
| **Badge** (optional) | Exit, moderator, AI | Small corner icon: exit (a company acquired or IPO'd), moderator shield, and Goose gets a goose icon |
| **Opacity** (optional) | Recency | People with a current role are solid; those whose last role ended long ago fade slightly. Pairs well with the time-lapse |

Rules:
- At most 3–4 encodings visible at once, with a small always-visible **legend** that only
  lists what is currently on.
- A **"Style by"** menu switches encodings on/off and changes what size and ring color mean
  (e.g. color ring arcs by company status instead of sector).
- **Sector filter and multi-sector founders:** a person matches a sector filter if *any* of
  their companies is in that sector; the matching arcs stay bright and the others dim.
- Sector colors come from one fixed, colorblind-safe palette (8–10 sectors max, the rest
  grouped as "Other"), and every color also has a text label in the legend and tooltips.

**Interactions**

- Pan and zoom; drag nodes; the layout settles with a force simulation.
- **Hover** a person: highlight their direct connections, fade everything else.
- **Click** a person: side panel with photo, name, headline, companies (with roles and
  years), who hired them, who they hired, co-founders, connection stats (below), LinkedIn
  button.
- **Click** a company bubble: side panel listing founders, alumni, and spin-outs.
- **Search**: type a name or company, the graph flies to it.
- **"How are we connected?"**: pick two people, the shortest path lights up
  (e.g. Pablo Molina → hired by DrMike → hired by Marc Morin). Fun, and very shareable.
- Shareable URLs: `/p/<slug>` and `/c/<slug>` open the graph focused on that person or company.

**Alternative and complementary views** (suggestions; toggle in the header)

The bubble design works beautifully at 10–50 people. At several hundred, overlapping bubbles
get busy because people belong to several companies. We address this three ways:

1. **Bubbles on demand.** By default, draw bubbles only for the hovered/selected person's
   companies, or for the top N companies by size. An **"Always show company bubbles"**
   toggle draws them all; it switches on automatically when the current filters leave a
   small view (roughly 15 companies or 150 people or fewer) and is remembered in the URL.
   How people are placed so bubbles stay clean is described in ARCHITECTURE.md §2.1.
2. **Company lineage view ("family tree").** Companies are the nodes; an arrow X → Y means
   someone from X founded Y. Sized by number of people. This is the clearest picture of how
   Waterloo's ecosystem spawned itself (PixStream → VideoLocus, Aeryon → Clearpath, Avidbots).
3. **Time-lapse (animated history).** Press play and watch the ecosystem grow, year by
   year. See below.

Recommendation: ship the **people graph with on-demand bubbles** first, add the **company
lineage view** right after (it is cheap once the data exists), then the **time-lapse**.

**Time-lapse view**

A play button on the Era slider turns the map into an animation of Waterloo's history.

- A large year counter ticks forward (about one second per year by default).
- **Companies** appear in their founding year as a bubble or cluster that grows as people
  join. Acquired companies get a small badge in the year of the acquisition; closed ones
  fade to grey.
- **People** fade in when their first role starts. **Links** draw themselves in: a hire
  link grows from hirer to hire, and a spin-out arrow sweeps from the parent company to the
  new one, with a brief pulse so the moment is noticeable.
- **Captions** in a corner narrate key events as they happen: "2009: Clearpath Robotics
  founded by Ryan Gariepy and Matt Rendall (ex-Aeryon)".
- **Stable layout:** the final positions are computed first and every node appears in its
  final spot, so nothing jumps around as the animation runs.
- Controls: play/pause, scrub along the timeline, speed (0.5×, 1×, 2×, 4×), and loop.
- **Works with filters:** play just one company's family, one sector, or your own network
  ("watch my network grow").
- **Shareable:** the URL can start the animation at a given year with given filters. Later:
  export a short video or GIF for LinkedIn posts.
- **Needs dates.** Undated roles appear in their company's founding year, and profile
  editing nudges people to add years ("add your start year so you show up in the
  time-lapse"). Companies without a founded year are listed as "date unknown" and appear at
  the end.
- Respects reduced-motion settings (shows a year-by-year slideshow instead).

**3D and VR explore mode (after launch)**

A **2D / 3D** switch, plus an **"Enter VR"** button on headsets (Meta Quest, Apple Vision
Pro) through the browser's WebXR support, so no app install is needed.

- Same data and filters as the 2D map; 2D stays the main working view.
- 3D layout uses the same forces as §2.1 of ARCHITECTURE.md in three dimensions.
- Company bubbles become soft translucent clouds and appear only on selection; labels show
  for the nearest and selected people to stay readable.
- In VR you can fly through the network, point at a person to see their card, and play the
  time-lapse with the ecosystem growing around you.
- Built with three.js via the `react-force-graph` family (it has 2D, 3D, VR and AR
  versions over the same data).

Bonus idea: a **"Year in review"** playback that only animates the past 12 months of
additions, which the AI host can post on the board each January.

**Filters and focus** (keeping a large map readable)

Three principles apply to every filter:

- **Fade, don't remove.** Whatever is outside the filter fades to ~10% opacity, so context
  stays visible. A "hide faded" switch removes it entirely when wanted.
- **Detail grows with zoom.** Zoomed out, each company collapses into one **cluster node**
  (sized by headcount, labeled with the company name); clicking or zooming in expands it into
  its people. This keeps a few thousand people readable.
- **Every view is a URL.** All filter settings live in the address
  (e.g. `/?focus=pixstream&family=1&era=1998-2008`), so any view can be shared or bookmarked.

| Filter | What it shows | Notes |
|---|---|---|
| **My network** | Centered on a person, with a 1 / 2 / 3-hop slider | Default view for signed-in members (centered on themselves). Visitors can do it from any person's card |
| **Company family** | A company's founders and alumni, plus every company they went on to found, across generations | "Everything that came out of PixStream." Uses the derived spin-out links |
| **How are we connected** | Shortest path between two chosen people | Shows the chain as steps in the side panel too |
| **Who** | Founders only / + Network members / + people not yet on the site | Public default: founders, plus Network people on a hire path between founders |
| **Link type** | Co-founder links, hire links, or both | |
| **Era** | A year-range slider; shows people and links active in that range | Uses role start/end years; undated roles are shown with a "no dates" marker |
| **Sector and status** | Companies tagged with a sector (robotics, video, AI, fintech, health, ...) and a status (active, acquired, IPO, closed) | Multi-select chips |
| **Open to** | People who marked themselves open to advising, investing, co-founding, being hired, or hiring | Likely the most useful for real connections. Members-only filter by default (see Q11) |

Filters combine (e.g. "robotics companies, 2005–2015, founders open to advising"). A
**Reset** button and a few **preset views** sit above the filter panel: *Founders map*,
*My network*, *Company families*, *Open to advising*.

**Connection stats**

Every person's card shows a few simple counts, computed from confirmed links:

| Stat | Meaning |
|---|---|
| **Connections** | Number of distinct people directly linked to them (co-founders, people they hired, people who hired them) |
| **Co-founders** | Number of people they co-founded with |
| **Hired** | Number of people on the map they hired |
| **Companies founded** | Number of companies where they have a founder role |
| **Roots of** | Number of companies founded by people they hired, directly or down the line. The "Waterloo Roots" stat: how much of the ecosystem grew from them |

Where they show up:
- On each card, and on the member directory (sortable by Connections or Roots of).
- A **"Size nodes by"** option on the map: same size (default), Connections, or Roots of.
- A small **"Most connected"** list in the side panel when nothing is selected, filterable
  by the current filters (e.g. most connected in robotics).
- The time-lapse can show counts growing over the years.

Members can hide their stats from the public along with the rest of their profile; there is
no ranking page for *people*, to keep it friendly rather than competitive.

**Company stats and "Founder factories"**

Companies, unlike people, do get ranked; they enjoy it and it's the most shareable view.

| Stat | Meaning |
|---|---|
| **Alumni** | People on the map who worked there |
| **Founder factory score** | Companies founded by its alumni (direct spin-outs) |
| **Family size** | All companies descended from it, across generations (spin-outs of spin-outs) |

- Shown on every company card and in the Company family filter.
- A public **Founder factories** page: a sortable leaderboard (by score or family size,
  filterable by sector and era), each row opening that company's family on the map. This
  doubles as the **list view** for phones: companies and people as scannable lists.

**What visitors see about each person:** name, photo, headline (optional), companies and
roles, connections, LinkedIn link. **Never** email or private fields.

### 4.1c People view (one person at a time)

The company family tree answers "where did this company come from?". The people view
answers the same question for a person: who brought them in, who they brought in, and who
they worked beside. It uses the same grammar as the tree (one focus in the middle, history
on the left, what grew from it on the right), so nothing new has to be learned.

**Opening it.** "<Name>'s people view" on every person card, a **People** tab next to Family
tree / Timeline / List, and its own link: `/people/<person-slug>` (`/people` on its own is
still the whole-network map, §4.1b). Clicking any face re-centres on that person, with the
same breadcrumb and back-button behaviour as the tree.

**Layout**

| Column | Shows |
|---|---|
| **Hired by ←** | The people who hired this person, one card per company ("Hired at Aeryon Labs by DrMike, 2010"). |
| **Person (centre)** | Photo, headline, current company, and stats: hired N, co-founders N, colleagues N. "Show in the family tree" button. |
| **→ Hired** | The people this person hired, grouped by company, with faces and years. |

Below the three columns:

- **Career lanes.** One row per job (company, years). On each row sit the people who were
  there at the same time: first the ones they **worked closely with** (solid faces), then
  other colleagues whose years overlap (smaller faces, "+N more"). Hovering a face says how
  long they overlapped.
- **Hiring family.** Generations of hires down the line ("hired 4 people, who hired 9 more,
  who founded 2 companies"), shown as stacked rows of faces. This is the people version of
  Branches and feeds the "Roots of" stat (§4.1, stats).
- **How are we connected?** Pick another person and the shortest chain lights up, through
  hires, co-founders and worked-closely links ("You → hired by DrMike at Aeryon → worked
  closely with Ryan at Clearpath"). Colleague overlap is used only when no stronger link exists.
- **Narration sentence** at the top, like the tree ("Ryan was hired at Aeryon by DrMike, hired
  6 people at Clearpath, and worked closely with 4 people there.").

**Public vs members.** The public sees only confirmed hires and confirmed worked-closely
links, plus colleague overlap from public roles. Members also see suggestions dashed
(possible hires from the importer, unanswered prompts). Unclaimed profiles show name only.
The list view has a text version of the people view too, so it works with a screen reader.

**Two questions that fill it in.** The view is only as good as the hire and team links, and
LinkedIn PDFs don't contain them. So members get two short prompts:

1. **"Who hired you at <company>?"** It is asked on each role when it is added or imported,
   and again when a profile is claimed. The picker lists people who were at that company
   before the role started (founders first) and includes "add someone new" and "skip". The
   answer creates a hire, which the hirer is asked to confirm (§3). Importer possible-hire
   guesses are offered as the first choice but never saved without the answer.
2. **"Who did you work closely with at <company>?"** It is asked after the hire question.
   The picker lists the people whose years overlapped, so you can pick several or skip. Each
   pick is a worked-closely link that the other person confirms with one tap (in their
   notifications or the weekly email). Nobody is told that someone declined.

Both prompts can be answered later from `/me` and from the person's own people view
("Help complete your view"), and they never block anything.

### 4.1d Investors and funds: the rain

**Update 2026-12-21:** the separate Investors view (water cycle, fund cards, career seasons)
is dropped for now, because the ecosystem home page (§4.0) covers it. The rain stays
implicit, with no falling rain and no rain band: funds sit at the top of the ecosystem page,
and hovering one lights up the companies it backed. Capital types, investments and the
collection rules below still apply. The company card shows confirmed backers as a plain
"Backed by" row.

Decided 2026-12-20. Many investors are founders who sold a company and now back the next
ones. On the map they are the rain that lets the forest grow. The words *rain*, *Rain from*
and *Falls on* are used in the interface, with a drop and cloud icon. Blue is the colour of
capital and is used for nothing else.

**Which capital appears.** Waterloo funds, angel networks and programs always appear.
**Outside capital** (Felicis, HarbourVest, Toronto funds) appears only when it backs a
Waterloo-connected company (§3) *and* has someone from the Waterloo network as a partner.
It is labelled with its city, like outside employers.

**On the family tree**

- **Rain band:** a light blue band above the focus card, titled "Rain: who backed X".
  Confirmed backers are solid chips with the year. Members also see dashed chips for
  investors who sit on the board or advise the company (for example, "Randall Howard ·
  board"). The hover text names the funds they invest through and asks a founder which one
  backed the company. A board seat is never shown publicly as an investment.
- **Exits start the cycle:** a company with an exit shows "After the exit, N people went on
  to invest" under its Exit badge, linking to their funds.
- **"Its people now invest through":** drop chips on the company card (Vidyard → Garage
  Capital · 2).

**Fund page** (`/<fund-slug>`), using the same grammar as a company:

| Column | Shows |
|---|---|
| **Rain from ↑** | The Waterloo companies its people built (solid) or worked at |
| **Fund (centre)** | Type, city, partners as faces, "Who backed you?" call to action, links and logo from Goose enrichment (§4.9) |
| **Falls on ↓** | Confirmed investments; members also see dashed board-seat suggestions |

**Investors view.** It is a fifth tab, *Investors*, with a cloud icon.

- **The water cycle:** four counts (Build, Exit, Connect, Invest) with an arrow back to
  Build, plus a sentence such as "16 of the 17 investors here built companies first."
- **Funds and angel networks:** cards grouped by type. Each card shows city, faces and "Rain
  from Vidyard, BufferBox…".
- **Career seasons:** one row per person and three thin lanes over the years: amber for
  building, green for connecting, blue for investing.

**Person card.** It gets the same three-lane season strip and "Invests through" chips.

**Collecting investments.** LinkedIn shows who works at a fund, not what it backed, so:

1. **Founders, once:** a "Who backed you?" picker on the company page, listing funds on the
   map and allowing new ones. This is the main source.
2. **Fund partners:** a partner pastes or confirms the fund's public portfolio. Each entry
   becomes a suggestion for that company's founders to confirm.
3. **Goose:** Goose suggests investments from the fund's portfolio page, Crunchbase and news,
   as part of company enrichment (§4.9).
4. **The importer:** it flags capital roles from titles (General Partner, Managing Partner,
   Venture Partner, Principal, Investment Director, Angel, or "Capital", "Ventures" or "Fund"
   in the employer's name). It also suggests the capital type for an admin to confirm.
5. **Board and advisor seats:** members-only suggestions, never investments.

**Angels are opt-in.** A personal angel investment is stored only when the angel turns it on
and a founder confirms it. Until then nothing about it is shown to anyone, including members.

### 4.2 Invitation requests

A public form at `/join`:

- Full name
- Your LinkedIn profile URL
- Your email address
- The LinkedIn URL of an existing member who can vouch for you (picked from a
  type-ahead of members, or pasted)
- Optional: companies you founded, a short note
- Bot protection (reCAPTCHA Enterprise via Firebase App Check) and rate limiting

**Flow**

1. Request is saved as `pending`. The requester gets a "we got it" email.
2. The voucher gets an email: "Do you know <name>, and are they a Waterloo founder?"
   with **Yes, I vouch** / **No** buttons (one-click, signed link; no login needed, but if
   signed in it shows in their dashboard too).
3. On a *yes*, the request moves to the admin queue (or is auto-approved, see open
   question Q3).
4. On approval, the app creates (or links to an existing unclaimed) profile and emails the
   invitation: a one-time sign-in link.
5. On *no* or rejection, the requester gets a polite, non-specific decline.

Requests expire after 30 days without a vouch, with one reminder to the voucher at day 7.

### 4.3 Network (alumni) sign-up

The founder tier stays invitation-only. A second, open tier lets the people who connect
founders (early employees like Ryan and Pablo before they founded) add themselves.

- **Sign up** at `/network`: name, LinkedIn URL, email, and at least one job at a company
  already on the map (or a new company, which an admin reviews). Bot protection as in §4.2.
- If an unclaimed profile with the same LinkedIn URL exists, they claim it (with the email
  confirmed by sign-in link).
- **Each job they add is pending** until confirmed by a founder of that company, or by a
  confirmed coworker at that company (someone whose own job there is already confirmed). One
  confirmation is enough. Confirmers get a one-click email: "Did <name> work at <company>?"
  If no one can confirm within 30 days (e.g. no founder of that company is on the site), it
  goes to the admin queue.
- Pending jobs are visible only to the person and to moderators/admins; they never appear on
  the public map.
- **Promotion:** when a Network member founds a company, they request founder status; it
  follows the normal vouch + approve flow (§4.2) but skips re-entering their details.
- **v1 is profile-only.** Network members get no board and see no emails. (A separate
  alumni board is a later idea; see Q8.)
- Network members can hide themselves from the public map like anyone else.

**On the graph:** by default the public map shows founders and the links between them, plus
the Network people who sit on a hire path between two founders. A **"Show everyone"** toggle
reveals all confirmed Network members. Company bubbles include Network members only when
zoomed in or when a company is selected.

### 4.4 Sign-in and accounts

- **Passwordless email link** sign-in (Firebase Auth). Members type their email, click the
  link we send. No passwords to manage. Optional: "Sign in with Google" for members whose
  login email is a Google account.
- Only emails that belong to an approved founder or a Network member can sign in. Anyone
  else gets "this site is invitation-only" with links to `/join` and `/network`.
- A member can change their login email (with confirmation to both addresses).

### 4.5 Profile editing (members)

Every member (founder or Network) edits their own profile at `/me`.

**Visibility.** Each optional field has a visibility setting the person controls:

| Setting | Who sees it |
|---|---|
| **Public** | Anyone, on the public map, profile page, and embeds |
| **Founders** | Signed-in founder members only |
| **Only me** | Nobody else (kept for the person's own use, e.g. a draft) |

**Fields and default visibility** (all optional except name and login email):

| Group | Fields | Default |
|---|---|---|
| Basics | Name, headline (one line), photo, short bio (Markdown) | Public |
| Social links | LinkedIn, X/Twitter, Bluesky, Threads, Facebook, Instagram, GitHub, YouTube, Substack/blog, personal website, plus up to 5 custom labeled links. Shown as icons; URLs validated and normalized | Public |
| Contact | Contact email (defaults to the login email, can differ), phone, booking link (e.g. Calendly), "best way to reach me" note | Founders |
| Location | City / region | Founders |
| Open to | Advising, investing, co-founding, being hired, hiring | Founders |

- The **login email** itself is never public; it's shown to founders only if the person
  leaves "contact email" as their login email with Founders visibility.
- A **"View as…"** switch on `/me` previews the profile as the public, as a founder, and as
  a Network member sees it.
- A person can hide their whole profile from the public map (§6); field settings still
  apply for founders.
- **My companies**: add a company (pick existing or create), role (founder/employee), years,
  title.
- **People I hired**: pick a person (existing member, unclaimed profile, or add new by name
  + LinkedIn URL), at which company, year.
- **People who hired me**: same, reversed. Each role shows the "Who hired you here?"
  prompt until it is answered or skipped (§4.1c).
- **Worked closely with**: per role, pick people whose years overlapped (§4.1c); they confirm.
- **My co-founders**: implied by founder roles; shown and editable from the company page.
- **Open to**: optional tags (advising, investing, co-founding, being hired, hiring).
- **Company tags** (on company pages, editable by its founders): sector(s) and status.
- Live preview of how they appear on the graph.

Members can also edit **unclaimed profiles they created**, and **company pages** where they
are a founder. Admins can edit anything.

### 4.5b Import my history (seeding helper)

To make entering a career fast, a member can paste the text of their own LinkedIn
"Experience" section, or upload their LinkedIn profile PDF (LinkedIn → their profile →
**More → Save to PDF**). We never scrape LinkedIn; the file is read once and not kept. **Goose** turns it into a
list of proposed roles: company, title, founder/employee, start and end years. It matches
companies already on the map and proposes new ones. Nothing is saved until the member
reviews each row (edit, accept, or drop). Hire links ("who hired you") are still added by
hand, since they aren't in the text.

### 4.5c Company profiles

Every company on the map has its own profile page at `/c/<slug>` (public, and also the
side panel when a company is clicked on the map).

**Fields** (all optional except name):

| Group | Fields |
|---|---|
| Identity | Name, former names, logo, one-line description, longer "about" (Markdown) |
| Links | Website, LinkedIn company page, Wikipedia page, Crunchbase, X/Twitter, GitHub, press kit, plus up to 5 custom labeled links. Each shows with its icon; URLs are validated and normalized |
| Facts | Type (company, institution, fund, angel network, capital program or collective), acquisitions and renames (acquirer, year; editable list, §4.1), founded year, end year (closed or acquired; blank = active), HQ city (default Waterloo Region) and a Waterloo-area flag, sectors, status (active / acquired / IPO / closed), exit year, acquirer (link to another company on the map if it's there), peak headcount range. The timeline and kinship need founded and end years, so the importer and profile editing nudge for them |
| Story | "How it started": a short origin story written by its founders |
| People (derived) | Founders, alumni on the map, who hired whom there, and spin-outs (companies its alumni founded), with company stats (§4.1) |

**Who can edit:** any confirmed founder of the company can edit its profile; admins can
edit any company. Every edit is recorded (who, when, what changed) in a history visible to
the company's founders and admins, with one-click revert. If founders disagree, an admin
decides. A company with no founder on the site yet can be edited by the member who added it
until a founder joins, then by its founders.

**New companies** can be added by any founder member while editing their own roles; an
admin reviews ones added by Network members (§4.3).

### 4.6 Member directory

Members-only page: searchable list/grid of members with photo, name, companies, LinkedIn
link, contact details each person shared with founders (email, phone, booking link), and "member since". Export to CSV for admins only.

### 4.7 Message board

One shared board for founder members.

- Threads with a title and body (Markdown, links auto-linked, optional image).
- Replies, flat (one level), newest activity first.
- Reactions (+1) to keep noise down.
- Edit/delete own posts.
- **Moderation:** moderators and admins can hide/restore any post, lock a thread, and mute a
  member on the board for a set time. Every action is logged with a reason. A short code of
  conduct is pinned at the top. Members can **report** a post, which goes to the moderator
  queue alongside the AI host's flags.
- Notifications: per-member choice of *every post*, *daily digest* (default), or *none*.
  Every email has a one-click unsubscribe.

### 4.8 Admin console

**Layout (decided by DrMike 2026-12-21).** Plan: "Admin redesign: plan" (Claude Doc); clickable
prototype in the project's shared files (`ux-redesign/admin/`). A left sidebar with seven pages,
each with a count badge when something is waiting:

| Page | Contents |
|---|---|
| Home | To-do cards (research to review, requests to be added, changes not live, companies missing facts), what's live on the public map (companies, community organizations, people named, people counted), recent activity |
| Companies | A searchable table with filter chips (no founding year, no logo, not on public map). A row opens a side panel with every fact (founded, status, website, peak headcount, headquarters, logo, sources), its history (acquisitions, mergers, renames, added there), its people, its investors and an "On the public map" switch |
| People | **Everyone**: a table with filters (named, counted, hidden, claimed), a Named / Counted / Hidden switch per person ("Named" asks for a public, non-LinkedIn source unless the profile is claimed) and Send claim link. **Requests to be added**: the public map's "Add yourself" requests, one card each, with Invite to claim (creates a pre-filled profile and emails a claim link), Match to existing person, and Dismiss |
| Investors | Funds, angel networks and programs as a directory; each opens a side panel with the companies it backed and its people (replaces the forms on Companies) |
| Research | **Review**: one queue for every batch (Research API, uploaded file, LinkedIn PDF import), shown as Company · Fact · Now · Proposed · Source with a tick box per fact, plus a header select-all box that covers every fact in the batch, including rows not yet shown; "Approve ticked (N)" shows the true total; hand-edited facts are never overwritten unless "Overwrite" is ticked. **Add data**: Copy research brief (a ready-made prompt for a Claude research thread, listing the companies missing the ticked facts, plus the batch format and API address), Upload a research file, Import LinkedIn PDFs. **Research API**: how it works, keys, auto-approve |
| Publish | Live now → after publishing (the same four counts), the list of changes with where each came from, "Publish N changes", and a history of publishes |
| Settings | Admins, test email |

Rules:

- **Approving never publishes.** Approving changes the database; only Publish changes the live
  site. This includes Research API batches and keys set to auto-approve: their facts wait for
  Publish like everything else. A bar at the top of every page says "N changes aren't live yet".
- **Taking things off the map** is the "On the public map" switch on a company or person,
  then Publish.
- **No paid research buttons.** The in-app "Look up the next 10 companies" (website, founding
  year and logo lookups) and "Run Goose research" buttons are removed. Both called the paid
  Anthropic API. Research comes from Claude threads through the Research API instead. The server
  code may stay, switched off.
- **One home per job**: each action exists in one place, and shortcuts only link to it.
  Records are edited in side panels. Buttons say what they do and how many items they affect.
  There are no browser pop-ups: confirmations happen inline. One dark primary button per area,
  amber only for publishing, red only for removing access.
- Later, not in the first pass: "Leave out" on single changes at publish time, and "Roll back"
  to an earlier publish (needs each snapshot saved).

Also planned for the console:

- Invitation queue (pending, vouched, approved, rejected) with one-click approve/reject.
- Network job confirmations that timed out.
- Moderator queue: reported posts and AI flags (moderators see this too).
- AI host settings: on/off, which duties are enabled, its instructions, weekly cost.
- Merge duplicate people or companies.
- Resolve disputed links.
- Promote/demote admins, deactivate a member.
- Audit log of edits.
- Analytics dashboard (§4.8b).

### 4.8b Admin analytics dashboard

An admin-only page at `/admin/analytics` for seeing whether the network is growing.

**Principles**
- **Measure the growth loop, not page views:** invites sent, invites claimed, profiles
  completed, and how many new members each member brings in.
- **Privacy-friendly traffic stats:** a cookie-free tool (Plausible or Umami) instead of
  Google Analytics, so no cookie banner is needed and it fits PIPEDA.
- **Totals only:** a nightly job counts events from the database, so admins see trends, not
  any one person's clicks.
- **Locked down twice:** the page and the underlying stats are readable only by the admin
  role (checked in the app and in security rules).

**Dashboard**

| Section | Contents |
|---|---|
| Headline tiles | Members by tier, weekly and monthly active members, new sign-ups, claimed vs. unclaimed profiles |
| Growth funnel | Visited → signed up → completed profile → confirmed a job → invited someone |
| Viral loop | Taggings, invites sent and accepted, "Connect LinkedIn" and history-import use |
| Map engagement | Searches, path lookups, time-lapse plays, embed views by host site |
| Content | Board posts and replies, Goose conversations, profile and company edits |
| Top lists | Most-viewed companies and profiles, traffic sources |
| Controls | Date range, comparison with the previous period, CSV export |

### 4.9 AI host for the board

An AI account named **Goose** (shown with an "AI" badge on every post; Canadian, cheeky, and it flies in formation, like a network) that keeps
the board lively and tidy. It is built on Anthropic's Claude API and runs in our Cloud
Functions. Humans stay in charge: the AI **never deletes or hides anything on its own**
except obvious spam, and a moderator can undo that with one click.

| Duty | When | What it does |
|---|---|---|
| Welcome | A founder joins | Posts a short welcome that says who they are and how they connect to people already on the board (from the graph: "Ryan was hired at Aeryon by DrMike") |
| Conversation starters | Weekly (e.g. Monday 9:00 Toronto) | One question or prompt for the community, drawn from recent activity and the network (anniversaries, new spin-outs, a quiet company) |
| Thread summaries | A thread passes ~20 replies, or on request | A short "where this landed" summary at the top of the thread |
| `@goose` questions | A member mentions `@goose` | Answers questions about the network ("who from PixStream went on to found companies?") using read-only lookups on the graph data; says so when it doesn't know |
| Screening | Every new post and reply | Checks against the code of conduct. Clear spam is hidden at once and flagged; anything borderline is left visible and flagged for a moderator with a one-line reason |
| Digest | Daily, with the email digest | Writes the short intro paragraph for the digest email |

**Company profile enrichment** (a Goose duty that works on company data, not the board)

Goose fills in company profiles so founders don't have to start from a blank page. It
runs when a company is added (including by the importer), on request from a company
profile ("Ask Goose to fill this in"), and as a monthly sweep of profiles with gaps.

| Finds | How |
|---|---|
| Website, LinkedIn page, Wikipedia, Crunchbase links | Web search, then checks that each page is really this company (name, city, founders, years) |
| Logo | Taken from the company's own website or its Wikipedia page, copied into our Storage (never hot-linked), resized like photos |
| Founded and end years, status | Company site, Wikipedia, Crunchbase, news |
| Acquisitions and renames | The same sources, adding to the importer's suggestions (§4.1) |
| Defunct companies | Wikipedia and the Wayback Machine (archived copies of the old website) |

- Every finding is a **suggestion**, shown with its source link to a founder of that company
  or an admin, who accepts, edits or rejects it. Nothing goes on the public map until then.
  When no founder is on the site, admins review.
- Goose says how sure it is and never guesses: if two companies share a name, it asks.
- Uses web search and fetch tools through the Claude API, under the same monthly budget.

**Guardrails**

- Clearly labeled as AI everywhere; members can mute it.
- Read-only access to public graph data and board posts. It never sees email addresses,
  join requests, or admin data. For company enrichment it can also search and read the
  public web, and it only writes suggestions, never live profile data.
- Admins can turn each duty on or off, and edit its instructions, from the admin console.
- Spending cap: a monthly budget in the function (and a billing alert on the Anthropic
  account); if reached, it pauses and tells the admins.
- The privacy page says that board posts are processed by an AI provider (Anthropic) for
  moderation and hosting.

### 4.10 Embeddable map

A live, read-only copy of the public map that other sites can drop into a page with one
line of code, like a YouTube embed.

- An **"Embed"** button on any public map view (e.g. "everything that came out of PixStream",
  "robotics founders since 2010") gives a short snippet to paste.
- Shows only public data: names, photos, LinkedIn links, companies, and the graph. Never
  emails, the board, unconfirmed links, or members-only tags.
- **Live**: updates as members update their profiles. Carries a small "Powered by Waterloo
  Roots · join the network" link.
- The host site can choose the preset view and filters, a light/dark theme, and whether the
  time-lapse autoplays.
- Opt-outs apply everywhere: anyone hidden from the public map is hidden from every embed,
  and people not yet on the site show as name only.
- Uses: Communitech, Velocity, UW, Laurier and local VCs showing ecosystem growth; a company
  showing its own family tree on its careers page ("our alumni founded 12 companies").
- Admins can see which sites embed the map and block one if needed.

## 5. Photos and LinkedIn

LinkedIn does not allow scraping profile pages, and LinkedIn photo URLs are signed links that
expire, so we cannot reliably hot-link photos from a LinkedIn URL. Options:

1. **"Connect LinkedIn" button** (planned, Phase 6b) using LinkedIn's official *Sign In with
   LinkedIn using OpenID Connect*. With the member's consent it returns their **name,
   email, and profile photo**. We copy the photo into our storage (LinkedIn's photo links
   expire) and mark the profile "LinkedIn connected". It is a one-time connect from the
   profile page, not a login method; members still sign in by email link.
   - What it does **not** give: the public profile URL or work history. LinkedIn's API
     doesn't offer those to apps like ours, and scraping is against LinkedIn's terms. So the
     member still pastes their profile URL, and we show a warning if the connected name
     doesn't match the name on the profile.
2. **Member uploads a photo** (crop to circle in the browser), for anyone who'd rather not
   connect LinkedIn.
3. Unclaimed profiles get an initials avatar until the person joins.

**Work history** comes from the member, not from LinkedIn: they paste their Experience
section, or upload the PDF that LinkedIn's **"More → Save to PDF"** creates, and Goose
proposes roles for them to confirm (§4.5b).

The LinkedIn **profile URL** is stored as entered, normalized
(`https://www.linkedin.com/in/<handle>`), and used as the natural unique key for a person, so
two members adding "Marc Morin" with the same URL become one node.

## 6. Privacy and trust

- Public data: name, photo, headline, LinkedIn URL, company roles, hire links, and any profile field a person set to "Public" (by default bio and social links).
- Founder members only: any profile field a person set to "Founders" (by default contact email, phone, location, "Open to"), the message board, unconfirmed links, who-added-what.
- Network members: their own pending jobs; nothing about other people beyond the public map.
- Admin-only: invitation request details, audit log.
- Unclaimed profiles are of people who have not consented. Default: show them publicly as
  **name + LinkedIn link + initials avatar only**, and give anyone a "This is me, remove /
  claim" link. (See Q2.)
- Investments never show amounts, rounds or valuations. Personal angel investments are
  stored and shown only when the angel opts in and a founder confirms (§4.1d).
- A member can hide themselves from the public graph (they still appear to members).
- Account deletion removes the profile; links they appear in are kept but anonymized to
  "A Waterloo founder" unless the other party is also gone.
- A short privacy page and terms page at launch. PIPEDA (Canada) applies: say what we
  collect, why, and how to get it removed.

## 7. Non-goals (v1)

- No direct messages between members (email does that).
- No multiple boards or channels (an alumni board for Network members is a later idea).
- The AI host does not take admin actions (approve, ban, edit profiles).
- No job board, events, or investor features.
- No native mobile app (the site is responsive).
- No automated LinkedIn scraping.

## 8. Questions and decisions

| # | Question | Decision, or default while open |
|---|---|---|
| Q1 | Who counts as a "Waterloo founder"? Founded in Waterloo Region, or UW/WLU alumni founding anywhere, or worked at a Waterloo startup? | **Decided:** founded or co-founded a tech company based in Waterloo Region |
| Q2 | Show unclaimed profiles (non-members) publicly? | **Decided:** yes, as name + LinkedIn only, with a removal link |
| Q3 | Is one voucher's *yes* enough, or does an admin approve every request too? | **Decided:** voucher yes + admin approve (switchable to auto-approve later) |
| Q4 | Can non-founders who were hired (e.g. early employees who never founded) appear? | **Decided:** yes, via the Network tier (§4.3) |
| Q5 | Domain name? | Candidate: `waterlooroots.ca` (availability not yet checked). Use the free `waterlooroots.web.app` until a domain is bought |
| Q6 | Which address should emails come from? | **Decided:** `hello@<your domain>` once a domain exists |
| Q7 | Site name for the header? | **Decided:** **Waterloo Roots** |
| Q8 | Should Network members get anything social (their own board, see each other's emails)? | **Decided:** profile-only in v1 |
| Q9 | Who can confirm a Network member's job? | **Decided:** a founder of that company, or a confirmed coworker there; admin as fallback |
| Q10 | AI host name and personality? | **Decided:** **Goose**: charismatic, Canadian, friendly and brief, Waterloo-proud, never salesy |
| Q11 | Should "Open to" tags be visible to the public, or only to members? | **Decided:** members only; each person can choose to make theirs public |
| Q12 | Message board filters? | **Decided:** topic tags, threads I follow, mentions of me, posts by people in my network |
