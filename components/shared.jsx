'use client'

// Public MDX API. Keep names and props stable for registered and external reports.
export {
  Updated, Stats, DataTable, Issues, Lessons, Rules, Timeline, Checks,
  FooterNote, Callout, Progress, Badge, Figure, MediaGrid, MarkdownTable as table,
} from './report/index.jsx'
// Slide decks: <Deck> with <Slide>s (and <Notes>, <SlideGrid>, <SlideChecklist> inside them).
export { Deck, Slide, Notes, SlideGrid, SlideChecklist } from './report/deck.jsx'
// Places on a map — pins, filter chips, a sorted list and a full-screen view with photos.
export { PlaceMap } from './report/map.jsx'
// A 3D model the reader turns, zooms and takes apart — views, parts and numbered labels come from the page.
export { Model3D } from './report/model3d.jsx'
// A month grid with the page's events as bars and a dated list under it — a plan's dates can hang on one movable day.
export { Calendar } from './report/calendar.jsx'
// Every image in a document is click-to-zoom, including plain Markdown ones.
export { ZoomableImage as img } from './report/lightbox.jsx'
