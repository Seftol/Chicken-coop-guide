/* Mesh area for a rectangular run.
   Walls: 2 × (length + width) × height.
   Apron or bury strip: 2 × (length + width) × depth.
   Roof: length × width, or zero when the roof is uncovered.
   Roll length: total area ÷ roll width.
   Rolls: that length ÷ roll length, rounded up.
   1 foot = 0.3048 metres = 3048/10000 metres.
   1 square metre = 1 square foot / 0.09290304,
   and 0.09290304 = 9290304/100000000.
   tests/test_site.py checks these functions against Fraction. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.MeshCalc = api;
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
  var DIM_MAX = "500";
  var APRON_MAX_IN = "96";
  var APRON_MAX_CM = "250";
  var PLACES = 3;
  var MAX_PLACES = 16;
  /* 0.3048 m per foot. 0.09290304 m² per ft². */
  var M_PER_FT_NUM = 3048n;
  var M_PER_FT_DEN = 10000n;
  var M2_NUM = 9290304n;
  var M2_DEN = 100000000n;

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

  function parseAmount(raw, allowZero) {
    var text = String(raw).trim();
    if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
    var parts = text.split(".");
    var whole = parts[0];
    var frac = parts[1] || "";
    var den = 10n ** BigInt(frac.length);
    var num = BigInt(whole + frac);
    if (num < 0n) return null;
    if (num === 0n) return allowZero ? { num: 0n, den: 1n } : null;
    return reduce(num, den);
  }

  function exceedsMax(amount, capText) {
    var cap = parseAmount(capText, false);
    return amount.num * cap.den > cap.num * amount.den;
  }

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

  function ceilDiv(num, den) {
    if (num < 0n || den <= 0n) throw new Error("ceil");
    if (num === 0n) return 0n;
    return (num + den - 1n) / den;
  }

  function plan(lengthRaw, widthRaw, heightRaw, unit, apronRaw, roof, rollWidthRaw, rollLengthRaw) {
    if (unit !== "ft" && unit !== "m") return { error: "Choose feet or metres." };
    if (roof !== true && roof !== false) return { error: "Choose whether the roof is covered." };
    var length = parseAmount(lengthRaw, false);
    var width = parseAmount(widthRaw, false);
    var height = parseAmount(heightRaw, false);
    var apron = parseAmount(apronRaw, true);
    var rollWidth = parseAmount(rollWidthRaw, false);
    var rollLength = parseAmount(rollLengthRaw, false);
    if (!length || !width || !height) {
      return { error: "Enter a length, width, and height greater than 0, with at most 3 decimal places." };
    }
    if (!apron) {
      return { error: "Enter an apron or bury depth of 0 or more, with at most 3 decimal places." };
    }
    if (!rollWidth || !rollLength) {
      return { error: "Enter a roll width and a roll length greater than 0, with at most 3 decimal places." };
    }
    if (exceedsMax(length, DIM_MAX) || exceedsMax(width, DIM_MAX) || exceedsMax(height, DIM_MAX)) {
      return { error: "Enter a length, width, and height up to " + DIM_MAX + " in the unit you chose." };
    }
    var apronCap = unit === "ft" ? APRON_MAX_IN : APRON_MAX_CM;
    var apronName = unit === "ft" ? "inches" : "centimetres";
    if (exceedsMax(apron, apronCap)) {
      return { error: "Enter an apron or bury depth up to " + apronCap + " " + apronName + "." };
    }
    if (exceedsMax(rollWidth, DIM_MAX) || exceedsMax(rollLength, DIM_MAX)) {
      return { error: "Enter a roll width and a roll length up to " + DIM_MAX + " in the unit you chose." };
    }
    var perimeter = reduce(2n * (length.num * width.den + width.num * length.den), length.den * width.den);
    var walls = reduce(perimeter.num * height.num, perimeter.den * height.den);
    var depth = unit === "ft" ? reduce(apron.num, apron.den * 12n) : reduce(apron.num, apron.den * 100n);
    var apronArea = reduce(perimeter.num * depth.num, perimeter.den * depth.den);
    var roofArea = roof ? reduce(length.num * width.num, length.den * width.den) : { num: 0n, den: 1n };
    var total = reduce(
      walls.num * apronArea.den * roofArea.den +
        apronArea.num * walls.den * roofArea.den +
        roofArea.num * walls.den * apronArea.den,
      walls.den * apronArea.den * roofArea.den
    );
    var linear = reduce(total.num * rollWidth.den, total.den * rollWidth.num);
    var rolls = ceilDiv(linear.num * rollLength.den, linear.den * rollLength.num);
    var totalOther =
      unit === "ft"
        ? reduce(total.num * M2_NUM, total.den * M2_DEN)
        : reduce(total.num * M2_DEN, total.den * M2_NUM);
    var linearOther =
      unit === "ft"
        ? reduce(linear.num * M_PER_FT_NUM, linear.den * M_PER_FT_DEN)
        : reduce(linear.num * M_PER_FT_DEN, linear.den * M_PER_FT_NUM);
    return {
      unit: unit,
      roof: roof,
      walls: walls,
      apronArea: apronArea,
      roofArea: roofArea,
      total: total,
      totalOther: totalOther,
      linear: linear,
      linearOther: linearOther,
      rolls: rolls,
    };
  }

  function pair(amount) {
    return amount.num.toString() + "/" + amount.den.toString();
  }

  function snapshot(model) {
    return {
      unit: model.unit,
      roof: model.roof,
      walls: pair(model.walls),
      apron: pair(model.apronArea),
      roofArea: pair(model.roofArea),
      total: pair(model.total),
      totalOther: pair(model.totalOther),
      linear: pair(model.linear),
      linearOther: pair(model.linearOther),
      rolls: model.rolls.toString(),
      wallsText: formatAmount(model.walls.num, model.walls.den).text,
      apronText: formatAmount(model.apronArea.num, model.apronArea.den).text,
      roofText: formatAmount(model.roofArea.num, model.roofArea.den).text,
      totalText: formatAmount(model.total.num, model.total.den).text,
      totalOtherText: formatAmount(model.totalOther.num, model.totalOther.den).text,
      linearText: formatAmount(model.linear.num, model.linear.den).text,
      linearOtherText: formatAmount(model.linearOther.num, model.linearOther.den).text,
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
    var primary = model.unit === "ft" ? "square feet" : "square metres";
    var other = model.unit === "ft" ? "square metres" : "square feet";
    var lengthName = model.unit === "ft" ? "feet" : "metres";
    var otherLength = model.unit === "ft" ? "metres" : "feet";
    var walls = "Walls: " + amountText(model.walls.num, model.walls.den) + " " + primary + ".";
    var apron = "Apron or bury strip: " + amountText(model.apronArea.num, model.apronArea.den) + " " + primary + ".";
    var roof = model.roof
      ? "Roof: " + amountText(model.roofArea.num, model.roofArea.den) + " " + primary + "."
      : "Roof: 0. The roof is not covered, so it is not in the total.";
    var total =
      "Total: " +
      amountText(model.total.num, model.total.den) +
      " " +
      primary +
      ", which is " +
      amountText(model.totalOther.num, model.totalOther.den) +
      " " +
      other +
      ".";
    var linear =
      "Roll length to buy, before overlaps: " +
      amountText(model.linear.num, model.linear.den) +
      " " +
      lengthName +
      " (" +
      amountText(model.linearOther.num, model.linearOther.den) +
      " " +
      otherLength +
      ").";
    var rolls =
      "Rolls, rounded up: " +
      model.rolls.toString() +
      ". Overlaps, corners, and offcuts are not included. Add mesh for them. This is the total area divided by the roll width. It is not a cutting diagram.";
    return (
      '<p class="results-lead">Mesh for this rectangle. Arithmetic only.</p><ul><li>' +
      escapeHtml(walls) +
      "</li><li>" +
      escapeHtml(apron) +
      "</li><li>" +
      escapeHtml(roof) +
      "</li><li>" +
      escapeHtml(total) +
      "</li><li>" +
      escapeHtml(linear) +
      "</li><li>" +
      escapeHtml(rolls) +
      "</li></ul>"
    );
  }

  function readBool(form) {
    var input = form.querySelector('input[name="roof"]:checked');
    if (!input) return null;
    if (input.value === "yes") return true;
    if (input.value === "no") return false;
    return null;
  }

  function readModel(form) {
    var unitInput = form.querySelector('input[name="unit"]:checked');
    var unit = unitInput ? unitInput.value : "";
    var roof = readBool(form);
    if (roof === null) return { error: "Choose whether the roof is covered." };
    return plan(
      form.elements.runLength.value,
      form.elements.width.value,
      form.elements.height.value,
      unit,
      form.elements.apron.value,
      roof,
      form.elements.rollWidth.value,
      form.elements.rollLength.value
    );
  }

  function syncUnit(form) {
    var unitInput = form.querySelector('input[name="unit"]:checked');
    var unit = unitInput ? unitInput.value : "ft";
    var apronUnit = document.getElementById("apron-unit");
    var lengthUnit = document.getElementById("run-unit");
    var rollUnit = document.getElementById("roll-unit");
    if (apronUnit) apronUnit.textContent = unit === "m" ? "centimetres" : "inches";
    if (lengthUnit) lengthUnit.textContent = unit === "m" ? "metres" : "feet";
    if (rollUnit) rollUnit.textContent = unit === "m" ? "metres" : "feet";
  }

  function init() {
    var form = document.getElementById("mesh-calculator");
    var output = document.getElementById("mesh-results");
    if (!form || !output) return;

    function update() {
      syncUnit(form);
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
    DIM_MAX: DIM_MAX,
    parseAmount: parseAmount,
    plan: plan,
    snapshot: snapshot,
    formatDecimal: formatDecimal,
    formatAmount: formatAmount,
    render: render,
    init: init,
  };
});
