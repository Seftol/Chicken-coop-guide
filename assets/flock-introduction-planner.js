/* Date plan for introducing new birds to a flock.
   Days are added to the arrival date in UTC.
   Quarantine end is arrival + 30 days.
   See-but-don't-touch starts that day and runs at least 7 days.
   First supervised mixing is that 7-day mark.
   The full-integration note is 14 days after the see-but-don't-touch
   start (arrival + 44 days), this page's placement of a two-week
   settle after the 30-day quarantine. It is a plan, not a guarantee.
   Other published quarantine lengths are reported from the same
   arrival date and are not averaged into the 30-day end.
   If the 90-day quarantine is the one in use, the later phases
   shift by the same 7 and 14 days.
   An age of 0 to 104 weeks is optional and does not move the dates.
   tests/test_site.py checks plan() for the worked arrival dates. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.FlockIntroPlan = api;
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
  var AGE_MAX = 104;
  var QUARANTINE_DAYS = 30;
  var WIRE_DAYS = 7;
  var SETTLE_DAYS = 14;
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
  var SIZES = {
    same: "Already about the same size as the adults",
    smaller: "Still smaller than the adults (chicks or pullets)",
    bantam: "Bantams going in with standard-size hens",
    unsure: "Not sure",
  };
  /* Offsets from arrival. 2×7=14, 3×7=21, 4×7=28, 6×7=42.
     90 is printed as 90 days, not converted to weeks.
     30+7=37, 30+14=44, 90+7=97, 90+14=104. */
  var OFFSETS = {
    bhwtTwoWeeks: 14,
    umdThreeWeeks: 21,
    fourWeeks: 28,
    quarantine: QUARANTINE_DAYS,
    seeEnd: QUARANTINE_DAYS + WIRE_DAYS,
    fullNote: QUARANTINE_DAYS + SETTLE_DAYS,
    sixWeeks: 42,
    differentSources: 90,
    differentSourcesMixing: 90 + WIRE_DAYS,
    differentSourcesFull: 90 + SETTLE_DAYS,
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

  function parseAge(raw) {
    if (raw == null) return { age: null };
    var text = String(raw).trim();
    if (text === "") return { age: null };
    if (!/^\d{1,3}$/.test(text)) {
      return { error: "Enter the age as a whole number of weeks, or leave it blank." };
    }
    var age = Number(text);
    if (age > AGE_MAX) {
      return { error: "Enter an age from 0 to " + AGE_MAX + " weeks, or leave it blank." };
    }
    return { age: age };
  }

  function plan(arrivalIso, ageRaw, size) {
    if (!SIZES[size]) return { error: "Choose how the new birds compare in size with the adults." };
    var age = parseAge(ageRaw);
    if (age.error) return { error: age.error };
    var arrival = parseIso(arrivalIso);
    if (!arrival) return { error: "Enter the arrival date as a real calendar day." };
    var year = arrival.getUTCFullYear();
    if (year < YEAR_MIN || year > YEAR_MAX) {
      return { error: "Enter an arrival date from " + YEAR_MIN + " to " + YEAR_MAX + "." };
    }
    function onDay(days) {
      return formatIso(addDays(arrival, days));
    }
    var quarantineEnd = onDay(OFFSETS.quarantine);
    return {
      error: null,
      arrival: formatIso(arrival),
      size: size,
      sizeLabel: SIZES[size],
      age: age.age,
      quarantineEnd: quarantineEnd,
      seeStart: quarantineEnd,
      seeEarliestEnd: onDay(OFFSETS.seeEnd),
      firstMixing: onDay(OFFSETS.seeEnd),
      fullIntegration: onDay(OFFSETS.fullNote),
      alternates: {
        bhwtTwoWeeks: onDay(OFFSETS.bhwtTwoWeeks),
        umdThreeWeeks: onDay(OFFSETS.umdThreeWeeks),
        fourWeeks: onDay(OFFSETS.fourWeeks),
        sixWeeks: onDay(OFFSETS.sixWeeks),
        differentSourcesQuarantine: onDay(OFFSETS.differentSources),
        differentSourcesSeeStart: onDay(OFFSETS.differentSources),
        differentSourcesMixing: onDay(OFFSETS.differentSourcesMixing),
        differentSourcesFull: onDay(OFFSETS.differentSourcesFull),
      },
    };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function featheringNote(age) {
    if (age == null || age > 8) return "";
    if (age < 6) {
      return (
        " At " +
        age +
        " weeks they are younger than the about 6 to 8 weeks when Arizona says chicks are fully feathered and can move to a coop if nights are moderate, above about 50°F (10°C). That coop move is not the same as joining the adult hens."
      );
    }
    return (
      " At " +
      age +
      " weeks they are inside Arizona's about 6 to 8 weeks, when fully feathered chicks can move to a coop if nights are moderate, above about 50°F (10°C). That coop move is not the same as taking down the barrier with the adult hens."
    );
  }

  function sizeNote(model) {
    var ageBit =
      model.age == null
        ? ""
        : " Age entered: " + model.age + " weeks on arrival." + featheringNote(model.age);
    if (model.size === "smaller") {
      return (
        "You marked the new birds as still smaller than the adults." +
        ageBit +
        " The USDA Defend the Flock workbook says not to add young poultry until the birds are about the same size, and it does not print a week for that size. Arizona says to take the barrier down once chicks are around the same size as the hens. Do not start see-but-don't-touch beside the flock, or the mixing dates, while they are still much smaller. The quarantine-end date does not wait on size. No cited page prints the week when a pullet matches an adult hen."
      );
    }
    if (model.size === "bantam") {
      return (
        "You marked bantams going in with standard-size hens." +
        ageBit +
        " UF/IFAS says bantams are half to a quarter the size of a standard chicken. They do not grow into that gap. The British Hen Welfare Trust says a similar size and feather coverage helps. The dates above still print. The size difference remains, so the extra feeders, waterers, roosts, and nests on this page matter more, not less."
      );
    }
    if (model.size === "unsure") {
      return (
        "Size is marked not sure." +
        ageBit +
        " The USDA workbook says not to add young poultry until the birds are about the same size. Arizona says the same thing for chicks: barrier down once they are around the size of the hens. Neither page prints a week for that size. If the new birds will still be smaller than the adults on the see-but-don't-touch date, do not start that phase or the mixing dates. Quarantine does not wait on size."
      );
    }
    return (
      "You marked the new birds as about the same size as the adults." +
      ageBit +
      " The mixing dates are not held for size. If they are actually smaller on the day, the USDA line still applies: do not add young poultry until the birds are about the same size."
    );
  }

  function render(model) {
    if (!model || model.error) {
      var message = model && model.error ? model.error : "Enter the arrival date.";
      return '<p class="calc-error" role="alert">' + escapeHtml(message) + "</p>";
    }
    var alt = model.alternates;
    var lead =
      "Plan, not a guarantee. Quarantine end: " +
      formatLong(model.quarantineEnd) +
      ". See-but-don't-touch: " +
      formatLong(model.seeStart) +
      " through " +
      formatLong(model.seeEarliestEnd) +
      ". First supervised mixing: " +
      formatLong(model.firstMixing) +
      ". Full-integration note: " +
      formatLong(model.fullIntegration) +
      ".";
    var why =
      "Arrival " +
      formatLong(model.arrival) +
      ". The quarantine end is 30 days later. See-but-don't-touch starts that day. Its earliest end, and the earliest supervised mixing, are 7 days after that. The full-integration note is 14 days after see-but-don't-touch starts. Seven days is this plan's reading of a week. Fourteen days is this plan's reading of two weeks, counted from the day the birds are first near the flock, not from arrival. The rules are under the date rules on this page.";
    var hold =
      "Use the quarantine end only if the new birds have stayed well. The USDA workbook says not to add a bird that showed respiratory signs in quarantine, even after she recovers. Agriculture Victoria says any sign of illness resets the count to day 1, and not to add an off-colour bird just because the days have passed. UC ANR's 30 days are 30 days free of illness. Agriculture Victoria's minimum also includes two acceptable faecal samples.";
    var others =
      "Other quarantine lengths from this same arrival, not used as this plan's end date: up to two weeks, " +
      formatLong(alt.bhwtTwoWeeks) +
      " (14 days). At least 3 weeks, " +
      formatLong(alt.umdThreeWeeks) +
      " (21 days). Four weeks, and at least 4 weeks, " +
      formatLong(alt.fourWeeks) +
      " (28 days). Six weeks to fully evaluate disease status, " +
      formatLong(alt.sixWeeks) +
      " (42 days), beside Agriculture Victoria's 30-day minimum. If the birds came from different sources, UC ANR prints 90 days free of illness: quarantine end " +
      formatLong(alt.differentSourcesQuarantine) +
      ", see-but-don't-touch through " +
      formatLong(alt.differentSourcesMixing) +
      ", first supervised mixing " +
      formatLong(alt.differentSourcesMixing) +
      ", full-integration note " +
      formatLong(alt.differentSourcesFull) +
      ". This plan does not average those lengths into the 30-day date.";
    return (
      '<p class="results-lead">' +
      escapeHtml(lead) +
      "</p><p>" +
      escapeHtml(why) +
      "</p><p>" +
      escapeHtml(hold) +
      "</p><p>" +
      escapeHtml(others) +
      "</p><p>" +
      escapeHtml(sizeNote(model)) +
      '</p><p>What to do if a bird is bleeding, or is kept off food, water, a nest, or the roost, is under <a href="#when-it-goes-wrong">when it is going wrong</a>.</p>'
    );
  }

  function readModel(form) {
    return plan(form.elements.arrival.value, form.elements.age.value, form.elements.size.value);
  }

  function init() {
    var form = document.getElementById("flock-introduction-planner");
    var output = document.getElementById("flock-introduction-results");
    if (!form || !output) return;

    function update() {
      if (!form.elements.arrival.value.trim()) {
        output.innerHTML = "";
        return;
      }
      output.innerHTML = render(readModel(form));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!form.elements.arrival.value.trim()) {
        output.innerHTML = render({ error: "Enter the arrival date." });
        return;
      }
      update();
    });
    form.addEventListener("input", update);
    form.addEventListener("change", update);
  }

  return {
    YEAR_MIN: YEAR_MIN,
    YEAR_MAX: YEAR_MAX,
    AGE_MAX: AGE_MAX,
    OFFSETS: OFFSETS,
    SIZES: SIZES,
    parseIso: parseIso,
    plan: plan,
    render: render,
    init: init,
  };
});
