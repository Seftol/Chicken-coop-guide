"""Build, markup, and calculator tests. No network."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from email.message import Message
from http.client import RemoteDisconnected
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError, URLError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build  # noqa: E402
import linkcheck  # noqa: E402
import space_math  # noqa: E402


def require_node(test: unittest.TestCase) -> str:
    """Return node. Skip when it is missing on a local run. Fail when CI is set."""
    import os

    node = shutil.which("node")
    if node is not None:
        return node
    if os.environ.get("CI"):
        test.fail(
            "node is not installed. Calculator parity tests fail in CI instead of skipping, "
            "because a skip counts as a pass. Install Node, or unset CI to skip on a local run."
        )
    test.skipTest("node is not installed")


class SiteBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="coop-site-"))
        cls.dist = build.build_site(ROOT, cls.tmp)
        cls.config = build.load_config(ROOT)
        cls.guidelines = space_math.load_guidelines()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def read(self, relative: str) -> str:
        return (self.dist / relative).read_text(encoding="utf-8")

    def test_page_template_defaults_nav_to_false(self):
        path = ROOT / "content" / "pages" / "_template.html"
        text = path.read_text(encoding="utf-8")
        front = text.split("\n---\n", 1)[0]
        self.assertNotIn("nav: true", front)
        meta, _body = build.parse_frontmatter(text, path.name)
        self.assertFalse(meta["nav"])
        self.assertIn("nav: false", front)

    def test_pages_exist(self):
        expected = expected_built_paths(ROOT)
        actual = {
            path.relative_to(self.dist).as_posix()
            for path in self.dist.rglob("*")
            if path.is_file()
        }
        self.assertEqual(actual, expected)

    def test_base_path_and_canonical(self):
        base = self.config["basePath"]
        home = self.read("index.html")
        guide = self.read("coop-and-run-size/index.html")
        self.assertIn(f'href="{base}/assets/site.css"', home)
        self.assertIn(f'href="{base}/coop-and-run-size/"', home)
        self.assertIn(
            f'<link rel="canonical" href="{self.config["baseUrl"]}/coop-and-run-size/">',
            guide,
        )
        self.assertIn(f'<link rel="canonical" href="{self.config["baseUrl"]}/">', home)
        self.assertIn('rel="sponsored nofollow noopener"', self.affiliate_sample())

    def test_one_h1_and_unique_ids(self):
        for path in self.dist.rglob("*.html"):
            text = path.read_text(encoding="utf-8")
            self.assertEqual(text.count("<h1>"), 1, path)
            ids = []
            for part in text.split('id="')[1:]:
                ids.append(part.split('"', 1)[0])
            self.assertEqual(len(ids), len(set(ids)), path)

    def test_affiliate_banner_is_not_shown_on_guides(self):
        banner = "<strong>Affiliate links.</strong>"
        for path in self.dist.rglob("*.html"):
            self.assertNotIn(banner, path.read_text(encoding="utf-8"), path)
            self.assertNotIn('class="affiliate-note"', path.read_text(encoding="utf-8"), path)

    def test_metadata_and_sitemap(self):
        guide = self.read("coop-and-run-size/index.html")
        self.assertIn('property="og:type" content="article"', guide)
        self.assertIn('"@type": "Article"', guide)
        self.assertIn('"@type": "BreadcrumbList"', guide)
        home = self.read("index.html")
        self.assertIn('"@type": "WebSite"', home)
        missing = self.read("404.html")
        self.assertIn('content="noindex, follow"', missing)
        sitemap = self.read("sitemap.xml")
        self.assertIn(f"{self.config['baseUrl']}/coop-and-run-size/", sitemap)
        self.assertIn(f"{self.config['baseUrl']}/guides/", sitemap)
        self.assertIn(f"{self.config['baseUrl']}/disclaimer/", sitemap)
        self.assertNotIn("404.html", sitemap)
        robots = self.read("robots.txt")
        self.assertIn(f"Sitemap: {self.config['baseUrl']}/sitemap.xml", robots)

    def test_adding_or_updating_an_article_bumps_index_lastmod(self):
        def page(path, schema, updated, published=None, sitemap=True):
            return {
                "path": path,
                "schema": schema,
                "sitemap": sitemap,
                "updated": updated,
                "published": published or updated,
            }

        def lastmods(pages):
            with tempfile.TemporaryDirectory() as tmp:
                out = Path(tmp)
                build.write_sitemap(pages, self.config, out)
                sitemap = (out / "sitemap.xml").read_text(encoding="utf-8")
            found = {}
            for block in sitemap.split("<url>")[1:]:
                loc = block.split("<loc>", 1)[1].split("</loc>", 1)[0]
                found[loc] = block.split("<lastmod>", 1)[1].split("</lastmod>", 1)[0]
            return found

        base = self.config["baseUrl"]
        home = page("/", "website", "2026-12-04", "2027-08-01")
        guides = page("/guides/", "webpage", "2026-11-21")
        about = page("/about/", "webpage", "2026-11-18")
        policy = page("/privacy/", "webpage", "2027-01-01")
        article = page("/old-guide/", "article", "2026-11-01", "2026-10-01")
        hidden = page("/hidden/", "article", "2027-06-01", sitemap=False)
        pages = [home, guides, about, policy, article, hidden]

        before = lastmods(pages)
        self.assertEqual(before[f"{base}/"], "2026-12-04")
        self.assertEqual(before[f"{base}/guides/"], "2026-11-21")
        self.assertEqual(before[f"{base}/about/"], "2026-11-18")
        self.assertEqual(before[f"{base}/privacy/"], "2027-01-01")
        self.assertEqual(before[f"{base}/old-guide/"], "2026-11-01")
        self.assertNotIn(f"{base}/hidden/", before)

        article["updated"] = "2026-12-20"
        updated = lastmods(pages)
        self.assertEqual(updated[f"{base}/"], "2026-12-20")
        self.assertEqual(updated[f"{base}/guides/"], "2026-12-20")
        self.assertEqual(updated[f"{base}/old-guide/"], "2026-12-20")
        self.assertEqual(updated[f"{base}/about/"], "2026-11-18")
        self.assertEqual(updated[f"{base}/privacy/"], "2027-01-01")

        pages.append(page("/new-guide/", "article", "2026-12-01", "2026-12-25"))
        after = lastmods(pages)
        self.assertEqual(after[f"{base}/"], "2026-12-25")
        self.assertEqual(after[f"{base}/guides/"], "2026-12-25")
        self.assertEqual(after[f"{base}/new-guide/"], "2026-12-01")
        self.assertEqual(after[f"{base}/old-guide/"], "2026-12-20")
        self.assertEqual(after[f"{base}/about/"], "2026-11-18")
        self.assertEqual(after[f"{base}/privacy/"], "2027-01-01")

    def test_chart_uses_guideline_rates(self):
        guide = self.read("coop-and-run-size/index.html")
        # 20 standard hens × 1.5 sq ft = 30 sq ft = 2.79 m².
        self.assertIn("30 sq ft", guide)
        self.assertIn("2.79 m²", guide)
        # 20 × 10 sq ft of run.
        self.assertIn("200 sq ft", guide)
        self.assertIn("18.58 m²", guide)
        self.assertIn("Penn State per-bird minimums", guide)

    def test_coop_dimensions_examples(self):
        guide = self.read("coop-and-run-size/index.html")
        title = "Chicken coop dimensions: what size coop for 2–20 hens (ft and m)"
        description = (
            "How many square feet per chicken for the coop and the run, "
            "including the 10 square foot run figure, with dimensions for 2–20 hens."
        )
        self.assertIn(f"<title>{title} — {self.config['siteName']}</title>", guide)
        self.assertIn(f'<meta name="description" content="{description}">', guide)
        self.assertEqual(guide.count("<h1>Chicken coop dimensions: how big should a coop be?</h1>"), 1)
        self.assertIn(f'"headline": "{title}"', guide)
        self.assertIn('"dateModified": "2026-12-25"', guide)
        self.assertIn('<time datetime="2026-12-25">25 December 2026</time>', guide)
        self.assertIn('id="per-bird"', guide)
        self.assertIn("How many square feet per chicken?", guide)
        self.assertIn("How much run space per chicken?", guide)
        self.assertIn('id="ten-sq-ft"', guide)
        self.assertIn("Minimum chicken coop size", guide)
        self.assertIn('id="faq"', guide)
        self.assertIn('id="dimensions"', guide)
        self.assertIn("Example coop dimensions", guide)
        self.assertIn("rounded examples, not a standard", guide)
        self.assertIn("Penn State laying-hen minimum", guide)
        self.assertIn("Interior height, roost length, nest boxes, and ventilation also matter", guide)
        self.assertIn("<strong>Also check:</strong>", guide)
        base = self.config["basePath"]
        for path in (
            "/how-much-roost-space-per-chicken/",
            "/how-many-nesting-boxes-per-chicken/",
            "/how-much-ventilation-does-a-chicken-coop-need/",
        ):
            self.assertIn(f'href="{base}{path}"', guide)
        for figure in (
            "4.5 sq ft",
            "0.42 m²",
            "3 ft × 1.5 ft",
            "2.5 ft × 2 ft",
            "0.5 sq ft over",
            "36 sq ft",
            "3.34 m²",
            "6 ft × 6 ft",
            "0.4645152",
            "0.55741824",
        ):
            self.assertIn(figure, guide, figure)
        self.assertIn('id="coop-calculator"', guide)
        self.assertIn('id="chart"', guide)
        sitemap = self.read("sitemap.xml")
        block = sitemap.split(f"{self.config['baseUrl']}/coop-and-run-size/", 1)[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-25</lastmod>", block)

    def test_calculator_sources_are_linked(self):
        guide = self.read("coop-and-run-size/index.html")
        for source in self.guidelines["sources"]:
            self.assertIn(source["url"], guide, source["id"])
        allowed = {source["url"] for source in self.guidelines["sources"]}
        allowed.add(self.config["repository"])
        allowed.update(PETSCOSSET_AWIN_HTML_URLS)
        for url in urls_in(guide):
            if url.startswith(self.config["baseUrl"]):
                continue
            if url.rstrip("/") == "https://schema.org":
                continue
            self.assertIn(url, allowed, url)

    def test_guide_index_lists_articles_from_frontmatter(self):
        page = self.read("guides/index.html")
        self.assertIn("<h1>All guides</h1>", page)
        self.assertNotIn("data-affiliate", page)
        base = self.config["basePath"]
        self.assertIn(f'<a href="{base}/guides/" aria-current="page">Guides</a>', page)
        listing = page.split('<div id="guide-index"', 1)[1].split("</div>", 1)[0]
        self.assertIn("Planning the coop", listing)
        self.assertIn("Eggs and laying", listing)
        self.assertIn("Flock care", listing)
        titles = (
            "Chicken coop dimensions: what size coop for 2–20 hens (ft and m)",
            "Chickens stopped laying? Common causes, checklist and sources",
            "How many chickens do I need for eggs? A calculator with sources",
        )
        blurbs = (
            "How many square feet per chicken for the coop and the run",
            "A checklist of why hens stop laying",
            "Work out how many hens you need for the eggs your household eats",
        )
        for title, blurb in zip(titles, blurbs):
            self.assertIn(title, listing, title)
            self.assertIn(blurb, listing, title)
        self.assertLess(listing.index("Planning the coop"), listing.index(titles[0]))
        self.assertLess(listing.index(titles[0]), listing.index("Eggs and laying"))
        self.assertLess(listing.index("Eggs and laying"), listing.index(titles[2]))
        self.assertLess(listing.index(titles[2]), listing.index(titles[1]))
        for excluded in ("All guides", "Privacy policy", "Affiliate disclosure", "Page not found", "Disclaimer"):
            self.assertNotIn(excluded, listing)
        for path in ("/coop-and-run-size/", "/why-chickens-stop-laying/", "/how-many-chickens-for-eggs/"):
            self.assertIn(f'href="{base}{path}"', listing)
        home_nav = self.read("index.html").split('<nav class="site-nav"', 1)[1].split("</nav>", 1)[0]
        self.assertLess(home_nav.index(">Home<"), home_nav.index(">Guides<"))
        self.assertLess(home_nav.index(">Guides<"), home_nav.index(">Coop size<"))
        self.assertLess(home_nav.index(">Coop size<"), home_nav.index(">About<"))

        pages = [
            _article("Older guide", "The first article.", "/older/", "2026-01-02"),
            _article("Same day, later path", "Sorted by path.", "/zeta/", "2026-01-02"),
            _article("Newer [[site_name]]", "Uses [[site_name]] in the sentence.", "/newer/", "2026-03-01"),
            _article("All guides", "Must not list itself.", "/guides/", "2026-01-01"),
            {
                "schema": "webpage",
                "title": "About",
                "description": "Not a guide.",
                "path": "/about/",
                "published": "2020-01-01",
            },
            {
                "schema": "website",
                "title": "Home",
                "description": "The home page.",
                "path": "/",
                "published": "2020-01-01",
            },
        ]
        rendered = build.guide_index_html(pages, self.config)
        name = self.config["siteName"]
        self.assertIn(f"Newer {name}", rendered)
        self.assertIn(f"Uses {name} in the sentence.", rendered)
        self.assertNotIn("Not a guide.", rendered)
        self.assertNotIn("The home page.", rendered)
        self.assertNotIn("Must not list itself.", rendered)
        self.assertLess(rendered.index("Older guide"), rendered.index("Same day, later path"))
        self.assertLess(rendered.index("Same day, later path"), rendered.index(f"Newer {name}"))
        self.assertIn('href="/older/"', rendered)
        self.assertIn("Other guides", rendered)
        meta = {"path": "/guides/", "source": "guides.html", "affiliate": False}
        with self.assertRaises(build.BuildError):
            build.prepare_body("<h1>All guides</h1>", meta, self.config, self.guidelines, pages)

    def test_internal_links(self):
        failures = linkcheck.check_internal(
            self.dist, self.config["basePath"], self.config["baseUrl"]
        )
        self.assertEqual(failures, [])

    def test_site_name_comes_from_config(self):
        home = self.read("index.html")
        name = self.config["siteName"]
        self.assertIn(f"<h1>{name}</h1>", home)
        self.assertIn(f"<title>{name}</title>", home)
        self.assertIn(f'"name": "{name}"', home)

    def affiliate_sample(self) -> str:
        body = (
            '<p><a href="https://example.com/product" data-affiliate>Product</a> '
            '<a href="/about/">About</a></p>'
        )
        meta = {
            "title": "Sample",
            "description": "Sample page for the affiliate attribute test.",
            "path": "/sample/",
            "updated": "2026-11-18",
            "published": "2026-11-18",
            "schema": "webpage",
            "nav": False,
            "nav_label": "Sample",
            "nav_order": 90,
            "affiliate": True,
            "sitemap": False,
            "robots": "noindex, follow",
            "draft": False,
            "source": "sample",
            "body": body,
        }
        pages = build.load_pages(ROOT)
        layout = (ROOT / "layout" / "base.html").read_text(encoding="utf-8")
        rendered = build.render_page(meta, pages, self.config, layout, self.guidelines)
        self.assertNotIn("<strong>Affiliate links.</strong>", rendered)
        self.assertNotIn('class="affiliate-note"', rendered)
        self.assertIn('target="_blank"', rendered)
        self.assertIn(f'href="{self.config["basePath"]}/about/"', rendered)
        self.assertIn('href="https://example.com/product"', rendered)
        plain = dict(meta, affiliate=False, body='<p><a data-affiliate href="https://example.com">X</a></p>')
        with self.assertRaises(build.BuildError):
            build.prepare_body(plain["body"], plain, self.config, self.guidelines)
        return rendered

    def test_calculator_matches_python(self):
        node = require_node(self)
        script = r"""
