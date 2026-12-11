/* Bedding volume for a rectangular coop floor.
   Volume in cubic feet = length (ft) × width (ft) × depth (in) / 12.
   Metres convert with ÷ 0.3048. Centimetres convert with ÷ 2.54.
   Litres = cubic feet × 28.3168.
   28.3168 is 0.3048³ × 1000 rounded to 4 decimal places.
   The exact product is 28.316846592 litres per cubic foot.
   Bags are that volume divided by the bag's expanded volume, rounded up.
   Display rounding does not change the package count:
   metres to 2 decimal places, square metres to 1, litres to the
   nearest litre, cubic feet to at most 1 decimal place.
   1 foot = 0.3048 metres = 3048/10000 metres.
   1 inch = 2.54 centimetres = 254/100 centimetres.
   1 square metre = 1 square foot × 0.09290304,
   and 0.09290304 = 9290304/100000000.
   tests/test_site.py checks these functions against Fraction. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.BeddingCalc = api;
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
  var DEPTH_MAX_IN = "24";
  var DEPTH_MAX_CM = "60.96";
  var BAG_MAX = "500";
  var MAX_PLACES = 16;
  /* 0.3048 m per foot. 2.54 cm per inch. 0.09290304 m² per ft².
     28.3168 L per cubic foot. */
  var M_NUM = 3048n;
  var M_DEN = 10000n;
  var CM_NUM = 254n;
  var CM_DEN = 100n;
  var M2_NUM = 9290304n;
  var M2_DEN = 100000000n;
  var L_NUM = 283168n;
  var L_DEN = 10000n;
  var DEPTH_PRESET = {
    ft: { regular: "3", deep: "6" },
    m: { regular: "7.62", deep: "15.24" },
  };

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
    if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
    var parts = text.split(".");
    var whole = parts[0];
    var frac = parts[1] || "";
    var den = 10n ** BigInt(frac.length);
    var num = BigInt(whole + frac);
    if (num <= 0n) return null;
    return reduce(num, den);
  }

  function exceedsMax(amount, capText) {
    var cap = parseAmount(capText);
    return amount.num * cap.den > cap.num * amount.den;
  }

  function sameAmount(amount, num, den) {
    return amount.num * den === amount.den * num;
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

  /* Reader display. Half-up. trimZeros drops a trailing decimal when
     the rounded value is a whole number ("at most N decimal places"). */
  function readerNumber(num, den, places, trimZeros) {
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
      rem *= 10n;
      digits.push(rem / den);
      rem %= den;
    }
    if (rem !== 0n) {
      rem *= 10n;
      if (rem / den >= 5n) {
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
    }
    if (trimZeros) {
      while (digits.length && digits[digits.length - 1] === 0n) digits.pop();
    }
    if (!digits.length) return sign + whole.toString();
    return sign + whole.toString() + "." + digits.join("");
  }

  function ceilDiv(num, den) {
    if (num < 0n || den <= 0n) throw new Error("ceil");
    if (num === 0n) return 0n;
    return (num + den - 1n) / den;
  }

  function plan(lengthRaw, widthRaw, unit, depthRaw, bagRaw, bagUnit, preset) {
    if (unit !== "ft" && unit !== "m") return { error: "Choose feet or metres." };
    if (bagUnit !== "cuft" && bagUnit !== "L") return { error: "Choose cubic feet or litres." };
    if (preset !== "flake" && preset !== "fine" && preset !== "custom") {
      return { error: "Choose a bag." };
    }
    var length = parseAmount(lengthRaw);
    var width = parseAmount(widthRaw);
    var depth = parseAmount(depthRaw);
    var bag = parseAmount(bagRaw);
    if (!length || !width) {
      return { error: "Enter a length and a width greater than 0, with at most 3 decimal places." };
    }
    if (!depth) {
      return { error: "Enter a bedding depth greater than 0, with at most 3 decimal places." };
    }
    if (!bag) {
      return { error: "Enter a bag volume greater than 0, with at most 3 decimal places." };
    }
    if (exceedsMax(length, DIM_MAX) || exceedsMax(width, DIM_MAX)) {
      return { error: "Enter a length and a width up to " + DIM_MAX + " in the unit you chose." };
    }
    var depthCap = unit === "ft" ? DEPTH_MAX_IN : DEPTH_MAX_CM;
    var depthName = unit === "ft" ? "inches" : "centimetres";
    if (exceedsMax(depth, depthCap)) {
      return { error: "Enter a bedding depth up to " + depthCap + " " + depthName + "." };
    }
    if (exceedsMax(bag, BAG_MAX)) {
      return { error: "Enter a bag volume up to " + BAG_MAX + " in the unit you chose." };
    }
    if (preset === "flake" && (bagUnit !== "cuft" || !sameAmount(bag, 8n, 1n))) {
      return { error: "The flake preset is 8 cubic feet expanded." };
    }
    if (preset === "fine" && (bagUnit !== "cuft" || !sameAmount(bag, 11n, 2n))) {
      return { error: "The fine preset is 5.5 cubic feet expanded." };
    }
    var lengthFt = unit === "ft" ? length : reduce(length.num * M_DEN, length.den * M_NUM);
    var widthFt = unit === "ft" ? width : reduce(width.num * M_DEN, width.den * M_NUM);
    var depthIn = unit === "ft" ? depth : reduce(depth.num * CM_DEN, depth.den * CM_NUM);
    var areaSqFt = reduce(lengthFt.num * widthFt.num, lengthFt.den * widthFt.den);
    var areaM2 = reduce(areaSqFt.num * M2_NUM, areaSqFt.den * M2_DEN);
    var volumeCuFt = reduce(areaSqFt.num * depthIn.num, areaSqFt.den * depthIn.den * 12n);
    var volumeL = reduce(volumeCuFt.num * L_NUM, volumeCuFt.den * L_DEN);
    var bagCuFt = bagUnit === "cuft" ? bag : reduce(bag.num * L_DEN, bag.den * L_NUM);
    var num = volumeCuFt.num * bagCuFt.den;
    var den = volumeCuFt.den * bagCuFt.num;
    var bags = ceilDiv(num, den);
    var depthCm = reduce(depthIn.num * CM_NUM, depthIn.den * CM_DEN);
    return {
      unit: unit,
      bagUnit: bagUnit,
      preset: preset,
      exactFit: num % den === 0n,
      areaSqFt: areaSqFt,
      areaM2: areaM2,
      depthIn: depthIn,
      depthCm: depthCm,
      volumeCuFt: volumeCuFt,
      volumeL: volumeL,
      bags: bags,
    };
  }

  function pair(amount) {
    return amount.num.toString() + "/" + amount.den.toString();
  }

  function snapshot(model) {
    return {
      unit: model.unit,
      bagUnit: model.bagUnit,
      preset: model.preset,
      exactFit: model.exactFit,
      areaSqFt: pair(model.areaSqFt),
      areaM2: pair(model.areaM2),
      depthIn: pair(model.depthIn),
      depthCm: pair(model.depthCm),
      volumeCuFt: pair(model.volumeCuFt),
      volumeL: pair(model.volumeL),
      bags: model.bags.toString(),
      areaSqFtText: formatAmount(model.areaSqFt.num, model.areaSqFt.den).text,
      areaM2Text: formatAmount(model.areaM2.num, model.areaM2.den).text,
      depthInText: formatAmount(model.depthIn.num, model.depthIn.den).text,
      depthCmText: formatAmount(model.depthCm.num, model.depthCm.den).text,
      volumeCuFtText: formatAmount(model.volumeCuFt.num, model.volumeCuFt.den).text,
      volumeLText: formatAmount(model.volumeL.num, model.volumeL.den).text,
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
    var area =
      "Floor area: " +
      amountText(model.areaSqFt.num, model.areaSqFt.den) +
      " square feet, which is " +
      readerNumber(model.areaM2.num, model.areaM2.den, 1, false) +
      " square metres to one decimal place.";
    var depth =
      "Depth: " +
      amountText(model.depthIn.num, model.depthIn.den) +
      " inches, which is " +
      amountText(model.depthCm.num, model.depthCm.den) +
      " centimetres, because inches × 2.54 = centimetres.";
    var volume =
      "Volume: " +
      readerNumber(model.volumeCuFt.num, model.volumeCuFt.den, 1, true) +
      " cubic feet, shown to at most one decimal place, which is " +
      readerNumber(model.volumeL.num, model.volumeL.den, 0, false) +
      " litres to the nearest litre. The package count divides the unrounded cubic feet by the expanded bag volume.";
    var bags = model.exactFit
      ? "Packages: " +
        model.bags.toString() +
        ". The volume divides the expanded bag volume evenly, so this count is not rounded up."
      : "Packages, rounded up: " +
        model.bags.toString() +
        ". The volume does not divide the expanded bag volume evenly, so the count rounds up to a whole package.";
    var presetLine;
    if (model.preset === "flake") {
      presetLine =
        "Bag: 8 cubic feet expanded, the figure on the Tractor Supply Flake Premium Pine Shavings page. That page also prints a compressed volume of 2.5 cubic feet. This count uses the expanded figure.";
    } else if (model.preset === "fine") {
      presetLine =
        "Bag: 5.5 cubic feet expanded, the figure on the Tractor Supply Fine Premium Pine Shavings page. That page also prints a compressed volume of 2.5 cubic feet. This count uses the expanded figure.";
    } else if (model.bagUnit === "L") {
      presetLine =
        "Bag: the expanded volume you typed, in litres, converted to cubic feet with ÷ 28.3168 before the division. This is your figure, not a preset from a product page.";
    } else {
      presetLine =
        "Bag: the expanded volume you typed, in cubic feet. This is your figure, not a preset from a product page.";
    }
    var extra =
      "Settling and compaction can leave less loose bedding than the expanded volume. Buying a little extra is sensible. None of the cited pages prints a percentage to add for that.";
    return (
      '<p class="results-lead">Bedding for this floor. Arithmetic only.</p><ul><li>' +
      [
        area,
        depth,
        volume,
        bags,
        presetLine,
        extra,
      ]
        .map(escapeHtml)
        .join("</li><li>") +
      "</li></ul>"
    );
  }

  function checkedValue(form, name) {
    var input = form.querySelector('input[name="' + name + '"]:checked');
    return input ? input.value : "";
  }

  function applyDepthPreset(form) {
    var mode = checkedValue(form, "depthMode");
    var unit = checkedValue(form, "unit") || "ft";
    if (mode !== "regular" && mode !== "deep") return;
    var table = DEPTH_PRESET[unit] || DEPTH_PRESET.ft;
    form.elements.depth.value = table[mode];
  }

  function applyBagPreset(form) {
    var preset = checkedValue(form, "bagPreset");
    if (preset === "flake") {
      form.elements.bag.value = "8";
      var cuft = form.querySelector('input[name="bagUnit"][value="cuft"]');
      if (cuft) cuft.checked = true;
    } else if (preset === "fine") {
      form.elements.bag.value = "5.5";
      var cuftFine = form.querySelector('input[name="bagUnit"][value="cuft"]');
      if (cuftFine) cuftFine.checked = true;
    }
  }

  function readModel(form) {
    return plan(
      form.elements.floorLength.value,
      form.elements.floorWidth.value,
      checkedValue(form, "unit"),
      form.elements.depth.value,
      form.elements.bag.value,
      checkedValue(form, "bagUnit"),
      checkedValue(form, "bagPreset")
    );
  }

  function syncUnit(form) {
    var unit = checkedValue(form, "unit") || "ft";
    var floorUnit = document.getElementById("bedding-floor-unit");
    var depthUnit = document.getElementById("bedding-depth-unit");
    if (floorUnit) floorUnit.textContent = unit === "m" ? "metres" : "feet";
    if (depthUnit) depthUnit.textContent = unit === "m" ? "centimetres" : "inches";
  }

  function init() {
    var form = document.getElementById("bedding-calculator");
    var output = document.getElementById("bedding-results");
    if (!form || !output) return;

    function update() {
      syncUnit(form);
      output.innerHTML = render(readModel(form));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      update();
    });
    form.addEventListener("input", function (event) {
      var target = event.target;
      if (target && target.name === "depth") {
        var customDepth = form.querySelector('input[name="depthMode"][value="custom"]');
        if (customDepth) customDepth.checked = true;
      }
      if (target && (target.name === "bag" || (target.name === "bagUnit" && target.value === "L"))) {
        var customBag = form.querySelector('input[name="bagPreset"][value="custom"]');
        if (customBag) customBag.checked = true;
      }
      update();
    });
    form.addEventListener("change", function (event) {
      var target = event.target;
      if (target && (target.name === "unit" || target.name === "depthMode")) {
        applyDepthPreset(form);
      }
      if (target && target.name === "bagPreset") {
        applyBagPreset(form);
      }
      update();
    });
    update();
  }

  return {
    DIM_MAX: DIM_MAX,
    DEPTH_MAX_IN: DEPTH_MAX_IN,
    DEPTH_MAX_CM: DEPTH_MAX_CM,
    BAG_MAX: BAG_MAX,
    parseAmount: parseAmount,
    plan: plan,
    snapshot: snapshot,
    formatDecimal: formatDecimal,
    formatAmount: formatAmount,
    readerNumber: readerNumber,
    render: render,
    init: init,
  };
});
