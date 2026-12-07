/* QR transfer format for moving saved entries between phones offline.

   Entries are JSON, compressed (deflate-raw) when the browser supports it,
   base64url-encoded, and split into parts small enough to scan reliably
   off a phone screen. Each QR code holds one part:

     BZ1|<session>|<part>|<total>|<d or j>|<data>

   "d" = deflate-compressed JSON, "j" = plain JSON. The scanner collects
   parts in any order and decodes once it has all of them. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ScoutTransfer = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var PREFIX = "BZ1";
  var PART_SIZE = 380; // characters of data per QR code (about version 13, ECC L)
  var MAX_PARTS = 400;

  function bytesToBase64Url(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function base64UrlToBytes(text) {
    var b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function canCompress() {
    return typeof CompressionStream === "function" && typeof DecompressionStream === "function";
  }

  function pipeThrough(bytes, transform) {
    var stream = new Blob([bytes]).stream().pipeThrough(transform);
    return new Response(stream).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
  }

  function encodeEntries(entries, options) {
    var json = JSON.stringify({ v: 1, entries: entries });
    var raw = new TextEncoder().encode(json);
    var compress = !(options && options.compress === false) && canCompress();
    if (!compress) return Promise.resolve({ flag: "j", data: bytesToBase64Url(raw) });
    return pipeThrough(raw, new CompressionStream("deflate-raw"))
      .then(function (z) { return { flag: "d", data: bytesToBase64Url(z) }; })
      .catch(function () { return { flag: "j", data: bytesToBase64Url(raw) }; });
  }

  function decodeEntries(flag, data) {
    var bytes = base64UrlToBytes(data);
    var textPromise;
    if (flag === "d") {
      if (!canCompress()) return Promise.reject(new Error("This browser cannot decompress the transfer."));
      textPromise = pipeThrough(bytes, new DecompressionStream("deflate-raw"))
        .then(function (out) { return new TextDecoder().decode(out); });
    } else {
      textPromise = Promise.resolve(new TextDecoder().decode(bytes));
    }
    return textPromise.then(function (text) {
      var payload = JSON.parse(text);
      if (!payload || payload.v !== 1 || !Array.isArray(payload.entries)) {
        throw new Error("Transfer did not contain scouting entries.");
      }
      return payload.entries;
    });
  }

  function randomSession(random) {
    var rand = random || Math.random;
    var s = "";
    for (var i = 0; i < 6; i++) s += Math.floor(rand() * 36).toString(36);
    return s;
  }

  function splitParts(encoded, session, partSize) {
    var size = partSize || PART_SIZE;
    var total = Math.max(1, Math.ceil(encoded.data.length / size));
    if (total > MAX_PARTS) throw new Error("Too much data for a QR transfer. Send fewer entries at a time.");
    var parts = [];
    for (var i = 0; i < total; i++) {
      parts.push([PREFIX, session, i + 1, total, encoded.flag, encoded.data.slice(i * size, (i + 1) * size)].join("|"));
    }
    return parts;
  }

  // entries -> Promise<string[]> (one string per QR code)
  function entriesToParts(entries, options) {
    var opts = options || {};
    return encodeEntries(entries, opts).then(function (encoded) {
      return splitParts(encoded, opts.session || randomSession(), opts.partSize);
    });
  }

  function parsePart(text) {
    if (typeof text !== "string") return null;
    var bits = text.trim().split("|");
    if (bits.length !== 6 || bits[0] !== PREFIX) return null;
    var index = Number(bits[2]);
    var total = Number(bits[3]);
    if (!/^[a-z0-9]{1,12}$/.test(bits[1])) return null;
    if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || total < 1 || index > total || total > MAX_PARTS) return null;
    if (bits[4] !== "d" && bits[4] !== "j") return null;
    if (!/^[A-Za-z0-9_-]+$/.test(bits[5])) return null;
    return { session: bits[1], index: index, total: total, flag: bits[4], data: bits[5] };
  }

  // Collects scanned parts. add() returns one of:
  //   { status: "invalid" }                          not a BIOBUZZ code
  //   { status: "progress", have, total, session }    new part, more needed
  //   { status: "repeat", have, total, session }      part already scanned
  //   { status: "complete", flag, data, session }     all parts in
  //   { status: "done-already", session }             transfer already finished
  function createAssembler() {
    var sessions = {};
    return {
      add: function (text) {
        var p = parsePart(text);
        if (!p) return { status: "invalid" };
        var s = sessions[p.session];
        if (!s) s = sessions[p.session] = { total: p.total, flag: p.flag, parts: {}, count: 0, done: false };
        if (s.done) return { status: "done-already", session: p.session };
        if (s.total !== p.total || s.flag !== p.flag) return { status: "invalid" };
        var isNew = !Object.prototype.hasOwnProperty.call(s.parts, p.index);
        if (isNew) { s.parts[p.index] = p.data; s.count++; }
        if (s.count < s.total) {
          return { status: isNew ? "progress" : "repeat", have: s.count, total: s.total, session: p.session };
        }
        s.done = true;
        var data = "";
        for (var i = 1; i <= s.total; i++) data += s.parts[i];
        s.parts = {};
        return { status: "complete", flag: s.flag, data: data, total: s.total, session: p.session };
      },
      // Lets a failed decode be scanned again from the start.
      forget: function (session) { delete sessions[session]; }
    };
  }

  return {
    PREFIX: PREFIX,
    PART_SIZE: PART_SIZE,
    encodeEntries: encodeEntries,
    decodeEntries: decodeEntries,
    entriesToParts: entriesToParts,
    splitParts: splitParts,
    parsePart: parsePart,
    createAssembler: createAssembler,
    randomSession: randomSession
  };
});
