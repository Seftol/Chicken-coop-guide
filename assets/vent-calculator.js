/* Vent-area arithmetic for the ventilation guide.
   Three published rules, side by side. No average.
   Square metres = square feet × 0.09290304.
   Square centimetres = square inches × 6.4516.
   tests/test_site.py checks these functions against Fraction. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.VentCalc = api;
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
  var FLOOR_MAX = "5000";
  /* Input allows 8 decimal places. Products of those inputs and 0.09290304
     or 6.4516 terminate within 16 places. Longer results are rounded. */
  var MAX_PLACES = 16;

  /* 0.09290304 = 9290304/100000000. 6.4516 = 64516/10000. */
  var M2_NUM = 9290304n;
  var M2_DEN = 100000000n;
  var CM2_NUM = 64516n;
  var CM2_DEN = 10000n;
  var SQIN_PER_SQFT = 144n;
  var KY_NUM = 6n;
  var KY_DEN = 25n;

  function gcd(a, b) {
    if (a < 0n) a = -a;
    if (b < 0n) b = -b;
    while (b) {
      var t = a % b;
      a = b;
      b = t;
    }
    return a;
  }

  function reduce(num, den) {
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    if (den === 0n) throw new Error("zero denominator");
    var g = gcd(num, den);
    return { num: num / g, den: den / g };
  }

  function parseAmount(raw) {
    var text = String(raw).trim();
    if (!/^\d+(\.\d{1,8})?$/.test(text)) return null;
    var parts = text.split(".");
    var whole = parts[0];
    var frac = parts[1] || "";
    var den = 10n ** BigInt(frac.length);
    var num = BigInt(whole + frac);
    if (num <= 0n) return null;
    return reduce(num, den);
  }

  function exceedsMax(amount) {
    var cap = parseAmount(FLOOR_MAX);
    return amount.num * cap.den > cap.num * amount.den;
  }

  /* Exact decimal within `places`, or half-up to that many places. */
  function formatDecimal(num, den, places) {
    if (den <= 0n) throw new Error("denominator");
    var sign = "";
    if (num < 0n) {
      sign = "-";
      num = -num;
    }
    var whole = num / den;
    var rem = num % den;
    var digits = [];
    var i;
    for (i = 0; i < places; i++) {
      if (rem === 0n) break;
      rem *= 10n;
      digits.push(rem / den);
      rem %= den;
    }
    if (rem === 0n) {
      while (digits.length && digits[digits.length - 1] === 0n) digits.pop();
      if (!digits.length) return { text: sign + whole.toString(), rounded: false };
      return { text: sign + whole.toString() + "." + digits.join(""), rounded: false };
    }
    rem *= 10n;
    var next = rem / den;
    while (digits.length < places) digits.push(0n);
    if (next >= 5n) {
      var carry = 1n;
      var k = places - 1;
      while (k >= 0 && carry) {
        var sum = digits[k] + carry;
        if (sum === 10n) {
          digits[k] = 0n;
          carry = 1n;
        } else {
          digits[k] = sum;
          carry = 0n;
        }
        k--;
      }
      if (carry) whole += 1n;
    }
    return { text: sign + whole.toString() + "." + digits.join(""), rounded: true };
  }

  function formatAmount(num, den) {
    var exact = formatDecimal(num, den, MAX_PLACES);
    if (!exact.rounded) return exact;
    return formatDecimal(num, den, 2);
  }

  function amountText(num, den) {
    var shown = formatAmount(num, den);
    if (!shown.rounded) return shown.text;
    return shown.text + " (rounded to two decimal places)";
  }

  function openings(floorRaw, unit, birds) {
    if (unit !== "sqft" && unit !== "m2") return { error: "Choose square feet or square metres." };
    if (!Number.isInteger(birds) || birds < BIRD_MIN || birds > BIRD_MAX) {
      return { error: "Enter a whole number of birds from " + BIRD_MIN + " to " + BIRD_MAX + "." };
    }
    var entered = parseAmount(floorRaw);
    if (!entered) {
      return { error: "Enter a floor area greater than 0, with at most 8 decimal places." };
    }
    if (exceedsMax(entered)) {
      return { error: "Enter a floor area up to " + FLOOR_MAX + " in the unit you chose." };
    }
    var sqft = unit === "sqft" ? entered : reduce(entered.num * M2_DEN, entered.den * M2_NUM);
    var kySqIn = reduce(sqft.num * KY_NUM, sqft.den * KY_DEN);
    var kyCm2 = reduce(kySqIn.num * CM2_NUM, kySqIn.den * CM2_DEN);
    var perTenSqFt = reduce(sqft.num, sqft.den * 10n);
    var perTenM2 = reduce(perTenSqFt.num * M2_NUM, perTenSqFt.den * M2_DEN);
    var perTenSqIn = reduce(perTenSqFt.num * SQIN_PER_SQFT, perTenSqFt.den);
    var bird = BigInt(birds);
    var perBirdSqFt = reduce(bird, 1n);
    var perBirdM2 = reduce(bird * M2_NUM, M2_DEN);
    var perBirdSqIn = reduce(bird * SQIN_PER_SQFT, 1n);
    var ratioTen = reduce(perTenSqIn.num * kySqIn.den, perTenSqIn.den * kySqIn.num);
    var ratioBird = reduce(perBirdSqIn.num * kySqIn.den, perBirdSqIn.den * kySqIn.num);
    var enteredM2 = unit === "m2" ? entered : reduce(sqft.num * M2_NUM, sqft.den * M2_DEN);
    return {
      unit: unit,
      birds: birds,
      entered: entered,
      sqft: sqft,
      enteredM2: enteredM2,
      kySqIn: kySqIn,
      kyCm2: kyCm2,
      perTenSqFt: perTenSqFt,
      perTenM2: perTenM2,
      perTenSqIn: perTenSqIn,
      perBirdSqFt: perBirdSqFt,
      perBirdM2: perBirdM2,
      perBirdSqIn: perBirdSqIn,
      ratioTen: ratioTen,
      ratioBird: ratioBird,
    };
  }

  function pair(amount) {
    return amount.num.toString() + "/" + amount.den.toString();
  }

  function snapshot(model) {
    return {
      sqft: pair(model.sqft),
      kySqIn: pair(model.kySqIn),
      kyCm2: pair(model.kyCm2),
      perTenSqFt: pair(model.perTenSqFt),
      perTenM2: pair(model.perTenM2),
      perTenSqIn: pair(model.perTenSqIn),
      perBirdSqFt: pair(model.perBirdSqFt),
      perBirdM2: pair(model.perBirdM2),
      perBirdSqIn: pair(model.perBirdSqIn),
      ratioTen: pair(model.ratioTen),
      ratioBird: pair(model.ratioBird),
      kySqInText: formatAmount(model.kySqIn.num, model.kySqIn.den).text,
      kyCm2Text: formatAmount(model.kyCm2.num, model.kyCm2.den).text,
      kyCm2Two: formatDecimal(model.kyCm2.num, model.kyCm2.den, 2).text,
      floorM2Text: formatAmount(model.enteredM2.num, model.enteredM2.den).text,
      perTenSqFtText: formatAmount(model.perTenSqFt.num, model.perTenSqFt.den).text,
      perTenM2Text: formatAmount(model.perTenM2.num, model.perTenM2.den).text,
      perTenSqInText: formatAmount(model.perTenSqIn.num, model.perTenSqIn.den).text,
      perBirdM2Text: formatAmount(model.perBirdM2.num, model.perBirdM2.den).text,
      ratioTenText: formatAmount(model.ratioTen.num, model.ratioTen.den).text,
      ratioBirdText: formatAmount(model.ratioBird.num, model.ratioBird.den).text,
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
    if (model.error) {
      return '<p class="calc-error" role="alert">' + escapeHtml(model.error) + "</p>";
    }
    var floorLine;
    if (model.unit === "sqft") {
      floorLine =
        "Floor " +
        amountText(model.sqft.num, model.sqft.den) +
        " square feet, which is " +
        amountText(model.enteredM2.num, model.enteredM2.den) +
        " square metres.";
    } else {
      floorLine =
        "Floor " +
        amountText(model.entered.num, model.entered.den) +
        " square metres, which is " +
        amountText(model.sqft.num, model.sqft.den) +
        " square feet. The Kentucky inlet uses the square-foot floor.";
    }
    var ky =
      "Kentucky minimum inlet: " +
      amountText(model.kySqIn.num, model.kySqIn.den) +
      " square inches (" +
      amountText(model.kyCm2.num, model.kyCm2.den) +
      " square centimetres).";
    var ten =
      "1 square foot per 10 square feet of floor: " +
      amountText(model.perTenSqFt.num, model.perTenSqFt.den) +
      " square feet (" +
      amountText(model.perTenM2.num, model.perTenM2.den) +
      " square metres), which is " +
      amountText(model.perTenSqIn.num, model.perTenSqIn.den) +
      " square inches.";
    var bird =
      "1 square foot per bird: " +
      model.birds +
      " square feet (" +
      amountText(model.perBirdM2.num, model.perBirdM2.den) +
      " square metres), which is " +
      amountText(model.perBirdSqIn.num, model.perBirdSqIn.den) +
      " square inches.";
    var ratios =
      "The 1-per-10 opening is " +
      amountText(model.ratioTen.num, model.ratioTen.den) +
      " times the Kentucky inlet. The per-bird opening is " +
      amountText(model.ratioBird.num, model.ratioBird.den) +
      " times the Kentucky inlet. The first multiple is 60 for any floor, because both of those rules scale with floor area. The second multiple changes with how many birds share the floor.";
    return (
      '<p class="results-lead">Three openings, side by side. Arithmetic only.</p><ul><li>' +
      escapeHtml(ky) +
      "</li><li>" +
      escapeHtml(ten) +
      "</li><li>" +
      escapeHtml(bird) +
      "</li></ul><p>" +
      escapeHtml(floorLine) +
      "</p><p>" +
      escapeHtml(ratios) +
      "</p><p>The Kentucky line is that publication’s minimum inlet, not a summer target. The other two lines are rules of thumb. This form does not average them.</p>"
    );
  }

  function parseBirds(raw) {
    if (!/^\d+$/.test(raw)) return null;
    var value = Number(raw);
    if (!Number.isInteger(value)) return null;
    return value;
  }

  function readModel(form) {
    var unitInput = form.querySelector('input[name="unit"]:checked');
    var unit = unitInput ? unitInput.value : "";
    var birds = parseBirds(form.elements.birds.value.trim());
    if (birds === null) {
      return { error: "Enter a whole number of birds from " + BIRD_MIN + " to " + BIRD_MAX + "." };
    }
    return openings(form.elements.floor.value, unit, birds);
  }

  function init() {
    var form = document.getElementById("vent-calculator");
    var output = document.getElementById("vent-results");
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
    BIRD_MIN: BIRD_MIN,
    BIRD_MAX: BIRD_MAX,
    FLOOR_MAX: FLOOR_MAX,
    parseAmount: parseAmount,
    openings: openings,
    snapshot: snapshot,
    formatDecimal: formatDecimal,
    formatAmount: formatAmount,
    init: init,
  };
});
