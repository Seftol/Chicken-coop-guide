/* Purchased-feed arithmetic for the chicken-feed guide.
   Standard layer and the bantam choice: 1/4 lb per hen per day
   (Kentucky ASC-191). The bantam choice keeps that rate and is flagged,
   because ASC-191 says bantams eat less and prints no amount.
   Heavy: 2.4 lb per hen per week, the top of Rutgers FS148's
   18–24 lb per 10 birds per week. 2.4 / 7 = 12/35 lb per day.
   Rutgers does not call that end a heavy breed.
   1 lb = 0.45359237 kg = 45359237/100000000 kg.
   The cut is the user's estimate of a reduction in feed bought.
   tests/test_site.py checks these functions against Fraction. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.FeedCalc = api;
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
  var BAG_MAX = "500";
  var CUT_MAX = 50;
  var CUT_STEP = 5;
  var MAX_PLACES = 16;
  /* 0.45359237 kg per lb. Grams per lb = 45359237/100000. */
  var G_NUM = 45359237n;
  var G_DEN = 100000n;
  var KG_NUM = 45359237n;
  var KG_DEN = 100000000n;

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
    var cap = parseAmount(BAG_MAX);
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

  function plan(birds, type, bagRaw, unit, cut) {
    if (type !== "standard" && type !== "bantam" && type !== "heavy") {
      return { error: "Choose a bird type." };
    }
    if (unit !== "lb" && unit !== "kg") {
      return { error: "Choose pounds or kilograms." };
    }
    if (!Number.isInteger(birds) || birds < BIRD_MIN || birds > BIRD_MAX) {
      return { error: "Enter a whole number of birds from " + BIRD_MIN + " to " + BIRD_MAX + "." };
    }
    if (!Number.isInteger(cut) || cut < 0 || cut > CUT_MAX || cut % CUT_STEP !== 0) {
      return {
        error:
          "Choose a purchased-feed cut from 0 to " +
          CUT_MAX +
          " percent, in steps of " +
          CUT_STEP +
          ".",
      };
    }
    var bag = parseAmount(bagRaw);
    if (!bag) {
      return { error: "Enter a bag weight greater than 0, with at most 3 decimal places." };
    }
    if (exceedsMax(bag)) {
      return { error: "Enter a bag weight up to " + BAG_MAX + " in the unit you chose." };
    }
    var rate = type === "heavy" ? reduce(12n, 35n) : reduce(1n, 4n);
    var keep = 100n - BigInt(cut);
    var purchased = reduce(rate.num * keep, rate.den * 100n);
    var bird = BigInt(birds);
    var flockDaily = reduce(purchased.num * bird, purchased.den);
    var bagLb = unit === "lb" ? bag : reduce(bag.num * KG_DEN, bag.den * KG_NUM);
    if (flockDaily.num === 0n) {
      return { error: "Purchased feed is zero, so a bag length cannot be calculated." };
    }
    var days = reduce(bagLb.num * flockDaily.den, bagLb.den * flockDaily.num);
    return {
      type: type,
      birds: birds,
      unit: unit,
      cut: cut,
      bantamUsesStandard: type === "bantam",
      bag: bag,
      bagLb: bagLb,
      rate: rate,
      purchased: purchased,
      purchasedG: reduce(purchased.num * G_NUM, purchased.den * G_DEN),
      flockDaily: flockDaily,
      weekly: reduce(purchased.num * 7n, purchased.den),
      monthly: reduce(purchased.num * 30n, purchased.den),
      flockWeekly: reduce(flockDaily.num * 7n, flockDaily.den),
      flockMonthly: reduce(flockDaily.num * 30n, flockDaily.den),
      weeklyKg: reduce(purchased.num * 7n * KG_NUM, purchased.den * KG_DEN),
      days: days,
    };
  }

  function pair(amount) {
    return amount.num.toString() + "/" + amount.den.toString();
  }

  function snapshot(model) {
    if (model.error) return { error: model.error };
    return {
      type: model.type,
      birds: String(model.birds),
      cut: String(model.cut),
      bantamUsesStandard: model.bantamUsesStandard,
      rate: pair(model.rate),
      purchased: pair(model.purchased),
      purchasedG: pair(model.purchasedG),
      flockDaily: pair(model.flockDaily),
      days: pair(model.days),
      daysText: formatAmount(model.days.num, model.days.den).text,
      purchasedText: formatAmount(model.purchased.num, model.purchased.den).text,
      purchasedGText: formatAmount(model.purchasedG.num, model.purchasedG.den).text,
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
    if (model.bantamUsesStandard) {
      lines.push(
        "Bantam: Kentucky says bantams eat less than standard-size chickens and prints no amount. These totals use the quarter-pound laying-hen rate so the arithmetic still runs. They are not a bantam allowance."
      );
    } else if (model.type === "heavy") {
      lines.push(
        "Heavy breed, as labeled here: 2.4 lb per hen per week, the top of Rutgers’ range of 18 to 24 lb a week for 10 layers. 2.4 ÷ 7 = 12/35 lb a day before any cut. Rutgers does not call that top end a heavy breed. Kentucky says heavier hens eat more and prints no separate daily rate."
      );
    } else {
      lines.push(
        "Standard layer: Kentucky’s rule of thumb, a quarter pound of feed per laying hen per day, before any cut."
      );
    }
    if (model.cut === 0) {
      lines.push(
        "Purchased-feed cut: 0 percent. The figures below are the rate itself. A cut above 0 is your estimate, not a published free-range reduction."
      );
    } else {
      lines.push(
        "Purchased-feed cut: " +
          model.cut +
          " percent. That percent is your estimate of how much less feed you will buy. It is not a figure from Kentucky, Rutgers, Oregon, or the British Hen Welfare Trust."
      );
    }
    lines.push(
      "Per hen, purchased feed: " +
        amountText(model.purchased.num, model.purchased.den) +
        " lb a day (" +
        amountText(model.purchasedG.num, model.purchasedG.den) +
        " g), " +
        amountText(model.weekly.num, model.weekly.den) +
        " lb a week (" +
        amountText(model.weeklyKg.num, model.weeklyKg.den) +
        " kg), and " +
        amountText(model.monthly.num, model.monthly.den) +
        " lb in 30 days."
    );
    lines.push(
      "Flock of " +
        model.birds +
        ": " +
        amountText(model.flockDaily.num, model.flockDaily.den) +
        " lb a day, " +
        amountText(model.flockWeekly.num, model.flockWeekly.den) +
        " lb a week, and " +
        amountText(model.flockMonthly.num, model.flockMonthly.den) +
        " lb in 30 days. Thirty days is arithmetic. It is not the month in Kentucky’s bag cheat sheet."
    );
    var bagLine =
      "This bag lasts " +
      amountText(model.days.num, model.days.den) +
      " days at that purchased rate.";
    if (model.unit === "kg") {
      bagLine +=
        " The kilogram bag is converted to pounds with ÷ 0.45359237 before that division. A 50 lb bag is not a 25 kg bag.";
    }
    lines.push(bagLine);
    lines.push(
      "Waste, rodents, wild birds, heat, and a different ration move the real bag. This form does not add a waste factor."
    );
    return (
      '<p class="results-lead">Feed from the rate you chose</p><ul><li>' +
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

  function parseCut(raw) {
    if (!/^\d+$/.test(String(raw).trim())) return null;
    var value = Number(String(raw).trim());
    if (!Number.isInteger(value)) return null;
    return value;
  }

  function readModel(form) {
    var typeInput = form.querySelector('input[name="bird"]:checked');
    var unitInput = form.querySelector('input[name="unit"]:checked');
    var type = typeInput ? typeInput.value : "";
    var unit = unitInput ? unitInput.value : "";
    var birds = parseBirds(form.elements.birds.value.trim());
    var cut = parseCut(form.elements.cut.value);
    if (birds === null) {
      return { error: "Enter a whole number of birds from " + BIRD_MIN + " to " + BIRD_MAX + "." };
    }
    if (cut === null) {
      return {
        error:
          "Choose a purchased-feed cut from 0 to " +
          CUT_MAX +
          " percent, in steps of " +
          CUT_STEP +
          ".",
      };
    }
    return plan(birds, type, form.elements.bag.value, unit, cut);
  }

  function init() {
    var form = document.getElementById("feed-calculator");
    var output = document.getElementById("feed-results");
    if (!form || !output) return;
    var readout = document.getElementById("cut-readout");

    function update() {
      if (readout && form.elements.cut) {
        readout.textContent = form.elements.cut.value + " percent";
      }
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
    BAG_MAX: BAG_MAX,
    CUT_MAX: CUT_MAX,
    CUT_STEP: CUT_STEP,
    parseAmount: parseAmount,
    plan: plan,
    snapshot: snapshot,
    formatDecimal: formatDecimal,
    formatAmount: formatAmount,
    render: render,
    init: init,
  };
});
