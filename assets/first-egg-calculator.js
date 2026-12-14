/* First-egg date window for the pullet laying guide.
   Weeks are 7 days, added to the hatch date in UTC.
   Bands are this site's estimate, derived from the ranges
   printed on the page. They are not a guarantee.
   Northern short-day months: Oct–Feb. Southern: Apr–Aug.
   A note is shown only when the inclusive window overlaps those months.
   tests/test_site.py checks estimate() for the worked hatch dates. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.FirstEggCalc = api;
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        api.init();
      });
    } else {
      api.init();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var YEAR_MIN = 1980;
  var YEAR_MAX = 2100;
  var MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];

  /* min/max are whole weeks. 16 × 7 = 112 days, 21 × 7 = 147,
     22 × 7 = 154, 18 × 7 = 126, 26 × 7 = 182, 24 × 7 = 168. */
  var BANDS = {
    hybrid: {
      min: 16,
      max: 21,
      label: "Commercial hybrid layer (ISA Brown, Hy-Line, etc.)",
    },
    leghorn: {
      min: 16,
      max: 22,
      label: "Leghorn / light production breed",
    },
    heritage: {
      min: 18,
      max: 26,
      label: "Heritage / dual-purpose / heavy breed",
    },
    unsure: {
      min: 16,
      max: 24,
      label: "Not sure",
    },
  };

  var SHORT_MONTHS = {
    northern: [10, 11, 12, 1, 2],
    southern: [4, 5, 6, 7, 8],
  };

  function parseIso(raw) {
    var text = String(raw == null ? "" : raw).trim();
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    var dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() !== month - 1 ||
      dt.getUTCDate() !== day
    ) {
      return null;
    }
    return dt;
  }

  function addDays(dt, days) {
    var next = new Date(dt.getTime());
    next.setUTCDate(next.getUTCDate() + days);
    return next;
  }

  function formatIso(dt) {
    var month = dt.getUTCMonth() + 1;
    var day = dt.getUTCDate();
    return (
      dt.getUTCFullYear() +
      "-" +
      (month < 10 ? "0" : "") +
      month +
      "-" +
      (day < 10 ? "0" : "") +
      day
    );
  }

  function formatLong(iso) {
    var dt = parseIso(iso);
    return dt.getUTCDate() + " " + MONTHS[dt.getUTCMonth()] + " " + dt.getUTCFullYear();
  }

  function overlapsShort(start, end, months) {
    var cursor = new Date(start.getTime());
    var limit = end.getTime();
    var allowed = {};
    var i;
    for (i = 0; i < months.length; i++) allowed[months[i]] = true;
    while (cursor.getTime() <= limit) {
      if (allowed[cursor.getUTCMonth() + 1]) return true;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return false;
  }

  function estimate(hatchIso, type, hemisphere) {
    var band = BANDS[type];
    if (!band) return { error: "Choose a bird type." };
    if (hemisphere !== "northern" && hemisphere !== "southern") {
      return { error: "Choose a hemisphere." };
    }
    var hatch = parseIso(hatchIso);
    if (!hatch) return { error: "Enter a hatch date as a real calendar day." };
    var year = hatch.getUTCFullYear();
    if (year < YEAR_MIN || year > YEAR_MAX) {
      return { error: "Enter a hatch date from " + YEAR_MIN + " to " + YEAR_MAX + "." };
    }
    var earliest = addDays(hatch, band.min * 7);
    var latest = addDays(hatch, band.max * 7);
    return {
      error: null,
      type: type,
      label: band.label,
      hemisphere: hemisphere,
      minWeeks: band.min,
      maxWeeks: band.max,
      minDays: band.min * 7,
      maxDays: band.max * 7,
      hatch: formatIso(hatch),
      earliest: formatIso(earliest),
      latest: formatIso(latest),
      shortDays: overlapsShort(earliest, latest, SHORT_MONTHS[hemisphere]),
    };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function hemisphereName(id) {
    return id === "southern" ? "Southern Hemisphere" : "Northern Hemisphere";
  }

  function shortMonthPhrase(id) {
    if (id === "southern") return "April, May, June, July, or August";
    return "October, November, December, January, or February";
  }

  function render(model) {
    if (!model || model.error) {
      var message = model && model.error ? model.error : "Enter a hatch date.";
      return '<p class="calc-error" role="alert">' + escapeHtml(message) + "</p>";
    }
    var lead =
      formatLong(model.earliest) +
      " to " +
      formatLong(model.latest) +
      ".";
    var detail =
      "Earliest: " +
      formatLong(model.earliest) +
      ", " +
      model.minWeeks +
      " weeks (" +
      model.minDays +
      " days) after hatch. Later end of this estimate: " +
      formatLong(model.latest) +
      ", " +
      model.maxWeeks +
      " weeks (" +
      model.maxDays +
      " days) after hatch.";
    var scope =
      "Rough estimate for " +
      model.label +
      ", hatched " +
      formatLong(model.hatch) +
      ", " +
      hemisphereName(model.hemisphere) +
      ". The week band is this site’s estimate, derived from the ranges on this page. It is not a guarantee.";
    var html =
      '<p class="results-lead">' +
      escapeHtml(lead) +
      "</p><p>" +
      escapeHtml(detail) +
      "</p><p>" +
      escapeHtml(scope) +
      "</p>";
    if (model.shortDays) {
      html +=
        "<p>Some or all of this window falls in " +
        shortMonthPhrase(model.hemisphere) +
        ", the months this estimator treats as short or shortening days in the " +
        hemisphereName(model.hemisphere) +
        ". Shortening or short days often delay the start until late winter or spring unless supplemental light is used. See <a href=\"#day-length\">day length</a>.</p>";
    }
    return html;
  }

  function readModel(form) {
    return estimate(form.elements.hatch.value, form.elements.bird.value, form.elements.hemisphere.value);
  }

  function init() {
    var form = document.getElementById("first-egg-calculator");
    var output = document.getElementById("first-egg-results");
    if (!form || !output) return;

    function update() {
      if (!form.elements.hatch.value.trim()) {
        output.innerHTML = "";
        return;
      }
      output.innerHTML = render(readModel(form));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!form.elements.hatch.value.trim()) {
        output.innerHTML = render({ error: "Enter a hatch date." });
        return;
      }
      update();
    });
    form.addEventListener("input", update);
    form.addEventListener("change", update);
  }

  return {
    BANDS: BANDS,
    SHORT_MONTHS: SHORT_MONTHS,
    YEAR_MIN: YEAR_MIN,
    YEAR_MAX: YEAR_MAX,
    parseIso: parseIso,
    estimate: estimate,
    render: render,
    init: init,
  };
});
