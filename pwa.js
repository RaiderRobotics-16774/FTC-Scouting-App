/* Progressive web app support shared by both pages: registers the offline
   service worker and shows an "Install app" button when installing is possible. */
(function () {
  "use strict";

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(function () { /* offline cache is optional */ });
  }

  var button = document.getElementById("install-btn");
  if (!button) return;

  var standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (standalone) return; // already running as an installed app

  // iPhones and iPads never fire beforeinstallprompt; installing is a Safari menu step.
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  var deferredPrompt = null;

  window.addEventListener("beforeinstallprompt", function (evt) {
    evt.preventDefault();
    deferredPrompt = evt;
    button.hidden = false;
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    button.hidden = true;
  });

  if (isIOS) button.hidden = false;

  button.addEventListener("click", function () {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () {
        deferredPrompt = null;
        button.hidden = true;
      });
    } else if (isIOS) {
      window.alert("To install BIOBUZZ Scouting:\n\n1. Tap the Share button in Safari.\n2. Tap \"Add to Home Screen\".\n3. Tap Add.");
    }
  });
})();
