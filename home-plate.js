/* ---------- the whole screen is the plate ----------
   Black grains on a white field, everywhere. The frequency keeps
   changing: each phase the grains shake loose, wander, and settle
   into the next figure. A loop with no end. */
(function () {
  var c = document.getElementById("plate"), x = c.getContext("2d");
  if (!x) return;

  var preference = matchMedia("(prefers-reduced-motion: reduce)");
  var motion = document.getElementById("motion");
  var inkBtn = document.getElementById("ink");
  var inkMode = 0;
  try {
    var saved = localStorage.getItem("nonehead-ink");
    if (saved === "1" || saved === "2") inkMode = Number(saved);
  } catch (e) {}
  var INK_NAMES = ["breathe", "long", "forever"];
  var W, H;
  function clear() {
    x.fillStyle = "#e9e6df";
    x.fillRect(0, 0, W, H);
  }

  // The starting (3, 2) figure has interior nodes where
  // (cos πu + cos πv)(4 cos πu cos πv - 1) = 0.
  // Trace the diagonal and mirror a half arc across both axes of symmetry.
  // No animation or warm-up simulation is needed for a still plate.
  function still() {
    clear();
    x.fillStyle = "#16141a";
    var samples = Math.ceil(Math.max(W, H));
    for (var i = 0; i <= samples; i++) {
      var t = i / samples;
      var u = t / 3;
      var v = Math.acos(0.25 / Math.cos(Math.PI * u)) / Math.PI;
      x.fillRect(t * W, (1 - t) * H, 1.7, 1.7);
      x.fillRect(u * W, v * H, 1.7, 1.7);
      x.fillRect(v * W, u * H, 1.7, 1.7);
      x.fillRect((1 - u) * W, (1 - v) * H, 1.7, 1.7);
      x.fillRect((1 - v) * W, (1 - u) * H, 1.7, 1.7);
    }
  }

  var N, px, py, vx, vy;
  function initGrains() {
    N = Math.min(7500, Math.max(3400, Math.floor(W * H / 250)));
    px = new Float32Array(N);
    py = new Float32Array(N);
    vx = new Float32Array(N);
    vy = new Float32Array(N);
    for (var i = 0; i < N; i++) { px[i] = Math.random(); py[i] = Math.random(); }
  }

  /* the phase sequence: figures the screen moves between, forever */
  var MODES = [[3, 2], [5, 4], [4, 1], [7, 5], [2, 3], [6, 4], [5, 2], [8, 5]];
  var PHASE_S = 16;                // seconds per figure
  var FADE_S = 2.5;                // seconds of morph between figures

  var lastPhase = 0, released = 0;
  // The field and its random forcing both vanish at the boundary. Grains
  // eventually stick there. Spread a small impulse over the first second
  // of each new figure, strongest at the rim. Each grain gets one impulse.
  function loosen(phase, seconds) {
    if (phase !== lastPhase) {
      lastPhase = phase;
      released = 0;
    }
    if (phase === 0 || released >= N) return;
    var end = Math.min(N, Math.floor(seconds * N));
    for (var i = released; i < end; i++) {
      var onEdge = px[i] < 0.002 || px[i] > 0.998 || py[i] < 0.002 || py[i] > 0.998;
      var kick = onEdge ? 0.04 : 0.008;
      vx[i] += (Math.random() - 0.5) * kick;
      vy[i] += (Math.random() - 0.5) * kick;
    }
    released = end;
  }

  function advance(tms, paint) {
    var t = tms * 0.001;
    var k = Math.floor(t / PHASE_S);
    var a = MODES[k % MODES.length], b = MODES[(k + 1) % MODES.length];
    var into = t - k * PHASE_S;
    var f = into > PHASE_S - FADE_S ? (into - (PHASE_S - FADE_S)) / FADE_S : 0;
    f = f * f * (3 - 2 * f); // ease
    // the breath: agitation swells as the figure changes, then true calm —
    // calm is what lets the still lines catch the grains
    var breath = 0.12 + 0.88 * Math.max(f, Math.pow(Math.max(0, 1 - into / FADE_S), 2));

    loosen(k, into);

    if (paint) {
      // charcoal on paper: in storms the marks linger (each grain draws its
      // stroke); in calm the paper reabsorbs them — unless the ink is set
      // to hold forever, and the page becomes a drawing that only deepens
      var breathNorm = (breath - 0.12) / 0.88;
      var fade = inkMode === 2 ? 0
               : inkMode === 1 ? 0.012
               : 0.16 - 0.14 * breathNorm;
      if (fade > 0) {
        x.fillStyle = "rgba(233,230,223," + fade.toFixed(3) + ")";
        x.fillRect(0, 0, W, H);
      }
      x.fillStyle = "rgba(22,20,26,0.95)";
    }
    var PI = Math.PI;
    var am = a[0] * PI, an = a[1] * PI, bm = b[0] * PI, bn = b[1] * PI;
    for (var i = 0; i < N; i++) {
      var u = px[i], v = py[i];
      // blended field + gradient — the grains drain toward the still lines
      var sau = Math.sin(am * u), cau = Math.cos(am * u), sav = Math.sin(an * v), cav = Math.cos(an * v);
      var sbu = Math.sin(an * u), cbu = Math.cos(an * u), sbv = Math.sin(am * v), cbv = Math.cos(am * v);
      var A1 = sau * sav + sbu * sbv;
      var dx1 = am * cau * sav + an * cbu * sbv;
      var dy1 = an * sau * cav + am * sbu * cbv;
      var A = A1, dAdx = dx1, dAdy = dy1;
      if (f > 0) {
        var scu = Math.sin(bm * u), ccu = Math.cos(bm * u), scv = Math.sin(bn * v), ccv = Math.cos(bn * v);
        var sdu = Math.sin(bn * u), cdu = Math.cos(bn * u), sdv = Math.sin(bm * v), cdv = Math.cos(bm * v);
        var A2 = scu * scv + sdu * sdv;
        var dx2 = bm * ccu * scv + bn * cdu * sdv;
        var dy2 = bn * scu * ccv + bm * sdu * cdv;
        A = (1 - f) * A1 + f * A2;
        dAdx = (1 - f) * dx1 + f * dx2;
        dAdy = (1 - f) * dy1 + f * dy2;
      }
      var aAbs = Math.abs(A);
      vx[i] = vx[i] * 0.88 - A * dAdx * 0.00028 + (Math.random() - 0.5) * 0.0014 * (0.18 + breath) * aAbs;
      vy[i] = vy[i] * 0.88 - A * dAdy * 0.00028 + (Math.random() - 0.5) * 0.0014 * (0.18 + breath) * aAbs;
      px[i] = u + vx[i];
      py[i] = v + vy[i];
      if (px[i] < 0) px[i] += 1; else if (px[i] > 1) px[i] -= 1;
      if (py[i] < 0) py[i] += 1; else if (py[i] > 1) py[i] -= 1;
      if (paint) x.fillRect(px[i] * W, py[i] * H, 1.7, 1.7);
    }
  }

  var paused = false;
  var reduced = preference.matches;
  var frame = null, last = null, elapsed = 0;

  // Bound painting on high refresh displays. Never replay hidden frames.
  var lastStep = -1, lastDraw = 0;
  function tick(now) {
    if (last !== null) elapsed += now - last;
    last = now;
    var step = Math.floor(elapsed * 60 / 1000 + 0.01);
    if (step > lastStep) {
      // When a display is slow, integrate between paints. Limit the extra
      // work to two unpainted steps and discard any longer backlog.
      var gap = elapsed - lastDraw;
      var steps = Math.min(3, Math.max(1, Math.round(gap * 30 / 1000)));
      for (var n = 1; n < steps; n++) advance(lastDraw + gap * n / steps, false);
      advance(elapsed, true);
      lastDraw = elapsed;
      lastStep = step;
    }
    frame = requestAnimationFrame(tick);
  }

  function showGrains() {
    x.fillStyle = "#16141a";
    for (var i = 0; i < N; i++) x.fillRect(px[i] * W, py[i] * H, 1.7, 1.7);
  }

  function sync() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = last = null;
    motion.hidden = false;
    motion.textContent = reduced ? "Play motion" : paused ? "Resume motion" : "Pause motion";
    inkBtn.hidden = reduced;
    inkBtn.textContent = "Ink · " + INK_NAMES[inkMode];
    if (!W || !H || document.hidden) return;
    if (reduced) {
      still();
    } else if (!paused) {
      if (!px) {
        initGrains();
        showGrains();
      }
      frame = requestAnimationFrame(tick);
    }
  }

  function resize() {
    W = innerWidth;
    H = innerHeight;
    // Bound the backing store and temporary rotation copy on large displays.
    var dpr = Math.min(devicePixelRatio || 1, 1.75, 4096 / Math.max(W, H),
                       Math.sqrt(8000000 / (W * H)));
    var width = Math.round(W * dpr), height = Math.round(H * dpr);
    if (width > 0 && height > 0 && (c.width !== width || c.height !== height || !px)) {
      // Changing canvas dimensions discards all ink. Carry the drawing
      // across rotation and virtual keyboard resizes without moving grains.
      var copy;
      if (px && !reduced) {
        copy = document.createElement("canvas");
        copy.width = c.width;
        copy.height = c.height;
        var temp = copy.getContext("2d");
        if (temp) temp.drawImage(c, 0, 0);
        else copy = null;
      }
      c.width = width;
      c.height = height;
      x.setTransform(width / W, 0, 0, height / H, 0, 0);
      if (copy) {
        x.drawImage(copy, 0, 0, W, H);
        copy.width = copy.height = 0;
      } else {
        clear();
        if (px && !reduced) showGrains();
      }
    }
    sync();
  }

  motion.addEventListener("click", function () {
    if (reduced) {
      reduced = paused = false;
      clear();
      if (px) showGrains();
    } else {
      paused = !paused;
    }
    sync();
  });
  inkBtn.addEventListener("click", function () {
    inkMode = (inkMode + 1) % INK_NAMES.length;
    try { localStorage.setItem("nonehead-ink", inkMode); } catch (e) {}
    if (!paused && inkMode !== 2 && px) {
      clear();
      showGrains();
    }
    inkBtn.textContent = "Ink · " + INK_NAMES[inkMode];
  });
  function onPreferenceChange() {
    reduced = preference.matches;
    if (!reduced) {
      clear();
      if (px) showGrains();
    }
    sync();
  }
  if (preference.addEventListener) preference.addEventListener("change", onPreferenceChange);
  else preference.addListener(onPreferenceChange);
  document.addEventListener("visibilitychange", sync);
  addEventListener("resize", resize);
  resize();
})();
