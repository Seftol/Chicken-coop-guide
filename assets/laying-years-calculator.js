/* Flock egg forecast by laying year for the laying-years guide.
   Year-by-year percentages are Meyer Hatchery’s general rule of thumb,
   not an extension measurement:
     laying year 1 = 100%, 2 = 85%, 3 = 70%, 4 = 55%,
     5 = 40%, 6 = 30%, 7 = 20% of the first-year figure.
   Meyer’s own example: 260 -> 221 -> 182 -> 143 -> 104 -> 78 -> 52.
   Weekly eggs are annual eggs ÷ 52, labelled arithmetic, rounded to
   1 decimal place (half up). Cumulative totals are arithmetic sums
   from the current laying year through year 7.
   tests/test_site.py checks these functions, including 4 hens and
   260 first-year eggs: year 2 is 221 eggs per hen. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.LayingYearsCalc = api;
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
  var HENS_MIN = 1;
  var HENS_MAX = 100;
  var YEAR_MIN = 1;
  var YEAR_MAX = 7;
  var CUSTOM_MIN = 50;
  var CUSTOM_MAX = 400;
  var WEEKS = 52;
  var MEYER_PCT = { 1: 100, 2: 85, 3: 70, 4: 55, 5: 40, 6: 30, 7: 20 };
  var PRESETS = {
    leghorn: { low: 250, high: 300, name: "White Leghorn 250–300 (UNH)" },
    rir: { low: 250, high: 280, name: "Rhode Island Red 250–280 (UNH)" },
    rock: {
      low: 200,
      high: 280,
      name: "Barred Rock / Black Australorp / Buff Orpington 200–280 (UNH)",
    },
    ameraucana: { low: 180, high: 200, name: "Ameraucana / Easter Eggers 180–200 (UNH)" },
    cochin: { low: 100, high: 160, name: "Standard Cochin 100–160 (UNH)" },
    custom: { low: null, high: null, name: "Custom first-year eggs per hen" },
  };
  var BREEDS = {
    hybrid: "Hybrid layer (e.g. ISA Brown, Hy-Line Brown, commercial-type)",
    heritage: "Heritage / dual-purpose",
    mixed: "Mixed or not sure",
  };
  var ENDS = { low: true, high: true, both: true };

  function parseWhole(raw, min, max) {
    var text = String(raw == null ? "" : raw).trim();
    if (!/^\d+$/.test(text)) return null;
    var value = Number(text);
    if (!Number.isInteger(value) || value < min || value > max) return null;
    return value;
  }

  function pctForYear(year) {
    return MEYER_PCT[year] || null;
  }

  /* Half-up rounding of numerator/denominator to 1 decimal place. */
  function roundTenth(numerator, denominator) {
    if (denominator <= 0) throw new Error("denominator");
    var scaled = numerator * 10;
    var whole = Math.floor(scaled / denominator);
    var rem = scaled % denominator;
    if (rem * 2 >= denominator) whole += 1;
    var sign = whole < 0 ? "-" : "";
    var abs = whole < 0 ? -whole : whole;
    var tenths = abs % 10;
    var units = Math.floor(abs / 10);
    return sign + units + "." + tenths;
  }

  function formatEggs(times100) {
    var sign = times100 < 0 ? "-" : "";
    var abs = times100 < 0 ? -times100 : times100;
    var whole = Math.floor(abs / 100);
    var frac = abs % 100;
    if (frac === 0) return sign + whole;
    if (frac % 10 === 0) return sign + whole + "." + frac / 10;
    return sign + whole + "." + (frac < 10 ? "0" : "") + frac;
  }

  function series(firstYear, hens, startYear) {
    var rows = [];
    var cumulativeHen100 = 0;
    var cumulativeFlock100 = 0;
    var year;
    for (year = startYear; year <= YEAR_MAX; year++) {
      var pct = MEYER_PCT[year];
      var hen100 = firstYear * pct;
      var flock100 = hen100 * hens;
      cumulativeHen100 += hen100;
      cumulativeFlock100 += flock100;
      rows.push({
        year: year,
        pct: pct,
        henYear100: hen100,
        henYear: formatEggs(hen100),
        henWeek: roundTenth(hen100, 100 * WEEKS),
        flockWeek: roundTenth(flock100, 100 * WEEKS),
        flockYear100: flock100,
        flockYear: formatEggs(flock100),
      });
    }
    return {
      firstYear: firstYear,
      rows: rows,
      cumulativeHen: formatEggs(cumulativeHen100),
      cumulativeFlock: formatEggs(cumulativeFlock100),
      cumulativeHen100: cumulativeHen100,
      cumulativeFlock100: cumulativeFlock100,
    };
  }

  function resolveFirstYears(preset, end, customRaw) {
    if (!PRESETS[preset]) return { error: "Choose a first-year eggs preset, or custom." };
    if (preset === "custom") {
      var custom = parseWhole(customRaw, CUSTOM_MIN, CUSTOM_MAX);
      if (custom === null) {
        return { error: "Enter custom first-year eggs per hen as a whole number from 50 to 400." };
      }
      return { values: [{ end: "custom", firstYear: custom }], showBoth: false };
    }
    if (!ENDS[end]) return { error: "Choose the low end, the high end, or both ends of the range." };
    var spec = PRESETS[preset];
    if (end === "low") return { values: [{ end: "low", firstYear: spec.low }], showBoth: false };
    if (end === "high") return { values: [{ end: "high", firstYear: spec.high }], showBoth: false };
    return {
      values: [
        { end: "low", firstYear: spec.low },
        { end: "high", firstYear: spec.high },
      ],
      showBoth: true,
    };
  }

  function plan(hensRaw, breed, yearRaw, preset, end, customRaw) {
    var hens = parseWhole(hensRaw, HENS_MIN, HENS_MAX);
    if (hens === null) {
      return { error: "Enter the number of hens as a whole number from 1 to 100." };
    }
    if (!BREEDS[breed]) {
      return { error: "Choose hybrid layer, heritage / dual-purpose, or mixed or not sure." };
    }
    var startYear = parseWhole(yearRaw, YEAR_MIN, YEAR_MAX);
    if (startYear === null) {
      return { error: "Choose the current laying year, from 1 to 7." };
    }
    var resolved = resolveFirstYears(preset, end, customRaw);
    if (resolved.error) return resolved;
    var forecasts = resolved.values.map(function (item) {
      var built = series(item.firstYear, hens, startYear);
      built.end = item.end;
      return built;
    });
    return {
      hens: hens,
      breed: breed,
      breedLabel: BREEDS[breed],
      startYear: startYear,
      preset: preset,
      presetName: PRESETS[preset].name,
      end: preset === "custom" ? "custom" : end,
      showBoth: resolved.showBoth,
      forecasts: forecasts,
    };
  }

  function snapshot(model) {
    if (model.error) return { error: model.error };
    return {
      hens: String(model.hens),
      breed: model.breed,
      startYear: String(model.startYear),
      preset: model.preset,
      end: model.end,
      showBoth: model.showBoth,
      forecasts: model.forecasts.map(function (forecast) {
        return {
          end: forecast.end,
          firstYear: String(forecast.firstYear),
          cumulativeHen: forecast.cumulativeHen,
          cumulativeFlock: forecast.cumulativeFlock,
          rows: forecast.rows.map(function (row) {
            return {
              year: String(row.year),
              pct: String(row.pct),
              henYear: row.henYear,
              henWeek: row.henWeek,
              flockWeek: row.flockWeek,
              flockYear: row.flockYear,
            };
          }),
        };
      }),
    };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function tableHtml(forecast, hens, caption) {
    var rows = forecast.rows
      .map(function (row) {
        return (
          "<tr><th scope=\"row\">" +
          row.year +
          "</th><td>" +
          row.pct +
          "%</td><td>" +
          escapeHtml(row.henYear) +
          "</td><td>" +
          escapeHtml(row.henWeek) +
          "</td><td>" +
          escapeHtml(row.flockWeek) +
          "</td><td>" +
          escapeHtml(row.flockYear) +
          "</td></tr>"
        );
      })
      .join("");
    return (
      '<div class="table-scroll"><table><caption>' +
      escapeHtml(caption) +
      "</caption><thead><tr>" +
      '<th scope="col">Laying year</th>' +
      '<th scope="col">Meyer percentage</th>' +
      '<th scope="col">Estimated eggs per hen per year</th>' +
      '<th scope="col">Estimated eggs per hen per week</th>' +
      '<th scope="col">Estimated eggs per week for ' +
      hens +
      (hens === 1 ? " hen" : " hens") +
      "</th>" +
      '<th scope="col">Estimated eggs per year for the flock</th>' +
      "</tr></thead><tbody>" +
      rows +
      "</tbody></table></div>" +
      "<p>Cumulative estimated eggs from laying year " +
      forecast.rows[0].year +
      " through year 7: " +
      escapeHtml(forecast.cumulativeHen) +
      " per hen, " +
      escapeHtml(forecast.cumulativeFlock) +
      " for the flock. That total is arithmetic: the yearly estimates added together.</p>"
    );
  }

  function render(model) {
    if (model.error) {
      return '<p class="calc-error" role="alert">' + escapeHtml(model.error) + "</p>";
    }
    var parts = [];
    parts.push(
      '<p class="results-lead">Forecast from Meyer Hatchery’s rule of thumb, not a measured flock</p>'
    );
    parts.push(
      "<p>" +
        model.hens +
        (model.hens === 1 ? " hen" : " hens") +
        ", " +
        escapeHtml(model.breedLabel) +
        ", currently in laying year " +
        model.startYear +
        ". First-year eggs per hen: " +
        (model.preset === "custom"
          ? model.forecasts[0].firstYear + " (custom)."
          : escapeHtml(model.presetName) +
            (model.showBoth
              ? ", showing both ends of the UNH range."
              : model.end === "low"
                ? ", using the low end of the UNH range (" + model.forecasts[0].firstYear + ")."
                : ", using the high end of the UNH range (" + model.forecasts[0].firstYear + ").")) +
        "</p>"
    );
    parts.push(
      "<p>Laying year 1 is the first year of lay, which starts at roughly 18–22 weeks of age on the Wisconsin and UF/IFAS pages. The start age varies by breed. Each later laying year uses Meyer Hatchery’s percentage of that first-year figure: 100%, 85%, 70%, 55%, 40%, 30%, then 20%. Weekly figures are the annual estimate ÷ 52, labelled arithmetic, rounded to 1 decimal place.</p>"
    );
    if (model.breed === "heritage") {
      parts.push(
        "<p>Meyer’s average curve, likely conservative for heritage breeds. Meyer Hatchery says high-output breeds such as White Leghorn, Golden Buff, and Rhode Island Red drop sharply after the first season, while breeds such as Wyandottes, Marans, Orpingtons, and Australorps keep their optimal rate for subsequent years a little better. No cited source prints a separate heritage percentage, so this forecast does not invent one.</p>"
      );
    } else if (model.breed === "hybrid") {
      parts.push(
        "<p>Meyer Hatchery says high-output breeds such as White Leghorn, Golden Buff, and Rhode Island Red tend to have a much higher annual output in the first season and drop sharply in later years. The percentages below are still Meyer’s average curve, not a hybrid-only measurement.</p>"
      );
    } else {
      parts.push(
        "<p>Mixed or not sure uses Meyer Hatchery’s average curve across breeds. That hatchery labels the table as an estimate.</p>"
      );
    }
    model.forecasts.forEach(function (forecast) {
      var label =
        forecast.end === "low"
          ? "Low end: " + forecast.firstYear + " first-year eggs per hen"
          : forecast.end === "high"
            ? "High end: " + forecast.firstYear + " first-year eggs per hen"
            : forecast.firstYear + " first-year eggs per hen";
      parts.push(tableHtml(forecast, model.hens, label + ". Meyer Hatchery percentages of that first-year figure."));
    });
    parts.push(
      "<p>Assumptions next to this result: first-year eggs are the UNH yearly estimates, or the custom figure you typed. The year-by-year drop is Meyer Hatchery’s general rule of thumb, printed as “Average Estimated Annual Production Rate” and “Estimated Production.” Checkpoints that do not use Meyer sit beside this tool: UF/IFAS peak about 90% then about 65% after 12 months of lay; UNH 10 hens about 9 eggs a day, then 6 to 7 after 13 months; NC State 12 hens 9 or 10 eggs a day, then maybe 6 by the 12th month; Hy-Line Brown commercial hen-day percentages through 100 weeks of age.</p>"
    );
    return parts.join("");
  }

  function readModel(form) {
    var breedInput = form.querySelector('input[name="breed"]:checked');
    var presetInput = form.querySelector('input[name="preset"]:checked');
    var endInput = form.querySelector('input[name="end"]:checked');
    return plan(
      form.elements.hens.value,
      breedInput ? breedInput.value : "",
      form.elements.year.value,
      presetInput ? presetInput.value : "",
      endInput ? endInput.value : "both",
      form.elements.custom.value
    );
  }

  function syncForm(form) {
    var presetInput = form.querySelector('input[name="preset"]:checked');
    var preset = presetInput ? presetInput.value : "";
    var customField = form.querySelector("#custom-eggs-field");
    var endField = form.querySelector("#range-end-field");
    if (customField) customField.hidden = preset !== "custom";
    if (endField) endField.hidden = preset === "custom" || preset === "";
  }

  function init() {
    var form = document.getElementById("laying-years-calculator");
    var output = document.getElementById("laying-years-results");
    if (!form || !output) return;

    function update() {
      syncForm(form);
      output.innerHTML = render(readModel(form));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      update();
    });
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    update();
  }

  return {
    HENS_MIN: HENS_MIN,
    HENS_MAX: HENS_MAX,
    YEAR_MIN: YEAR_MIN,
    YEAR_MAX: YEAR_MAX,
    CUSTOM_MIN: CUSTOM_MIN,
    CUSTOM_MAX: CUSTOM_MAX,
    MEYER_PCT: MEYER_PCT,
    PRESETS: PRESETS,
    parseWhole: parseWhole,
    pctForYear: pctForYear,
    roundTenth: roundTenth,
    formatEggs: formatEggs,
    series: series,
    plan: plan,
    snapshot: snapshot,
    render: render,
    init: init,
  };
});
