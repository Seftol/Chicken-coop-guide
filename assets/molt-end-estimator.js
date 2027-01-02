/* Molt end-date estimator for the chicken molting guide.
   Ranges are only the cited figures on that page:
     commercial hybrid, fast shed: Kentucky ASC-236, 4 to 6 weeks
     heritage / dual-purpose: Kentucky ASC-236, up to 3 to 4 months
     not sure, fast shed: BHWT, usually 8 to 12 weeks, can last longer
     few feathers at a time: Mississippi State, as long as 4 to 6 months
   Weeks are 7 days. Months are calendar months, with the day clamped
   to the last day of the target month. The dates are an estimate,
   not a guarantee. tests/test_site.py checks estimate() for the
   worked start date 1 October 2026. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.MoltEndEstimator = api;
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
  var BIRDS = {
    commercial: "Commercial hybrid layer",
    heritage: "Heritage or dual-purpose breed",
    unsure: "Not sure",
  };
  var PATTERNS = {
    fast: "Dropping lots of feathers fast",
    slow: "Dropping a few feathers at a time",
  };

  /* Each range is one cited statement. min/max are weeks or months.
     kind "window" means the source printed a completion span.
     kind "later" means the source said "up to" or "as long as". */
  var RANGES = {
    commercialFast: {
      id: "commercialFast",
      unit: "weeks",
      min: 4,
      max: 6,
      kind: "window",
      label: "Commercial-strain molt, Kentucky ASC-236",
      source: "University of Kentucky ASC-236",
      wording:
        "Chickens from commercial strains can be through a molt in four to six weeks.",
    },
    heritage: {
      id: "heritage",
      unit: "months",
      min: 3,
      max: 4,
      kind: "later",
      label: "Heritage or dual-purpose breed",
      source: "University of Kentucky ASC-236",
      wording:
        "Heritage-type chickens may molt over a longer period. Sometimes the molt can take up to three to four months.",
    },
    typicalFast: {
      id: "typicalFast",
      unit: "weeks",
      min: 8,
      max: 12,
      kind: "window",
      label: "Usual moult length, British Hen Welfare Trust",
      source: "British Hen Welfare Trust",
      wording:
        "A moult normally takes 8–12 weeks but can last longer.",
    },
    lateFast: {
      id: "lateFast",
      unit: "months",
      min: 2,
      max: 3,
      kind: "window",
      label: "Late molter shedding feathers quickly",
      source: "Mississippi State University Extension",
      wording:
        "Late molting hens shed the feathers quicker (2 to 3 months). eXtension prints the same two to three months.",
    },
    earlySlow: {
      id: "earlySlow",
      unit: "months",
      min: 4,
      max: 6,
      kind: "later",
      label: "Dropping a few feathers at a time",
      source: "Mississippi State University Extension",
      wording:
        "Early molters drop only a few feathers at a time and may take as long as 4 to 6 months to complete the molt. eXtension says early molters can take up to six months.",
    },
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

  function addMonths(dt, months) {
    var year = dt.getUTCFullYear();
    var monthIndex = dt.getUTCMonth() + months;
    var day = dt.getUTCDate();
    var first = new Date(Date.UTC(year, monthIndex, 1));
    var lastDay = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
    ).getUTCDate();
    return new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, lastDay))
    );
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

  function applyRange(start, spec) {
    var earliest;
    var latest;
    if (spec.unit === "weeks") {
      earliest = addDays(start, spec.min * 7);
      latest = addDays(start, spec.max * 7);
    } else {
      earliest = addMonths(start, spec.min);
      latest = addMonths(start, spec.max);
    }
    return {
      id: spec.id,
      unit: spec.unit,
      min: spec.min,
      max: spec.max,
      kind: spec.kind,
      label: spec.label,
      source: spec.source,
      wording: spec.wording,
      minDays: spec.unit === "weeks" ? spec.min * 7 : null,
      maxDays: spec.unit === "weeks" ? spec.max * 7 : null,
      earliest: formatIso(earliest),
      latest: formatIso(latest),
    };
  }

  function chosenRanges(bird, pattern) {
    if (pattern === "slow") {
      var slow = [RANGES.earlySlow];
      if (bird === "commercial") slow.push(RANGES.commercialFast);
      if (bird === "heritage") slow.push(RANGES.heritage);
      return slow;
    }
    if (bird === "commercial") return [RANGES.commercialFast];
    if (bird === "heritage") return [RANGES.heritage];
    return [RANGES.typicalFast, RANGES.lateFast];
  }

  function estimate(startIso, bird, pattern) {
    if (!BIRDS[bird]) return { error: "Choose a bird type." };
    if (!PATTERNS[pattern]) return { error: "Choose how the feathers are dropping." };
    var start = parseIso(startIso);
    if (!start) return { error: "Enter the date feather loss started as a real calendar day." };
    var year = start.getUTCFullYear();
    if (year < YEAR_MIN || year > YEAR_MAX) {
      return { error: "Enter a start date from " + YEAR_MIN + " to " + YEAR_MAX + "." };
    }
    var ranges = chosenRanges(bird, pattern).map(function (spec) {
      return applyRange(start, spec);
    });
    return {
      error: null,
      start: formatIso(start),
      bird: bird,
      birdLabel: BIRDS[bird],
      pattern: pattern,
      patternLabel: PATTERNS[pattern],
      ranges: ranges,
    };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function unitPhrase(range) {
    if (range.unit === "weeks") {
      return (
        range.min +
        " to " +
        range.max +
        " weeks (" +
        range.minDays +
        " to " +
        range.maxDays +
        " days)"
      );
    }
    return range.min + " to " + range.max + " calendar months";
  }

  function rangeHtml(range, primary) {
    var dates;
    if (range.kind === "later") {
      dates =
        "Later end of this cited span: " +
        formatLong(range.earliest) +
        " to " +
        formatLong(range.latest) +
        ", " +
        unitPhrase(range) +
        " after the start date. The source wording is “up to” or “as long as,” so feathers can be back sooner.";
    } else {
      dates =
        formatLong(range.earliest) +
        " to " +
        formatLong(range.latest) +
        ", " +
        unitPhrase(range) +
        " after the start date.";
    }
    var lead = primary
      ? '<p class="results-lead">' + escapeHtml(dates) + "</p>"
      : "<p>" + escapeHtml(dates) + "</p>";
    return (
      lead +
      "<p>" +
      escapeHtml(range.label) +
      ". " +
      escapeHtml(range.source) +
      ": " +
      escapeHtml(range.wording) +
      "</p>"
    );
  }

  function render(model) {
    if (!model || model.error) {
      var message = model && model.error ? model.error : "Enter the date feather loss started.";
      return '<p class="calc-error" role="alert">' + escapeHtml(message) + "</p>";
    }
    var parts = [];
    parts.push(
      "<p>Estimate for " +
        escapeHtml(model.birdLabel) +
        ", " +
        escapeHtml(model.patternLabel.toLowerCase()) +
        ", feather loss started " +
        escapeHtml(formatLong(model.start)) +
        ". This is an estimate from the cited ranges. It is not a guarantee that feathers will be back, or that laying will resume, on those dates.</p>"
    );
    model.ranges.forEach(function (range, index) {
      parts.push(rangeHtml(range, index === 0));
    });
    if (model.ranges.length > 1) {
      parts.push(
        "<p>The extra range is a second cited figure for these choices. If you chose a few feathers at a time, the first range is the early-molter span. A commercial or heritage span is shown beside it because that is the strain figure, not because the feathers are dropping fast. The ranges are not averaged.</p>"
      );
    }
    parts.push(
      "<p>Weeks are 7 days. Months are calendar months. If the start day does not exist in the target month, the date is the last day of that month. Most hens stop laying until the molt is complete. Some high-producing hens keep laying while they molt, but only if they hold body weight, and then the molt takes longer. See <a href=\"#laying\">laying during a molt</a>.</p>"
    );
    return parts.join("");
  }

  function readModel(form) {
    var birdInput = form.querySelector('input[name="bird"]:checked');
    var patternInput = form.querySelector('input[name="pattern"]:checked');
    return estimate(
      form.elements.start.value,
      birdInput ? birdInput.value : "",
      patternInput ? patternInput.value : ""
    );
  }

  function init() {
    var form = document.getElementById("molt-end-estimator");
    var output = document.getElementById("molt-end-results");
    if (!form || !output) return;

    function update() {
      if (!form.elements.start.value.trim()) {
        output.innerHTML = "";
        return;
      }
      output.innerHTML = render(readModel(form));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!form.elements.start.value.trim()) {
        output.innerHTML = render({ error: "Enter the date feather loss started." });
        output.scrollIntoView({ block: "nearest" });
        return;
      }
      update();
      output.scrollIntoView({ block: "nearest" });
    });
    form.addEventListener("input", update);
    form.addEventListener("change", update);
  }

  return {
    YEAR_MIN: YEAR_MIN,
    YEAR_MAX: YEAR_MAX,
    BIRDS: BIRDS,
    PATTERNS: PATTERNS,
    RANGES: RANGES,
    parseIso: parseIso,
    addDays: addDays,
    addMonths: addMonths,
    estimate: estimate,
    render: render,
    init: init,
  };
});
