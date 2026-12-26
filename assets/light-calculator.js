/* Coop light timer and bulb arithmetic for the chicken-light guide.
   Hour targets on this form: 14, 15, or 16 hours. Maine, Arizona, Georgia,
   and Oregon print 14 to 16 hours for laying hens. 15 hours is inside that
   range. It is also Maine’s trigger: turn lights on when natural day length
   falls below 15 hours.
   Morning-only schedule: extra minutes come off sunrise. Sunset is left alone.
   Uninterrupted dark minutes = 1440 minus total light minutes.
   England Schedule 5 says about one third of the day. 1440 ÷ 3 = 480 minutes.
   The regulation prints “about one third,” not the 8-hour figure.
   Ramp-up: 15 minutes a week (Maine; some authorities 30) or 30 minutes a week.
   Weeks are the gap from current natural daylight to the target, rounded up.
   Bulbs: Maine, one 60-watt incandescent (9-watt LED, 800 lumens) per 200 sq ft
   for ceilings up to 10 ft; one 75-watt (13-watt LED, 1,100 lumens) over 10 ft.
   Square metres = square feet × 0.09290304.
   tests/test_site.py checks these functions against Fraction. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.LightCalc = api;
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
  var AREA_MAX = "5000";
  var MAX_PLACES = 16;
  var DAY_MIN = 1440;
  var DARK_BENCHMARK_MIN = 480;
  var SQFT_PER_BULB = 200;
  /* 0.09290304 = 9290304/100000000. */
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
    var cap = parseAmount(AREA_MAX);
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

  function parseTime(raw) {
    var text = String(raw || "").trim();
    var match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
    if (!match) return null;
    var hours = Number(match[1]);
    var minutes = Number(match[2]);
    var seconds = match[3] === undefined ? 0 : Number(match[3]);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || !Number.isInteger(seconds)) {
      return null;
    }
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds !== 0) return null;
    return hours * 60 + minutes;
  }

  function formatClock(mins) {
    var day = "the same morning";
    var m = mins;
    if (m < 0) {
      m += DAY_MIN;
      day = "the previous evening";
    } else if (m >= DAY_MIN) {
      m -= DAY_MIN;
      day = "the next morning";
    }
    var h24 = Math.floor(m / 60);
    var min = m % 60;
    var suffix = h24 < 12 ? "a.m." : "p.m.";
    var h12 = h24 % 12;
    if (h12 === 0) h12 = 12;
    var label = h12 + ":" + (min < 10 ? "0" : "") + min + " " + suffix;
    return { label: label, day: day, minutes: m };
  }

  function formatDuration(mins) {
    var sign = mins < 0 ? "-" : "";
    var value = mins < 0 ? -mins : mins;
    var h = Math.floor(value / 60);
    var m = value % 60;
    var text = h + (h === 1 ? " hour" : " hours");
    if (m === 0) return sign + text;
    return sign + text + " " + m + (m === 1 ? " minute" : " minutes");
  }

  function ceilDivBig(num, den) {
    return (num + den - 1n) / den;
  }

  function ceilDiv(n, d) {
    return Math.floor((n + d - 1) / d);
  }

  function bulbSpec(ceiling) {
    if (ceiling === "upto10") {
      return {
        wattsLed: 9,
        lumens: 800,
        wattsIncandescent: 60,
        fluorescent: "14-watt fluorescent",
      };
    }
    if (ceiling === "over10") {
      return {
        wattsLed: 13,
        lumens: 1100,
        wattsIncandescent: 75,
        fluorescent: "22-watt fluorescent",
      };
    }
    return null;
  }

  function plan(sunriseRaw, sunsetRaw, targetHours, areaRaw, unit, ceiling, rampMinutes) {
    var sunrise = parseTime(sunriseRaw);
    var sunset = parseTime(sunsetRaw);
    if (sunrise === null || sunset === null) {
      return { error: "Enter a sunrise and a sunset as clock times." };
    }
    if (sunset <= sunrise) {
      return { error: "Sunset is not later than sunrise. Use both times from the same civil day." };
    }
    if (targetHours !== 14 && targetHours !== 15 && targetHours !== 16) {
      return { error: "Choose 14, 15, or 16 hours." };
    }
    if (unit !== "sqft" && unit !== "m2") {
      return { error: "Choose square feet or square metres." };
    }
    var spec = bulbSpec(ceiling);
    if (!spec) {
      return { error: "Choose a ceiling up to 10 feet, or a ceiling over 10 feet." };
    }
    if (rampMinutes !== 15 && rampMinutes !== 30) {
      return { error: "Choose 15 minutes a week or 30 minutes a week." };
    }
    var entered = parseAmount(areaRaw);
    if (!entered) {
      return { error: "Enter a floor area greater than 0, with at most 8 decimal places." };
    }
    if (exceedsMax(entered)) {
      return { error: "Enter a floor area up to " + AREA_MAX + " in the unit you chose." };
    }
    var sqft = unit === "sqft" ? entered : reduce(entered.num * M2_DEN, entered.den * M2_NUM);
    var enteredM2 = unit === "m2" ? entered : reduce(sqft.num * M2_NUM, sqft.den * M2_DEN);
    var daylight = sunset - sunrise;
    var target = targetHours * 60;
    var supplemental = daylight >= target ? 0 : target - daylight;
    var totalLight = daylight >= target ? daylight : target;
    var timerOn = sunrise - supplemental;
    var dark = DAY_MIN - totalLight;
    var gap = daylight >= target ? 0 : target - daylight;
    var rampWeeks = gap === 0 ? 0 : ceilDiv(gap, rampMinutes);
    var bulbs = Number(ceilDivBig(sqft.num, sqft.den * BigInt(SQFT_PER_BULB)));
    return {
      sunrise: sunrise,
      sunset: sunset,
      targetHours: targetHours,
      unit: unit,
      ceiling: ceiling,
      rampMinutes: rampMinutes,
      entered: entered,
      sqft: sqft,
      enteredM2: enteredM2,
      daylight: daylight,
      target: target,
      supplemental: supplemental,
      totalLight: totalLight,
      timerOn: timerOn,
      timerOff: sunrise,
      dark: dark,
      meetsDark: dark >= DARK_BENCHMARK_MIN,
      gap: gap,
      rampWeeks: rampWeeks,
      bulbs: bulbs,
      spec: spec,
      naturalMeetsTarget: daylight >= target,
    };
  }

  function pair(amount) {
    return amount.num.toString() + "/" + amount.den.toString();
  }

  function snapshot(model) {
    if (model.error) return { error: model.error };
    return {
      sunrise: String(model.sunrise),
      sunset: String(model.sunset),
      targetHours: String(model.targetHours),
      unit: model.unit,
      ceiling: model.ceiling,
      rampMinutes: String(model.rampMinutes),
      sqft: pair(model.sqft),
      enteredM2: pair(model.enteredM2),
      daylight: String(model.daylight),
      supplemental: String(model.supplemental),
      totalLight: String(model.totalLight),
      timerOn: String(model.timerOn),
      timerOff: String(model.timerOff),
      dark: String(model.dark),
      meetsDark: model.meetsDark,
      rampWeeks: String(model.rampWeeks),
      bulbs: String(model.bulbs),
      wattsLed: String(model.spec.wattsLed),
      naturalMeetsTarget: model.naturalMeetsTarget,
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
    var lines = [];
    var onClock = formatClock(model.timerOn);
    var offClock = formatClock(model.timerOff);
    var sunriseClock = formatClock(model.sunrise);
    var sunsetClock = formatClock(model.sunset);
    lines.push(
      "Arithmetic from the cited rules, not a measured coop. Sunrise " +
        sunriseClock.label +
        ", sunset " +
        sunsetClock.label +
        " Natural daylight is sunset minus sunrise: " +
        formatDuration(model.daylight) +
        "."
    );
    if (model.naturalMeetsTarget) {
      lines.push(
        "Natural daylight already meets or exceeds the " +
          model.targetHours +
          "-hour target, so supplemental morning light is 0. Total light stays at the natural day: " +
          formatDuration(model.totalLight) +
          "."
      );
    } else {
      lines.push(
        "Target " +
          model.targetHours +
          " hours. Supplemental morning light needed: " +
          formatDuration(model.supplemental) +
          " (" +
          model.targetHours +
          " hours minus natural daylight)."
      );
    }
    if (model.supplemental === 0) {
      lines.push(
        "Morning-only timer: no added morning light for this target. Timer ON and timer OFF are not used. Uninterrupted dark period: " +
          formatDuration(model.dark) +
          " (24 hours minus natural daylight)."
      );
    } else {
      lines.push(
        "Morning-only timer: Timer ON at " +
          onClock.label +
          (onClock.day === "the same morning" ? "" : " (" + onClock.day + ")") +
          ", which is sunrise minus the supplemental minutes. Timer OFF at " +
          offClock.label +
          ", at sunrise. Uninterrupted dark period: " +
          formatDuration(model.dark) +
          " (24 hours minus total light)."
      );
    }
    if (model.meetsDark) {
      lines.push(
        "England Schedule 5 asks for an uninterrupted dark period lasting, by way of indication, about one third of the day. 24 hours ÷ 3 = 8 hours. This dark period is " +
          formatDuration(model.dark) +
          ", so it meets that ~8-hour benchmark. The regulation is England’s laying-hen rule. It is not a law outside England."
      );
    } else {
      lines.push(
        "England Schedule 5 asks for an uninterrupted dark period lasting, by way of indication, about one third of the day. 24 hours ÷ 3 = 8 hours. This dark period is " +
          formatDuration(model.dark) +
          ", so it does not meet that ~8-hour benchmark. The regulation is England’s laying-hen rule. It is not a law outside England."
      );
    }
    if (model.rampWeeks === 0) {
      lines.push(
        "Gradual ramp-up: natural daylight is already at or above the target, so the weeks from current natural daylight to the target are 0."
      );
    } else {
      lines.push(
        "Gradual ramp-up from current natural daylight to the " +
          model.targetHours +
          "-hour target, at " +
          model.rampMinutes +
          " minutes a week: gap " +
          formatDuration(model.gap) +
          ", " +
          model.rampWeeks +
          (model.rampWeeks === 1 ? " week" : " weeks") +
          " when the gap is divided by " +
          model.rampMinutes +
          " and rounded up to a whole week. Maine prints 15 minutes a week, and says some authorities recommend 30. Arizona prints 15–30 minutes a week."
      );
    }
    var areaLine =
      "Floor area: " +
      amountText(model.sqft.num, model.sqft.den) +
      " square feet, " +
      amountText(model.enteredM2.num, model.enteredM2.den) +
      " square metres. Square metres are square feet × 0.09290304.";
    if (model.unit === "m2") {
      areaLine += " Square feet are square metres ÷ 0.09290304.";
    }
    lines.push(areaLine);
    lines.push(
      "Bulb count: " +
        model.bulbs +
        (model.bulbs === 1 ? " bulb" : " bulbs") +
        ", ceil(area ÷ 200 square feet). " +
        (model.ceiling === "upto10"
          ? "Ceiling up to 10 ft (3.05 m when 10 × 0.3048 is rounded to two decimal places): one 9-watt warm-white LED (800 lumens, 60-watt incandescent equivalent) per 200 sq ft (18.58 m² when 200 × 0.09290304 is rounded to two decimal places)."
          : "Ceiling over 10 ft (3.05 m): one 13-watt warm-white LED (1,100 lumens, 75-watt incandescent equivalent) per 200 sq ft.") +
        " Maine prints that rule for small laying flocks. Arizona prints one 60-watt incandescent or 9-watt LED per 200 square feet of coop and run, and does not print the over-10-foot row."
    );
    return (
      '<p class="results-lead">Light, timer, ramp-up, and bulbs from the cited rules</p><ul><li>' +
      lines.map(escapeHtml).join("</li><li>") +
      "</li></ul>"
    );
  }

  function readModel(form) {
    var targetInput = form.querySelector('input[name="target"]:checked');
    var unitInput = form.querySelector('input[name="unit"]:checked');
    var ceilingInput = form.querySelector('input[name="ceiling"]:checked');
    var rampInput = form.querySelector('input[name="ramp"]:checked');
    var target = targetInput ? Number(targetInput.value) : NaN;
    var unit = unitInput ? unitInput.value : "";
    var ceiling = ceilingInput ? ceilingInput.value : "";
    var ramp = rampInput ? Number(rampInput.value) : NaN;
    return plan(
      form.elements.sunrise.value,
      form.elements.sunset.value,
      target,
      form.elements.area.value,
      unit,
      ceiling,
      ramp
    );
  }

  function init() {
    var form = document.getElementById("light-calculator");
    var output = document.getElementById("light-results");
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
    AREA_MAX: AREA_MAX,
    DAY_MIN: DAY_MIN,
    DARK_BENCHMARK_MIN: DARK_BENCHMARK_MIN,
    parseAmount: parseAmount,
    parseTime: parseTime,
    plan: plan,
    snapshot: snapshot,
    formatDecimal: formatDecimal,
    formatAmount: formatAmount,
    formatClock: formatClock,
    formatDuration: formatDuration,
    render: render,
    init: init,
  };
});
