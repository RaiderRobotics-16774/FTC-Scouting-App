"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f));

function pngSize(file) {
  const b = read(file);
  assert.equal(b.slice(1, 4).toString(), "PNG", file + " is not a PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test("manifest is installable: name, start_url, display, and 192/512 icons", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  assert.ok(m.name && m.short_name);
  assert.equal(m.display, "standalone");
  assert.ok(fs.existsSync(path.join(root, m.start_url)));
  for (const purpose of ["any", "maskable"]) {
    for (const size of [192, 512]) {
      const icon = m.icons.find((i) => i.purpose === purpose && i.sizes === `${size}x${size}`);
      assert.ok(icon, `missing ${purpose} ${size}px icon`);
      assert.deepEqual(pngSize(icon.src), [size, size], icon.src);
    }
  }
});

test("every file the service worker caches exists", () => {
  const sw = read("sw.js").toString();
  const list = sw.match(/var ASSETS = \[([\s\S]*?)\];/)[1].match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
  for (const f of list) {
    if (f === "./") continue;
    assert.ok(fs.existsSync(path.join(root, f)), "sw.js caches missing file " + f);
  }
  // Everything both pages load should be cached for offline use.
  for (const page of ["index.html", "master.html"]) {
    const html = read(page).toString();
    const refs = [...html.matchAll(/(?:src|href)="([^"#:]+\.(?:js|css|png|svg|webmanifest))"/g)].map((m) => m[1]);
    for (const r of refs) assert.ok(list.includes(r), `${page} loads ${r} but sw.js doesn't cache it`);
  }
});

test("apple touch icon and favicon have the expected sizes", () => {
  assert.deepEqual(pngSize("icons/apple-touch-icon.png"), [180, 180]);
  assert.deepEqual(pngSize("icons/favicon-32.png"), [32, 32]);
});