const fs = require("fs");
const calc = require(process.env.CALC_JS);
const data = JSON.parse(fs.readFileSync(process.env.GUIDE_JSON, "utf8"));
const cases = [];
for (const bird of ["bantam", "standard", "large"]) {
  for (const housing of ["freerange", "run", "indoor"]) {
    for (const n of [1, 3, 6, 7, 20, 40]) {
      cases.push(calc.digest(bird, housing, n, data));
    }
  }
}
process.stdout.write(JSON.stringify(cases));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={
                **dict(**{k: v for k, v in __import__("os").environ.items()}),
                "CALC_JS": str(ROOT / "assets" / "calculator.js"),
                "GUIDE_JSON": str(ROOT / "data" / "space-guidelines.json"),
            },
        )
        js_cases = json.loads(completed.stdout)
        py_cases = []
        for bird in ("bantam", "standard", "large"):
            for housing in ("freerange", "run", "indoor"):
                for n in (1, 3, 6, 7, 20, 40):
                    py_cases.append(space_math.digest(bird, housing, n, self.guidelines))
        self.assertEqual(js_cases, py_cases)

    def test_known_flock_totals(self):
        result = space_math.digest("standard", "run", 6, self.guidelines)
        rows = {
            (section["id"], row["key"]): row
            for section in result["sections"]
            for row in section["rows"]
        }
        self.assertEqual(rows[("coop-primary", "psu-min")]["total_low"], 9)
        self.assertEqual(rows[("coop-primary", "point-3")]["total_low"], 18)
        self.assertEqual(rows[("coop-primary", "umn")]["total_high"], 30)
        self.assertEqual(rows[("run-extension", "psu-run")]["total_low"], 48)
        self.assertEqual(rows[("run-extension", "ext-run")]["total_high"], 60)
        self.assertEqual(rows[("nests", "psu")]["total_low"], 3)
        self.assertEqual(rows[("nests", "rspca-uk")]["total_low"], 2)
        indoor = space_math.digest("standard", "indoor", 4, self.guidelines)
        indoor_rows = {
            (section["id"], row["key"]): row
            for section in indoor["sections"]
            for row in section["rows"]
        }
        self.assertEqual(indoor_rows[("coop-primary", "osu-indoor")]["total_low"], 32)
        self.assertEqual(indoor_rows[("coop-primary", "osu-indoor")]["total_high"], 40)
        self.assertEqual(space_math.au_area_m2(4, "standard", self.guidelines), 3.4)
        self.assertEqual(space_math.au_area_m2(7, "bantam", self.guidelines), 3.3)
        self.assertEqual(space_math.psu_nests(20, self.guidelines), 6)

    def test_egg_table_matches_formula(self):
        import os
        import re

        page = self.read("how-many-chickens-for-eggs/index.html")
        self.assertIn('id="calculator"', page)
        self.assertIn('id="egg-calculator"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/egg-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn('class="affiliate-note"', page)
        self.assertIn("data-affiliate", (ROOT / "content" / "pages" / "how-many-chickens-for-eggs.html").read_text(encoding="utf-8"))
        self.assertIn('rel="sponsored nofollow noopener"', page)
        self.assertIn(f"{self.config['baseUrl']}/how-many-chickens-for-eggs/", self.read("sitemap.xml"))
        for url in EGG_SOURCE_URLS:
            self.assertIn(url, page, url)
        for people, eggs in (("2", "14"), ("4", "28"), ("6", "42")):
            self.assertIn(f'data-people="{people}" data-kind="eggs">{eggs}<', page)
        cells = re.findall(
            r'data-people="(\d+)" data-rate="([a-z0-9-]+)">(\d+)<',
            page,
        )
        self.assertEqual(len(cells), 13, cells)
        seen = set()
        for people, rate_id, text in cells:
            num, den = EGG_RATES[rate_id]
            eggs = int(people) * 7
            self.assertEqual(int(text), hens_needed(eggs, num, den), (people, rate_id))
            seen.add((people, rate_id))
        self.assertEqual(
            seen,
            {
                ("2", "uf-90"),
                ("2", "uf-65"),
                ("2", "ncsu-50"),
                ("4", "uf-90"),
                ("4", "uf-65"),
                ("4", "ncsu-50"),
                ("4", "uq-4"),
                ("4", "uq-5"),
                ("4", "unh-06"),
                ("4", "unh-09"),
                ("6", "uf-90"),
                ("6", "uf-65"),
                ("6", "ncsu-50"),
            },
        )
        node = require_node(self)
        script = r"""
const calc = require(process.env.EGG_JS);
const rates = calc.RATES.map((rate) => ({
  id: rate.id,
  dailyNum: rate.dailyNum,
  dailyDen: rate.dailyDen,
  weeklyNum: rate.weeklyNum,
  weeklyDen: rate.weeklyDen,
}));
const samples = [];
for (const rate of calc.RATES) {
  for (const eggs of [1, 7, 14, 28, 42, 100]) {
    samples.push([rate.id, eggs, calc.hensNeeded(eggs, rate.dailyNum, rate.dailyDen)]);
  }
}
process.stdout.write(JSON.stringify({
  companyMin: calc.COMPANY_MIN,
  rates,
  samples,
  floor: [calc.birdsToKeep(1), calc.birdsToKeep(2), calc.birdsToKeep(3), calc.birdsToKeep(8)],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "EGG_JS": str(ROOT / "assets" / "egg-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["companyMin"], 3)
        self.assertEqual(payload["floor"], [3, 3, 3, 8])
        self.assertEqual({item["id"] for item in payload["rates"]}, set(EGG_RATES))
        for item in payload["rates"]:
            num, den = EGG_RATES[item["id"]]
            self.assertEqual((item["dailyNum"], item["dailyDen"]), (num, den))
            self.assertEqual(
                item["weeklyNum"] * den,
                item["weeklyDen"] * 7 * num,
                item["id"],
            )
        for rate_id, eggs, js_hens in payload["samples"]:
            num, den = EGG_RATES[rate_id]
            self.assertEqual(js_hens, hens_needed(eggs, num, den), (rate_id, eggs))

    def test_roost_table_matches_formula(self):
        import os
        import re

        page = self.read("how-much-roost-space-per-chicken/index.html")
        self.assertIn("Chicken roost spacing", page)
        self.assertIn('"dateModified": "2026-12-09"', page)
        self.assertIn("13 × 2.54 = 33.02", page)
        self.assertIn("18 × 2.54 = 45.72", page)
        self.assertIn("https://publications.mgcafe.uky.edu/files/ASC241.pdf", page)
        self.assertIn("https://publications.mgcafe.uky.edu/files/AEN161.pdf", page)
        self.assertIn('id="table"', page)
        self.assertIn('id="spacing"', page)
        self.assertIn('id="roost-calculator"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/roost-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn(f"{self.config['baseUrl']}/how-much-roost-space-per-chicken/", self.read("sitemap.xml"))
        self.assertIn('href="/how-much-roost-space-per-chicken/"', self.read("how-many-nesting-boxes-per-chicken/index.html").replace(self.config["basePath"], ""))
        guide = self.read("guides/index.html")
        self.assertIn("How much roost space do chickens need?", guide)
        self.assertIn("Perch length per bird, from 4 inches for Penn State bantams", guide)
        cells = re.findall(
            r'data-hens="(\d+)" data-rate="(in\d+|cm\d+)">(\d+) (?:in|cm)<span class="metric">(\d+) (?:cm|in)</span>',
            page,
        )
        self.assertEqual(len(cells), 19 * 9, len(cells))
        seen = set()
        for hens, rate, primary, secondary in cells:
            birds = int(hens)
            self.assertIn(rate, ROOST_RATES)
            kind, per = ROOST_RATES[rate]
            if kind == "in":
                inches = per * birds
                cm = cm_from_inches(inches)
                self.assertEqual(int(primary), inches, (hens, rate))
                self.assertEqual(int(secondary), cm, (hens, rate))
            else:
                cm = per * birds
                inches = inches_from_cm(cm)
                self.assertEqual(int(primary), cm, (hens, rate))
                self.assertEqual(int(secondary), inches, (hens, rate))
            seen.add((birds, rate))
        self.assertEqual(len(seen), 19 * 9)
        node = require_node(self)
        script = r"""
const calc = require(process.env.ROOST_JS);
const samples = [];
for (const rate of calc.RATES) {
  for (const birds of [1, 2, 6, 7, 20, 40]) {
    const result = calc.lengthFor(birds, rate);
    samples.push([rate.id, birds, result.inches, result.cm, result.from]);
  }
}
process.stdout.write(JSON.stringify({
  ids: calc.RATES.map((rate) => rate.id),
  samples,
  edges: [calc.cmFromInches(6), calc.cmFromInches(100), calc.inchesFromCm(15), calc.inchesFromCm(300), calc.inchesFromCm(127)],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "ROOST_JS": str(ROOT / "assets" / "roost-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["ids"], list(ROOST_RATES))
        self.assertEqual(payload["edges"], [16, 254, 6, 119, 50])
        for rate_id, birds, js_inches, js_cm, origin in payload["samples"]:
            kind, per = ROOST_RATES[rate_id]
            if kind == "in":
                inches = per * birds
                self.assertEqual((js_inches, js_cm, origin), (inches, cm_from_inches(inches), "in"), (rate_id, birds))
            else:
                cm = per * birds
                self.assertEqual((js_inches, js_cm, origin), (inches_from_cm(cm), cm, "cm"), (rate_id, birds))

    def test_ventilation_page_and_calculator(self):
        import os
        from fractions import Fraction

        page = self.read("how-much-ventilation-does-a-chicken-coop-need/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="example"', page)
        self.assertIn('id="vent-calculator"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/vent-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertIn("7.68 square inches", page)
        self.assertIn("49.548288", page)
        self.assertIn("460.8", page)
        self.assertIn("1152", page)
        self.assertIn("60 times", page)
        self.assertIn("150 times", page)
        self.assertIn("2.97289728", page)
        self.assertIn("0.297289728", page)
        self.assertIn("0.74322432", page)
        for url in VENT_URLS:
            self.assertIn(url, page, url)
        for path in (
            "/coop-and-run-size/",
            "/do-chickens-need-heat-in-winter/",
            "/how-much-roost-space-per-chicken/",
            "/guides/",
        ):
            self.assertIn(f'href="{self.config["basePath"]}{path}"', page)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-much-ventilation-does-a-chicken-coop-need/",
            sitemap,
        )
        self.assertIn("<lastmod>2026-12-02</lastmod>", sitemap)
        guide = self.read("guides/index.html")
        self.assertIn("How much ventilation does a chicken coop need?", guide)
        self.assertIn("Common vent rules differ by 60 times and by 150 times.", guide)
        node = require_node(self)
        script = r"""
const calc = require(process.env.VENT_JS);
const cases = [
  ["32", "sqft", 8],
  ["2.97289728", "m2", 8],
  ["25", "sqft", 1],
  ["10", "sqft", 6],
  ["1.5", "m2", 4],
];
const snaps = cases.map(([floor, unit, birds]) => {
  const model = calc.openings(floor, unit, birds);
  return { floor, unit, birds, snap: calc.snapshot(model) };
});
const rounded = [
  [calc.formatDecimal(1005n, 1000n, 2).text, "1.01"],
  [calc.formatDecimal(9995n, 1000n, 2).text, "10.00"],
  [calc.formatDecimal(297289728n, 1000000000n, 2).text, "0.30"],
];
process.stdout.write(JSON.stringify({
  snaps,
  rounded,
  bad: [
    calc.openings("0", "sqft", 8).error ? "zero" : "accepted-zero",
    calc.openings("32", "sqft", 0).error ? "birds" : "accepted-birds",
    calc.openings("32", "sqft", 41).error ? "birds-high" : "accepted-high",
    calc.openings("1.123456789", "sqft", 2).error ? "places" : "accepted-places",
  ],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "VENT_JS": str(ROOT / "assets" / "vent-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["rounded"], [["1.01", "1.01"], ["10.00", "10.00"], ["0.30", "0.30"]])
        self.assertEqual(payload["bad"], ["zero", "birds", "birds-high", "places"])
        for item in payload["snaps"]:
            expected = vent_snapshot(item["floor"], item["unit"], item["birds"])
            self.assertEqual(item["snap"], expected, (item["floor"], item["unit"], item["birds"]))

    def test_feed_page_and_calculator(self):
        import os

        page = self.read("how-much-do-chickens-eat/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="bags"', page)
        self.assertIn('id="feed-calculator"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/feed-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertIn("113.3980925", page)
        self.assertIn("0.7937866475", page)
        self.assertIn("116.638038", page)
        self.assertIn("155.517384", page)
        self.assertIn("22.6796185", page)
        self.assertIn("55.115565546219395", page)
        self.assertIn("55.12", page)
        self.assertIn("66.67", page)
        self.assertIn("14.70", page)
        self.assertIn("not a bantam allowance", page)
        self.assertNotIn("we tested", page.lower())
        for url in FEED_URLS:
            self.assertIn(url, page, url)
        for path in (
            "/how-many-chickens-for-eggs/",
            "/coop-and-run-size/",
            "/why-chickens-stop-laying/",
            "/why-chickens-stop-laying/#feed",
            "/how-to-keep-chicken-water-from-freezing/",
            "/do-chickens-need-heat-in-winter/",
            "/do-chickens-need-heat-in-winter/#feed",
        ):
            self.assertIn(f'href="{self.config["basePath"]}{path}"', page)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-much-do-chickens-eat/",
            sitemap,
        )
        block = sitemap.split(f"{self.config['baseUrl']}/how-much-do-chickens-eat/", 1)[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-07</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How much do chickens eat? Feed per hen per day, week and bag (with calculator)",
            guide,
        )
        self.assertIn("how long a bag lasts for a small flock", guide)
        for relative in (
            "why-chickens-stop-laying/index.html",
            "do-chickens-need-heat-in-winter/index.html",
            "how-to-keep-chicken-water-from-freezing/index.html",
            "how-many-chickens-for-eggs/index.html",
        ):
            self.assertIn(
                f'href="{self.config["basePath"]}/how-much-do-chickens-eat/"',
                self.read(relative),
                relative,
            )
        node = require_node(self)
        script = r"""
const calc = require(process.env.FEED_JS);
const cases = [
  [4, "standard", "50", "lb", 0],
  [3, "standard", "50", "lb", 0],
  [6, "standard", "40", "lb", 0],
  [12, "standard", "20", "kg", 0],
  [4, "standard", "25", "kg", 0],
  [10, "standard", "50", "lb", 0],
  [4, "bantam", "50", "lb", 0],
  [4, "heavy", "50", "lb", 0],
  [4, "standard", "50", "lb", 20],
  [8, "heavy", "25", "kg", 10],
];
const snaps = cases.map(([birds, type, bag, unit, cut]) => {
  const model = calc.plan(birds, type, bag, unit, cut);
  return { birds, type, bag, unit, cut, snap: calc.snapshot(model) };
});
const rendered = {
  bantam: calc.render(calc.plan(4, "bantam", "50", "lb", 0)),
  heavy: calc.render(calc.plan(4, "heavy", "50", "lb", 0)),
  cut: calc.render(calc.plan(4, "standard", "50", "lb", 20)),
};
process.stdout.write(JSON.stringify({
  snaps,
  rendered,
  bad: [
    calc.plan(0, "standard", "50", "lb", 0).error ? "birds" : "accepted-birds",
    calc.plan(41, "standard", "50", "lb", 0).error ? "birds-high" : "accepted-high",
    calc.plan(4, "standard", "0", "lb", 0).error ? "zero" : "accepted-zero",
    calc.plan(4, "standard", "1.2345", "lb", 0).error ? "places" : "accepted-places",
    calc.plan(4, "standard", "50", "lb", 7).error ? "cut" : "accepted-cut",
    calc.plan(4, "nope", "50", "lb", 0).error ? "type" : "accepted-type",
  ],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "FEED_JS": str(ROOT / "assets" / "feed-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["bad"],
            ["birds", "birds-high", "zero", "places", "cut", "type"],
        )
        self.assertIn("not a bantam allowance", payload["rendered"]["bantam"])
        self.assertIn("12/35", payload["rendered"]["heavy"])
        self.assertIn("your estimate", payload["rendered"]["cut"])
        for item in payload["snaps"]:
            expected = feed_snapshot(item["birds"], item["type"], item["bag"], item["unit"], item["cut"])
            self.assertEqual(item["snap"], expected, (item["birds"], item["type"], item["bag"], item["unit"], item["cut"]))

    def test_freezing_water_page(self):
        page = self.read("how-to-keep-chicken-water-from-freezing/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn("How to keep chicken water from freezing", page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertIn("75 percent water", page)
        self.assertIn("more than 70 percent", page)
        self.assertIn("0.90718474", page)
        self.assertIn("946.352946", page)
        self.assertIn("3785.411784", page)
        self.assertNotIn("we tested", page.lower())
        self.assertNotIn("data-affiliate", page)
        for url in WATER_URLS:
            self.assertIn(url, page, url)
        for path in (
            "/do-chickens-need-heat-in-winter/",
            "/how-much-ventilation-does-a-chicken-coop-need/",
            "/why-chickens-stop-laying/",
            "/why-chickens-stop-laying/#water",
        ):
            self.assertIn(f'href="{self.config["basePath"]}{path}"', page)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-to-keep-chicken-water-from-freezing/",
            sitemap,
        )
        self.assertIn("<lastmod>2026-12-04</lastmod>", sitemap)
        guide = self.read("guides/index.html")
        self.assertIn("How to keep chicken water from freezing", guide)
        self.assertIn("no extension test was found for", guide)
        heat = self.read("do-chickens-need-heat-in-winter/index.html")
        self.assertIn(
            f'href="{self.config["basePath"]}/how-to-keep-chicken-water-from-freezing/"',
            heat,
        )

    def test_homepage_lists_every_article(self):
        home = self.read("index.html")
        for phrase in (
            "A second page",
            "A third page",
            "A fourth page",
            "four pages",
            "The first question",
            "how much coop and run the birds need",
            "The articles below also include",
            "checklist for hens that have stopped laying",
            "how many hens a household needs for the eggs it eats",
            "heating a coop in winter",
        ):
            self.assertNotIn(phrase, home, phrase)
        self.assertIn("Calculators and tools", home)
        self.assertIn("Planning the coop", home)
        self.assertIn("Eggs and laying", home)
        self.assertIn("Flock care", home)
        self.assertNotIn("This site does not keep chickens", home)
        self.assertIn('<div id="home-articles"', home)
        block = home.split('<div id="home-articles"', 1)[1].split("</div>", 1)[0]
        articles = build.article_pages(build.load_pages(ROOT))
        self.assertGreaterEqual(len(articles), 8)
        base = self.config["basePath"]
        for article in articles:
            self.assertIn(f'href="{base}{article["path"]}"', block, article["path"])
            self.assertIn(article["title"], block, article["title"])
            self.assertIn(article["description"], block, article["path"])
        for excluded in ("Privacy policy", "All guides", "Affiliate disclosure", "Page not found"):
            self.assertNotIn(excluded, block)
        self.assertIn(f'href="{base}/coop-and-run-size/#calculator"', home)
        self.assertIn(f'href="{base}/how-many-chickens-for-eggs/#calculator"', home)

        pages = [
            _article("Older guide", "The first article.", "/older/", "2026-01-02"),
            _article("Same day, later path", "Sorted by path.", "/zeta/", "2026-01-02"),
            _article("Newer [[site_name]]", "Uses [[site_name]] in the sentence.", "/newer/", "2026-03-01"),
            _article("All guides", "Must not list itself.", "/guides/", "2026-01-01"),
            {
                "schema": "webpage",
                "title": "About",
                "description": "Not a guide.",
                "path": "/about/",
                "published": "2020-01-01",
            },
        ]
        rendered = build.home_articles_html(pages, self.config)
        name = self.config["siteName"]
        self.assertIn(f"Newer {name}", rendered)
        self.assertIn(f"Uses {name} in the sentence.", rendered)
        self.assertNotIn("Not a guide.", rendered)
        self.assertNotIn("Must not list itself.", rendered)
        self.assertLess(rendered.index("Older guide"), rendered.index("Same day, later path"))
        self.assertLess(rendered.index("Same day, later path"), rendered.index(f"Newer {name}"))
        self.assertIn('href="/older/"', rendered)
        self.assertIn("Other guides", rendered)
        meta = {"path": "/", "source": "index.html", "affiliate": False}
        with self.assertRaises(build.BuildError):
            build.prepare_body("<h1>Home</h1>", meta, self.config, self.guidelines, pages)

    def test_related_guides_box(self):
        pages = build.load_pages(ROOT)
        articles = build.article_pages(pages)
        self.assertGreaterEqual(len(articles), 8)
        base = self.config["basePath"]
        for article in articles:
            self.assertIn("related", article, article["path"])
            self.assertGreaterEqual(len(article["related"]), 3, article["path"])
            self.assertLessEqual(len(article["related"]), 4, article["path"])
            self.assertNotIn(article["path"].strip("/"), article["related"], article["path"])
            relative = article["path"].strip("/") + "/index.html"
            html_text = self.read(relative)
            self.assertLess(html_text.index("<h1>"), html_text.index('class="related"'), article["path"])
            self.assertLess(html_text.index('class="related"'), html_text.index("<footer"), article["path"])
            box = html_text.split('<aside class="related"', 1)[1].split("</aside>", 1)[0]
            self.assertIn("Related guides", box)
            hrefs = re.findall(r'href="([^"]+)"', box)
            self.assertEqual(
                hrefs,
                [f"{base}/{slug}/" for slug in article["related"]],
                article["path"],
            )
            self.assertNotIn(article["path"], box)
            self.assertEqual(box.count(f'href="{base}{article["path"]}"'), 0, article["path"])
        for relative in (
            "index.html",
            "about/index.html",
            "guides/index.html",
            "privacy/index.html",
            "affiliate-disclosure/index.html",
            "disclaimer/index.html",
            "404.html",
        ):
            self.assertNotIn('class="related"', self.read(relative), relative)

        samples = [
            _article("Oldest", "o", "/oldest/", "2026-01-01"),
            _article("Middle", "m", "/middle/", "2026-02-01"),
            _article("Same early", "a", "/alpha/", "2026-03-01"),
            _article("Same late", "z", "/zeta/", "2026-03-01"),
            _article("Newest", "n", "/newest/", "2026-04-01"),
            _article("Current", "c", "/current/", "2026-01-15"),
        ]
        for page in samples:
            page["source"] = "sample.html"
            page["schema"] = "article"
        current = samples[-1]
        chosen = build.related_articles(current, samples)
        self.assertEqual(
            [page["path"] for page in chosen],
            ["/newest/", "/alpha/", "/zeta/", "/middle/"],
        )
        box = build.related_guides_html(current, samples, self.config)
        self.assertIn("Related guides", box)
        self.assertIn(f'href="{base}/newest/"', box)
        self.assertNotIn("/current/", box)
        self.assertNotIn("Current", box)
        explicit = dict(current, related=["oldest", "middle", "zeta"])
        self.assertEqual(
            [page["path"] for page in build.related_articles(explicit, samples)],
            ["/oldest/", "/middle/", "/zeta/"],
        )
        with self.assertRaises(build.BuildError):
            build.related_articles(dict(current, related=["current", "oldest", "middle"]), samples)
        with self.assertRaises(build.BuildError):
            build.related_articles(dict(current, related=["missing-slug", "oldest", "middle"]), samples)
        with self.assertRaises(build.BuildError):
            build.parse_frontmatter(_frontmatter(related="one, two"), "short.html")
        with self.assertRaises(build.BuildError):
            build.parse_frontmatter(
                _frontmatter(related="sample-article, oldest, middle"),
                "self.html",
            )
        with self.assertRaises(build.BuildError):
            build.parse_frontmatter(
                _frontmatter(schema="webpage", related="oldest, middle, newest"),
                "page.html",
            )

    def test_mesh_page_and_calculator(self):
        import os
        from fractions import Fraction

        page = self.read("hardware-cloth-vs-chicken-wire/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="example"', page)
        self.assertIn('id="mesh-calculator"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/mesh-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertIn("620 square feet", page)
        self.assertIn("57.5998848", page)
        self.assertIn("155 linear feet", page)
        self.assertIn("47.244", page)
        self.assertIn("30.48", page)
        self.assertIn("0.635", page)
        self.assertIn("1.27", page)
        self.assertNotIn("we tested", page.lower())
        for url in MESH_URLS:
            self.assertIn(url, page, url)
        for path in (
            "/coop-and-run-size/",
            "/how-much-ventilation-does-a-chicken-coop-need/",
        ):
            self.assertIn(f'href="{self.config["basePath"]}{path}"', page)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/hardware-cloth-vs-chicken-wire/",
            sitemap,
        )
        block = sitemap.split(f"{self.config['baseUrl']}/hardware-cloth-vs-chicken-wire/", 1)[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-09</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "Hardware cloth vs chicken wire: which mesh actually keeps predators out?",
            guide,
        )
        self.assertIn("which hole sizes they print", guide)
        home = self.read("index.html")
        self.assertIn(f'href="{self.config["basePath"]}/hardware-cloth-vs-chicken-wire/"', home)
        for relative in (
            "how-much-ventilation-does-a-chicken-coop-need/index.html",
            "coop-and-run-size/index.html",
        ):
            self.assertIn(
                f'href="{self.config["basePath"]}/hardware-cloth-vs-chicken-wire/"',
                self.read(relative),
                relative,
            )
        node = require_node(self)
        script = r"""
const calc = require(process.env.MESH_JS);
const cases = [
  ["20", "10", "6", "ft", "12", true, "4", "50"],
  ["20", "10", "6", "ft", "12", false, "4", "50"],
  ["20", "10", "6", "ft", "20", true, "4", "50"],
  ["6", "3", "2", "m", "30", true, "1", "25"],
  ["1", "1", "1", "ft", "1", false, "3", "10"],
  ["8.5", "4.25", "6", "ft", "0", true, "3", "100"],
];
const snaps = cases.map(([length, width, height, unit, apron, roof, rollWidth, rollLength]) => {
  const model = calc.plan(length, width, height, unit, apron, roof, rollWidth, rollLength);
  return { length, width, height, unit, apron, roof, rollWidth, rollLength, snap: calc.snapshot(model) };
});
const rendered = calc.render(calc.plan("20", "10", "6", "ft", "12", true, "4", "50"));
process.stdout.write(JSON.stringify({
  snaps,
  rendered,
  bad: [
    calc.plan("0", "10", "6", "ft", "12", true, "4", "50").error ? "zero" : "accepted-zero",
    calc.plan("20", "10", "6", "ft", "12", true, "4", "0").error ? "roll" : "accepted-roll",
    calc.plan("20", "10", "6", "yards", "12", true, "4", "50").error ? "unit" : "accepted-unit",
    calc.plan("1.2345", "10", "6", "ft", "12", true, "4", "50").error ? "places" : "accepted-places",
    calc.plan("20", "10", "6", "ft", "97", true, "4", "50").error ? "apron" : "accepted-apron",
    calc.plan("501", "10", "6", "ft", "12", true, "4", "50").error ? "dim" : "accepted-dim",
  ],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "MESH_JS": str(ROOT / "assets" / "mesh-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["bad"],
            ["zero", "roll", "unit", "places", "apron", "dim"],
        )
        self.assertIn("620", payload["rendered"])
        self.assertIn("4.", payload["rendered"])
        self.assertIn("Overlaps", payload["rendered"])
        for item in payload["snaps"]:
            expected = mesh_snapshot(
                item["length"],
                item["width"],
                item["height"],
                item["unit"],
                item["apron"],
                item["roof"],
                item["rollWidth"],
                item["rollLength"],
            )
            self.assertEqual(
                item["snap"],
                expected,
                (item["length"], item["width"], item["height"], item["unit"], item["apron"], item["roof"]),
            )

    def test_bedding_page_and_calculator(self):
        import os

        page = self.read("how-much-bedding-for-chicken-coop/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="sizes"', page)
        self.assertIn('id="bedding-calculator"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/bedding-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertIn("28.3168", page)
        self.assertIn("7.62", page)
        self.assertIn("10.16", page)
        self.assertIn("15.24", page)
        self.assertIn("1.22 × 1.22 m", page)
        self.assertIn("1.5 m²", page)
        self.assertIn("3.0 m²", page)
        self.assertIn("8.9 m²", page)
        self.assertIn("113 L", page)
        self.assertIn("227 litres", page)
        self.assertIn("1359 L", page)
        self.assertIn("unrounded cubic feet", page)
        for precise in (
            "1.2192",
            "1.48644864",
            "113.2672",
            "226.5344",
            "2.97289728",
            "1359.2064",
            "8.91869184",
            "28.316846592",
        ):
            self.assertNotIn(precise, page, precise)
        self.assertIn("43 percent", page)
        self.assertIn("29 percent", page)
        self.assertIn("0.1 percent", page)
        self.assertIn("4 times its volume", page)
        self.assertIn("20 to 30 percent", page)
        self.assertIn("about 25 percent", page)
        self.assertIn("7 to 40 days", page)
        self.assertNotIn("we tested", page.lower())
        self.assertNotIn("star rating", page.lower())
        for url in BEDDING_URLS:
            self.assertIn(url, page, url)
        for path in (
            "/coop-and-run-size/",
            "/how-much-ventilation-does-a-chicken-coop-need/",
            "/do-chickens-need-heat-in-winter/",
            "/how-many-nesting-boxes-per-chicken/",
            "/how-much-roost-space-per-chicken/",
        ):
            self.assertIn(f'href="{self.config["basePath"]}{path}"', page)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-much-bedding-for-chicken-coop/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/how-much-bedding-for-chicken-coop/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-11</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How much bedding does a chicken coop need? Bedding calculator + pine vs straw vs sand vs hemp",
            guide,
        )
        self.assertIn("divided by the expanded volume on the bag", guide)
        home = self.read("index.html")
        self.assertIn(f'href="{self.config["basePath"]}/how-much-bedding-for-chicken-coop/"', home)
        for relative in (
            "do-chickens-need-heat-in-winter/index.html",
            "how-much-ventilation-does-a-chicken-coop-need/index.html",
            "how-many-nesting-boxes-per-chicken/index.html",
            "coop-and-run-size/index.html",
            "how-much-roost-space-per-chicken/index.html",
        ):
            self.assertIn(
                f'href="{self.config["basePath"]}/how-much-bedding-for-chicken-coop/"',
                self.read(relative),
                relative,
            )
        node = require_node(self)
        script = r"""
const calc = require(process.env.BEDDING_JS);
const cases = [
  ["4", "8", "ft", "3", "8", "cuft", "flake"],
  ["4", "8", "ft", "6", "8", "cuft", "flake"],
  ["4", "8", "ft", "3", "5.5", "cuft", "fine"],
  ["4", "4", "ft", "3", "8", "cuft", "flake"],
  ["8", "12", "ft", "6", "5.5", "cuft", "fine"],
  ["8", "12", "ft", "6", "8", "cuft", "flake"],
  ["2", "3", "m", "7.62", "8", "cuft", "flake"],
  ["4", "8", "ft", "3", "100", "L", "custom"],
  ["6", "8", "ft", "4", "8", "cuft", "custom"],
];
const snaps = cases.map(([length, width, unit, depth, bag, bagUnit, preset]) => {
  const model = calc.plan(length, width, unit, depth, bag, bagUnit, preset);
  return { length, width, unit, depth, bag, bagUnit, preset, snap: calc.snapshot(model) };
});
const rendered = calc.render(calc.plan("4", "8", "ft", "3", "8", "cuft", "flake"));
const renderedSmall = calc.render(calc.plan("4", "4", "ft", "3", "8", "cuft", "flake"));
const readers = [
  [calc.readerNumber(8n * 283168n, 10000n, 0, false), "227"],
  [calc.readerNumber(4n * 283168n, 10000n, 0, false), "113"],
  [calc.readerNumber(32n * 9290304n, 100000000n, 1, false), "3.0"],
  [calc.readerNumber(16n * 9290304n, 100000000n, 1, false), "1.5"],
  [calc.readerNumber(8n, 1n, 1, true), "8"],
  [calc.readerNumber(11n, 2n, 1, true), "5.5"],
];
process.stdout.write(JSON.stringify({
  snaps,
  rendered,
  renderedSmall,
  readers,
  bad: [
    calc.plan("0", "8", "ft", "3", "8", "cuft", "flake").error ? "zero" : "accepted-zero",
    calc.plan("4", "8", "yards", "3", "8", "cuft", "flake").error ? "unit" : "accepted-unit",
    calc.plan("4", "8", "ft", "3.1234", "8", "cuft", "flake").error ? "places" : "accepted-places",
    calc.plan("4", "8", "ft", "25", "8", "cuft", "custom").error ? "depth" : "accepted-depth",
    calc.plan("501", "8", "ft", "3", "8", "cuft", "flake").error ? "dim" : "accepted-dim",
    calc.plan("4", "8", "ft", "3", "8", "L", "flake").error ? "preset" : "accepted-preset",
    calc.plan("4", "8", "ft", "3", "5.5", "cuft", "flake").error ? "flake" : "accepted-flake",
  ],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "BEDDING_JS": str(ROOT / "assets" / "bedding-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["bad"],
            ["zero", "unit", "places", "depth", "dim", "preset", "flake"],
        )
        self.assertIn("8 cubic feet", payload["rendered"])
        self.assertIn("227 litres", payload["rendered"])
        self.assertIn("3.0 square metres", payload["rendered"])
        self.assertIn("unrounded cubic feet", payload["rendered"])
        self.assertNotIn("226.5344", payload["rendered"])
        self.assertIn("113 litres", payload["renderedSmall"])
        self.assertIn("1.5 square metres", payload["renderedSmall"])
        self.assertIn("rounded up", payload["renderedSmall"])
        self.assertIn("2.5 cubic feet", payload["rendered"])
        self.assertIn("little extra", payload["rendered"])
        self.assertIn("percentage", payload["rendered"])
        self.assertEqual(
            payload["readers"],
            [["227", "227"], ["113", "113"], ["3.0", "3.0"], ["1.5", "1.5"], ["8", "8"], ["5.5", "5.5"]],
        )
        for item in payload["snaps"]:
            expected = bedding_snapshot(
                item["length"],
                item["width"],
                item["unit"],
                item["depth"],
                item["bag"],
                item["bagUnit"],
                item["preset"],
            )
            self.assertEqual(
                item["snap"],
                expected,
                (item["length"], item["width"], item["unit"], item["depth"], item["bag"], item["preset"]),
            )

    def test_first_egg_page_and_calculator(self):
        import json
        import os

        page = self.read("when-do-chickens-start-laying-eggs/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="first-egg-calculator"', page)
        self.assertIn('id="day-length"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/first-egg-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("16 to 21 weeks", page)
        self.assertIn("16 to 22 weeks", page)
        self.assertIn("18 to 26 weeks", page)
        self.assertIn("16 to 24 weeks", page)
        self.assertIn("this site’s estimate", page)
        for url in (
            "https://sampson.ces.ncsu.edu/news/backyard-flock-egg-production-3/",
            "https://extension.umn.edu/small-scale-poultry/raising-chickens-eggs",
            "https://ask.extension.org/kb/faq.php?id=382309",
            "https://extension.psu.edu/preparing-pullets-what-to-expect-for-the-transition-to-lay",
            "https://www.extension.arizona.edu/publication/lighting-schedules-arizona-backyard-laying-flocks",
            "https://www.isa-poultry.com/documents/1399/ISA_Brown_EU_CS_product_guide_cage_EN_L6230-1.pdf",
            "https://livestockconservancy.org/leghorn-chicken/",
        ):
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/how-many-chickens-for-eggs/",
            "/why-chickens-stop-laying/#winter-lighting",
            "/why-chickens-stop-laying/#checklist",
            "/why-chickens-stop-laying/#missing-eggs",
            "/why-chickens-stop-laying/#feed",
            "/how-many-nesting-boxes-per-chicken/",
            "/how-much-do-chickens-eat/#stages",
            "/how-much-do-chickens-eat/",
        ):
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/when-do-chickens-start-laying-eggs/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/when-do-chickens-start-laying-eggs/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-14</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "When do chickens start laying eggs? Age, season and a first-egg date calculator",
            guide,
        )
        self.assertIn("Most pullets lay their first egg at 16–24 weeks", guide)
        home = self.read("index.html")
        self.assertIn(f'href="{base}/when-do-chickens-start-laying-eggs/"', home)
        eggs = self.read("how-many-chickens-for-eggs/index.html")
        self.assertIn(f'href="{base}/when-do-chickens-start-laying-eggs/"', eggs)

        node = require_node(self)
        script = r"""
const calc = require(process.env.FIRST_EGG_JS);
const april = calc.estimate("2026-04-01", "heritage", "northern");
const june = calc.estimate("2026-06-01", "heritage", "northern");
const aprilSouth = calc.estimate("2026-04-01", "heritage", "southern");
const hybrid = calc.estimate("2026-04-01", "hybrid", "northern");
const bad = calc.estimate("2026-02-31", "heritage", "northern");
const aprilHtml = calc.render(april);
const juneHtml = calc.render(june);
process.stdout.write(JSON.stringify({
  april: { earliest: april.earliest, latest: april.latest, shortDays: april.shortDays },
  june: { earliest: june.earliest, latest: june.latest, shortDays: june.shortDays },
  aprilSouth: aprilSouth.shortDays,
  hybrid: { earliest: hybrid.earliest, latest: hybrid.latest, shortDays: hybrid.shortDays },
  bad: bad.error ? "invalid" : "accepted",
  aprilHtml: aprilHtml,
  juneHtml: juneHtml,
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "FIRST_EGG_JS": str(ROOT / "assets" / "first-egg-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["april"],
            {"earliest": "2026-08-05", "latest": "2026-09-30", "shortDays": False},
        )
        self.assertEqual(
            payload["june"],
            {"earliest": "2026-10-05", "latest": "2026-11-30", "shortDays": True},
        )
        self.assertTrue(payload["aprilSouth"])
        self.assertEqual(
            payload["hybrid"],
            {"earliest": "2026-07-22", "latest": "2026-08-26", "shortDays": False},
        )
        self.assertEqual(payload["bad"], "invalid")
        self.assertIn("5 August 2026", payload["aprilHtml"])
        self.assertIn("30 September 2026", payload["aprilHtml"])
        self.assertNotIn("unless supplemental light", payload["aprilHtml"])
        self.assertIn("unless supplemental light", payload["juneHtml"])
        self.assertIn('href="#day-length"', payload["juneHtml"])
        self.assertIn("5 October 2026", payload["juneHtml"])
        self.assertIn("30 November 2026", payload["juneHtml"])

    def test_flock_introduction_page_and_planner(self):
        import json
        import os

        page = self.read("how-to-introduce-new-chickens-to-flock/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="flock-introduction-planner"', page)
        self.assertIn('id="quarantine-lengths"', page)
        self.assertIn('id="when-it-goes-wrong"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/flock-introduction-planner.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertIn("not a guarantee", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("30 days", page)
        self.assertIn("90 days", page)
        for url in (
            "https://campus.extension.org/mod/book/view.php?id=49304&chapterid=17115&lang=en_us",
            "https://www.aphis.usda.gov/sites/default/files/biosecurity-workbook.pdf",
            "https://www.aphis.usda.gov/sites/default/files/qa-webinar-feb2020.pdf",
            "https://www.gov.uk/guidance/bird-flu-avian-influenza-how-to-prevent-it-and-stop-it-spreading",
            "https://extension.arizona.edu/news/new-chicks-and-old-flocks",
            "https://www.ucanr.edu/sites/default/files/2019-03/301024.pdf",
            "https://agriculture.vic.gov.au/biosecurity/animal-diseases/poultry-diseases/quarantine-advice-when-introducing-new-birds",
            "https://extension.psu.edu/poultry-cannibalism-prevention-and-treatment",
            "https://extension.umd.edu/sites/extension.umd.edu/files/publications/EB-409%202013%20Raising%20Your%20Home%20Chicken%20Flock.pdf",
            "https://extension.umd.edu/resource/raising-your-home-chicken-flock-eb-409",
            "https://ask.ifas.ufl.edu/publication/AN239/pdf",
            "https://www.bhwt.org.uk/merging-your-flocks/",
            "https://www.bhwt.org.uk/blog/health-welfare/the-pecking-order/",
            "https://www.bhwt.org.uk/adopt-hens/hen-adoption-faqs/",
        ):
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/how-many-chickens-for-eggs/",
            "/when-do-chickens-start-laying-eggs/",
            "/coop-and-run-size/",
            "/how-much-roost-space-per-chicken/",
            "/how-many-nesting-boxes-per-chicken/",
            "/how-much-do-chickens-eat/",
        ):
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-to-introduce-new-chickens-to-flock/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/how-to-introduce-new-chickens-to-flock/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-16</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How to introduce new chickens to your flock: 30-day quarantine, step-by-step integration and a date planner",
            guide,
        )
        self.assertIn("Quarantine new birds for 30 days", guide)
        home = self.read("index.html")
        self.assertIn(f'href="{base}/how-to-introduce-new-chickens-to-flock/"', home)
        eggs = self.read("how-many-chickens-for-eggs/index.html")
        self.assertIn(f'href="{base}/how-to-introduce-new-chickens-to-flock/"', eggs)

        node = require_node(self)
        script = r"""
const calc = require(process.env.FLOCK_JS);
const march = calc.plan("2026-03-01", "", "unsure");
const leap = calc.plan("2024-02-01", "4", "smaller");
const adult = calc.plan("2026-03-01", "20", "same");
const inside = calc.plan("2026-03-01", "7", "same");
const bad = calc.plan("2026-02-31", "", "unsure");
const old = calc.plan("2026-03-01", "105", "unsure");
const marchHtml = calc.render(march);
const smallHtml = calc.render(leap);
const adultHtml = calc.render(adult);
process.stdout.write(JSON.stringify({
  march: {
    quarantineEnd: march.quarantineEnd,
    seeStart: march.seeStart,
    seeEarliestEnd: march.seeEarliestEnd,
    firstMixing: march.firstMixing,
    fullIntegration: march.fullIntegration,
    alternates: march.alternates,
    age: march.age,
  },
  leap: {
    quarantineEnd: leap.quarantineEnd,
    firstMixing: leap.firstMixing,
    fullIntegration: leap.fullIntegration,
    age: leap.age,
  },
  adultAge: adult.age,
  insideAge: inside.age,
  bad: bad.error ? "invalid" : "accepted",
  old: old.error ? "invalid" : "accepted",
  marchHtml: marchHtml,
  smallHtml: smallHtml,
  adultHtml: adultHtml,
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "FLOCK_JS": str(ROOT / "assets" / "flock-introduction-planner.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["march"],
            {
                "quarantineEnd": "2026-03-31",
                "seeStart": "2026-03-31",
                "seeEarliestEnd": "2026-04-07",
                "firstMixing": "2026-04-07",
                "fullIntegration": "2026-04-14",
                "age": None,
                "alternates": {
                    "bhwtTwoWeeks": "2026-03-15",
                    "umdThreeWeeks": "2026-03-22",
                    "fourWeeks": "2026-03-29",
                    "sixWeeks": "2026-04-12",
                    "differentSourcesQuarantine": "2026-05-30",
                    "differentSourcesSeeStart": "2026-05-30",
                    "differentSourcesMixing": "2026-06-06",
                    "differentSourcesFull": "2026-06-13",
                },
            },
        )
        self.assertEqual(
            payload["leap"],
            {
                "quarantineEnd": "2024-03-02",
                "firstMixing": "2024-03-09",
                "fullIntegration": "2024-03-16",
                "age": 4,
            },
        )
        self.assertEqual(payload["adultAge"], 20)
        self.assertEqual(payload["insideAge"], 7)
        self.assertEqual(payload["bad"], "invalid")
        self.assertEqual(payload["old"], "invalid")
        self.assertIn("Plan, not a guarantee.", payload["marchHtml"])
        self.assertIn("31 March 2026", payload["marchHtml"])
        self.assertIn("7 April 2026", payload["marchHtml"])
        self.assertIn("14 April 2026", payload["marchHtml"])
        self.assertIn("30 May 2026", payload["marchHtml"])
        self.assertIn("13 June 2026", payload["marchHtml"])
        self.assertIn('href="#when-it-goes-wrong"', payload["marchHtml"])
        self.assertIn("Size is marked not sure.", payload["marchHtml"])
        self.assertIn("still smaller than the adults", payload["smallHtml"])
        self.assertIn("younger than the about 6 to 8 weeks", payload["smallHtml"])
        self.assertIn("about the same size as the adults", payload["adultHtml"])
        self.assertNotIn("6 to 8 weeks", payload["adultHtml"])

    def test_egg_storage_page_and_planner(self):
        import json
        import os

        page = self.read("how-long-do-fresh-chicken-eggs-last/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="egg-storage-planner"', page)
        self.assertIn('id="storage-times"', page)
        self.assertIn('id="washed-unwashed"', page)
        self.assertIn('id="counter"', page)
        self.assertIn('id="float-test"', page)
        self.assertIn('id="collection-cooking"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/egg-storage-planner.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertIn("not a food-safety guarantee", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("3 to 5 weeks", page)
        self.assertIn("3 weeks", page)
        self.assertIn("2 hours", page)
        self.assertIn("float", page.lower())
        for url in (
            "https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/eggs/shell-eggs-farm-table",
            "https://www.fda.gov/food/buy-store-serve-safe-food/what-you-need-know-about-egg-safety",
            "https://extension.umn.edu/small-farms/safety-tips-handling-farm-fresh-eggs",
            "https://extension.umn.edu/preserve-your-own-food/eggs",
            "https://extension.umd.edu/sites/extension.umd.edu/files/2022-06/egg%20grading%20basics.D.%20Baldwin.2018pdf.pdf",
            "https://site.extension.uga.edu/poultrytips/2017/02/handling-eggs-after-they-are-laid/",
            "https://www.egginfo.co.uk/egg-safety/storage-and-handling",
            "https://www.egginfo.co.uk/egg-facts-and-figures/faqs",
            "https://www.efsa.europa.eu/en/press/news/140731",
        ):
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/how-many-chickens-for-eggs/",
            "/when-do-chickens-start-laying-eggs/",
            "/why-chickens-stop-laying/",
            "/how-many-nesting-boxes-per-chicken/",
        ):
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-long-do-fresh-chicken-eggs-last/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/how-long-do-fresh-chicken-eggs-last/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-21</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How long do fresh chicken eggs last? Fridge vs counter, washed vs unwashed, and a storage-date planner",
            guide,
        )
        self.assertIn("Sourced shelf-life timelines for backyard chicken eggs", guide)
        listing = guide.split('<div id="guide-index"', 1)[1]
        self.assertLess(listing.index("Eggs and laying"), listing.index("How long do fresh chicken eggs last?"))
        home = self.read("index.html")
        self.assertIn(f'href="{base}/how-long-do-fresh-chicken-eggs-last/"', home)
        self.assertIn(f'href="{base}/how-long-do-fresh-chicken-eggs-last/#planner"', home)
        eggs = self.read("how-many-chickens-for-eggs/index.html")
        self.assertIn(f'href="{base}/how-long-do-fresh-chicken-eggs-last/"', eggs)

        node = require_node(self)
        script = r"""
const calc = require(process.env.EGG_STORAGE_JS);
const marchFridge = calc.plan("2026-03-01", "refrigerated");
const marchCooked = calc.plan("2026-03-01", "hard-cooked");
const marchFrozen = calc.plan("2026-03-01", "frozen");
const leap = calc.plan("2024-02-01", "refrigerated");
const bad = calc.plan("2026-02-31", "refrigerated");
const badForm = calc.plan("2026-03-01", "counter");
const fridgeHtml = calc.render(marchFridge);
const cookedHtml = calc.render(marchCooked);
const frozenHtml = calc.render(marchFrozen);
process.stdout.write(JSON.stringify({
  marchFridge: marchFridge.dates,
  marchCooked: marchCooked.dates,
  marchFrozen: marchFrozen.dates,
  leap: leap.dates,
  bad: bad.error ? "invalid" : "accepted",
  badForm: badForm.error ? "invalid" : "accepted",
  fridgeHtml: fridgeHtml,
  cookedHtml: cookedHtml,
  frozenHtml: frozenHtml,
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "EGG_STORAGE_JS": str(ROOT / "assets" / "egg-storage-planner.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["marchFridge"],
            {
                "gradeAa": "2026-03-16",
                "threeWeeks": "2026-03-22",
                "twentyEightDays": "2026-03-29",
                "fiveWeeks": "2026-04-05",
            },
        )
        self.assertEqual(payload["marchCooked"], {"hardCooked": "2026-03-08"})
        self.assertEqual(
            payload["marchFrozen"],
            {"frozenSixMonths": "2026-08-28", "frozenTwelveMonths": "2027-03-01"},
        )
        self.assertEqual(
            payload["leap"],
            {
                "gradeAa": "2024-02-16",
                "threeWeeks": "2024-02-22",
                "twentyEightDays": "2024-02-29",
                "fiveWeeks": "2024-03-07",
            },
        )
        self.assertEqual(payload["bad"], "invalid")
        self.assertEqual(payload["badForm"], "invalid")
        self.assertIn("Reference plan, not a food-safety guarantee.", payload["fridgeHtml"])
        self.assertIn("16 March 2026", payload["fridgeHtml"])
        self.assertIn("22 March 2026", payload["fridgeHtml"])
        self.assertIn("29 March 2026", payload["fridgeHtml"])
        self.assertIn("5 April 2026", payload["fridgeHtml"])
        self.assertIn("8 March 2026", payload["cookedHtml"])
        self.assertIn("28 August 2026", payload["frozenHtml"])
        self.assertIn("1 March 2027", payload["frozenHtml"])
        self.assertIn("not a food-safety guarantee", payload["frozenHtml"])

    def test_water_page_and_calculator(self):
        import os

        page = self.read("how-much-water-do-chickens-drink/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="calculator"', page)
        self.assertIn('id="water-calculator"', page)
        self.assertIn('id="flock-table"', page)
        self.assertIn('id="intake"', page)
        self.assertIn('id="heat"', page)
        self.assertIn('id="winter"', page)
        self.assertIn('id="drinkers"', page)
        self.assertIn('id="quality"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/water-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("5.55", page)
        self.assertIn("10.57", page)
        self.assertIn("7.104", page)
        self.assertIn("13.5296", page)
        self.assertIn("3.785411784", page)
        self.assertIn("0.210090354012", page)
        self.assertIn("never fewer than 2", page)
        self.assertIn("Schedule 3A", page)
        for url in WATER_INTAKE_URLS:
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/how-much-do-chickens-eat/",
            "/how-to-keep-chicken-water-from-freezing/",
            "/why-chickens-stop-laying/",
            "/why-chickens-stop-laying/#water",
            "/coop-and-run-size/",
        ):
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-much-water-do-chickens-drink/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/how-much-water-do-chickens-drink/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-23</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How much water do chickens drink? Daily intake, heat multiplier and waterer calculator",
            guide,
        )
        self.assertIn("waterer-sizing calculator with cited sources", guide)
        listing = guide.split('<div id="guide-index"', 1)[1]
        self.assertLess(listing.index("Flock care"), listing.index("How much water do chickens drink?"))
        home = self.read("index.html")
        self.assertIn(f'href="{base}/how-much-water-do-chickens-drink/"', home)
        self.assertIn(f'href="{base}/how-much-water-do-chickens-drink/#calculator"', home)

        node = require_node(self)
        script = r"""
const calc = require(process.env.WATER_JS);
const cases = [
  [6, "hens", "mature", "mild", "1", "gal"],
  [6, "hens", "mature", "hot", "1", "gal"],
  [6, "hens", "mature", "extreme", "1", "gal"],
  [1, "hens", "mature", "mild", "1", "gal"],
  [20, "hens", "mature", "hot", "1", "gal"],
  [6, "pullets", "growing", "mild", "1", "gal"],
  [6, "pullets", "mature", "mild", "1", "gal"],
  [6, "pullets", "growing", "hot", "1", "gal"],
  [6, "broilers", "mature", "mild", "1", "gal"],
  [6, "broilers", "mature", "hot", "4", "L"],
  [12, "hens", "mature", "mild", "2", "L"],
  [21, "hens", "mature", "mild", "1", "gal"],
];
const snaps = cases.map(([birds, type, stage, weather, capacity, unit]) => {
  const model = calc.plan(birds, type, stage, weather, capacity, unit);
  return { birds, type, stage, weather, capacity, unit, snap: calc.snapshot(model) };
});
const rendered = {
  mild: calc.render(calc.plan(6, "hens", "mature", "mild", "1", "gal")),
  extreme: calc.render(calc.plan(6, "hens", "mature", "extreme", "1", "gal")),
  pulletHot: calc.render(calc.plan(6, "pullets", "growing", "hot", "1", "gal")),
  litres: calc.render(calc.plan(6, "hens", "mature", "mild", "1", "L")),
};
process.stdout.write(JSON.stringify({
  snaps,
  rendered,
  bad: [
    calc.plan(0, "hens", "mature", "mild", "1", "gal").error ? "birds" : "accepted-birds",
    calc.plan(41, "hens", "mature", "mild", "1", "gal").error ? "birds-high" : "accepted-high",
    calc.plan(6, "hens", "mature", "mild", "0", "gal").error ? "zero" : "accepted-zero",
    calc.plan(6, "hens", "mature", "mild", "1.2345", "gal").error ? "places" : "accepted-places",
    calc.plan(6, "nope", "mature", "mild", "1", "gal").error ? "type" : "accepted-type",
    calc.plan(6, "hens", "mature", "cold", "1", "gal").error ? "weather" : "accepted-weather",
    calc.plan(6, "hens", "mature", "mild", "1", "qt").error ? "unit" : "accepted-unit",
    calc.plan(6, "pullets", "old", "mild", "1", "gal").error ? "stage" : "accepted-stage",
  ],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "WATER_JS": str(ROOT / "assets" / "water-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["bad"],
            ["birds", "birds-high", "zero", "places", "type", "weather", "unit", "stage"],
        )
        self.assertIn("0.333", payload["rendered"]["mild"])
        self.assertIn("1 US gallon", payload["rendered"]["mild"])
        self.assertIn("3.003", payload["rendered"]["mild"])
        self.assertIn("never fewer than 2", payload["rendered"]["mild"])
        self.assertIn("upper bound", payload["rendered"]["extreme"])
        self.assertIn("under 1 day", payload["rendered"]["extreme"])
        self.assertIn("5.28", payload["rendered"]["pulletHot"])
        self.assertIn("3.785411784", payload["rendered"]["litres"])
        self.assertIn("1 litre", payload["rendered"]["litres"])
        for item in payload["snaps"]:
            expected = water_snapshot(
                item["birds"],
                item["type"],
                item["stage"],
                item["weather"],
                item["capacity"],
                item["unit"],
            )
            self.assertEqual(
                item["snap"],
                expected,
                (item["birds"], item["type"], item["stage"], item["weather"], item["capacity"], item["unit"]),
            )

    def test_light_page_and_calculator(self):
        import os

        page = self.read("how-much-light-do-chickens-need/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="calculator"', page)
        self.assertIn('id="light-calculator"', page)
        self.assertIn('id="winter-table"', page)
        self.assertIn('id="hours"', page)
        self.assertIn('id="timer"', page)
        self.assertIn('id="darkness"', page)
        self.assertIn('id="bulbs"', page)
        self.assertIn('id="leds"', page)
        self.assertIn('id="pullets"', page)
        self.assertIn('id="day-bar"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/light-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("14 to 16 hours", page)
        self.assertIn("10.7639104", page)
        self.assertIn("18.580608", page)
        self.assertIn("about one third of the day", page)
        self.assertIn("at least 10 lux", page)
        self.assertIn("9-watt", page)
        self.assertIn("02:30", page)
        for url in LIGHT_URLS:
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/why-chickens-stop-laying/",
            "/when-do-chickens-start-laying-eggs/",
            "/do-chickens-need-heat-in-winter/",
            "/how-many-chickens-for-eggs/",
            "/how-many-nesting-boxes-per-chicken/",
        ):
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-much-light-do-chickens-need/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/how-much-light-do-chickens-need/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-26</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How much light do chickens need to lay eggs? Hours, bulb size and timer calculator",
            guide,
        )
        self.assertIn("winter light calculator with cited sources", guide)
        listing = guide.split('<div id="guide-index"', 1)[1]
        self.assertLess(listing.index("Eggs and laying"), listing.index("How much light do chickens need"))
        self.assertLess(
            listing.index("How much light do chickens need"),
            listing.index("Flock care"),
        )
        home = self.read("index.html")
        self.assertIn(f'href="{base}/how-much-light-do-chickens-need/"', home)
        self.assertIn(f'href="{base}/how-much-light-do-chickens-need/#calculator"', home)

        node = require_node(self)
        script = r"""
const calc = require(process.env.LIGHT_JS);
const cases = [
  ["07:30", "16:30", 14, "32", "sqft", "upto10", 15],
  ["07:30", "16:30", 16, "32", "sqft", "upto10", 15],
  ["07:30", "16:30", 15, "32", "sqft", "over10", 30],
  ["07:30", "16:30", 14, "32", "m2", "upto10", 15],
  ["06:00", "20:00", 14, "200", "sqft", "upto10", 15],
  ["08:00", "16:00", 16, "201", "sqft", "over10", 30],
  ["07:00", "21:30", 14, "18.580608", "m2", "upto10", 15],
];
const snaps = cases.map(([sunrise, sunset, target, area, unit, ceiling, ramp]) => {
  const model = calc.plan(sunrise, sunset, target, area, unit, ceiling, ramp);
  return { sunrise, sunset, target, area, unit, ceiling, ramp, snap: calc.snapshot(model) };
});
const rendered = {
  defaults: calc.render(calc.plan("07:30", "16:30", 14, "32", "sqft", "upto10", 15)),
  sixteen: calc.render(calc.plan("07:30", "16:30", 16, "32", "sqft", "upto10", 15)),
  already: calc.render(calc.plan("06:00", "20:00", 14, "200", "sqft", "upto10", 15)),
  over: calc.render(calc.plan("07:30", "16:30", 14, "32", "sqft", "over10", 30)),
  metres: calc.render(calc.plan("07:30", "16:30", 14, "32", "m2", "upto10", 15)),
};
process.stdout.write(JSON.stringify({
  snaps,
  rendered,
  bad: [
    calc.plan("", "16:30", 14, "32", "sqft", "upto10", 15).error ? "sunrise" : "accepted-sunrise",
    calc.plan("07:30", "07:30", 14, "32", "sqft", "upto10", 15).error ? "order" : "accepted-order",
    calc.plan("07:30", "16:30", 12, "32", "sqft", "upto10", 15).error ? "target" : "accepted-target",
    calc.plan("07:30", "16:30", 14, "0", "sqft", "upto10", 15).error ? "area" : "accepted-area",
    calc.plan("07:30", "16:30", 14, "32", "yd", "upto10", 15).error ? "unit" : "accepted-unit",
    calc.plan("07:30", "16:30", 14, "32", "sqft", "tall", 15).error ? "ceiling" : "accepted-ceiling",
    calc.plan("07:30", "16:30", 14, "32", "sqft", "upto10", 20).error ? "ramp" : "accepted-ramp",
  ],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "LIGHT_JS": str(ROOT / "assets" / "light-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["bad"],
            ["sunrise", "order", "target", "area", "unit", "ceiling", "ramp"],
        )
        self.assertIn("9 hours", payload["rendered"]["defaults"])
        self.assertIn("5 hours", payload["rendered"]["defaults"])
        self.assertIn("2:30 a.m.", payload["rendered"]["defaults"])
        self.assertIn("7:30 a.m.", payload["rendered"]["defaults"])
        self.assertIn("10 hours", payload["rendered"]["defaults"])
        self.assertIn("20 weeks", payload["rendered"]["defaults"])
        self.assertIn("1 bulb", payload["rendered"]["defaults"])
        self.assertIn("8 hours", payload["rendered"]["sixteen"])
        self.assertIn("12:30 a.m.", payload["rendered"]["sixteen"])
        self.assertIn("supplemental morning light is 0", payload["rendered"]["already"])
        self.assertIn("13-watt", payload["rendered"]["over"])
        self.assertIn("0.09290304", payload["rendered"]["metres"])
        for item in payload["snaps"]:
            expected = light_snapshot(
                item["sunrise"],
                item["sunset"],
                item["target"],
                item["area"],
                item["unit"],
                item["ceiling"],
                item["ramp"],
            )
            self.assertEqual(
                item["snap"],
                expected,
                (
                    item["sunrise"],
                    item["sunset"],
                    item["target"],
                    item["area"],
                    item["unit"],
                    item["ceiling"],
                    item["ramp"],
                ),
            )

    def test_laying_years_page_and_calculator(self):
        import os

        page = self.read("how-many-years-do-chickens-lay-eggs/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="calculator"', page)
        self.assertIn('id="laying-years-calculator"', page)
        self.assertIn('id="worked-example"', page)
        self.assertIn('id="checkpoints"', page)
        self.assertIn('id="sources-say"', page)
        self.assertIn('id="lifespan"', page)
        self.assertIn('id="by-age"', page)
        self.assertIn('id="breeds"', page)
        self.assertIn('id="egg-quality"', page)
        self.assertIn('id="steady-supply"', page)
        self.assertIn('id="assumptions"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/laying-years-calculator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("3–4 years", page)
        self.assertIn("five to 10 years", page)
        self.assertIn("usually stops around 7", page)
        self.assertIn("Meyer Hatchery", page)
        self.assertIn("221", page)
        self.assertIn("93.2–97.1", page)
        self.assertIn("likely conservative for heritage breeds", page)
        for url in LAYING_YEARS_URLS:
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/why-chickens-stop-laying/",
            "/how-many-chickens-for-eggs/",
            "/when-do-chickens-start-laying-eggs/",
            "/how-much-light-do-chickens-need/",
            "/how-to-introduce-new-chickens-to-flock/",
        ):
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-many-years-do-chickens-lay-eggs/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/how-many-years-do-chickens-lay-eggs/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-28</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How many years do chickens lay eggs? Egg production by age, lifespan and a flock egg forecast",
            guide,
        )
        self.assertIn("flock egg forecast by laying year with cited assumptions", guide)
        listing = guide.split('<div id="guide-index"', 1)[1]
        self.assertLess(listing.index("Eggs and laying"), listing.index("How many years do chickens lay eggs?"))
        self.assertLess(
            listing.index("Chickens stopped laying?"),
            listing.index("How many years do chickens lay eggs?"),
        )
        self.assertLess(
            listing.index("How many years do chickens lay eggs?"),
            listing.index("How much light do chickens need"),
        )
        home = self.read("index.html")
        self.assertIn(f'href="{base}/how-many-years-do-chickens-lay-eggs/"', home)
        self.assertIn(f'href="{base}/how-many-years-do-chickens-lay-eggs/#calculator"', home)

        node = require_node(self)
        script = r"""
const calc = require(process.env.LAYING_YEARS_JS);
const meyer = calc.plan(4, "mixed", 1, "custom", "both", 260);
const year2 = meyer.forecasts[0].rows.find((row) => row.year === 2);
const worked = calc.plan(4, "mixed", 1, "custom", "both", 250);
const fromYear3 = calc.plan(4, "heritage", 3, "leghorn", "both", 250);
const highOnly = calc.plan(1, "hybrid", 1, "rir", "high", 250);
const rendered = {
  meyer: calc.render(meyer),
  heritage: calc.render(fromYear3),
  worked: calc.render(worked),
};
process.stdout.write(JSON.stringify({
  meyer: calc.snapshot(meyer),
  year2Hen: year2.henYear,
  year2Flock: year2.flockYear,
  year1Hen: meyer.forecasts[0].rows[0].henYear,
  year7Hen: meyer.forecasts[0].rows[6].henYear,
  workedYear2: worked.forecasts[0].rows[1].henYear,
  workedHenWeek1: worked.forecasts[0].rows[0].henWeek,
  workedFlockWeek1: worked.forecasts[0].rows[0].flockWeek,
  workedCumulativeFlock: worked.forecasts[0].cumulativeFlock,
  bothEnds: fromYear3.forecasts.map((item) => item.firstYear),
  highOnly: highOnly.forecasts[0].firstYear,
  rendered,
  bad: [
    calc.plan(0, "mixed", 1, "custom", "both", 250).error ? "hens" : "accepted-hens",
    calc.plan(101, "mixed", 1, "custom", "both", 250).error ? "hens-high" : "accepted-high",
    calc.plan(4, "nope", 1, "custom", "both", 250).error ? "breed" : "accepted-breed",
    calc.plan(4, "mixed", 8, "custom", "both", 250).error ? "year" : "accepted-year",
    calc.plan(4, "mixed", 1, "custom", "both", 49).error ? "custom" : "accepted-custom",
    calc.plan(4, "mixed", 1, "unknown", "both", 250).error ? "preset" : "accepted-preset",
    calc.plan(4, "mixed", 1, "leghorn", "mid", 250).error ? "end" : "accepted-end",
  ],
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "LAYING_YEARS_JS": str(ROOT / "assets" / "laying-years-calculator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["year2Hen"], "221")
        self.assertEqual(payload["year2Flock"], "884")
        self.assertEqual(payload["year1Hen"], "260")
        self.assertEqual(payload["year7Hen"], "52")
        self.assertEqual(payload["workedYear2"], "212.5")
        self.assertEqual(payload["workedHenWeek1"], "4.8")
        self.assertEqual(payload["workedFlockWeek1"], "19.2")
        self.assertEqual(payload["workedCumulativeFlock"], "4000")
        self.assertEqual(payload["bothEnds"], [250, 300])
        self.assertEqual(payload["highOnly"], 280)
        self.assertEqual(
            payload["bad"],
            ["hens", "hens-high", "breed", "year", "custom", "preset", "end"],
        )
        self.assertEqual(
            [row["henYear"] for row in payload["meyer"]["forecasts"][0]["rows"]],
            ["260", "221", "182", "143", "104", "78", "52"],
        )
        self.assertIn("221", payload["rendered"]["meyer"])
        self.assertIn("Meyer Hatchery", payload["rendered"]["meyer"])
        self.assertIn("likely conservative for heritage breeds", payload["rendered"]["heritage"])
        self.assertIn("212.5", payload["rendered"]["worked"])
        self.assertIn("4.8", payload["rendered"]["worked"])

    def test_grit_shell_page_and_checker(self):
        import os

        page = self.read("do-chickens-need-grit-and-oyster-shell/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="checker"', page)
        self.assertIn('id="grit-shell-checker"', page)
        self.assertIn('id="compare"', page)
        self.assertIn('id="who"', page)
        self.assertIn('id="free-range"', page)
        self.assertIn('id="shells"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/grit-shell-checker.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("3 to 4 percent", page)
        self.assertIn("2.5 to 3.5 percent", page)
        self.assertIn("at least 3.5 percent", page)
        self.assertIn("3.25 percent", page)
        self.assertIn("15 to 16 weeks", page)
        self.assertIn("chick- or pullet-sized grit", page)
        for url in GRIT_SHELL_URLS:
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/how-much-do-chickens-eat/",
            "/how-much-do-chickens-eat/#stages",
            "/why-chickens-stop-laying/",
            "/why-chickens-stop-laying/#feed",
            "/when-do-chickens-start-laying-eggs/",
            "/how-many-years-do-chickens-lay-eggs/",
            "/do-chickens-need-grit-and-oyster-shell/#checker",
        ):
            if path.endswith("#checker"):
                continue
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/do-chickens-need-grit-and-oyster-shell/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/do-chickens-need-grit-and-oyster-shell/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2026-12-30</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "Do chickens need grit and oyster shell? Grit vs oyster shell, who needs which, and a feeder setup checker",
            guide,
        )
        self.assertIn("plus a feeder setup checker", guide)
        listing = guide.split('<div id="guide-index"', 1)[1]
        self.assertLess(
            listing.index("How much do chickens eat?"),
            listing.index("Do chickens need grit and oyster shell?"),
        )
        home = self.read("index.html")
        self.assertIn(f'href="{base}/do-chickens-need-grit-and-oyster-shell/"', home)
        self.assertIn(
            f'href="{base}/do-chickens-need-grit-and-oyster-shell/#checker"',
            home,
        )

        node = require_node(self)
        script = r"""
const calc = require(process.env.GRIT_JS);
const layers = calc.plan({layers: true, feed: "layer", range: "no"});
const mixed = calc.plan({chicks: true, layers: true, feed: "layer", range: "no"});
const allflock = calc.plan({layers: true, feed: "allflock", range: "yes"});
const chicks = calc.plan({chicks: true, feed: "starter", range: "no"});
const scratch = calc.plan({layers: true, others: true, feed: "scratch", range: "yes"});
const none = calc.plan({feed: "layer", range: "no"});
const badFeed = calc.plan({layers: true, feed: "mash", range: "no"});
process.stdout.write(JSON.stringify({
  layersOyster: layers.oyster,
  layersDisagree: layers.gritDisagree,
  mixedOyster: mixed.oyster,
  mixedWarn: mixed.warnings.join(" "),
  mixedFeed: mixed.feedNotes.join(" "),
  allflockOyster: allflock.oyster,
  allflockNotes: allflock.shellNotes.join(" "),
  allflockFeed: allflock.feedNotes.join(" "),
  chicksOyster: chicks.oyster,
  chicksGrit: chicks.gritSize,
  scratchGrit: scratch.gritNeeded,
  scratchOyster: scratch.oyster,
  none: none.error ? "invalid" : "accepted",
  badFeed: badFeed.error ? "invalid" : "accepted",
  layersHtml: calc.render(layers),
  chicksHtml: calc.render(chicks),
  mixedHtml: calc.render(mixed),
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "GRIT_JS": str(ROOT / "assets" / "grit-shell-checker.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["layersOyster"], "yes")
        self.assertTrue(payload["layersDisagree"])
        self.assertEqual(payload["mixedOyster"], "yes")
        self.assertIn("Layer feed is in the feeder", payload["mixedWarn"])
        self.assertIn("mixed flock", payload["mixedFeed"])
        self.assertEqual(payload["allflockOyster"], "yes")
        self.assertIn("required", payload["allflockNotes"])
        self.assertNotIn("mixed-flock path", payload["allflockNotes"])
        self.assertIn("all-flock or grower", payload["allflockFeed"])
        self.assertEqual(payload["chicksOyster"], "no")
        self.assertEqual(payload["chicksGrit"], "chick-size grit")
        self.assertTrue(payload["scratchGrit"])
        self.assertEqual(payload["scratchOyster"], "yes")
        self.assertEqual(payload["none"], "invalid")
        self.assertEqual(payload["badFeed"], "invalid")
        self.assertIn("Oyster-shell dish: yes", payload["layersHtml"])
        self.assertIn("Oyster-shell dish: no", payload["chicksHtml"])
        self.assertIn("chick-size grit", payload["chicksHtml"])
        self.assertIn("Layer feed is in the feeder", payload["mixedHtml"])
        self.assertNotIn("/how-much-do-chickens-eat/", payload["layersHtml"])

    def test_molting_page_and_estimator(self):
        import os

        page = self.read("how-long-does-chicken-molting-last/index.html")
        self.assertEqual(page.count("<h1>"), 1)
        self.assertIn('id="estimator"', page)
        self.assertIn('id="molt-end-estimator"', page)
        self.assertIn('id="how-long"', page)
        self.assertIn('id="order"', page)
        self.assertIn('id="primaries"', page)
        self.assertIn('id="laying"', page)
        self.assertIn('id="feed"', page)
        self.assertIn('id="care"', page)
        self.assertIn('id="mites"', page)
        self.assertIn('id="worked-example"', page)
        self.assertIn(f'{self.config["basePath"]}/assets/molt-end-estimator.js', page)
        self.assertNotIn("Affiliate links.", page)
        self.assertNotIn("data-affiliate", page)
        self.assertNotIn('rel="sponsored"', page)
        self.assertNotIn("This site does not keep chickens", page)
        self.assertNotIn("we tested", page.lower())
        self.assertIn("four to six weeks", page)
        self.assertIn("three to four months", page)
        self.assertIn("8–12 weeks", page)
        self.assertIn("2 to 3 months", page)
        self.assertIn("4 to 6 months", page)
        self.assertIn("80% protein", page)
        self.assertIn("20%", page)
        self.assertIn("should not withhold feed", page)
        for url in MOLT_URLS:
            self.assertIn(url, page, url)
        base = self.config["basePath"]
        for path in (
            "/why-chickens-stop-laying/",
            "/why-chickens-stop-laying/#molt",
            "/how-much-light-do-chickens-need/",
            "/do-chickens-need-grit-and-oyster-shell/",
            "/how-much-do-chickens-eat/",
            "/how-many-years-do-chickens-lay-eggs/",
            "/how-to-introduce-new-chickens-to-flock/",
            "/do-chickens-need-heat-in-winter/",
        ):
            self.assertIn(f'href="{base}{path}"', page, path)
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            f"{self.config['baseUrl']}/how-long-does-chicken-molting-last/",
            sitemap,
        )
        block = sitemap.split(
            f"{self.config['baseUrl']}/how-long-does-chicken-molting-last/", 1
        )[1].split("</url>", 1)[0]
        self.assertIn("<lastmod>2027-01-02</lastmod>", block)
        guide = self.read("guides/index.html")
        self.assertIn(
            "How long does molting last in chickens? Molt timeline, what to feed, and a molt end-date estimator",
            guide,
        )
        listing = guide.split('<div id="guide-index"', 1)[1]
        self.assertLess(
            listing.index("Chickens stopped laying?"),
            listing.index("How long does molting last in chickens?"),
        )
        self.assertLess(
            listing.index("How long does molting last in chickens?"),
            listing.index("How many years do chickens lay eggs?"),
        )
        home = self.read("index.html")
        self.assertIn(f'href="{base}/how-long-does-chicken-molting-last/"', home)
        self.assertIn(
            f'href="{base}/how-long-does-chicken-molting-last/#estimator"',
            home,
        )
        stop = self.read("why-chickens-stop-laying/index.html")
        self.assertIn(f'href="{base}/how-long-does-chicken-molting-last/"', stop)

        node = require_node(self)
        script = r"""
const calc = require(process.env.MOLT_JS);
const commercial = calc.estimate("2026-10-01", "commercial", "fast");
const unsure = calc.estimate("2026-10-01", "unsure", "fast");
const heritage = calc.estimate("2026-10-01", "heritage", "fast");
const slow = calc.estimate("2026-10-01", "unsure", "slow");
const slowCommercial = calc.estimate("2026-10-01", "commercial", "slow");
const bad = calc.estimate("2026-02-31", "unsure", "fast");
process.stdout.write(JSON.stringify({
  commercial: commercial.ranges.map((row) => [row.earliest, row.latest, row.minDays, row.maxDays]),
  unsure: unsure.ranges.map((row) => [row.id, row.earliest, row.latest]),
  heritage: heritage.ranges.map((row) => [row.earliest, row.latest, row.kind]),
  slow: slow.ranges.map((row) => [row.id, row.earliest, row.latest, row.kind]),
  slowCommercial: slowCommercial.ranges.map((row) => row.id),
  bad: bad.error ? "invalid" : "accepted",
  commercialHtml: calc.render(commercial),
  unsureHtml: calc.render(unsure),
  slowHtml: calc.render(slow),
}));
"""
        completed = subprocess.run(
            [node, "-e", script],
            check=True,
            capture_output=True,
            text=True,
            env={**os.environ, "MOLT_JS": str(ROOT / "assets" / "molt-end-estimator.js")},
        )
        payload = json.loads(completed.stdout)
        self.assertEqual(
            payload["commercial"],
            [["2026-10-29", "2026-11-12", 28, 42]],
        )
        self.assertEqual(
            payload["unsure"],
            [
                ["typicalFast", "2026-11-26", "2026-12-24"],
                ["lateFast", "2026-12-01", "2027-01-01"],
            ],
        )
        self.assertEqual(payload["heritage"], [["2027-01-01", "2027-02-01", "later"]])
        self.assertEqual(
            payload["slow"],
            [["earlySlow", "2027-02-01", "2027-04-01", "later"]],
        )
        self.assertEqual(payload["slowCommercial"], ["earlySlow", "commercialFast"])
        self.assertEqual(payload["bad"], "invalid")
        self.assertIn("29 October 2026", payload["commercialHtml"])
        self.assertIn("12 November 2026", payload["commercialHtml"])
        self.assertIn("four to six weeks", payload["commercialHtml"])
        self.assertIn("8–12 weeks", payload["unsureHtml"])
        self.assertIn("2 to 3 months", payload["unsureHtml"])
        self.assertIn("not averaged", payload["unsureHtml"])
        self.assertIn("as long as", payload["slowHtml"])
        self.assertIn("estimate", payload["commercialHtml"].lower())

    def test_disclaimer_is_footer_only_and_guides_have_short_answers(self):
        disclaimer = self.read("disclaimer/index.html")
        self.assertIn("does not keep chickens", disclaimer)
        self.assertIn("not veterinary advice", disclaimer)
        self.assertIn("Nothing here is a local law", disclaimer)
        base = self.config["basePath"]
        for path in self.dist.rglob("*.html"):
            text = path.read_text(encoding="utf-8")
            self.assertIn(f'href="{base}/disclaimer/"', text, path)
            self.assertIn('class="footer-fine"', text, path)
            if path.name != "index.html" or path.parent.name != "disclaimer":
                body = text.split("<main", 1)[1].split("</main>", 1)[0]
                if path.parent.name != "disclaimer":
                    self.assertNotIn(f'href="{base}/disclaimer/"', body, path)
        articles = build.article_pages(build.load_pages(ROOT))
        for article in articles:
            page = self.read(article["path"].strip("/") + "/index.html")
            self.assertIn('class="short-answer"', page, article["path"])
            self.assertLess(page.index("<h1>"), page.index('class="short-answer"'), article["path"])
            self.assertIn('class="on-this-page"', page, article["path"])
            self.assertIn('class="next-step"', page, article["path"])
            self.assertNotIn("This site does not keep chickens", page, article["path"])
        previews = json.loads(self.read("assets/previews.json"))
        self.assertIn("/coop-and-run-size/", previews)
        self.assertEqual(
            previews["/coop-and-run-size/"]["title"],
            "Chicken coop dimensions: what size coop for 2–20 hens (ft and m)",
        )
        home = self.read("index.html")
        self.assertIn(f'{base}/assets/preview.js', home)

    def test_preview_skips_guide_index_cards(self):
        source = (ROOT / "assets" / "preview.js").read_text(encoding="utf-8")
        content_link = source.split("function contentLink(link)", 1)[1].split(
            "function ensurePopup", 1
        )[0]
        self.assertIn(".guide-index", content_link)
        self.assertIn("return false", content_link)
        self.assertIn(".guide-cards", content_link)
        self.assertNotIn(".tool-cards", content_link)
        self.assertNotIn(".next-step", content_link)
        home = self.read("index.html")
        guides = self.read("guides/index.html")
        self.assertIn('class="guide-cards"', home)
        self.assertIn('class="tool-cards"', home)
        self.assertIn('class="guide-index"', guides)
        article = self.read("coop-and-run-size/index.html")
        self.assertIn('class="next-step"', article)

    def test_every_article_has_at_least_three_inbound_links(self):
        counts = inbound_anchor_counts(self.dist, self.config["basePath"])
        articles = build.article_pages(build.load_pages(ROOT))
        self.assertGreaterEqual(len(articles), 8)
        for article in articles:
            self.assertGreaterEqual(counts.get(article["path"], 0), 3, article["path"])

    def test_petscosset_affiliate_links_and_disclosure(self):
        space = self.read("coop-and-run-size/index.html")
        eggs = self.read("how-many-chickens-for-eggs/index.html")
        disclosure = self.read("affiliate-disclosure/index.html")
        privacy = self.read("privacy/index.html")
        disclaimer = self.read("disclaimer/index.html")
        home = self.read("index.html")
        pet22 = PETSCOSSET_AWIN_HTML_URLS[0]
        pet28 = PETSCOSSET_AWIN_HTML_URLS[1]
        self.assertIn(pet22, space)
        self.assertIn(pet28, space)
        self.assertIn(pet28, eggs)
        self.assertNotIn(pet22, eggs)
        self.assertIn("Recommended Flock Size: 2–3 standard chickens.", space)
        self.assertIn("Recommended Flock Size: 4–6 standard chicken.", space)
        self.assertIn("Recommended Flock Size: 4–6 standard chicken.", eggs)
        self.assertNotIn("we tested", space.lower())
        self.assertNotIn("we tested", eggs.lower())
        self.assertNotIn("tested by us", space.lower())
        self.assertNotIn("tested by us", eggs.lower())
        for page in (space, eggs):
            self.assertNotIn('class="affiliate-note"', page)
            self.assertNotIn("<strong>Affiliate links.</strong>", page)
            for match in re.finditer(r"<a\b[^>]*href=\"https://www\.awin1\.com/[^\"]+\"[^>]*>", page):
                tag = match.group(0)
                self.assertIn('rel="sponsored nofollow noopener"', tag)
                self.assertIn('target="_blank"', tag)
                self.assertIn("awinmid=131534", tag)
                self.assertIn("awinaffid=3161255", tag)
                self.assertIn("ued=", tag)
        self.assertIn("Petscosset programme on Awin", disclosure)
        self.assertIn("may earn a commission", disclosure)
        self.assertIn("does not change the price", disclosure)
        self.assertIn("3161255", disclosure)
        self.assertIn("131534", disclosure)
        self.assertNotIn("The page will show a short notice at the top", disclosure)
        self.assertNotIn("We have not joined them", disclosure)
        self.assertIn("Petscosset", privacy)
        self.assertIn("Awin", privacy)
        self.assertNotIn("There are no affiliate links today", privacy)
        self.assertIn("affiliate disclosure", disclaimer)
        self.assertNotIn("if any are added later", disclaimer)
        self.assertIn(f'href="{self.config["basePath"]}/affiliate-disclosure/"', home)
        self.assertNotIn("Impressum", home)
        self.assertNotIn("Impressum", disclosure)
        self.assertNotIn("Impressum", disclaimer)
        for relative in (
            "index.html",
            "guides/index.html",
            "about/index.html",
            "how-much-roost-space-per-chicken/index.html",
            "how-many-nesting-boxes-per-chicken/index.html",
            "how-much-bedding-for-chicken-coop/index.html",
            "how-much-ventilation-does-a-chicken-coop-need/index.html",
            "hardware-cloth-vs-chicken-wire/index.html",
            "how-to-keep-chicken-water-from-freezing/index.html",
            "do-chickens-need-heat-in-winter/index.html",
            "why-chickens-stop-laying/index.html",
            "when-do-chickens-start-laying-eggs/index.html",
            "how-long-do-fresh-chicken-eggs-last/index.html",
            "how-much-do-chickens-eat/index.html",
            "how-much-water-do-chickens-drink/index.html",
            "how-to-introduce-new-chickens-to-flock/index.html",
            "do-chickens-need-grit-and-oyster-shell/index.html",
            "how-long-does-chicken-molting-last/index.html",
        ):
            other = self.read(relative)
            self.assertNotIn("awin1.com", other, relative)
            self.assertNotIn("data-affiliate", other, relative)


EGG_RATES = {
    "uf-90": (9, 10),
    "unh-09": (9, 10),
    "uq-4": (4, 7),
    "uq-5": (5, 7),
    "uf-65": (13, 20),
    "unh-06": (3, 5),
    "ncsu-50": (1, 2),
}

PETSCOSSET_AWIN_HTML_URLS = (
    "https://www.awin1.com/cread.php?awinmid=131534&amp;awinaffid=3161255&amp;ued=https%3A%2F%2Fpetscosset.com%2Fproducts%2Flarge-hen-house-with-nesting-box-removable-tray-pet22w-red",
    "https://www.awin1.com/cread.php?awinmid=131534&amp;awinaffid=3161255&amp;ued=https%3A%2F%2Fpetscosset.com%2Fproducts%2Flarge-6-nest-chicken-coop-with-run-waterproof-cover-for-4-6-hens-pet28",
)

EGG_SOURCE_URLS = (
    "https://extension.unh.edu/blog/2025/07/all-about-eggs-audio",
    "https://extension.unh.edu/resource/producing-your-own-eggs",
    "https://qaafi.uq.edu.au/blog/2022/04/keeping-chickens-home",
    "https://pubs.nmsu.edu/_circulars/CR477.pdf",
    "https://ask.ifas.ufl.edu/publication/PS029/pdf",
    "https://content.ces.ncsu.edu/keeping-garden-chickens-in-north-carolina",
    "https://www.rspca.org.uk/adviceandwelfare/pets/chickens",
    "https://www.vt.edu/content/dam/pubs_ext_vt_edu/APSC/apsc-172/APSC-172.pdf",
    "https://livestockconservancy.org/heritage-breeds/heritage-breed-chickens-comparison-chart/",
)


def _article(title: str, description: str, path: str, published: str) -> dict:
    return {
        "schema": "article",
        "title": title,
        "description": description,
        "path": path,
        "published": published,
    }


def _frontmatter(schema: str = "article", related: str = "oldest, middle, newest") -> str:
    return (
        "---\n"
        "title: Sample article\n"
        "description: A page used to check related frontmatter.\n"
        "path: /sample-article/\n"
        "updated: 2026-12-04\n"
        "published: 2026-12-04\n"
        f"schema: {schema}\n"
        f"related: {related}\n"
        "---\n"
        "<h1>Sample article</h1>\n"
    )


def inbound_anchor_counts(dist: Path, base_path: str) -> dict[str, int]:
    """Count <a> elements on other pages whose path is each built page."""
    counts: dict[str, int] = {}
    pages: list[tuple[str, str]] = []
    for html_path in sorted(dist.rglob("*.html")):
        pages.append((linkcheck.page_url(html_path, dist), html_path.read_text(encoding="utf-8")))
    known = {path for path, _text in pages}
    for path in known:
        counts[path] = 0
    href_re = re.compile(r'<a\b[^>]*\bhref\s*=\s*(["\'])(.*?)\1', re.IGNORECASE)
    for here, text in pages:
        for _quote, href in href_re.findall(text):
            target = _internal_path(href, base_path)
            if target in known and target != here:
                counts[target] += 1
    return counts


def _internal_path(href: str, base_path: str) -> str | None:
    if base_path and (href == base_path or href.startswith(base_path + "/")):
        href = href[len(base_path) :] or "/"
    href = href.split("#", 1)[0].split("?", 1)[0]
    if not href.startswith("/"):
        return None
    return href


ROOST_RATES = {
    "in4": ("in", 4),
    "in5": ("in", 5),
    "in6": ("in", 6),
    "in8": ("in", 8),
    "in9": ("in", 9),
    "in10": ("in", 10),
    "in12": ("in", 12),
    "cm15": ("cm", 15),
    "cm25": ("cm", 25),
}


def cm_from_inches(inches: int) -> int:
    """Smallest whole centimetre at or above inches × 2.54."""
    return (inches * 254 + 99) // 100


def inches_from_cm(cm: int) -> int:
    """Smallest whole inch at or above centimetres / 2.54."""
    return (cm * 100 + 253) // 254


WATER_URLS = (
    "https://ask.extension.org/kb/faq.php?id=938139",
    "https://extension.unh.edu/sites/default/files/migrated_unmanaged_files/Resource000472_Rep494.pdf",
    "https://extension.unh.edu/blog/2024/02/how-should-i-take-care-backyard-chickens-winter",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/caring-for-chickens-in-cold-weather",
    "https://extension.umd.edu/resource/winter-weather-and-small-flocks-what-you-need-know-fs-1133",
    "https://extension.umd.edu/sites/extension.umd.edu/files/publications/WinterWeather-and-SmallFlocks_FS-1133_ada.pdf",
    "https://livestock.extension.wisc.edu/articles/preparing-for-winter/",
    "https://afs.mgcafe.uky.edu/sites/afs.ca.uky.edu/files/chapter12.pdf",
    "https://ohioline.osu.edu/factsheet/anr-66",
    "https://www.nfpa.org/-/media/project/storefront/catalog/files/safety-tip-sheets/chickencoopsafetytips.pdf",
    "https://www.reddit.com/r/BackYardChickens/comments/rz1qgb/how_to_keep_water_from_freezing/",
    "https://www.backyardchickens.com/threads/putting-bottles-of-salt-water-inside-waterers-to-keep-them-from-freezing-anyone-done-this.1147337/",
    "https://www.backyardchickens.com/threads/salt-water-in-a-bottle-in-the-water-bucket-a-trial.1609269/",
)


FEED_URLS = (
    "https://publications.mgcafe.uky.edu/files/ASC191.pdf",
    "https://extension.rutgers.edu/fs148",
    "https://www.bhwt.org.uk/feeding-your-hens/",
    "https://extension.oregonstate.edu/catalog/pnw-477-how-feed-your-laying-hens",
)

GRIT_SHELL_URLS = (
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/raising-chickens-for-eggs",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/raising-layer-chicks-and-pullets",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/caring-for-chickens-in-cold-weather",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/diseases-of-small-poultry-flocks",
    "https://www.bhwt.org.uk/blog/health-welfare/why-does-my-chicken-need-grit/",
    "https://www.bhwt.org.uk/hen-health/health-problems/soft-shell-eggs/",
    "https://extension.oregonstate.edu/catalog/pnw-477-how-feed-your-laying-hens",
    "https://poultry.extension.org/articles/feeds-and-feeding-of-poultry/feeding-chickens-for-egg-production/",
    "https://poultry.extension.org/articles/poultry-anatomy/avian-digestive-system/",
    "https://poultry.extension.org/articles/poultry-management/raising-chickens-for-egg-production/",
    "https://extension.umd.edu/resource/feeding-flock",
    "https://extension.umaine.edu/publications/2222e/",
    "https://content.ces.ncsu.edu/keeping-garden-chickens-in-north-carolina",
    "https://content.ces.ncsu.edu/factors-that-can-affect-egg-quality-and-appearance",
    "https://extension.psu.edu/management-requirements-for-laying-flocks",
    "https://extension.psu.edu/small-scale-egg-production-organic-and-conventional",
)


MOLT_URLS = (
    "https://publications.mgcafe.uky.edu/sites/publications.ca.uky.edu/files/ASC236.pdf",
    "https://extension.msstate.edu/agriculture/livestock/poultry/molting-laying-hens",
    "https://extension.usu.edu/poultry/research/molting-and-determining-production-of-laying-hens",
    "https://poultry.extension.org/articles/feeds-and-feeding-of-poultry/feeding-chickens-for-egg-production/",
    "https://www.bhwt.org.uk/hen-health/learn-about-hens/moulting/",
    "https://www.bhwt.org.uk/blog/health-welfare/chickens-in-moult/",
    "https://www.aces.edu/blog/topics/farming/poultry-red-mites-identification-prevention-and-treatment/",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/caring-for-chickens-in-cold-weather",
    "https://extension.umn.edu/small-scale-poultry/caring-chickens-cold-weather",
)


LAYING_YEARS_URLS = (
    "https://livestock.extension.wisc.edu/articles/life-cycle-of-a-laying-hen/",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/raising-chickens-for-eggs",
    "https://www.vt.edu/content/dam/pubs_ext_vt_edu/APSC/apsc-172/APSC-172.pdf",
    "https://www.pubs.ext.vt.edu/content/dam/pubs_ext_vt_edu/2902/2902-1097/APSC-180.pdf",
    "https://ask.ifas.ufl.edu/publication/PS029/pdf",
    "https://extension.oregonstate.edu/catalog/pnw-565-why-did-my-chickens-stop-laying",
    "https://poultry.extension.org/articles/poultry-management/raising-chickens-for-egg-production/",
    "https://extension.unh.edu/resource/producing-your-own-eggs",
    "https://content.ces.ncsu.edu/keeping-garden-chickens-in-north-carolina",
    "https://pubs.nmsu.edu/_circulars/CR477.pdf",
    "https://www.hyline.com/filesimages/Hy-Line-Products/Hy-Line-Product-PDFs/Brown/Brown%20Alt/BRN%20ALT%20STD%20ENG.pdf",
    "https://www.isa-poultry.com/en/product/isa-brown/",
    "https://www.bhwt.org.uk/adopt-hens/newly-adopted-hens/",
    "https://meyerhatchery.zendesk.com/hc/en-us/articles/4428961069325-How-Quickly-Will-My-Laying-Hens-Slow-Down-Egg-Production",
    "https://livestockconservancy.org/wp-content/uploads/2025/04/PickaBreedChickens2025-WATERMARKED.pdf",
)


LIGHT_URLS = (
    "https://extension.umaine.edu/publications/2227e/",
    "https://www.extension.arizona.edu/publication/lighting-schedules-arizona-backyard-laying-flocks",
    "https://site.extension.uga.edu/poultrytips/2026/10/use-of-led-bulbs-for-lighting-backyard-poultry-flocks/",
    "https://extension.oregonstate.edu/catalog/pnw-565-why-did-my-chickens-stop-laying",
    "https://www.legislation.gov.uk/uksi/2007/2078/schedule/5",
    "https://www.gov.uk/government/publications/poultry-on-farm-welfare/poultry-welfare-recommendations",
)


WATER_INTAKE_URLS = (
    "https://afs.mgcafe.uky.edu/poultry/chapter-12-introduction",
    "https://extension.umn.edu/poultry-care-and-management/preventing-heat-stress-poultry",
    "https://extension.umd.edu/sites/extension.umd.edu/files/2022-04/Water%20Quality%20&%20Quantity%20Influence%20Flock%20Performance.pdf",
    "https://www.legislation.gov.uk/uksi/2002/1646/schedules/made",
    "https://www.rspca.org.uk/documents/d/rspca/rspca-standards-justification-for-laying-hens",
    "https://ohio4h.org/sites/ohio4h/files/imce/animal_science/Poultry/Water%20Requirements%20of%20Poultry%20-%20eXtension_1.pdf",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/caring-for-chickens-in-cold-weather",
    "https://extension.umd.edu/resource/winter-weather-and-small-flocks-what-you-need-know-fs-1133",
)


MESH_URLS = (
    "https://poultry.extension.org/articles/poultry-management/predator-management-for-small-and-backyard-poultry-flocks/",
    "https://publications.mgcafe.uky.edu/sites/publications.ca.uky.edu/files/ID245.pdf",
    "https://www.extension.umd.edu/resource/identifying-and-preventing-poultry-predators-mid-atlantic-region-1",
    "https://extension.colostate.edu/resource/chickens-and-predators/",
    "https://extension.okstate.edu/fact-sheets/protecting-small-poultry-flocks-from-predators",
)


def mesh_snapshot(
    length_raw: str,
    width_raw: str,
    height_raw: str,
    unit: str,
    apron_raw: str,
    roof: bool,
    roll_width_raw: str,
    roll_length_raw: str,
) -> dict:
    """Match assets/mesh-calculator.js plan/snapshot for a valid input."""
    from fractions import Fraction

    length = Fraction(length_raw)
    width = Fraction(width_raw)
    height = Fraction(height_raw)
    apron = Fraction(apron_raw)
    roll_width = Fraction(roll_width_raw)
    roll_length = Fraction(roll_length_raw)
    perimeter = 2 * (length + width)
    walls = perimeter * height
    depth = apron / 12 if unit == "ft" else apron / 100
    apron_area = perimeter * depth
    roof_area = length * width if roof else Fraction(0)
    total = walls + apron_area + roof_area
    linear = total / roll_width
    # Ceiling of a positive fraction, including an exact integer.
    quotient = linear / roll_length
    rolls = quotient.numerator // quotient.denominator
    if quotient.numerator % quotient.denominator:
        rolls += 1
    sqft_to_m2 = Fraction(9290304, 100000000)
    m_per_ft = Fraction(3048, 10000)
    if unit == "ft":
        total_other = total * sqft_to_m2
        linear_other = linear * m_per_ft
    elif unit == "m":
        total_other = total / sqft_to_m2
        linear_other = linear / m_per_ft
    else:
        raise AssertionError(unit)

    def pair(value: Fraction) -> str:
        return f"{value.numerator}/{value.denominator}"

    return {
        "unit": unit,
        "roof": roof,
        "walls": pair(walls),
        "apron": pair(apron_area),
        "roofArea": pair(roof_area),
        "total": pair(total),
        "totalOther": pair(total_other),
        "linear": pair(linear),
        "linearOther": pair(linear_other),
        "rolls": str(rolls),
        "wallsText": vent_format_amount(walls),
        "apronText": vent_format_amount(apron_area),
        "roofText": vent_format_amount(roof_area),
        "totalText": vent_format_amount(total),
        "totalOtherText": vent_format_amount(total_other),
        "linearText": vent_format_amount(linear),
        "linearOtherText": vent_format_amount(linear_other),
    }


def water_snapshot(
    birds: int,
    bird_type: str,
    stage: str,
    weather: str,
    capacity_raw: str,
    unit: str,
) -> dict:
    """Match assets/water-calculator.js plan/snapshot for a valid input."""
    from fractions import Fraction

    if bird_type == "hens":
        mild = Fraction(555, 100)
        hot = Fraction(1057, 100)
        used_stage = "mature"
    elif bird_type == "pullets":
        mild = Fraction(264, 100) if stage == "growing" else Fraction(343, 100)
        hot = Fraction(528, 100)
        used_stage = stage
    elif bird_type == "broilers":
        mild = Fraction(660, 100)
        hot = Fraction(1321, 100)
        used_stage = "mature"
    else:
        raise AssertionError(bird_type)
    if weather == "mild":
        rate = mild
    elif weather == "hot":
        rate = hot
    elif weather == "extreme":
        rate = mild * 4
    else:
        raise AssertionError(weather)
    flock_gal = rate * birds / 100
    flock_floz = flock_gal * 128
    flock_l = flock_gal * Fraction(3785411784, 1000000000)
    capacity = Fraction(capacity_raw)
    if unit == "gal":
        cap_gal = capacity
    elif unit == "L":
        cap_gal = capacity / Fraction(3785411784, 1000000000)
    else:
        raise AssertionError(unit)
    days = cap_gal / flock_gal
    nipples = max(2, (birds + 9) // 10)
    linear_cm = Fraction(birds) * Fraction(25, 10)
    circular_cm = Fraction(birds)

    def pair(value: Fraction) -> str:
        return f"{value.numerator}/{value.denominator}"

    return {
        "type": bird_type,
        "stage": used_stage,
        "weather": weather,
        "birds": str(birds),
        "unit": unit,
        "rate": pair(rate),
        "flockGal": pair(flock_gal),
        "flockFloz": pair(flock_floz),
        "flockL": pair(flock_l),
        "days": pair(days),
        "daysText": vent_format_amount(days),
        "nipples": str(nipples),
        "linearCm": pair(linear_cm),
        "circularCm": pair(circular_cm),
        "underOneDay": days < 1,
    }


def light_snapshot(
    sunrise_raw: str,
    sunset_raw: str,
    target_hours: int,
    area_raw: str,
    unit: str,
    ceiling: str,
    ramp_minutes: int,
) -> dict:
    """Match assets/light-calculator.js plan/snapshot for a valid input."""
    from fractions import Fraction

    def parse_time(raw: str) -> int:
        hours, minutes = raw.split(":")[:2]
        return int(hours) * 60 + int(minutes)

    sunrise = parse_time(sunrise_raw)
    sunset = parse_time(sunset_raw)
    entered = Fraction(area_raw)
    m2 = Fraction(9290304, 100000000)
    if unit == "sqft":
        sqft = entered
        entered_m2 = sqft * m2
    elif unit == "m2":
        entered_m2 = entered
        sqft = entered / m2
    else:
        raise AssertionError(unit)
    daylight = sunset - sunrise
    target = target_hours * 60
    supplemental = 0 if daylight >= target else target - daylight
    total_light = daylight if daylight >= target else target
    timer_on = sunrise - supplemental
    dark = 1440 - total_light
    gap = 0 if daylight >= target else target - daylight
    ramp_weeks = 0 if gap == 0 else (gap + ramp_minutes - 1) // ramp_minutes
    bulbs = (sqft.numerator + sqft.denominator * 200 - 1) // (sqft.denominator * 200)
    watts = 9 if ceiling == "upto10" else 13

    def pair(value: Fraction) -> str:
        return f"{value.numerator}/{value.denominator}"

    return {
        "sunrise": str(sunrise),
        "sunset": str(sunset),
        "targetHours": str(target_hours),
        "unit": unit,
        "ceiling": ceiling,
        "rampMinutes": str(ramp_minutes),
        "sqft": pair(sqft),
        "enteredM2": pair(entered_m2),
        "daylight": str(daylight),
        "supplemental": str(supplemental),
        "totalLight": str(total_light),
        "timerOn": str(timer_on),
        "timerOff": str(sunrise),
        "dark": str(dark),
        "meetsDark": dark >= 480,
        "rampWeeks": str(ramp_weeks),
        "bulbs": str(bulbs),
        "wattsLed": str(watts),
        "naturalMeetsTarget": daylight >= target,
    }


def feed_snapshot(birds: int, bird_type: str, bag_raw: str, unit: str, cut: int) -> dict:
    """Match assets/feed-calculator.js plan/snapshot for a valid input."""
    from fractions import Fraction

    if bird_type == "heavy":
        rate = Fraction(12, 35)
    elif bird_type in ("standard", "bantam"):
        rate = Fraction(1, 4)
    else:
        raise AssertionError(bird_type)
    purchased = rate * Fraction(100 - cut, 100)
    flock_daily = purchased * birds
    bag = Fraction(bag_raw)
    if unit == "lb":
        bag_lb = bag
    elif unit == "kg":
        bag_lb = bag * Fraction(100000000, 45359237)
    else:
        raise AssertionError(unit)
    days = bag_lb / flock_daily
    purchased_g = purchased * Fraction(45359237, 100000)

    def pair(value: Fraction) -> str:
        return f"{value.numerator}/{value.denominator}"

    return {
        "type": bird_type,
        "birds": str(birds),
        "cut": str(cut),
        "bantamUsesStandard": bird_type == "bantam",
        "rate": pair(rate),
        "purchased": pair(purchased),
        "purchasedG": pair(purchased_g),
        "flockDaily": pair(flock_daily),
        "days": pair(days),
        "daysText": vent_format_amount(days),
        "purchasedText": vent_format_amount(purchased),
        "purchasedGText": vent_format_amount(purchased_g),
    }


VENT_URLS = (
    "https://publications.mgcafe.uky.edu/files/AEN161.pdf",
    "https://extension.psu.edu/small-scale-poultry-housing",
    "https://extension.oregonstate.edu/catalog/ec-1644-living-land-backyard-chicken-coop-design",
    "https://poultry.extension.org/articles/getting-started-with-small-and-backyard-poultry/housing-for-small-and-backyard-poultry-flocks/ventilation-in-small-and-backyard-poultry-flock-housing/",
    "https://extension.umd.edu/resource/winter-weather-and-small-flocks-what-you-need-know-fs-1133",
    "https://ohioline.osu.edu/factsheet/anr-66",
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/caring-for-chickens-in-cold-weather",
    "https://poultry.caes.uga.edu/content/dam/caes-subsite/poultry/documents/archived-poultry-tips/making-sure-ammonia-levels-do-not-harm-flock-nov-03.pdf",
    "https://www.asi.k-state.edu/extension/poultry/frequently-asked-questions/housing-and-equipment.html",
    "https://afs.mgcafe.uky.edu/poultry/chapter-7-air-quality",
    "https://assets.publishing.service.gov.uk/government/uploads/system/uploads/attachment_data/file/732227/code-of-practice-welfare-of-laying-hens-pullets.pdf",
    "https://www.backyardchickens.com/threads/proper-ventilation-without-creating-drafts.700496/",
    "https://www.reddit.com/r/BackYardChickens/comments/197leo1/is_this_too_much_winter_ventilation/",
    "https://www.thefeatherbrain.com/blog/how-much-coop-ventilation",
)


def vent_format_decimal(value, places: int) -> str:
    """Match assets/vent-calculator.js formatDecimal for a non-negative Fraction."""
    from fractions import Fraction

    value = Fraction(value)
    if value < 0:
        raise AssertionError(value)
    num = value.numerator
    den = value.denominator
    whole = num // den
    rem = num % den
    digits: list[int] = []
    for _ in range(places):
        if rem == 0:
            break
        rem *= 10
        digits.append(rem // den)
        rem %= den
    if rem == 0:
        while digits and digits[-1] == 0:
            digits.pop()
        if not digits:
            return str(whole)
        return str(whole) + "." + "".join(str(digit) for digit in digits)
    rem *= 10
    nxt = rem // den
    while len(digits) < places:
        digits.append(0)
    if nxt >= 5:
        carry = 1
        index = places - 1
        while index >= 0 and carry:
            total = digits[index] + carry
            if total == 10:
                digits[index] = 0
                carry = 1
            else:
                digits[index] = total
                carry = 0
            index -= 1
        if carry:
            whole += 1
    return str(whole) + "." + "".join(str(digit) for digit in digits)


def vent_format_amount(value) -> str:
    from fractions import Fraction

    value = Fraction(value)
    exact = vent_format_decimal(value, 16)
    if Fraction(exact) == value:
        return exact
    return vent_format_decimal(value, 2)


def vent_snapshot(floor_raw: str, unit: str, birds: int) -> dict:
    from fractions import Fraction

    entered = Fraction(floor_raw)
    sqft_to_m2 = Fraction(9290304, 100000000)
    sqin_to_cm2 = Fraction(64516, 10000)
    if unit == "sqft":
        sqft = entered
        entered_m2 = sqft * sqft_to_m2
    elif unit == "m2":
        entered_m2 = entered
        sqft = entered / sqft_to_m2
    else:
        raise AssertionError(unit)
    ky_sq_in = sqft * Fraction(6, 25)
    ky_cm2 = ky_sq_in * sqin_to_cm2
    per_ten_sq_ft = sqft / 10
    per_ten_m2 = per_ten_sq_ft * sqft_to_m2
    per_ten_sq_in = per_ten_sq_ft * 144
    per_bird_sq_ft = Fraction(birds)
    per_bird_m2 = per_bird_sq_ft * sqft_to_m2
    per_bird_sq_in = per_bird_sq_ft * 144

    def pair(value: Fraction) -> str:
        return f"{value.numerator}/{value.denominator}"

    return {
        "sqft": pair(sqft),
        "kySqIn": pair(ky_sq_in),
        "kyCm2": pair(ky_cm2),
        "perTenSqFt": pair(per_ten_sq_ft),
        "perTenM2": pair(per_ten_m2),
        "perTenSqIn": pair(per_ten_sq_in),
        "perBirdSqFt": pair(per_bird_sq_ft),
        "perBirdM2": pair(per_bird_m2),
        "perBirdSqIn": pair(per_bird_sq_in),
        "ratioTen": pair(per_ten_sq_in / ky_sq_in),
        "ratioBird": pair(per_bird_sq_in / ky_sq_in),
        "kySqInText": vent_format_amount(ky_sq_in),
        "kyCm2Text": vent_format_amount(ky_cm2),
        "kyCm2Two": vent_format_decimal(ky_cm2, 2),
        "floorM2Text": vent_format_amount(entered_m2),
        "perTenSqFtText": vent_format_amount(per_ten_sq_ft),
        "perTenM2Text": vent_format_amount(per_ten_m2),
        "perTenSqInText": vent_format_amount(per_ten_sq_in),
        "perBirdM2Text": vent_format_amount(per_bird_m2),
        "ratioTenText": vent_format_amount(per_ten_sq_in / ky_sq_in),
        "ratioBirdText": vent_format_amount(per_bird_sq_in / ky_sq_in),
    }


def hens_needed(eggs_per_week: int, daily_num: int, daily_den: int) -> int:
    """Smallest whole hen count at or above eggs / (7 × daily rate)."""
    numerator = eggs_per_week * daily_den
    denominator = 7 * daily_num
    return (numerator + denominator - 1) // denominator


BEDDING_URLS = (
    "https://extension.umn.edu/agriculture/animals-and-livestock/poultry/caring-for-chickens-in-cold-weather",
    "https://ohio4h.org/sites/ohio4h/files/imce/animal_science/Poultry/Litter%20Material%20for%20Small%20and%20Backyard%20Poultry%20Flocks%20-%20eXtension.pdf",
    "https://doi.org/10.1093/japr/8.3.345",
    "https://www.sciencedirect.com/science/article/pii/S1056617119308967",
    "https://extension.msstate.edu/publications/managing-litter-moisture-broiler-houses-built-up-litter",
    "https://www.merckvetmanual.com/poultry/aspergillosis/aspergillosis-in-poultry",
    "https://www.bhwt.org.uk/blog/health-welfare/chicken-bedding/",
    "https://www.tractorsupply.com/tsc/product/tractor-supply-co-flake-premium-pine-shavings-covers-8-cu-ft-5027706",
    "https://www.tractorsupply.com/tsc/product/tractor-supply-co-fine-premium-pine-shavings-covers-55-cu-ft-1011129",
    "https://www.aubiose.org/us/aubiose/",
    "https://extension.umd.edu/resource/housing-requirements",
)


def bedding_snapshot(length_raw, width_raw, unit, depth_raw, bag_raw, bag_unit, preset):
    """Match assets/bedding-calculator.js plan/snapshot for a valid input."""
    from fractions import Fraction

    length = Fraction(length_raw)
    width = Fraction(width_raw)
    depth = Fraction(depth_raw)
    bag = Fraction(bag_raw)
    m_per_ft = Fraction(3048, 10000)
    m2_per_ft2 = Fraction(9290304, 100000000)
    cm_per_in = Fraction(254, 100)
    l_per_cuft = Fraction(283168, 10000)
    if unit == "ft":
        length_ft = length
        width_ft = width
        depth_in = depth
    elif unit == "m":
        length_ft = length / m_per_ft
        width_ft = width / m_per_ft
        depth_in = depth / cm_per_in
    else:
        raise AssertionError(unit)
    area_sqft = length_ft * width_ft
    area_m2 = area_sqft * m2_per_ft2
    volume = area_sqft * depth_in / 12
    volume_l = volume * l_per_cuft
    if bag_unit == "cuft":
        bag_cuft = bag
    elif bag_unit == "L":
        bag_cuft = bag / l_per_cuft
    else:
        raise AssertionError(bag_unit)
    quotient = volume / bag_cuft
    bags = quotient.numerator // quotient.denominator
    exact = quotient.denominator == 1
    if not exact:
        bags += 1
    depth_cm = depth_in * cm_per_in

    def pair(value: Fraction) -> str:
        return f"{value.numerator}/{value.denominator}"

    return {
        "unit": unit,
        "bagUnit": bag_unit,
        "preset": preset,
        "exactFit": exact,
        "areaSqFt": pair(area_sqft),
        "areaM2": pair(area_m2),
        "depthIn": pair(depth_in),
        "depthCm": pair(depth_cm),
        "volumeCuFt": pair(volume),
        "volumeL": pair(volume_l),
        "bags": str(bags),
        "areaSqFtText": vent_format_amount(area_sqft),
        "areaM2Text": vent_format_amount(area_m2),
        "depthInText": vent_format_amount(depth_in),
        "depthCmText": vent_format_amount(depth_cm),
        "volumeCuFtText": vent_format_amount(volume),
        "volumeLText": vent_format_amount(volume_l),
    }


class LinkcheckBotBlockTests(unittest.TestCase):
    """bhwt.org.uk drops this checker. That is a known block, not a dead page."""

    URL = "https://www.bhwt.org.uk/adopt-hens/hen-setup/"

    def test_domain_is_on_the_allowlist(self):
        self.assertIn("bhwt.org.uk", linkcheck.BOT_BLOCK_HOSTS)
        self.assertTrue(linkcheck.is_bot_block_host(self.URL))
        self.assertTrue(linkcheck.is_bot_block_host("https://bhwt.org.uk/adopt-hens/hen-adoption-faqs/"))
        self.assertFalse(linkcheck.is_bot_block_host("https://extension.umn.edu/example"))
        self.assertFalse(linkcheck.is_bot_block_host("https://notbhwt.org.uk/page"))

    def test_connection_failure_and_timeout_are_warnings(self):
        errors = (
            URLError("timed out"),
            TimeoutError("timed out"),
            RemoteDisconnected("Remote end closed connection without response"),
        )
        for exc in errors:
            with self.subTest(exc=type(exc).__name__):
                with patch("linkcheck.urlopen", side_effect=exc):
                    kind, detail = linkcheck.fetch_status(self.URL, 1)
                self.assertEqual(kind, "warn")
                self.assertIn("known bot-block", detail)
                self.assertIn(self.URL, detail)

    def test_real_404_still_fails(self):
        err = HTTPError(self.URL, 404, "Not Found", Message(), BytesIO(b""))
        with patch("linkcheck.urlopen", side_effect=err):
            kind, detail = linkcheck.fetch_status(self.URL, 1)
        self.assertEqual(kind, "fail")
        self.assertIn("404", detail)

    def test_other_hosts_are_not_labeled_as_known_blocks(self):
        url = "https://example.com/hens"
        with patch("linkcheck.urlopen", side_effect=URLError("timed out")):
            kind, detail = linkcheck.fetch_status(url, 1)
        self.assertEqual(kind, "warn")
        self.assertNotIn("known bot-block", detail)
        self.assertIn("connection failed", detail)


def expected_built_paths(root: Path = ROOT) -> set[str]:
    """Built paths from published pages, asset files, and generated root files."""
    paths = {
        build.output_relative(page["path"]).as_posix()
        for page in build.load_pages(root)
    }
    assets = root / "assets"
    if assets.is_dir():
        for path in assets.rglob("*"):
            if path.is_file():
                paths.add(path.relative_to(root).as_posix())
    paths.update({"sitemap.xml", "robots.txt", ".nojekyll", "assets/previews.json"})
    cname = str(build.load_config(root).get("cname", "")).strip()
    if cname:
        paths.add("CNAME")
    return paths


def urls_in(page: str) -> list[str]:
    urls = []
    for chunk in page.split("https://")[1:]:
        url = "https://" + chunk.split('"', 1)[0].split("<", 1)[0].split(" ", 1)[0]
        url = url.rstrip(").,")
        urls.append(url)
    return urls


if __name__ == "__main__":
    unittest.main()
