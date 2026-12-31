---
name: moa-add-page
description: Write a new MDX report page into a project on the local MOA hub (default port 5001) — front-matter exports, sidebar group/order, the built-in shared components (Stats, DataTable, Checks, Issues, Timeline, Progress, Callout, Badge, Lessons, Rules, MediaGrid), slide decks (Deck, Slide), maps of places (PlaceMap), 3D models to turn (Model3D) and calendars (Calendar), media placement, and mobile-safe layout. Use when asked to add a page/report/doc to moa or the hub (모아에 문서·리포트·페이지 추가), to make slides or a presentation in moa (슬라이드·발표 자료), to put places on a map — listings, restaurants, a trip (지도·매물 지도·맛집 지도·여행 지도), to lay out dates on a calendar — a plan, a schedule (달력·일정표·계획), to write up results as an mdx report, or to update an existing hub document.
---

# Add a document (.mdx) to the MOA hub

`<hub root>` below means the directory where MOA runs — the checkout containing `registry.json` and `projects/`, commonly a folder named `moa`. If you don't know where it is, ask the user or check what's serving port 5001 (`lsof -i :5001`).

One **top-level `.mdx` file in a project folder** is one page
(`/p/<slug>/<filename>`). Saving the file auto-refreshes any open browser within a few seconds — no server restart needed.

If the project doesn't exist yet, create it first with the `moa-add-project` skill.

## Where to write

```bash
ls -l <hub root>/projects/<slug>     # if it's a symlink, the arrow shows the target
realpath <hub root>/projects/<slug>  # absolute path of the target
```

For a registered external project, write **directly into the target folder** (writing through the symlink gives the same result).
Files in subfolders are not collected — always the top level of that folder.

## Document skeleton

```mdx
export const title = 'Document title'
export const group = 'Sidebar group'
export const order = 10
export const date = '2026-08-31'

# Document title

Body…
```

- The top meta exports must be **literals only**. The sidebar index reads them with a regex, so variables, templates, and expressions are not picked up
  (`export const order = 10` works; `export const order = N + 1` does not)
- The sidebar groups by `group` and sorts by `order` ascending within each group (missing → 99 → title order).
  If an admin has dragged the project's groups into an order (`registry.json` `groupOrder`), those groups
  come first and a new group follows them, by `order`. Likewise, if an admin has dragged the pages of a group
  into an order (`registry.json` `pageOrder`), those pages come first and a new page follows them, by `order`. Each reader's pinned pages (`pins.json`) also show
  in their own Pinned group above all groups; a pin goes by the file name, so renaming a file unpins it
