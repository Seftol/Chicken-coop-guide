/* Hover and keyboard previews for internal links. No network beyond this site. */
(function () {
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  var popup = null;
  var cache = null;
  var active = null;
  var hideTimer = 0;

  function basePath() {
    var parts = window.location.pathname.split("/").filter(Boolean);
    if (!parts.length) return "";
    if (parts[0] === "Chicken-coop-guide") return "/Chicken-coop-guide";
    return "";
  }

  function publicPath(href) {
    var url;
    try {
      url = new URL(href, window.location.href);
    } catch (err) {
      return null;
    }
    if (url.origin !== window.location.origin) return null;
    var path = url.pathname;
    var base = basePath();
    if (base && (path === base || path.indexOf(base + "/") === 0)) {
      path = path.slice(base.length) || "/";
    }
    if (path.length > 1 && path.charAt(path.length - 1) !== "/" && path.indexOf(".html") === -1) {
      path += "/";
    }
    return path;
  }

  function ensurePopup() {
    if (popup) return popup;
    popup = document.createElement("div");
    popup.className = "link-preview";
    popup.id = "link-preview";
    popup.hidden = true;
    popup.setAttribute("role", "tooltip");
    document.body.appendChild(popup);
    return popup;
  }

  function loadIndex() {
    if (cache) return Promise.resolve(cache);
    var src = basePath() + "/assets/previews.json";
    return fetch(src)
      .then(function (response) {
        if (!response.ok) throw new Error("preview index");
        return response.json();
      })
      .then(function (data) {
        cache = data;
        return cache;
      })
      .catch(function () {
        cache = {};
        return cache;
      });
  }

  function place(link) {
    var box = ensurePopup();
    var rect = link.getBoundingClientRect();
    var top = window.scrollY + rect.bottom + 8;
    var left = window.scrollX + rect.left;
    var maxLeft = window.scrollX + document.documentElement.clientWidth - box.offsetWidth - 12;
    if (left > maxLeft) left = Math.max(window.scrollX + 12, maxLeft);
    if (top + box.offsetHeight > window.scrollY + window.innerHeight - 8) {
      top = window.scrollY + rect.top - box.offsetHeight - 8;
    }
    box.style.top = top + "px";
    box.style.left = left + "px";
  }

  function hide() {
    if (!popup) return;
    popup.hidden = true;
    if (active) {
      active.removeAttribute("aria-describedby");
      active = null;
    }
  }

  function show(link, entry) {
    var box = ensurePopup();
    box.innerHTML = "";
    var title = document.createElement("strong");
    title.textContent = entry.title;
    var summary = document.createElement("span");
    summary.textContent = entry.summary;
    box.appendChild(title);
    box.appendChild(summary);
    box.hidden = false;
    active = link;
    link.setAttribute("aria-describedby", "link-preview");
    place(link);
  }

  function maybeShow(link) {
    if (!finePointer.matches) return;
    var path = publicPath(link.getAttribute("href") || "");
    if (!path) return;
    var here = publicPath(window.location.pathname) || window.location.pathname;
    if (path === here) return;
    loadIndex().then(function (index) {
      var entry = index[path];
      if (!entry) return;
      if (active && active !== link) hide();
      show(link, entry);
    });
  }

  function scheduleHide() {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hide, 80);
  }

  document.addEventListener("mouseover", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link || !finePointer.matches) return;
    window.clearTimeout(hideTimer);
    maybeShow(link);
  });

  document.addEventListener("mouseout", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    scheduleHide();
  });

  document.addEventListener("focusin", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    maybeShow(link);
  });

  document.addEventListener("focusout", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    scheduleHide();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") hide();
  });

  window.addEventListener("scroll", hide, { passive: true });
})();
