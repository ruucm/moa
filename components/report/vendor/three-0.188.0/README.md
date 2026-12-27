# three.js r188 (vendored for `<Model3D>`)

`components/report/model3d.jsx` loads `three.moa.min.js` with a dynamic `import()`, so Next bundles it with the
app: 3D models work on every page, shared links included, without a CDN or an npm dependency. It loads only on a
page that shows a model, when the viewer comes near the screen.

- Source: `https://registry.npmjs.org/three/-/three-0.188.0.tgz`
- Integrity (npm registry `dist.integrity`, checked on download):
  `sha512-GaivmqgAanchd5Jcw3qV2BY6HwWjkJsYDIuG7MHFNAiVFqrJJjgUtZR+wfCNNIfoWb7pFGcI5nywzfeyvCamYg==`
- `entry.js` — the names the viewer uses: the renderer, the scene and camera classes, `GLTFLoader`
  (`examples/jsm/loaders/GLTFLoader.js`) and `RoomEnvironment` (`examples/jsm/environments/RoomEnvironment.js`).
- `three.moa.min.js` — `entry.js` bundled into one ES module by the repo's own esbuild (0.28.2). The package
  ships no minified build any more, and unminified it is 2.2 MB before the loader; bundled from the entry it is
  638 KB (160 KB gzipped). Nothing in three.js is edited.
- `LICENSE` — three.js's MIT license, unchanged.

To rebuild or upgrade: download the tarball, compare its `dist.integrity`, unpack it as `node_modules/three` in an
empty folder, copy `entry.js` beside it, and run

```bash
node_modules/esbuild/bin/esbuild entry.js --bundle --minify --format=esm --target=es2020 \
  --legal-comments=none --outfile=three.moa.min.js      # esbuild from this repo's node_modules
```

then rename this folder to the new version and update the import in `model3d.jsx`. Draco, meshopt and KTX2 files
need decoders that are not bundled: export plain `.glb`.
