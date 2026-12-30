"""Offline regression checks for the root page.

Run python -m unittest discover -s tests -v with Python Playwright and
a browser installed. TEST_BROWSER selects chromium (default), firefox or
webkit. TEST_EXECUTABLE selects a local browser executable if needed.
No web server, live form requests or project build required.
"""
import os
from pathlib import Path
import unittest

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
HOME = "https://home.invalid/"


class HomeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        runner = sync_playwright().start()
        cls.addClassCleanup(runner.stop)
        engine = getattr(runner, os.getenv("TEST_BROWSER", "chromium"))
        cls.browser = engine.launch(executable_path=os.getenv("TEST_EXECUTABLE"))
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.errors = []
        self.page = self.browser.new_page(
            viewport={"width": 390, "height": 844},
            reduced_motion="reduce",
            service_workers="block",
        )
        self.addCleanup(self.page.close)
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.route("**/*", self.serve)

    def serve(self, route):
        files = {HOME: "index.html", HOME + "home-plate.js": "home-plate.js"}
        request = route.request
        if request.method == "GET" and request.url in files:
            route.fulfill(path=ROOT / files[request.url])
        else:
            self.errors.append("Blocked unexpected request")
            route.abort()

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def assert_drawing(self):
        count = self.page.evaluate("""() => {
            const c = document.querySelector('#plate');
            const data = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
            let dark = 0;
            for (let i=0; i<data.length; i+=4) if (data[i]<180 && data[i+3]) dark++;
            return dark;
        }""")
        self.assertGreater(count, 500)

    def test_static_figure_survives_rotation_without_simulation(self):
        self.page.add_init_script("""
            Math.random = () => { throw Error('Unexpected simulation'); };
        """)
        self.page.goto(HOME)
        expect(self.page.locator("#motion")).to_have_text("Play motion")
        self.assert_drawing()
        self.page.set_viewport_size({"width": 844, "height": 390})
        expect(self.page.locator("#plate")).to_have_attribute("width", "844")
        self.assert_drawing()

    def test_pause_resume_and_preference_changes(self):
        self.page.goto(HOME)
        button = self.page.locator("#motion")
        ink = self.page.locator("#ink")
        expect(ink).to_be_hidden()
        button.press("Enter")
        expect(button).to_have_text("Pause motion")
        self.assert_drawing()
        button.press("Space")
        expect(button).to_have_text("Resume motion")
        canvas = self.page.locator("#plate")
        first = canvas.evaluate("c => c.toDataURL()")
        ink.click()
        self.assertTrue(canvas.evaluate("(c, first) => c.toDataURL() === first", first))
        self.page.set_viewport_size({"width": 844, "height": 390})
        expect(canvas).to_have_attribute("width", "844")
        self.assert_drawing()
        self.page.emulate_media(reduced_motion="no-preference")
        expect(button).to_have_text("Resume motion")
        button.click()
        expect(button).to_have_text("Pause motion")
        self.page.emulate_media(reduced_motion="reduce")
        expect(button).to_have_text("Play motion")
        self.assert_drawing()
        expect(ink).to_be_hidden()

    def test_invalid_preference_recovers_and_choice_persists(self):
        self.page.emulate_media(reduced_motion="no-preference")
        self.page.goto(HOME)
        self.page.evaluate("localStorage.setItem('nonehead-ink', '-1')")
        self.page.reload()
        ink = self.page.locator("#ink")
        expect(ink).to_have_text("Ink · breathe")
        ink.click()
        self.page.reload()
        expect(ink).to_have_text("Ink · long")

    def test_grains_leave_the_edge_and_settle_on_the_next_figure(self):
        # Simulate a 10 Hz display with a deterministic clock. Record
        # draw positions without rasterising thousands of intermediate frames.
        self.page.emulate_media(reduced_motion="no-preference")
        self.page.add_init_script("""
            let seed = 79824;
            Math.random = () => {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                return seed / 4294967296;
            };
            let next, id = 0;
            window.requestAnimationFrame = fn => {next = fn; return ++id};
            window.cancelAnimationFrame = () => {next = undefined};
            let sample = false;
            const points = [];
            HTMLCanvasElement.prototype.getContext = () => ({
                setTransform() {},
                fillRect(x, y, w, h) {
                    if (sample && w < 4 && h < 4) {
                        points.push([x / innerWidth, y / innerHeight]);
                    }
                }
            });
            window.sampleFigure = (phase, m, n) => {
                const fps = 10;
                const start = phase * 16 * fps;
                for (let i = 0; i < 16 * fps; i++) {
                    sample = i === 3 * fps;
                    next((start + i) * 1000 / fps);
                }
                let near = 0, rim = 0;
                for (const [u, v] of points) {
                    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) throw Error('bounds');
                    const f = Math.sin(m*Math.PI*u)*Math.sin(n*Math.PI*v)
                            + Math.sin(n*Math.PI*u)*Math.sin(m*Math.PI*v);
                    if (Math.abs(f) < .02) near++;
                    if (Math.min(u, 1-u, v, 1-v) < .002) rim++;
                }
                const counts = [points.length, near, rim];
                points.length = 0;
                return counts;
            };
        """)
        self.page.goto(HOME)
        figures = [(3, 2), (5, 4), (4, 1), (7, 5), (2, 3), (6, 4), (5, 2), (8, 5)]
        settled = []
        fraction_at_rim = []
        for phase, (m, n) in enumerate(figures):
            count, near, rim = self.page.evaluate(
                "args => sampleFigure(...args)", [phase, m, n]
            )
            self.assertGreater(count, 0)
            settled.append(near / count)
            fraction_at_rim.append(rim / count)
        self.assertGreater(sum(settled) / len(figures), 0.8)
        self.assertLess(sum(fraction_at_rim) / len(figures), 1 / 3)

    def test_canvas_failure_leaves_form_available(self):
        self.page.add_init_script("HTMLCanvasElement.prototype.getContext = () => null")
        self.page.goto(HOME)
        expect(self.page.locator("#ink")).to_be_hidden()
        expect(self.page.locator("#motion")).to_be_hidden()
        expect(self.page.get_by_role("button", name="Notify me")).to_be_enabled()

    def test_controls_reachable_in_short_viewport_with_large_text(self):
        self.page.set_viewport_size({"width": 320, "height": 240})
        self.page.emulate_media(reduced_motion="no-preference")
        self.page.goto(HOME)
        self.page.evaluate("document.documentElement.style.fontSize = '32px'")
        self.assertTrue(self.page.evaluate(
            "document.documentElement.scrollWidth <= innerWidth"
        ))
        for selector in ("#em", "#sub button", "#motion", "#ink"):
            self.page.keyboard.press("Tab")
            control = self.page.locator(selector)
            expect(control).to_be_focused()
            expect(control).to_be_in_viewport()
            control.click(trial=True)

    def test_suspend_and_resume_exclude_hidden_time(self):
        # Record the frames without depending on headless background throttling.
        self.page.add_init_script("""
            let visible = true, next = 0;
            const pending = new Map();
            Object.defineProperty(document, 'hidden', {get: () => !visible});
            window.switchTab = on => {
                visible = on;
                document.dispatchEvent(new Event('visibilitychange'));
            };
            window.requestAnimationFrame = fn => {
                pending.set(++next, fn);
                return next;
            };
            window.cancelAnimationFrame = id => pending.delete(id);
            window.advance = ms => {
                const due = [...pending.values()];
                pending.clear();
                due.forEach(fn => fn(ms));
                return due.length;
            };
        """)
        self.page.emulate_media(reduced_motion="no-preference")
        self.page.goto(HOME)
        self.assertEqual(self.page.evaluate("advance(0)"), 1)
        self.assertEqual(self.page.evaluate("advance(16.7)"), 1)
        self.assertEqual(self.page.evaluate("switchTab(false); advance(60000)"), 0)
        self.assertEqual(self.page.evaluate(
            "switchTab(true); switchTab(true); advance(60016.7)"
        ), 1)
        self.assertEqual(self.page.evaluate(
            "document.querySelector('#motion').click(); advance(61000)"
        ), 0)
        self.assertEqual(self.page.evaluate(
            "switchTab(false); switchTab(true); advance(80000)"
        ), 0)

    def test_forever_keeps_ink_when_viewport_shrinks(self):
        self.page.emulate_media(reduced_motion="no-preference")
        self.page.add_init_script("localStorage.setItem('nonehead-ink','2')")
        self.page.goto(HOME)
        self.page.locator("#motion").click()
        canvas = self.page.locator("#plate")
        canvas.evaluate("""c => {
            const x = c.getContext('2d');
            x.fillStyle = '#00ff00';
            x.fillRect(0, 0, c.width / 2, c.height / 2);
        }""")
        self.page.set_viewport_size({"width": 390, "height": 400})
        expect(canvas).to_have_attribute("height", "400")
        self.assertEqual(canvas.evaluate("""c =>
            Array.from(c.getContext('2d').getImageData(50, 50, 1, 1).data)
        """), [0, 255, 0, 255])

    def test_storage_denied_does_not_disable_controls(self):
        self.page.add_init_script("""
            Object.defineProperty(window, 'localStorage', {
                get() { throw new DOMException('Denied', 'SecurityError'); }
            });
        """)
        self.page.goto(HOME)
        self.page.locator("#motion").click()
        ink = self.page.locator("#ink")
        for mode in ("long", "forever", "breathe"):
            ink.click()
            expect(ink).to_have_text("Ink · " + mode)
