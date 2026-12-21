/* Storage-date plan for the fresh-egg shelf-life guide.
   Days are added to the collection or lay date in UTC.
   Refrigerated shell eggs: +15, +21, +28, and +35 days.
   Hard-cooked eggs: +7 days.
   Frozen broken-out eggs: +180 days (6 × 30) and +365 days.
   Those day counts are this page's arithmetic on the published
   week, month, and day figures. They are a reference plan,
   not a food-safety guarantee.
   tests/test_site.py checks plan() for the worked dates. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.EggStoragePlan = api;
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
  var FORMS = {
    refrigerated: "Refrigerated shell eggs",
    "hard-cooked": "Hard-cooked eggs",
    frozen: "Frozen broken-out eggs",
  };
  /* 3 × 7 = 21, 4 × 7 = 28, 5 × 7 = 35, 1 × 7 = 7.
     15 days is printed as 15 days. 6 months is treated as 6 × 30 = 180.
     12 months is treated as 365 days. */
  var OFFSETS = {
    gradeAa: 15,
    threeWeeks: 21,
    twentyEightDays: 28,
    fiveWeeks: 35,
    hardCooked: 7,
    frozenSixMonths: 180,
    frozenTwelveMonths: 365,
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

  function todayIso() {
    var now = new Date();
    var month = now.getMonth() + 1;
    var day = now.getDate();
    return (
      now.getFullYear() +
      "-" +
      (month < 10 ? "0" : "") +
      month +
      "-" +
      (day < 10 ? "0" : "") +
      day
    );
  }

  function plan(collectedIso, form) {
    if (!FORMS[form]) return { error: "Choose a storage form." };
    var collected = parseIso(collectedIso);
    if (!collected) return { error: "Enter the collection or lay date as a real calendar day." };
    var year = collected.getUTCFullYear();
    if (year < YEAR_MIN || year > YEAR_MAX) {
      return { error: "Enter a collection or lay date from " + YEAR_MIN + " to " + YEAR_MAX + "." };
    }
    function onDay(days) {
      return formatIso(addDays(collected, days));
    }
    var dates = {};
    if (form === "refrigerated") {
      dates.gradeAa = onDay(OFFSETS.gradeAa);
      dates.threeWeeks = onDay(OFFSETS.threeWeeks);
      dates.twentyEightDays = onDay(OFFSETS.twentyEightDays);
      dates.fiveWeeks = onDay(OFFSETS.fiveWeeks);
    } else if (form === "hard-cooked") {
      dates.hardCooked = onDay(OFFSETS.hardCooked);
    } else {
      dates.frozenSixMonths = onDay(OFFSETS.frozenSixMonths);
      dates.frozenTwelveMonths = onDay(OFFSETS.frozenTwelveMonths);
    }
    return {
      error: null,
      collected: formatIso(collected),
      form: form,
      formLabel: FORMS[form],
      dates: dates,
    };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function render(model) {
    if (!model || model.error) {
      var message = model && model.error ? model.error : "Enter the collection or lay date.";
      return '<p class="calc-error" role="alert">' + escapeHtml(message) + "</p>";
    }
    var lead =
      "Reference plan, not a food-safety guarantee. " +
      model.formLabel +
      " from " +
      formatLong(model.collected) +
      ".";
    var detail = "";
    if (model.form === "refrigerated") {
      detail =
        "UMN Grade AA age threshold, 15 days: " +
        formatLong(model.dates.gradeAa) +
        ". FDA best-quality 3 weeks, EFSA 21-day EU sell-by baseline, and the start of the USDA FSIS and UMN 3-to-5-week window, 21 days: " +
        formatLong(model.dates.threeWeeks) +
        ". EFSA 28-day risk-increase benchmark, and this page’s day count for UGA’s up to 1 month, 28 days: " +
        formatLong(model.dates.twentyEightDays) +
        ". End of the USDA FSIS and UMN 3-to-5-week refrigerated window, 35 days: " +
        formatLong(model.dates.fiveWeeks) +
        ". UMN farm-fresh eggs also print 4 to 5 weeks from pack date, which is not the same as 3 to 5 weeks from collection. Those figures stay side by side. They are not averaged.";
    } else if (model.form === "hard-cooked") {
      detail =
        "USDA FSIS, FDA, and UMN 1-week refrigerated limit, 7 days: " +
        formatLong(model.dates.hardCooked) +
        ". USDA FSIS says to refrigerate hard-cooked eggs within 2 hours of cooking. The 7-day date is counted from the collection or lay date entered here, so use the cooking date if that is the day you mean.";
    } else {
      detail =
        "Official Egg Info, up to 6 months, treated here as 180 days: " +
        formatLong(model.dates.frozenSixMonths) +
        ". FDA and USDA FSIS, 1 year or 12 months for beaten whole eggs or whites, treated here as 365 days: " +
        formatLong(model.dates.frozenTwelveMonths) +
        ". Eggs must not be frozen in the shell. Six months and 12 months are not averaged. USDA FSIS says yolks do not freeze well.";
    }
    var scope =
      "The dates add whole days to the collection or lay date. A week is 7 days. Three weeks is 21 days. Five weeks is 35 days. The result is a reference plan from the published guidelines on this page. It is not a food-safety guarantee for one egg.";
    return (
      '<p class="results-lead">' +
      escapeHtml(lead) +
      "</p><p>" +
      escapeHtml(detail) +
      "</p><p>" +
      escapeHtml(scope) +
      "</p>"
    );
  }

  function readModel(form) {
    return plan(form.elements.collected.value, form.elements.form.value);
  }

  function init() {
    var form = document.getElementById("egg-storage-planner");
    var output = document.getElementById("egg-storage-results");
    if (!form || !output) return;

    if (!form.elements.collected.value) {
      form.elements.collected.value = todayIso();
    }

    function update() {
      if (!form.elements.collected.value.trim()) {
        output.innerHTML = "";
        return;
      }
      output.innerHTML = render(readModel(form));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!form.elements.collected.value.trim()) {
        output.innerHTML = render({ error: "Enter the collection or lay date." });
        return;
      }
      update();
    });
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    update();
  }

  return {
    YEAR_MIN: YEAR_MIN,
    YEAR_MAX: YEAR_MAX,
    OFFSETS: OFFSETS,
    FORMS: FORMS,
    parseIso: parseIso,
    plan: plan,
    render: render,
    todayIso: todayIso,
    init: init,
  };
});
