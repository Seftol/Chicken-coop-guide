/* Feeder setup checker for the grit and oyster-shell guide.
   Rules follow only the sourced statements on that page:
   grit is insoluble stone for grinding; oyster shell is calcium
   for laying hens, offered free-choice in a separate dish.
   Growing birds and non-layers are not given extra calcium.
   The checker does not invent a daily oyster-shell weight.
   tests/test_site.py checks plan() and render(). */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.GritShellCheck = api;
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
  var FEEDS = {
    layer: "Complete layer feed",
    allflock: "All-flock or grower feed",
    starter: "Chick starter",
    scratch: "Mostly scratch, forage, or scraps",
  };
  var RANGES = {
    yes: "Free-range or with outdoor access",
    no: "Confined, with no ground to pick stones from",
  };

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function asBool(value) {
    return value === true || value === "true" || value === "on" || value === "yes" || value === 1 || value === "1";
  }

  function gritSize(birds) {
    if (birds.chicks && (birds.pullets || birds.layers || birds.others)) {
      return "chick-size grit for the chicks, and hen-size grit for the older birds, in separate dishes if the ages are housed apart";
    }
    if (birds.chicks) return "chick-size grit";
    if (birds.pullets && !birds.layers && !birds.others) return "chick- or pullet-size grit";
    return "hen-size grit";
  }

  function plan(input) {
    var birds = {
      chicks: asBool(input && input.chicks),
      pullets: asBool(input && input.pullets),
      layers: asBool(input && input.layers),
      others: asBool(input && input.others),
    };
    var feed = input && input.feed ? String(input.feed) : "";
    var range = input && input.range ? String(input.range) : "";
    if (!birds.chicks && !birds.pullets && !birds.layers && !birds.others) {
      return { error: "Mark at least one kind of bird in the flock." };
    }
    if (!FEEDS[feed]) {
      return { error: "Choose the feed that is in the feeder now." };
    }
    if (!RANGES[range]) {
      return { error: "Say whether the birds can pick stones from the ground." };
    }

    var growing = birds.chicks || birds.pullets;
    var nonLayerAdults = birds.others;
    var mixedAges = birds.layers && (growing || nonLayerAdults);
    var onlyGrowing = growing && !birds.layers;
    var onlyNonLayers = !birds.layers && !growing && birds.others;
    var completeOnly = feed === "layer" || feed === "allflock" || feed === "starter";
    var scratchLike = feed === "scratch";
    var freeRange = range === "yes";

    var feedNotes = [];
    var gritNotes = [];
    var shellNotes = [];
    var warnings = [];

    if (birds.chicks && !birds.pullets && !birds.layers && !birds.others) {
      feedNotes.push(
        "Chicks on their own stay on chick starter. University of Minnesota Extension says a starter mash is generally fed for the first 6 to 8 weeks."
      );
    } else if (birds.pullets && !birds.chicks && !birds.layers && !birds.others) {
      feedNotes.push(
        "Pullets before lay stay on grower or developer. Do not switch them to a layer diet until they are at the point of lay."
      );
    } else if (onlyGrowing) {
      feedNotes.push(
        "Chicks and pullets both need a growing ration, not a layer diet. Keep chicks on starter and pullets on grower if you can feed them apart."
      );
    } else if (birds.layers && !growing && !nonLayerAdults) {
      if (feed === "allflock") {
        feedNotes.push(
          "These are laying hens, and the feeder is all-flock or grower. Oregon says all-purpose feed generally does not supply enough calcium for shells, so free-choice oyster shell is required. A complete layer feed is the usual ration once hens are laying. Oregon starts that feed at about 18 to 20 weeks or at the first egg, whichever is first."
        );
      } else if (feed === "layer") {
        feedNotes.push(
          "A flock of laying hens uses a complete layer feed. Oregon State University Extension starts layer feed at about 18 to 20 weeks or at the first egg, whichever is first."
        );
      } else {
        feedNotes.push(
          "Laying hens need a layer ration, or all-flock feed with oyster shell on the side. Oregon starts layer feed at about 18 to 20 weeks or at the first egg, whichever is first."
        );
      }
    } else if (onlyNonLayers) {
      feedNotes.push(
        "Roosters and hens that are not laying do not need a layer diet. Jacquie Jacob, writing for eXtension, says the calcium in a layer diet is harmful to non-laying chickens."
      );
    } else if (mixedAges) {
      feedNotes.push(
        "This is a mixed flock. Maryland Extension says not to feed a layer ration to younger birds, and not to feed starter or grower to birds that are producing eggs. If one feeder has to serve every age, Oregon’s all-purpose path is the one that keeps extra calcium out of the shared feed: all-flock or grower in the feeder, and oyster shell on the side for the laying hens."
      );
    }

    if (feed === "layer" && (growing || nonLayerAdults)) {
      warnings.push(
        "Layer feed is in the feeder, and birds that are not laying are present. Maryland says a young chicken fed a layer diet can have improper bone formation, kidney failure, and possibly death. Take layer feed away from chicks, pullets, roosters, and hens that are not laying."
      );
    }
    if (feed === "starter" && birds.layers) {
      warnings.push(
        "Chick starter is in the feeder, and laying hens are present. Maryland says feeding a broiler starter diet to a laying hen results in poor eggshell quality. Layers need a layer ration, or all-flock feed with oyster shell on the side."
      );
    }
    if (feed === "allflock" && birds.layers && !mixedAges) {
      warnings.push(
        "Oregon says laying chickens fed all-purpose feed generally do not receive enough calcium for eggshells, so free-choice oyster shell is required."
      );
    }
    if (feed === "allflock" && birds.layers && mixedAges) {
      warnings.push(
        "This mixed flock is on all-flock or grower feed. Oregon says free-choice oyster shell is then required for the laying hens. Keep that calcium in a separate dish, not mixed into the shared feed."
      );
    }
    if (scratchLike) {
      warnings.push(
        "Scratch, forage, and scraps are not a complete diet. Oregon says a manufactured feed is a complete diet, and that scratch dilutes it. Keep the stage-of-life feed in the feeder. Amounts are on the feed guide."
      );
    }
    if (feed === "starter" && birds.pullets && !birds.chicks) {
      warnings.push(
        "Pullets are marked, and the feeder is still chick starter. Minnesota moves pullets to grower or developer after the starter period."
      );
    }
    if (feed === "allflock" && birds.chicks && !birds.layers) {
      feedNotes.push(
        "If the bag is a grower rather than an all-flock feed, it is the wrong ration for chicks. Chicks stay on starter."
      );
    }

    var gritNeeded = false;
    var gritOptionalDisagree = false;
    if (scratchLike) {
      gritNeeded = true;
      gritNotes.push(
        "Offer insoluble grit. Oregon, Maryland, and Jacquie Jacob all say grit is needed when birds eat scratch or whole grains, because chickens have no teeth. Oyster shell is too soft to do that job."
      );
    } else if (completeOnly && !freeRange) {
      gritOptionalDisagree = true;
      gritNotes.push(
        "The pages disagree for birds eating only a complete feed with no ground access. Jacob’s digestive-tract article says chickens fed only commercially prepared feed do not need grit. Other pages still put grit with the diet: Minnesota’s laying-hen page, Penn State’s laying-flock page, NC State, and Minnesota’s chick-and-pullet page for age-sized grit. The checker does not pick one sentence over the other."
      );
    }
    if (freeRange) {
      gritNotes.push(
        "Free-range birds may pick up small stones. Oregon and Maryland say birds with access to the ground can usually find enough grit. Jacob still says pasture-raised chickens should be offered grit, because grit helps break down the grass they eat, and that commercial grit is helpful even when birds can find pebbles."
      );
      if (!scratchLike) gritNeeded = true;
    }
    if (birds.chicks || birds.pullets) {
      gritNotes.push(
        "Minnesota’s chick and pullet page says to make chick- or pullet-sized grit available at the appropriate age. Maine Extension says grit is sold in chick and hen size."
      );
    }
    gritNotes.push("Use " + gritSize(birds) + ".");
    gritNotes.push(
      "Maine says calcium grit dissolves quickly in the gizzard and has little chance to act as grinding material. Insoluble granite grit is the grinding grit."
    );

    var oyster = "no";
    if (birds.layers) {
      oyster = "yes";
      shellNotes.push(
        "Put oyster shell, calcite, or limestone in a separate dish, free choice, for the laying hens. Oregon, Maryland, Penn State, and Maine all describe that free-choice dish. Do not treat oyster shell as grit."
      );
      if (feed === "allflock" && mixedAges) {
        shellNotes.push(
          "On all-flock or grower feed, Oregon says free-choice oyster shell is required for layers. That is the mixed-flock path when growers share the feeder."
        );
      } else if (feed === "allflock") {
        shellNotes.push(
          "On all-flock or grower feed, Oregon says free-choice oyster shell is required for laying hens."
        );
      } else if (feed === "layer") {
        shellNotes.push(
          "On a complete layer feed the pages still disagree. Maryland says a layer diet should contain all the calcium the hen needs, and that extra calcium may still be offered free choice. Oregon says some high-producing hens may need oyster shell even on a complete feed, and that thin or rough shells are the check. Maine says an extra calcium source may be offered regardless of the amount in the feed. Minnesota says a laying-hen diet should also contain crushed oyster shell. Watch the shells."
        );
      } else {
        shellNotes.push(
          "The current feeder is not a layer ration. Laying hens still need a calcium source. Offer oyster shell free choice, and move the hens onto a layer feed or all-flock feed with oyster shell."
        );
      }
      if (growing || nonLayerAdults) {
        shellNotes.push(
          "Keep the calcium dish as a layer dish. Maine says extra calcium should not be supplied to replacement pullets. Jacob says too much calcium can adversely affect the kidneys of growing chickens. Minnesota lists too much calcium before 15 to 16 weeks of age among the causes of kidney damage and gout."
        );
      }
    } else {
      oyster = "no";
      shellNotes.push(
        "No laying hens are marked, so do not put oyster shell out. Maine says complete feeds for replacement pullets already have adequate calcium, and extra calcium should not be supplied. Maryland and Maine both warn that layer-level calcium harms growing birds."
      );
    }

    return {
      birds: birds,
      feed: feed,
      feedLabel: FEEDS[feed],
      range: range,
      rangeLabel: RANGES[range],
      grit: gritNeeded || gritOptionalDisagree || freeRange || scratchLike || birds.chicks || birds.pullets,
      gritNeeded: gritNeeded,
      gritDisagree: gritOptionalDisagree,
      gritSize: gritSize(birds),
      oyster: oyster,
      mixedAges: mixedAges,
      feedNotes: feedNotes,
      gritNotes: gritNotes,
      shellNotes: shellNotes,
      warnings: warnings,
    };
  }

  function listHtml(items) {
    if (!items.length) return "";
    return "<ul>" + items.map(function (item) {
      return "<li>" + escapeHtml(item) + "</li>";
    }).join("") + "</ul>";
  }

  function render(model) {
    if (!model || model.error) {
      var message = model && model.error ? model.error : "Mark the birds, the feed, and whether they can reach the ground.";
      return '<p class="calc-error" role="alert">' + escapeHtml(message) + "</p>";
    }
    var dishes = [];
    dishes.push("Grit dish: " + model.gritSize + ".");
    if (model.oyster === "yes") {
      dishes.push("Oyster-shell dish: yes, free choice, in a separate dish for the laying hens.");
    } else {
      dishes.push("Oyster-shell dish: no.");
    }
    var lead =
      "Feeder setup for this flock. Feed now marked: " +
      model.feedLabel +
      ". Ground access: " +
      model.rangeLabel +
      ".";
    return (
      '<p class="results-lead">' +
      escapeHtml(lead) +
      "</p><p>" +
      escapeHtml(dishes.join(" ")) +
      "</p>" +
      (model.warnings.length
        ? '<p><strong>Check the feed first.</strong></p>' + listHtml(model.warnings)
        : "") +
      "<p><strong>Which feed to use</strong></p>" +
      listHtml(model.feedNotes) +
      "<p><strong>Grit</strong></p>" +
      listHtml(model.gritNotes) +
      "<p><strong>Oyster shell</strong></p>" +
      listHtml(model.shellNotes) +
      '<p>The rules behind this result are on the rest of this page. Feed weights are under <a href="#who">who needs which</a>, and on the feed guide linked from this page. Thin or missing shells are under <a href="#shells">signs of a calcium shortfall</a>.</p>'
    );
  }

  function readModel(form) {
    var feedInput = form.querySelector('input[name="feed"]:checked');
    var rangeInput = form.querySelector('input[name="range"]:checked');
    return plan({
      chicks: form.elements.chicks && form.elements.chicks.checked,
      pullets: form.elements.pullets && form.elements.pullets.checked,
      layers: form.elements.layers && form.elements.layers.checked,
      others: form.elements.others && form.elements.others.checked,
      feed: feedInput ? feedInput.value : "",
      range: rangeInput ? rangeInput.value : "",
    });
  }

  function init() {
    var form = document.getElementById("grit-shell-checker");
    var output = document.getElementById("grit-shell-results");
    if (!form || !output) return;

    function update() {
      output.innerHTML = render(readModel(form));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      update();
    });
    form.addEventListener("change", update);
    update();
  }

  return {
    FEEDS: FEEDS,
    RANGES: RANGES,
    plan: plan,
    render: render,
    init: init,
  };
});
