# Leaflet 1.9.4 (vendored for `<PlaceMap>`)

`components/report/map.jsx` loads these files with a dynamic `import()`, so Next bundles them with the
app: maps work on every page, shared links included, without a CDN or an npm dependency.

- Source: `https://registry.npmjs.org/leaflet/-/leaflet-1.9.4.tgz`
- Integrity (npm registry `dist.integrity`, checked on download):
  `sha512-nxS1ynzJOmOlHp+iL3FyWqK89GtNL8U8rvlMOsQdTTssxZwCXh8N2NB3GDQOL+YR3XnWyZAxwQixURb+FA74PA==`
- `leaflet-src.esm.js` — `dist/leaflet-src.esm.js` with its last line (`//# sourceMappingURL=…`) removed.
- `leaflet.css.js` — `dist/leaflet.css` as an exported string, without the three `background-image` rules
  that point at Leaflet's marker and layer-control pictures (not shipped, not used).
- `LICENSE` — Leaflet's BSD-2-Clause license, unchanged.

To upgrade, download the new tarball, compare its `dist.integrity`, and redo the two edits above.
