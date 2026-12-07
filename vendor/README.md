# Vendored libraries

These are copied in unmodified, so the app runs offline and needs no build step.

| File | Package | Version | License | Used by |
| --- | --- | --- | --- | --- |
| `qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | 1.5.2 | MIT (header in file) | Scouting sheet: draws transfer QR codes |
| `jsQR.js` | [jsQR](https://github.com/cozmo/jsQR) | 1.4.0 | Apache-2.0 (`jsQR.LICENSE`) | Master list: reads QR codes from the camera |

To update, `npm install qrcode-generator jsqr` in a scratch folder and copy `qrcode-generator/qrcode.js` and `jsqr/dist/jsQR.js` here. Then bump `CACHE_VERSION` in `sw.js`.