- An admin can rename a page or move it to another group, a new group, or out of its group from the sidebar (the
  row's right-click menu or F2, or a drag). That menu also opens the page in a new tab or window and copies its link; Shift + right
  click still gives the browser's own menu.
  That rewrites the `title` / `group` literal in the file, so read the page again before you rewrite it — a page
  written from a stale copy puts the old title and group back
- An admin can also archive a page or a whole group from the sidebar (its menu): the file stays and still opens, it is
  only listed under Archived at the end of the sidebar (`registry.json` `archived[slug]`, by file and group name).
  Don't delete or move pages to tidy a sidebar — archiving is what that is for
- `date` is `YYYY-MM-DD`. The project card's "updated" value is the latest `date` across its documents
- The filename is the URL slug — English kebab-case recommended

## Shared components (no import needed — injected globally via MDXProvider)

`Stats` `DataTable` `Checks` `Issues` `Timeline` `Progress` `Callout` `Badge` `Lessons` `Rules` `MediaGrid` `Updated` `FooterNote`

```mdx
<Stats items={[{ label: 'Done', value: '2:30.4', sub: '27 clips' }, { label: 'Cost', value: '$120', accent: true }]} />

<DataTable cols={['Phase','Clips','Cost']} rows={[['P1','4','$10'],['Total','17','$42']]} note="※ footnote" />

<Checks items={['✅ Completed item', 'Not done yet']} />

<Issues items={[{ sev: 'high', t: 'Title', d: 'Description' }]} />     {/* sev: high | warn | done */}
<Timeline items={[{ d: '08-31', t: 'Task', accent: true, now: true }]} />
<Progress label="Progress" value={62} sub="17 of 27" />
<Callout type="warn" title="Caution">Body</Callout>                     {/* type: info | warn | success | danger */}
<Badge tone="live">In progress</Badge>                                  {/* tone: live | wait | done | muted */}
<Lessons keep={[{ t:'', d:'' }]} fix={[{ t:'', d:'', fix:'' }]} />
<Rules items={[{ no: 'R1', t: 'Rule', d: 'Description' }]} />
<MediaGrid cols={3} items={[{ src:'/<slug>/still-01.png', cap:'Shot 1' }, { src:'/<slug>/clip.mp4', cap:'Clip', video:true }]} />
<Updated at="2026-08-31" />
<FooterNote>Footer note</FooterNote>
```

Full catalog with live-rendered examples: `projects/guide/components.mdx` (in the browser at `/p/guide/components`).

### Slide decks (`Deck` · `Slide` · `Notes` · `SlideGrid` · `SlideChecklist`)

When asked for slides, a deck or a presentation, write them as a document — no HTML deck, no build step:

```mdx
<Deck title="Week 2" footer="Course · Week 2">

<Slide layout="cover" kicker="Course · 2026" title={'Line one\nLine two'} sub="Subtitle" image="/<slug>/cover.jpg" />

<Slide kicker="Part 1" title="Title" sub="Subtitle" tag="Easy" tone="success" time="5:00–8:00">

- Markdown body

<SlideGrid items={[{ src: '/<slug>/a.jpg', label: 'A', sub: 'note', tone: 'success' }, { src: '/<slug>/b.jpg', label: 'B' }]} />

<Notes>
What to say.
</Notes>
</Slide>

<Slide layout="split" title="Exercise" timer={4} image="/<slug>/expected.jpg" cap="Expected result">

Steps for the exercise.

</Slide>

</Deck>
```

- One `<Slide>` block is one slide; leave blank lines inside it so the Markdown is read as Markdown
- Layouts: `default` · `split` · `cover` · `section` · `statement`. Tones: `accent` · `success` · `warning` · `danger` · `info` · `muted`
- The canvas is a fixed 960 × 540 page: keep a slide to a title, a short body and one grid or picture.
  Leave out `cols` on `SlideGrid` and it picks the column count that makes the pictures largest
- Full reference and keys: `projects/guide/slides.mdx` (`/p/guide/slides`)

### Maps (`PlaceMap`)

When asked for a map of places — listings, restaurants, a trip — give `<PlaceMap>` the places as data; there is no
map library or key to set up:

```mdx
<PlaceMap data={{
  title: 'Lunch near the office',
  locale: 'ko',
  legend: [{ id: 'noodles', label: 'Noodles', tone: 'accent' }, { id: 'rice', label: 'Rice', tone: 'info' }],
  filters: [{ label: 'Kind', field: 'group' }, { label: 'Price', field: 'price', options: [{ label: 'Under ₩10,000', max: 10000 }, { label: '₩10,000+', min: 10000 }] }],
  sorts: [{ label: 'Cheapest', field: 'price' }, { label: 'Best rated', field: 'rating', desc: true }],
  items: [
    { id: 'a', title: 'Noodle bar', lat: 37.5665, lon: 126.978, group: 'noodles', pin: 'Noodle bar', price: 9000, rating: 4.6,
      photos: ['/<slug>/noodles.jpg'], info: [{ label: 'Price', value: '₩9,000' }], links: [{ label: 'Map', href: 'https://www.openstreetmap.org/' }] },
  ],
}} />
```

- `locale: 'ko'` puts the component's own words in Korean (English by default)
- A pin is a label (`pin: 'Name'`) or a price tag (`pin: { tab, main, sub, badge }`); crowded pins merge into numbered bubbles
- Filters are chips over the map and the list (options match by `value`, `values`, `min`/`max`, `missing`; `days: true`
  counts a date from today). A pin or a card opens a full-screen view with the place's photos, `info` rows, `note` and `links`
- For a big map, write the data as JSON next to the page (`../src/places.json`) and `import` it
- Full reference and live examples: `projects/guide/maps.mdx` (`/p/guide/maps`)

### 3D models (`Model3D`)

When asked to show a 3D model the reader can turn (3D 모델 · 돌려 보기 · 단면), save it as a glTF binary in
`public/<slug>/` and give `<Model3D>` the path; there is no library to set up:

```mdx
<Model3D src="/<slug>/pump.glb" title="Pump" locale="ko" ratio="4/3"
  views={[{ label: 'Whole' }, { label: 'Inlet', az: -30, el: 10, at: [0, 12, 8], span: 20 }]}
  parts={[{ label: 'Cover', nodes: ['cover'] }]}
  labels={[{ title: 'Inlet', sub: '6 mm', at: [0, 12, 8], tone: 'accent', node: 'body' }]} />
```

- The file is `.glb`, Y up with the front towards +Z (`up="z"` for a Z-up CAD or print file), plain — not Draco or
  meshopt. Keep it near 100,000 triangles (about 2 MB) or less; node names in the file are what `parts` hide
- `views` fly the camera (`at` = the point to look at, `span` = how tall an area to show, both in the file's units);
  the first view is where the model starts. `labels` are numbered points with a list under the model
- `locale: 'ko'` puts the component's own words in Korean. For many labels, keep them in `../src/<name>.json`
- Full reference and a live example: `projects/guide/models.mdx` (`/p/guide/models`)

### Calendars (`Calendar`)

When asked for a calendar, a schedule or a plan by date (달력 · 일정표 · 계획), give `<Calendar>` the events; don't build a
grid by hand:

```mdx
<Calendar locale="ko" holidays="kr"
  kinds={[{ id: 'key', label: 'Launch', tone: 'accent', solid: true }, { id: 'work', label: 'Work', tone: 'info' }]}
  anchors={[{ id: 'launch', label: 'Launch day', date: '2027-02-03', min: '2027-01-25' }]}
  events={[
    { start: '2027-01-04', end: { from: 'launch', day: -1 }, title: 'Build', kind: 'work' },
    { from: 'launch', title: 'Launch', kind: 'key', detail: 'Goes live at 10:00.' },
    { from: 'launch', day: 14, title: 'Review', kind: 'work', tentative: true, workday: true },
  ]} />
```

- An event is a day (`date`), a range (`start`–`end`, both included) or a distance from an anchor (`from`, `day`, `days`).
  Dates are `YYYY-MM-DD`; one that does not exist is named under the calendar
- Give events hung on a movable day as distances, not dates, so moving the anchor moves them all. Moving it changes only the
  reader's screen: when the plan itself changes, change the anchor's `date` in the file
- `short` is the name on a phone (four or five letters fit); `detail` shows in the list under the grid
- Full reference and live examples: `projects/guide/calendar.mdx` (`/p/guide/calendar`)

Markdown tables (GFM) work too, and tables are automatically wrapped in a horizontal scroll box.

## Project-local components

Put them in `../src/*.jsx` next to the document and import them by relative path. **The only dependency is `react`** — no other npm packages can be imported.
JSON imports and relative-path imports work as-is (bundled with esbuild at request time).

## Media

Put files in `<hub root>/public/<slug>/` and reference them from the document by absolute path `/<slug>/filename`.
`public/` is untracked by git, so project media can't be committed by accident.

## Mobile (phone viewport 390px, content 350px)

**Fixed px lower bounds** in inline-style grid/flex push the page sideways. Cap only the upper bound:

- `minmax(380px, …)` → `minmax(min(380px, 100%), 1fr)`
- `minWidth: 380` → `minWidth: 'min(380px, 100%)'`
- fixed 3 columns `230px 1fr 74px` → `minmax(0, min(230px, 40%)) minmax(0, 1fr) 56px`

## Content rules

- Numbers must be **measured only**. Label estimates as estimates, and state clearly in the document when data is demo/fake
- Don't fill in things that don't exist as if they do — write "not verified" for anything you couldn't verify

## Verify — without a browser

Even when the server is locked behind owner login and curl gets 401, you can run the index and compile directly:

```bash
cd <hub root>
node --input-type=module -e '
import { buildIndex } from "<hub root>/lib/content.mjs";
import { bundleDoc } from "<hub root>/lib/bundle.mjs";
const p = buildIndex().projects.find(p => p.slug === "<slug>");
console.log(JSON.stringify(p.docs, null, 2));                       // did the meta get picked up?
const r = await bundleDoc("<absolute path to document>.mdx");
console.log(r.error ? "ERROR: " + r.error : "compile ok " + r.code.length + "B");
'
```

If `docs[]` shows the expected title/group/order/date and the compile passes, you're done.
View at `http://localhost:5001/p/<slug>/<document filename>`.
If the compile breaks, only that document shows an error — the hub stays up.
