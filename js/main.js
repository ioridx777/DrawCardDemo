(function () {
  "use strict";

  const MOVE_THRESHOLD = 10;
  const MANIFEST = "cards.json";

  const deck = document.getElementById("deck");
  const shuffleBtn = document.getElementById("shuffleBtn");
  const loadError = document.getElementById("loadError");
  const diffEasy = document.getElementById("diffEasy");
  const diffHard = document.getElementById("diffHard");

  /** easy = 8 base cards. hard = 4 hard-only cards (JPEG back), 2×2 layout. */
  let difficultyMode = "easy";

  /** Parsed cards.json, set in init. */
  let manifest = null;
  let manifestReady = false;

  let manifestBack = "assets/back.svg";
  let manifestBackOriginal = "assets/back.svg";
  let shuffled = [];
  let maxZ = 100;
  let dealVersion = 0;
  const STACK_TO_CENTER_MS = 480;
  const FAN_ANIM_MS = 650;
  const STAGGER_MS = 38;

  function shuffleInPlace(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
  }

  function showError(msg) {
    if (!loadError) return;
    loadError.textContent = msg;
    loadError.hidden = false;
  }

  function defaultHardCardFronts() {
    return [
      "assets/hard card/card_1.jpeg",
      "assets/hard card/card_2.jpeg",
      "assets/hard card/card_3.jpeg",
      "assets/hard card/card_4.jpeg",
    ];
  }

  function parseManifest(data) {
    if (Array.isArray(data)) {
      return {
        backImage: "assets/back.svg",
        cards: data,
        hardBackImage: "assets/hard card/card_back.jpeg",
        hardCards: defaultHardCardFronts(),
      };
    }
    if (data && Array.isArray(data.cards)) {
      return {
        backImage: data.backImage || "assets/back.svg",
        cards: data.cards,
        hardBackImage: data.hardBackImage != null && data.hardBackImage !== "" ? data.hardBackImage : "assets/hard card/card_back.jpeg",
        hardCards: Array.isArray(data.hardCards) && data.hardCards.length === 4 ? data.hardCards : defaultHardCardFronts(),
      };
    }
    throw new Error('Manifest must be an array of paths or { "cards": [...] }');
  }

  /** Layout overlap; Easy and Hard use the same values for now. */
  function getOverlapFactors() {
    return { h: 0.82, v: 0.88, minH: 0.55, minV: 0.62 };
  }

  /**
   * Easy: 8 base cards. Hard: only 4 hard cards (hardBackImage for all backs).
   */
  function buildDescriptorList() {
    if (!manifest) {
      return [];
    }
    if (difficultyMode === "hard") {
      if (!Array.isArray(manifest.hardCards) || manifest.hardCards.length !== 4) {
        return [];
      }
      const hBack = manifest.hardBackImage;
      return manifest.hardCards.map(function (front) {
        return { front: front, back: hBack };
      });
    }
    if (!Array.isArray(manifest.cards)) {
      return [];
    }
    const baseBack = manifestBackOriginal;
    return manifest.cards.map(function (front) {
      return { front: front, back: baseBack };
    });
  }

  function rebuildDeck() {
    if (!manifest) {
      return;
    }
    if (difficultyMode === "hard" && (!Array.isArray(manifest.hardCards) || manifest.hardCards.length !== 4)) {
      showError('Hard mode needs exactly 4 paths in "hardCards" in cards.json.');
      return;
    }
    const descriptors = buildDescriptorList();
    if (descriptors.length === 0) {
      return;
    }
    dealVersion += 1;
    deck.classList.remove("deck--dealing");
    shuffled.forEach(function (s) {
      s.el.remove();
    });
    shuffled = [];
    shuffled = descriptors.map(function (d) {
      return makeCard(d.front, d.back);
    });
    shuffled.forEach(attachCardInteractions);
    shuffled.forEach(function (s) {
      deck.appendChild(s.el);
    });
    loadError.hidden = true;
    deal();
  }

  function setDifficulty(mode) {
    if (mode !== "easy" && mode !== "hard") {
      return;
    }
    if (mode === difficultyMode && manifestReady) {
      return;
    }
    difficultyMode = mode;
    document.body.setAttribute("data-difficulty", mode);
    if (diffEasy) {
      diffEasy.setAttribute("aria-pressed", mode === "easy" ? "true" : "false");
    }
    if (diffHard) {
      diffHard.setAttribute("aria-pressed", mode === "hard" ? "true" : "false");
    }
    try {
      localStorage.setItem("drawcard-difficulty", mode);
    } catch (e) {
      /* file:// or blocked */
    }
    if (manifestReady && !deck.classList.contains("deck--dealing")) {
      rebuildDeck();
    }
  }

  function setDifficultyControlsDisabled(disabled) {
    if (diffEasy) {
      diffEasy.disabled = disabled;
    }
    if (diffHard) {
      diffHard.disabled = disabled;
    }
  }

  function getDeckMetrics() {
    const rect = deck.getBoundingClientRect();
    const probe = deck.querySelector(".card-wrap");
    const cw = probe ? probe.offsetWidth : 120;
    const ch = probe ? probe.offsetHeight : (cw * 400) / 280;
    return {
      rect,
      cx: rect.width / 2,
      cy: rect.height * 0.5,
      cw,
      ch,
    };
  }

  /** Four cards in a 2×2 grid, row-major (top-left, top-right, bottom-left, bottom-right). */
  function layout2x2(rect, cw, ch) {
    const rw = rect.width;
    const rh = rect.height;
    const padX = 8;
    const padY = 8;
    const maxW = rw - 2 * padX;
    const maxH = rh - 2 * padY;
    const f = getOverlapFactors();
    let hStep = cw * f.h;
    let vStep = ch * f.v;
    if (hStep + cw > maxW) {
      hStep = Math.max(cw * f.minH, (maxW - cw) / 1);
    }
    if (vStep + ch > maxH) {
      vStep = Math.max(ch * f.minV, (maxH - ch) / 1);
    }
    const wBlock = hStep + cw;
    const hBlock = vStep + ch;
    const x0 = (rw - wBlock) / 2;
    const y0 = (rh - hBlock) / 2;
    return [
      { left: x0 + 0 * hStep, top: y0 + 0 * vStep },
      { left: x0 + 1 * hStep, top: y0 + 0 * vStep },
      { left: x0 + 0 * hStep, top: y0 + 1 * vStep },
      { left: x0 + 1 * hStep, top: y0 + 1 * vStep },
    ];
  }

  /**
   * 8 cards in a 3×3 grid with the center cell left empty (3 + 2 + 3 around the gap).
   * Reading order: top row, then middle left & middle right, then bottom row.
   */
  function layout3x3EmptyCenter(rect, cw, ch) {
    const rw = rect.width;
    const rh = rect.height;
    const padX = 8;
    const padY = 8;
    const maxW = rw - 2 * padX;
    const maxH = rh - 2 * padY;
    const f = getOverlapFactors();
    let hStep = cw * f.h;
    let vStep = ch * f.v;
    if (2 * hStep + cw > maxW) {
      hStep = Math.max(cw * f.minH, (maxW - cw) / 2);
    }
    if (2 * vStep + ch > maxH) {
      vStep = Math.max(ch * f.minV, (maxH - ch) / 2);
    }
    const wBlock = 2 * hStep + cw;
    const hBlock = 2 * vStep + ch;
    const x0 = (rw - wBlock) / 2;
    const y0 = (rh - hBlock) / 2;
    // Center cell (1,1) is empty
    const cellColRow = [
      [0, 0],
      [1, 0],
      [2, 0],
      [0, 1],
      [2, 1],
      [0, 2],
      [1, 2],
      [2, 2],
    ];
    return cellColRow.map(function (cr) {
      return { left: x0 + cr[0] * hStep, top: y0 + cr[1] * vStep };
    });
  }

  /** Centered row-major grid for card counts other than 8; uses slight overlap. */
  function layoutGridGeneric(n, rect, cw, ch) {
    const rw = rect.width;
    const rh = rect.height;
    const padX = 8;
    const padY = 8;
    const maxW = rw - 2 * padX;
    const maxH = rh - 2 * padY;
    const f = getOverlapFactors();
    const hStep0 = cw * f.h;
    const vStep0 = ch * f.v;
    let cols = Math.min(4, n);
    for (; cols > 0; cols -= 1) {
      const rows = Math.ceil(n / cols);
      let hS = hStep0;
      let vS = vStep0;
      if ((cols - 1) * hS + cw > maxW) {
        hS = Math.max(cw * f.minH, (maxW - cw) / Math.max(1, cols - 1));
      }
      if ((rows - 1) * vS + ch > maxH) {
        vS = Math.max(ch * f.minV, (maxH - ch) / Math.max(1, rows - 1));
      }
      const wNeed = (cols - 1) * hS + cw;
      const hNeed = (rows - 1) * vS + ch;
      if (wNeed <= maxW && hNeed <= maxH) {
        break;
      }
    }
    if (cols < 1) {
      cols = 1;
    }
    const rows = Math.ceil(n / cols);
    let hStep = hStep0;
    let vStep = vStep0;
    if ((cols - 1) * hStep + cw > maxW) {
      hStep = Math.max(cw * f.minH, (maxW - cw) / Math.max(1, cols - 1));
    }
    if ((rows - 1) * vStep + ch > maxH) {
      vStep = Math.max(ch * f.minV, (maxH - ch) / Math.max(1, rows - 1));
    }
    const wBlock = (cols - 1) * hStep + cw;
    const hBlock = (rows - 1) * vStep + ch;
    const x0 = (rw - wBlock) / 2;
    const y0 = (rh - hBlock) / 2;
    const slots = [];
    for (let k = 0; k < n; k += 1) {
      const col = k % cols;
      const row = (k - col) / cols;
      slots.push({
        left: x0 + col * hStep,
        top: y0 + row * vStep,
      });
    }
    return slots;
  }

  function stackAll() {
    const n = shuffled.length;
    if (n === 0) {
      return;
    }
    const m = getDeckMetrics();
    shuffled.forEach((st, i) => {
      st.offX = 0;
      st.offY = 0;
      st.baseX = m.cx - m.cw / 2;
      st.baseY = m.cy - m.ch / 2;
      st.fanRot = 0;
      st.fanI = i;
      applyPosition(st);
      st.el.style.zIndex = String(10 + i);
    });
  }

  function layout() {
    const n = shuffled.length;
    if (n === 0) {
      return;
    }
    const m = getDeckMetrics();
    const { cw, ch, rect } = m;
    let slots;
    if (n === 8) {
      slots = layout3x3EmptyCenter(rect, cw, ch);
    } else if (n === 4) {
      slots = layout2x2(rect, cw, ch);
    } else {
      slots = layoutGridGeneric(n, rect, cw, ch);
    }
    shuffled.forEach((st, i) => {
      const s = slots[i] || { left: 0, top: 0 };
      st.baseX = s.left;
      st.baseY = s.top;
      st.fanRot = 0;
      st.fanI = i;
      applyPosition(st);
      st.el.style.zIndex = String(10 + i);
    });
  }

  function applyPosition(st) {
    st.el.style.left = `${st.baseX + st.offX}px`;
    st.el.style.top = `${st.baseY + st.offY}px`;
    st.el.style.transform = `rotate(${st.fanRot}deg)`;
  }

  function markBrokenFront(img) {
    const face = img.closest(".card-face--front");
    if (face) {
      face.classList.add("has-broken");
      face.replaceChildren();
      face.textContent = "?";
    }
  }

  function makeCard(frontPath, backPath) {
    const wrap = document.createElement("div");
    wrap.className = "card-wrap";
    wrap.setAttribute("role", "button");
    wrap.setAttribute("tabindex", "0");
    wrap.setAttribute("aria-pressed", "false");

    const scene = document.createElement("div");
    scene.className = "card-scene";

    const inner = document.createElement("div");
    inner.className = "card-inner";

    const backF = document.createElement("div");
    backF.className = "card-face card-face--back";
    const backImg = document.createElement("img");
    backImg.src = backPath;
    backImg.alt = "";
    backF.appendChild(backImg);

    const frontF = document.createElement("div");
    frontF.className = "card-face card-face--front";
    const frontImg = document.createElement("img");
    frontImg.src = frontPath;
    frontImg.alt = "Card";
    frontImg.addEventListener("error", function () {
      markBrokenFront(frontImg);
    });

    frontF.appendChild(frontImg);
    inner.appendChild(backF);
    inner.appendChild(frontF);
    scene.appendChild(inner);
    wrap.appendChild(scene);

    return {
      el: wrap,
      frontPath: frontPath,
      backPath: backPath,
      backImg: backImg,
      frontImg: frontImg,
      frontF: frontF,
      offX: 0,
      offY: 0,
      baseX: 0,
      baseY: 0,
      fanRot: 0,
      fanI: 0,
    };
  }

  function attachCardInteractions(st) {
    const wrap = st.el;
    let ptrStartX = 0;
    let ptrStartY = 0;
    let startOffX = 0;
    let startOffY = 0;
    let hasMoved = false;
    let activePointer = null;

    function onDown(ev) {
      if (activePointer != null) return;
      if (ev.button !== 0) return;
      activePointer = ev.pointerId;
      hasMoved = false;
      ptrStartX = ev.clientX;
      ptrStartY = ev.clientY;
      startOffX = st.offX;
      startOffY = st.offY;
      wrap.setPointerCapture(ev.pointerId);
      wrap.classList.add("is-dragging");
      maxZ += 1;
      wrap.style.zIndex = String(maxZ);
    }

    function onMove(ev) {
      if (activePointer !== ev.pointerId) return;
      const dx = ev.clientX - ptrStartX;
      const dy = ev.clientY - ptrStartY;
      if (Math.hypot(dx, dy) > MOVE_THRESHOLD) {
        hasMoved = true;
      }
      st.offX = startOffX + dx;
      st.offY = startOffY + dy;
      applyPosition(st);
    }

    function onUp(ev) {
      if (activePointer !== ev.pointerId) return;
      wrap.releasePointerCapture(ev.pointerId);
      wrap.classList.remove("is-dragging");
      activePointer = null;

      if (!hasMoved) {
        const flipped = !wrap.classList.contains("is-flipped");
        wrap.classList.toggle("is-flipped", flipped);
        wrap.setAttribute("aria-pressed", flipped ? "true" : "false");
      }
    }

    wrap.addEventListener("pointerdown", onDown);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerup", onUp);
    wrap.addEventListener("pointercancel", onUp);
    wrap.addEventListener("lostpointercapture", onUp);

    wrap.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") {
        return;
      }
      e.preventDefault();
      const flipped = !wrap.classList.contains("is-flipped");
      wrap.classList.toggle("is-flipped", flipped);
      wrap.setAttribute("aria-pressed", flipped ? "true" : "false");
    });
  }

  function finishDealAnim() {
    deck.classList.remove("deck--dealing");
    if (shuffleBtn) {
      shuffleBtn.disabled = false;
    }
    setDifficultyControlsDisabled(false);
    shuffled.forEach((s) => s.el.style.removeProperty("--deal-delay"));
  }

  function deal() {
    loadError.hidden = true;
    if (shuffled.length === 0) {
      return;
    }
    const n = shuffled.length;
    const myVersion = ++dealVersion;
    shuffleInPlace(shuffled);
    shuffled.forEach((s) => {
      s.offX = 0;
      s.offY = 0;
      s.el.classList.remove("is-flipped");
      s.el.setAttribute("aria-pressed", "false");
    });
    shuffled.forEach((s) => s.el.remove());
    shuffled.forEach((s) => deck.appendChild(s.el));

    deck.classList.add("deck--dealing");
    if (shuffleBtn) {
      shuffleBtn.disabled = true;
    }
    setDifficultyControlsDisabled(true);
    shuffled.forEach((s) => s.el.style.setProperty("--deal-delay", "0ms"));
    stackAll();

    window.setTimeout(function () {
      if (myVersion !== dealVersion) {
        return;
      }
      shuffled.forEach((s, i) => s.el.style.setProperty("--deal-delay", `${i * STAGGER_MS}ms`));
      layout();
      const staggerTail = n > 1 ? (n - 1) * STAGGER_MS : 0;
      window.setTimeout(function () {
        if (myVersion !== dealVersion) {
          return;
        }
        finishDealAnim();
      }, FAN_ANIM_MS + staggerTail);
    }, STACK_TO_CENTER_MS);
  }

  async function init() {
    let data;
    try {
      const res = await fetch(MANIFEST, { cache: "no-store" });
      if (!res.ok) {
        throw new Error("Could not load " + MANIFEST);
      }
      data = await res.json();
    } catch (e) {
      showError(
        e && e.message
          ? e.message
          : "Failed to open cards.json. Open this page through a folder (e.g. index.html) so assets load correctly."
      );
      return;
    }

    let parsed;
    try {
      parsed = parseManifest(data);
    } catch (e) {
      showError(e.message || "Invalid cards.json");
      return;
    }

    if (parsed.cards.length === 0) {
      showError("cards.json has no card paths. Add at least one path in the cards array.");
      return;
    }

    manifest = parsed;
    manifestBack = parsed.backImage;
    manifestBackOriginal = manifestBack;
    manifestReady = true;
    rebuildDeck();
  }

  shuffleBtn.addEventListener("click", function () {
    deal();
  });

  if (diffEasy) {
    diffEasy.addEventListener("click", function () {
      setDifficulty("easy");
    });
  }
  if (diffHard) {
    diffHard.addEventListener("click", function () {
      setDifficulty("hard");
    });
  }

  try {
    const saved = localStorage.getItem("drawcard-difficulty");
    if (saved === "hard" || saved === "easy") {
      setDifficulty(saved);
    }
  } catch (e) {
    /* ignore */
  }

  let resizeT = null;
  window.addEventListener("resize", function () {
    if (shuffled.length === 0) {
      return;
    }
    if (resizeT) {
      clearTimeout(resizeT);
    }
    resizeT = setTimeout(function () {
      resizeT = null;
      if (deck.classList.contains("deck--dealing")) {
        return;
      }
      layout();
    }, 100);
  });

  init();
})();
