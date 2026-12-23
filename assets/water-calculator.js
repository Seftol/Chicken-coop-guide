/* Daily water arithmetic for the chicken-water guide.
   Rates are University of Kentucky Table 12.1, US gallons per 100 birds per day.
   Laying hens: 5.55 at 68°F (20°C), 10.57 at 89.6°F (32°C).
   Layer pullets: 2.64 growing and 3.43 mature at 68°F; 5.28 hot, printed for mature birds.
   Broiler chickens: 6.60 mature at 68°F, 13.21 hot. Growing broilers at 68°F are 4.23
   and are not a calculator choice.
   Extreme heat uses 4 times the mild baseline. Kentucky says extreme heat may easily
   quadruple the requirement. Minnesota says heat stress raises intake by 2 to 4 times.
   The 4 times figure is an upper-bound planning figure, not a measured flock result.
   1 US gallon = 128 fluid ounces = 3.785411784 litres.
   Drinker minima: SI 2002/1646 Schedule 3A and RSPCA. Nipples or cups: 1 per 10 hens,
   and never fewer than 2. Linear trough 2.5 cm per hen. Circular trough 1 cm per hen.
   tests/test_site.py checks these functions against Fraction. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.WaterCalc = api;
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
  var CAP_MAX = "500";
  var MAX_PLACES = 16;
  /* 3.785411784 L per US gallon. */
  var L_NUM = 3785411784n;
  var L_DEN = 1000000000n;
  var FLOZ_PER_GAL = 128n;
  var CM_PER_IN_NUM = 254n;
  var CM_PER_IN_DEN = 100n;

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

  function exceedsMax(amount) {
    var cap = parseAmount(CAP_MAX);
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

  function roundedText(num, den, places) {
    var shown = formatDecimal(num, den, places);
    if (!shown.rounded) return shown.text;
    return shown.text + " (rounded to " + places + " decimal places)";
  }

  function unitNoun(amount, unit) {
    var one = amount.num === amount.den;
    if (unit === "gal") return one ? "US gallon" : "US gallons";
    return one ? "litre" : "litres";
  }

  function ceilDiv(n, d) {
    return Math.floor((n + d - 1) / d);
  }

  function mildRate(type, stage) {
    if (type === "hens") return reduce(555n, 100n);
    if (type === "pullets") {
      if (stage === "growing") return reduce(264n, 100n);
      if (stage === "mature") return reduce(343n, 100n);
      return null;
    }
    if (type === "broilers") return reduce(660n, 100n);
    return null;
  }

  function hotRate(type) {
    if (type === "hens") return reduce(1057n, 100n);
    if (type === "pullets") return reduce(528n, 100n);
    if (type === "broilers") return reduce(1321n, 100n);
    return null;
  }

  function rateFor(type, stage, weather) {
    var mild = mildRate(type, type === "pullets" ? stage : "mature");
    if (!mild) return null;
    if (weather === "mild") return mild;
    if (weather === "hot") return hotRate(type);
    if (weather === "extreme") return reduce(mild.num * 4n, mild.den);
    return null;
  }

  function plan(birds, type, stage, weather, capacityRaw, unit) {
    if (type !== "hens" && type !== "pullets" && type !== "broilers") {
      return { error: "Choose a bird type." };
    }
    if (type === "pullets" && stage !== "growing" && stage !== "mature") {
      return { error: "Choose growing or mature layer pullets." };
    }
    if (weather !== "mild" && weather !== "hot" && weather !== "extreme") {
      return { error: "Choose mild weather, hot weather, or extreme heat stress." };
    }
    if (unit !== "gal" && unit !== "L") {
      return { error: "Choose US gallons or litres." };
    }
    if (!Number.isInteger(birds) || birds < BIRD_MIN || birds > BIRD_MAX) {
      return { error: "Enter a whole number of birds from " + BIRD_MIN + " to " + BIRD_MAX + "." };
    }
    var capacity = parseAmount(capacityRaw);
    if (!capacity) {
      return { error: "Enter a waterer capacity greater than 0, with at most 3 decimal places." };
    }
    if (exceedsMax(capacity)) {
      return { error: "Enter a waterer capacity up to " + CAP_MAX + " in the unit you chose." };
    }
    var usedStage = type === "pullets" ? stage : "mature";
    var rate = rateFor(type, usedStage, weather);
    var mild = mildRate(type, usedStage);
    var bird = BigInt(birds);
    var flockGal = reduce(rate.num * bird, rate.den * 100n);
    var perBirdGal = reduce(rate.num, rate.den * 100n);
    var flockFloz = reduce(flockGal.num * FLOZ_PER_GAL, flockGal.den);
    var perBirdFloz = reduce(perBirdGal.num * FLOZ_PER_GAL, perBirdGal.den);
    var flockL = reduce(flockGal.num * L_NUM, flockGal.den * L_DEN);
    var perBirdL = reduce(perBirdGal.num * L_NUM, perBirdGal.den * L_DEN);
    var capGal = unit === "gal" ? capacity : reduce(capacity.num * L_DEN, capacity.den * L_NUM);
    var days = reduce(capGal.num * flockGal.den, capGal.den * flockGal.num);
    var nipples = Math.max(2, ceilDiv(birds, 10));
    var linearCm = reduce(bird * 25n, 10n);
    var circularCm = reduce(bird, 1n);
    var linearIn = reduce(linearCm.num * CM_PER_IN_DEN, linearCm.den * CM_PER_IN_NUM);
    var circularIn = reduce(circularCm.num * CM_PER_IN_DEN, circularCm.den * CM_PER_IN_NUM);
    return {
      birds: birds,
      type: type,
      stage: usedStage,
      weather: weather,
      unit: unit,
      rate: rate,
      mild: mild,
      capacity: capacity,
      capGal: capGal,
      perBirdGal: perBirdGal,
      flockGal: flockGal,
      perBirdFloz: perBirdFloz,
      flockFloz: flockFloz,
      perBirdL: perBirdL,
      flockL: flockL,
      days: days,
      nipples: nipples,
      linearCm: linearCm,
      circularCm: circularCm,
      linearIn: linearIn,
      circularIn: circularIn,
      underOneDay: days.num < days.den,
    };
  }

  function pair(amount) {
    return amount.num.toString() + "/" + amount.den.toString();
  }

  function snapshot(model) {
    if (model.error) return { error: model.error };
    return {
      type: model.type,
      stage: model.stage,
      weather: model.weather,
      birds: String(model.birds),
      unit: model.unit,
      rate: pair(model.rate),
      flockGal: pair(model.flockGal),
      flockFloz: pair(model.flockFloz),
      flockL: pair(model.flockL),
      days: pair(model.days),
      daysText: formatAmount(model.days.num, model.days.den).text,
      nipples: String(model.nipples),
      linearCm: pair(model.linearCm),
      circularCm: pair(model.circularCm),
      underOneDay: model.underOneDay,
    };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function typeLabel(model) {
    if (model.type === "hens") return "laying hens";
    if (model.type === "broilers") return "mature broiler chickens";
    if (model.stage === "growing") return "growing layer pullets";
    return "mature layer pullets";
  }

  function weatherLabel(model) {
    if (model.weather === "mild") return "mild weather, Kentucky’s 68°F (20°C) column";
    if (model.weather === "hot") return "hot weather, Kentucky’s 89.6°F (32°C) column";
    return "extreme heat stress, 4 times the mild baseline";
  }

  function render(model) {
    if (model.error) {
      return '<p class="calc-error" role="alert">' + escapeHtml(model.error) + "</p>";
    }
    var lines = [];
    lines.push(
      "Birds: " +
        model.birds +
        " " +
        typeLabel(model) +
        ". Weather: " +
        weatherLabel(model) +
        ". Rate used: " +
        amountText(model.rate.num, model.rate.den) +
        " US gallons per 100 birds per day."
    );
    if (model.weather === "extreme") {
      lines.push(
        "Extreme heat: 4 × " +
          amountText(model.mild.num, model.mild.den) +
          " = " +
          amountText(model.rate.num, model.rate.den) +
          " gallons per 100 birds. Kentucky says the requirement may easily quadruple. Minnesota says intake rises by 2 to 4 times. This choice is the 4 times upper bound. It is not Kentucky’s 89.6°F column."
      );
    }
    if (model.type === "pullets" && model.weather === "hot") {
      lines.push(
        "Kentucky’s hot column for layer pullets is 5.28 gallons per 100 mature birds. The table does not print a separate hot figure for growing pullets. This hot result uses 5.28."
      );
    }
    if (model.type === "broilers") {
      lines.push(
        "Broiler choice: mature birds, 6.60 gallons per 100 at 68°F and 13.21 at 89.6°F. Kentucky also prints 4.23 gallons per 100 growing broilers at 68°F. That growing figure is in the table on this page and is not this calculator choice."
      );
    }
    lines.push(
      "Per bird: " +
        amountText(model.perBirdGal.num, model.perBirdGal.den) +
        " US gallons, " +
        amountText(model.perBirdFloz.num, model.perBirdFloz.den) +
        " fluid ounces, and " +
        roundedText(model.perBirdL.num, model.perBirdL.den, 3) +
        " litres a day. Fluid ounces are gallons × 128. Litres are gallons × 3.785411784."
    );
    lines.push(
      "Flock of " +
        model.birds +
        ": " +
        amountText(model.flockGal.num, model.flockGal.den) +
        " US gallons, " +
        amountText(model.flockFloz.num, model.flockFloz.den) +
        " fluid ounces, and " +
        roundedText(model.flockL.num, model.flockL.den, 3) +
        " litres a day."
    );
    var dayLine =
      "This waterer holds " +
      amountText(model.capacity.num, model.capacity.den) +
      " " +
      unitNoun(model.capacity, model.unit) +
      " and lasts " +
      roundedText(model.days.num, model.days.den, 3) +
      " days at that daily flock intake.";
    if (model.unit === "L") {
      dayLine +=
        " The litre capacity is converted to gallons with ÷ 3.785411784 before that division.";
    }
    lines.push(dayLine);
    if (model.underOneDay) {
      lines.push(
        "This waterer runs out in under 1 day at the chosen rate. Refill it before it is empty."
      );
    }
    if (model.weather === "hot" || model.weather === "extreme") {
      lines.push(
        "In heat, Minnesota says cool water, working drinkers, and routine flushing of lines and waterers encourage drinking. A day-count above 1 is not a reason to leave water sitting in the sun."
      );
    } else {
      lines.push(
        "The day count is intake at Kentucky’s table rate. Spills, leaks, and a second drinker change how fast a container empties. Check the water even when the count is more than 1 day."
      );
    }
    lines.push(
      "Minimum drinkers from England’s SI 2002/1646 Schedule 3A and the RSPCA laying-hen standards: " +
        model.nipples +
        " nipples or cups (1 per 10 hens, and never fewer than 2), " +
        amountText(model.linearCm.num, model.linearCm.den) +
        " cm of continuous or linear trough (" +
        roundedText(model.linearIn.num, model.linearIn.den, 2) +
        " inches), and " +
        amountText(model.circularCm.num, model.circularCm.den) +
        " cm of circular trough rim (" +
        roundedText(model.circularIn.num, model.circularIn.den, 2) +
        " inches). Inches are centimetres ÷ 2.54. Where drinking points are plumbed in, Schedule 3A also says at least two cups or two nipple drinkers shall be within reach of each hen. These are England laying-hen rules and RSPCA standards, not a United States backyard statute."
    );
    return (
      '<p class="results-lead">Water from the rate you chose</p><ul><li>' +
      lines.map(escapeHtml).join("</li><li>") +
      "</li></ul>"
    );
  }

  function parseBirds(raw) {
    if (!/^\d+$/.test(raw)) return null;
    var value = Number(raw);
    if (!Number.isInteger(value)) return null;
    return value;
  }

  function readModel(form) {
    var typeInput = form.querySelector('input[name="bird"]:checked');
    var stageInput = form.querySelector('input[name="stage"]:checked');
    var weatherInput = form.querySelector('input[name="weather"]:checked');
    var unitInput = form.querySelector('input[name="unit"]:checked');
    var type = typeInput ? typeInput.value : "";
    var stage = stageInput ? stageInput.value : "mature";
    var weather = weatherInput ? weatherInput.value : "";
    var unit = unitInput ? unitInput.value : "";
    var birds = parseBirds(form.elements.birds.value.trim());
    if (birds === null) {
      return { error: "Enter a whole number of birds from " + BIRD_MIN + " to " + BIRD_MAX + "." };
    }
    return plan(birds, type, stage, weather, form.elements.capacity.value, unit);
  }

  function init() {
    var form = document.getElementById("water-calculator");
    var output = document.getElementById("water-results");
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
    CAP_MAX: CAP_MAX,
    parseAmount: parseAmount,
    plan: plan,
    snapshot: snapshot,
    formatDecimal: formatDecimal,
    formatAmount: formatAmount,
    render: render,
    init: init,
  };
});
