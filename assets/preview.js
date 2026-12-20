/* Hover and keyboard previews for internal links in page content only. */
(function () {
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  var popup = null;
  var cache = null;
  var active = null;
  var hideTimer = 0;
  var showToken = 0;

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

  function contentLink(link) {
    if (!link || !link.closest) return false;
    if (!link.closest("main")) return false;
    if (link.closest(".crumbs, .site-header, .site-nav, .site-footer, .skip, header, footer, nav.site-nav")) {
      return false;
    }
    if (link.closest(".guide-index, .guide-cards")) {
      return false;
    }
    return true;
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

  function overlaps(a, b) {
    return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  }

  function place(link) {
    var box = ensurePopup();
    var rect = link.getBoundingClientRect();
    var viewW = document.documentElement.clientWidth;
    var viewH = window.innerHeight;
    var width = Math.min(box.offsetWidth, viewW - 16);
    box.style.maxWidth = viewW - 16 + "px";
    var boxHeight = box.offsetHeight;
    var anchor = link.closest(".next-step, .short-answer, p, li, figcaption") || link;
    var anchorRect = anchor.getBoundingClientRect();
    var left = rect.left;
    var top = anchorRect.bottom + 8;
    if (left + width > viewW - 8) left = viewW - width - 8;
    if (left < 8) left = 8;
    if (top + boxHeight > viewH - 8) top = anchorRect.top - boxHeight - 8;

    var heading = document.querySelector("main h1");
    var headingRect = heading ? heading.getBoundingClientRect() : null;
    function boxRect(candidateTop, candidateLeft) {
      return {
        top: candidateTop,
        bottom: candidateTop + boxHeight,
        left: candidateLeft,
        right: candidateLeft + width,
      };
    }
    if (headingRect && overlaps(boxRect(top, left), headingRect)) {
      top = headingRect.bottom + 8;
      left = Math.min(Math.max(8, rect.left), Math.max(8, viewW - width - 8));
    }
    if (top < 8) top = 8;
    if (top + boxHeight > viewH - 8) top = Math.max(8, viewH - boxHeight - 8);
    if (left + width > viewW - 8) left = Math.max(8, viewW - width - 8);

    box.style.top = window.scrollY + top + "px";
    box.style.left = window.scrollX + left + "px";
  }

  function hide() {
    showToken += 1;
    window.clearTimeout(hideTimer);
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

  function maybeShow(link, fromKeyboard) {
    if (!contentLink(link)) return;
    if (!fromKeyboard && !finePointer.matches) return;
    var path = publicPath(link.getAttribute("href") || "");
    if (!path) return;
    var here = publicPath(window.location.pathname) || window.location.pathname;
    if (path === here) return;
    var token = ++showToken;
    loadIndex().then(function (index) {
      if (token !== showToken) return;
      var entry = index[path];
      if (!entry) return;
      if (!fromKeyboard && !link.matches(":hover")) return;
      if (fromKeyboard && document.activeElement !== link) return;
      if (active && active !== link) {
        active.removeAttribute("aria-describedby");
      }
      show(link, entry);
    });
  }

  function scheduleHide() {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hide, 60);
  }

  document.addEventListener("mouseover", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!contentLink(link) || !finePointer.matches) return;
    window.clearTimeout(hideTimer);
    maybeShow(link, false);
  });

  document.addEventListener("mouseout", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link || !contentLink(link)) return;
    var next = event.relatedTarget;
    if (next && link.contains(next)) return;
    scheduleHide();
  });

  document.addEventListener("focusin", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!contentLink(link)) {
      hide();
      return;
    }
    maybeShow(link, true);
  });

  document.addEventListener("focusout", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link || !contentLink(link)) return;
    scheduleHide();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") hide();
  });

  window.addEventListener("scroll", hide, { passive: true });
  window.addEventListener("resize", hide);
})();
