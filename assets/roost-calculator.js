/* Perch-length calculator for the roost-space page.
   Inch rates: centimetres = ceil(inches × 2.54).
   Centimetre rates: inches = ceil(centimetres / 2.54).
   tests/test_site.py checks these functions against the static tables. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.RoostCalc = api;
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
  var BIRD_MIN = 1;
  var BIRD_MAX = 40;

  var RATES = [
    { id: "in4", inches: 4, name: "Penn State, 4 inches per bantam" },
    { id: "in5", inches: 5, name: "Oregon State, 5 inches per bird (low end of 5 to 10)" },
    { id: "in6", inches: 6, name: "6 inches per bird" },
    { id: "in8", inches: 8, name: "8 inches per bird" },
    { id: "in9", inches: 9, name: "Minnesota, 9 inches per chicken" },
    { id: "in10", inches: 10, name: "10 inches per bird (high end of the printed ranges)" },
    { id: "in12", inches: 12, name: "Kentucky ASC-246, 12 inches per chicken" },
    { id: "cm15", cm: 15, name: "15 centimetres per bird" },
    { id: "cm25", cm: 25, name: "British Hen Welfare Trust, 25 centimetres per hen" },
  ];

  function rateById(id) {
    for (var i = 0; i < RATES.length; i++) {
      if (RATES[i].id === id) return RATES[i];
    }
    return null;
  }

  /* ceil(inches * 2.54) = ceil(inches * 254 / 100), exact for whole inches. */
  function cmFromInches(inches) {
    if (!Number.isInteger(inches) || inches < 0) throw new Error("inches must be a whole number");
    return Math.floor((inches * 254 + 99) / 100);
  }

  /* ceil(cm / 2.54) = ceil(cm * 100 / 254), exact for whole centimetres. */
  function inchesFromCm(cm) {
    if (!Number.isInteger(cm) || cm < 0) throw new Error("centimetres must be a whole number");
    return Math.floor((cm * 100 + 253) / 254);
  }

  /* inches * 2.54 as a decimal string, from hundredths, with trailing zeros trimmed. */
  function inchesToCmText(inches) {
    var hundredths = inches * 254;
    var whole = Math.floor(hundredths / 100);
    var frac = hundredths % 100;
    if (frac === 0) return String(whole);
    if (frac % 10 === 0) return whole + "." + String(frac / 10);
    return whole + "." + (frac < 10 ? "0" : "") + frac;
  }

  /* cm / 2.54 rounded half up to two decimal places, from integer arithmetic. */
  function cmToInchesText(cm) {
    var hundredths = Math.floor((cm * 10000 + 127) / 254);
    var whole = Math.floor(hundredths / 100);
    var frac = hundredths % 100;
    var fracText = frac < 10 ? "0" + frac : String(frac);
    return whole + "." + fracText;
  }

  function lengthFor(birds, rate) {
    if (!Number.isInteger(birds) || birds < BIRD_MIN) {
      throw new Error("bird count must be a positive whole number");
    }
    if (Number.isInteger(rate.inches)) {
      var inches = rate.inches * birds;
      return { inches: inches, cm: cmFromInches(inches), from: "in" };
    }
    if (Number.isInteger(rate.cm)) {
      var cm = rate.cm * birds;
      return { inches: inchesFromCm(cm), cm: cm, from: "cm" };
    }
    throw new Error("rate needs inches or centimetres");
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function arithmeticText(birds, rate, result) {
    if (result.from === "in") {
      var product = inchesToCmText(result.inches);
      var step = rate.inches + " × " + birds + " = " + result.inches + " inches. ";
      step += result.inches + " × 2.54 = " + product + ". ";
      if (String(result.cm) === product) return step + "That is already " + result.cm + " centimetres.";
      return step + "Rounded up to " + result.cm + " centimetres.";
    }
    var quotient = cmToInchesText(result.cm);
    var cmStep = rate.cm + " × " + birds + " = " + result.cm + " centimetres. ";
    cmStep += result.cm + " ÷ 2.54 = " + quotient + ". ";
    if (Number(quotient) === result.inches) return cmStep + "That is already " + result.inches + " inches.";
    return cmStep + "Rounded up to " + result.inches + " inches.";
  }

  function render(model) {
    if (model.error) {
      return '<p class="calc-error" role="alert">' + escapeHtml(model.error) + "</p>";
    }
    var lead = model.result.inches + " inches (" + model.result.cm + " centimetres) at " + model.rate.name + ".";
    return (
      '<p class="results-lead">' +
      escapeHtml(lead) +
      "</p><p>" +
      escapeHtml(arithmeticText(model.birds, model.rate, model.result)) +
      "</p>"
    );
  }

  function parseWhole(raw) {
    if (!/^\d+$/.test(raw)) return null;
    var value = Number(raw);
    if (!Number.isInteger(value)) return null;
    return value;
  }

  function readModel(form) {
    var input = form.querySelector('input[name="rate"]:checked');
    var rate = input ? rateById(input.value) : null;
    if (!rate) return { error: "Choose one published perch figure." };
    var birds = parseWhole(form.elements.birds.value.trim());
    if (birds === null || birds < BIRD_MIN || birds > BIRD_MAX) {
      return { error: "Enter a whole number of birds from " + BIRD_MIN + " to " + BIRD_MAX + "." };
    }
    return { birds: birds, rate: rate, result: lengthFor(birds, rate) };
  }

  function init() {
    var form = document.getElementById("roost-calculator");
    var output = document.getElementById("roost-results");
    if (!form || !output) return;

    function update() {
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
    RATES: RATES,
    BIRD_MIN: BIRD_MIN,
    BIRD_MAX: BIRD_MAX,
    cmFromInches: cmFromInches,
    inchesFromCm: inchesFromCm,
    lengthFor: lengthFor,
    init: init,
  };
});
