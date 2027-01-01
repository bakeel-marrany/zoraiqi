// Al Zorike Perfumes interactive storefront logic (SAQL WebGL 2 + WhatsApp Cart)
(function () {
  "use strict";

  const DATA = window.ZORIKE_DATA;
  const CART_KEY = "zorike_saql_cart_v1";
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- State ---
  let activeCategory = "all";
  let activeReelCategory = "all";
  let searchQuery = "";
  let selectedProductId = null;
  let activePresetId = "full";
  let cart = loadCart();

  // --- DOM ---
  const el = (id) => document.getElementById(id);
  const canvas = el("product");
  const viewport = el("stage-viewport");
  const stageFallback = el("stage-fallback");
  const stageLabel = el("stage-active-label");
  const stageCard = el("stage-card");
  const revealBtn = el("toggle-reveal");
  const revealRange = el("reveal-range");
  const resetBtn = el("reset-view");
  const presetStrip = el("preset-strip");
  const filterTabs = el("filter-tabs");
  const catalogSearch = el("catalog-search");
  const productGrid = el("product-grid");
  const detailPanel = el("detail-panel");
  const reelFilterTabs = el("reel-filter-tabs");
  const reelsGrid = el("reels-grid");
  const reelPlayerPanel = el("reel-player-panel");
  const branchesGrid = el("branches-grid");
  const cartItemsEl = el("cart-items");
  const cartCountEl = el("cart-count");
  const cartSummaryCountEl = el("cart-summary-count");
  const cartPriceStatusEl = el("cart-price-status");
  const orderBranchEl = el("order-branch");
  const orderCityEl = el("order-city");
  const orderNoteEl = el("order-note");
  const sendWaPrimary = el("send-wa-primary");
  const sendWaSecondary = el("send-wa-secondary");
  const copyOrderBtn = el("copy-order-btn");
  const clearCartBtn = el("clear-cart");
  const toastEl = el("toast");
  const toastMsgEl = el("toast-msg");
  const menuToggle = el("menu-toggle");
  const mobileNav = el("mobile-nav");

  // --- Persistence ---
  function loadCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter(it => it && typeof it.id === "string" && DATA.products.some(p => p.id === it.id));
    } catch { return []; }
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {}
  }

  let toastTimer = null;
  function showToast(msg) {
    toastMsgEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3200);
  }

  // --- WebGL 2 Live Stage Controller ---
  let viewer = null;
  let webglReady = false;
  let stageVisible = true;
  let rafId = null;

  const cam = {
    yaw: 0.12, targetYaw: 0.12,
    pitch: 0.12, targetPitch: 0.12,
    distance: 5.95, targetDistance: 5.95,
    fov: 1.32, targetFov: 1.32,
    tx: 0.0, targetTx: 0.0,
    ty: 0.42, targetTy: 0.42,
    tz: -0.08, targetTz: -0.08,
    progress: 0.0, targetProgress: 0.0,
    tiltX: 0.0, tiltY: 0.0,
    targetTiltX: 0.0, targetTiltY: 0.0,
    lightX: 0.0, lightY: 0.0,
    targetLightX: 0.0, targetLightY: 0.0,
    sloshX: 0.0, sloshZ: 0.0,
    velYaw: 0.0, velPitch: 0.0,
    omit: null,
    colors: {}
  };

  let dragging = false;
  let dragMoved = false;
  let lastX = 0, lastY = 0;
  let entranceActive = !reducedMotion;
  let entranceStart = 0;
  let lastFrameTime = performance.now();

  function initialHeroDist() {
    return (viewport && viewport.clientWidth < 520) ? 6.85 : 5.95;
  }

  function fallBackToStatic(reason) {
    webglReady = false;
    viewer = null;
    canvas.style.display = "none";
    const open = cam.targetProgress > 0.45;
    stageFallback.src = open ? "generated/hero-exploded.png" : "generated/hero.png";
    stageFallback.style.opacity = "1";
  }

  function initWebGL() {
    try {
      const d = initialHeroDist();
      cam.distance = d;
      cam.targetDistance = d;
      viewer = window.saql(canvas, window.SAQL_SCENE);
      webglReady = true;

      canvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        fallBackToStatic("contextlost");
      });

      // Draw initial assembled hero frame with ALL parts immediately (SAQL verification contract)
      viewer.draw({
        yaw: cam.yaw,
        pitch: cam.pitch,
        distance: cam.distance,
        fov: cam.fov,
        target: [cam.tx, cam.ty, cam.tz],
        progress: cam.progress,
        omit: null,
        colors: {}
      });
      stageFallback.style.opacity = "0";
      if (entranceActive) {
        entranceStart = performance.now();
        cam.yaw = -0.34;
        cam.targetYaw = 0.12;
        cam.distance = d + 0.65;
        cam.targetDistance = d;
        cam.progress = 0.0;
        cam.targetProgress = 0.0;
        requestTick();
      }
    } catch (err) {
      fallBackToStatic(err);
    }
  }

  function updateRevealUI(val) {
    revealRange.value = String(val.toFixed(2));
    const isOpen = val > 0.45;
    revealBtn.setAttribute("aria-pressed", isOpen ? "true" : "false");
    revealBtn.textContent = isOpen ? "تجميع العبوة" : "كشف الأجزاء";
    if (!webglReady) {
      const targetSrc = isOpen ? "generated/hero-exploded.png" : "generated/hero.png";
      if (!stageFallback.src.endsWith(targetSrc)) {
        stageFallback.src = targetSrc;
      }
    }
  }

  function renderOnce() {
    if (!webglReady || !viewer) return;
    viewer.draw({
      yaw: cam.yaw + cam.tiltX,
      pitch: Math.max(-0.45, Math.min(0.85, cam.pitch + cam.tiltY)),
      distance: cam.distance,
      fov: cam.fov,
      target: [cam.tx, cam.ty, cam.tz],
      progress: cam.progress,
      omit: cam.omit,
      colors: cam.colors,
      lightShift: [cam.lightX, cam.lightY, 0],
      sloshX: cam.sloshX,
      sloshZ: cam.sloshZ
    });
  }

  function tick(now) {
    rafId = null;
    if (!stageVisible || !webglReady) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    let moving = false;

    // Gentle 2.8s entrance choreography (starts assembled, brief settle, small cap peek, settles cleanly)
    if (entranceActive) {
      const u = Math.min(1, (now - entranceStart) / 2800);
      if (u < 0.32) {
        const k = 1 - Math.pow(1 - u / 0.32, 3);
        cam.yaw = -0.34 + (0.12 + 0.34) * k;
        cam.distance = 6.65 + (5.95 - 6.65) * k;
        cam.progress = 0;
      } else if (u < 0.68) {
        const k = Math.sin(((u - 0.32) / 0.36) * Math.PI * 0.5);
        cam.progress = 0.28 * k;
        cam.yaw = 0.12;
        cam.distance = 5.95;
      } else {
        const k = (u - 0.68) / 0.32;
        const ease = k * k * (3 - 2 * k);
        cam.progress = 0.28 * (1 - ease);
      }
      updateRevealUI(cam.progress);
      if (u >= 1) {
        entranceActive = false;
        cam.progress = 0;
        cam.targetProgress = 0;
        updateRevealUI(0);
      } else {
        moving = true;
      }
    } else {
      // Smooth spring lerp for camera, target, and exploded reveal
      const lerpK = reducedMotion ? 1.0 : (1 - Math.exp(-8.5 * dt));
      const pLerp = reducedMotion ? 1.0 : (1 - Math.exp(-6.5 * dt));

      const prevYaw = cam.yaw;
      const prevPitch = cam.pitch;

      cam.yaw += (cam.targetYaw - cam.yaw) * lerpK;
      cam.pitch += (cam.targetPitch - cam.pitch) * lerpK;
      cam.distance += (cam.targetDistance - cam.distance) * lerpK;
      cam.fov += (cam.targetFov - cam.fov) * lerpK;
      cam.tx += (cam.targetTx - cam.tx) * lerpK;
      cam.ty += (cam.targetTy - cam.ty) * lerpK;
      cam.tz += (cam.targetTz - cam.tz) * lerpK;
      cam.progress += (cam.targetProgress - cam.progress) * pLerp;
      cam.tiltX += (cam.targetTiltX - cam.tiltX) * lerpK;
      cam.tiltY += (cam.targetTiltY - cam.tiltY) * lerpK;
      cam.lightX += (cam.targetLightX - cam.lightX) * lerpK;
      cam.lightY += (cam.targetLightY - cam.lightY) * lerpK;

      // Physical liquid slosh reacts to drag angular velocity and settles gracefully
      const dyaw = (cam.yaw - prevYaw) / dt;
      const dpitch = (cam.pitch - prevPitch) / dt;
      const sloshTargetX = Math.max(-1.0, Math.min(1.0, -dyaw * 0.24 - cam.tiltX * 1.4));
      const sloshTargetZ = Math.max(-1.0, Math.min(1.0, dpitch * 0.22 + cam.tiltY * 1.2));
      cam.sloshX += (sloshTargetX - cam.sloshX) * (1 - Math.exp(-5.0 * dt));
      cam.sloshZ += (sloshTargetZ - cam.sloshZ) * (1 - Math.exp(-5.0 * dt));

      const diff =
        Math.abs(cam.targetYaw - cam.yaw) +
        Math.abs(cam.targetPitch - cam.pitch) +
        Math.abs(cam.targetDistance - cam.distance) +
        Math.abs(cam.targetTx - cam.tx) +
        Math.abs(cam.targetTy - cam.ty) +
        Math.abs(cam.targetTz - cam.tz) +
        Math.abs(cam.targetProgress - cam.progress) +
        Math.abs(cam.targetTiltX - cam.tiltX) +
        Math.abs(cam.targetTiltY - cam.tiltY) +
        Math.abs(cam.targetLightX - cam.lightX) +
        Math.abs(cam.targetLightY - cam.lightY) +
        Math.abs(cam.sloshX) + Math.abs(cam.sloshZ);

      if (diff > 0.0008 || dragging) moving = true;
    }

    renderOnce();
    if (moving) requestTick();
  }

  function requestTick() {
    if (!webglReady || rafId !== null || !stageVisible) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function applyPreset(preset, labelOverride) {
    entranceActive = false;
    activePresetId = preset.id || "custom";
    cam.targetYaw = preset.yaw;
    cam.targetPitch = preset.pitch;
    cam.targetDistance = preset.distance;
    cam.targetFov = preset.fov ?? 1.28;
    cam.targetTx = preset.target[0];
    cam.targetTy = preset.target[1];
    cam.targetTz = preset.target[2];
    cam.targetProgress = preset.progress ?? 0.0;
    cam.omit = preset.omit ? preset.omit.slice() : null;
    cam.colors = { ...(preset.colors || {}) };

    if (reducedMotion) {
      cam.yaw = cam.targetYaw;
      cam.pitch = cam.targetPitch;
      cam.distance = cam.targetDistance;
      cam.fov = cam.targetFov;
      cam.tx = cam.targetTx;
      cam.ty = cam.targetTy;
      cam.tz = cam.targetTz;
      cam.progress = cam.targetProgress;
      renderOnce();
    } else {
      requestTick();
    }

    updateRevealUI(cam.targetProgress);
    stageLabel.textContent = labelOverride || preset.label || "التشكيلة الكاملة";
    document.documentElement.style.setProperty("--accent", preset.accent || "#d4af5f");

    document.querySelectorAll(".preset-chip").forEach(btn => {
      const active = btn.dataset.preset === activePresetId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    if (!webglReady && preset.id !== "full") {
      const pngName = DATA.products.some(p => p.view === preset.id) ? preset.id : "hero";
      stageFallback.src = `generated/${pngName}.png`;
    }
  }

  function previewProductOnStage(product) {
    const kind = product.preset?.kind || "flacon";
    const basePresetId = kind === "jar" ? "bukhoor-araisi"
      : kind === "canister" ? "swy-raw-1000g"
      : kind === "atomizer" ? "bottle-413"
      : kind === "disc" ? "oud-malaki"
      : "guidance-46";

    let omit = DATA.studioPresets.find(p => p.id === basePresetId)?.omit || null;
    let target = [0.0, 0.28, 0.14], distance = 3.78, yaw = 0.22, pitch = 0.12, fov = 1.25;
    if (kind === "jar") { target = [1.68, 0.04, -0.08]; distance = 2.98; pitch = 0.18; }
    if (kind === "canister") { target = [-1.72, -0.08, -0.10]; distance = 2.88; pitch = 0.10; }
    if (kind === "atomizer") { target = [-1.14, -0.26, 0.72]; distance = 2.25; pitch = 0.14; }
    if (kind === "disc") {
      target = [1.58, -0.73, 0.68]; distance = 1.55; pitch = 0.42;
      omit = [
        "plinth_lower","plinth_trim_low","plinth_upper","plinth_trim_high",
        "emblem_backing","emblem_rim_outer","emblem_rim_inner","emblem_laurel_left","emblem_laurel_right","emblem_mabkhara_cup","emblem_mabkhara_smoke1","emblem_mabkhara_smoke2",
        "liquid_flacon","label_flacon_frame","label_flacon_face","brass_flacon_collar","pump_flacon_stem","pump_flacon_nozzle","cap_flacon_ring","cap_flacon_body","cap_flacon_crown",
        "gold_jar_foot","oud_jar_bed","oud_jar_chip1","oud_jar_chip2","oud_jar_chip3","label_jar_band","gold_jar_rim","gold_jar_dome","gold_jar_finial",
        "canister_body","label_canister_wrap","canister_trim_bot","canister_trim_top","canister_neck_seal","canister_cap",
        "atom_crimp_collar","atom_nozzle","atom_cap","dip_tube_flacon","dip_tube_atom","glass_flacon_foot","glass_flacon_body","glass_jar_body","glass_atom_body"
      ];
    }
    applyPreset({
      id: product.id,
      label: product.name,
      accent: product.accent,
      yaw, pitch, distance, target, fov,
      progress: product.preset?.progress ?? 0,
      omit,
      colors: product.preset?.colors || {}
    }, product.name);
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  }

  // Pointer & drag gestures
  viewport.addEventListener("pointerdown", e => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    entranceActive = false;
    dragging = true;
    dragMoved = false;
    lastX = e.clientX;
    lastY = e.clientY;
    viewport.setPointerCapture(e.pointerId);
  });

  viewport.addEventListener("pointermove", e => {
    const rect = viewport.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    cam.targetLightX = nx * 0.65;
    cam.targetLightY = -ny * 0.55;
    if (!dragging) {
      cam.targetTiltX = nx * 0.085;
      cam.targetTiltY = ny * 0.055;
      if (!reducedMotion) requestTick();
      return;
    }
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    if (Math.hypot(dx, dy) > 2) dragMoved = true;
    lastX = e.clientX;
    lastY = e.clientY;
    cam.targetYaw += dx * 0.0085;
    cam.targetPitch = Math.max(-0.42, Math.min(0.82, cam.targetPitch + dy * 0.0068));
    requestTick();
  });

  viewport.addEventListener("pointerup", e => {
    if (!dragging) return;
    dragging = false;
    try { viewport.releasePointerCapture(e.pointerId); } catch {}
    if (!dragMoved) {
      // Tap toggles open/closed reveal cleanly
      const next = cam.targetProgress > 0.45 ? 0 : 1;
      cam.targetProgress = next;
      updateRevealUI(next);
      requestTick();
    }
  });

  viewport.addEventListener("pointerleave", () => {
    cam.targetTiltX = 0;
    cam.targetTiltY = 0;
    cam.targetLightX = 0;
    cam.targetLightY = 0;
    if (!reducedMotion) requestTick();
  });

  viewport.addEventListener("wheel", e => {
    if (!e.ctrlKey && Math.abs(e.deltaY) < 40) return;
    e.preventDefault();
    cam.targetDistance = Math.max(1.25, Math.min(8.0, cam.targetDistance + e.deltaY * 0.004));
    requestTick();
  }, { passive: false });

  // Keyboard support when viewport is focused
  viewport.addEventListener("keydown", e => {
    if (e.key === "ArrowRight") { e.preventDefault(); cam.targetYaw += 0.16; requestTick(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); cam.targetYaw -= 0.16; requestTick(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); cam.targetPitch = Math.max(-0.4, cam.targetPitch - 0.12); requestTick(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); cam.targetPitch = Math.min(0.8, cam.targetPitch + 0.12); requestTick(); }
    else if (e.key === " ") {
      e.preventDefault();
      entranceActive = false;
      const next = cam.targetProgress > 0.45 ? 0 : 1;
      cam.targetProgress = next;
      updateRevealUI(next);
      requestTick();
    } else if (e.key.toLowerCase() === "r") {
      e.preventDefault();
      const preset = DATA.studioPresets.find(p => p.id === activePresetId) || DATA.studioPresets[0];
      applyPreset(preset);
    }
  });

  revealBtn.addEventListener("click", () => {
    entranceActive = false;
    const next = cam.targetProgress > 0.45 ? 0 : 1;
    cam.targetProgress = next;
    updateRevealUI(next);
    if (reducedMotion) { cam.progress = next; renderOnce(); }
    else requestTick();
  });

  revealRange.addEventListener("input", () => {
    entranceActive = false;
    const v = parseFloat(revealRange.value) || 0;
    cam.targetProgress = v;
    updateRevealUI(v);
    if (reducedMotion) { cam.progress = v; renderOnce(); }
    else requestTick();
  });

  resetBtn.addEventListener("click", () => {
    const full = DATA.studioPresets[0];
    applyPreset({ ...full, distance: initialHeroDist() });
  });

  // Pause rendering when scrolled away
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      stageVisible = entries[0].isIntersecting;
      if (stageVisible) requestTick();
    }, { threshold: 0.05 }).observe(stageCard);
  }

  window.addEventListener("resize", () => { if (webglReady) renderOnce(); });

  // --- UI Renderers ---
  function renderPresets() {
    presetStrip.innerHTML = DATA.studioPresets.map(p => `
      <button type="button" class="preset-chip ${p.id === activePresetId ? "active" : ""}"
              data-preset="${p.id}" style="--dot:${p.accent}" role="tab" aria-selected="${p.id === activePresetId}">
        <span class="dot" aria-hidden="true"></span>
        <span>${p.label}</span>
      </button>
    `).join("");
    presetStrip.querySelectorAll(".preset-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        const preset = DATA.studioPresets.find(p => p.id === btn.dataset.preset);
        if (preset) applyPreset(preset);
      });
    });
  }

  function renderFilterTabs() {
    filterTabs.innerHTML = DATA.categories.map(c => `
      <button type="button" class="filter-tab ${c.id === activeCategory ? "active" : ""}"
              data-cat="${c.id}" role="tab" aria-selected="${c.id === activeCategory}">
        ${c.label}
      </button>
    `).join("");
    filterTabs.querySelectorAll(".filter-tab").forEach(btn => {
      btn.addEventListener("click", () => {
        activeCategory = btn.dataset.cat;
        renderFilterTabs();
        renderCatalog();
      });
    });
  }

  function filteredProducts() {
    const q = searchQuery.trim().toLowerCase();
    return DATA.products.filter(p => {
      const catOk = activeCategory === "all" || p.category === activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      const hay = [
        p.name, p.subtitle, p.categoryLabel, p.description,
        ...(p.notes?.blend || []), ...(p.notes?.top || []), ...(p.notes?.heart || []), ...(p.notes?.base || []),
        ...(p.specs?.map(s => s.v) || [])
      ].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }

  function renderCatalog() {
    const list = filteredProducts();
    if (!list.length) {
      productGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">لا توجد منتجات مطابقة لعبارة البحث الحالية.</div>`;
      return;
    }
    productGrid.innerHTML = list.map((p, idx) => {
      const tags = (p.notes?.top || p.notes?.blend || []).slice(0, 4);
      return `
        <article class="product-card saql-reveal" style="--card-accent:${p.accent};--sheen-delay:${(idx % 5) * 1.1}s;--rev-delay:${(idx % 4) * 55}ms" id="card-${p.id}">
          <div class="product-media saql-tilt" data-open="${p.id}" role="button" tabindex="0" aria-label="عرض تفاصيل ${p.name}">
            <span class="card-badge">${p.badge}</span>
            <img data-saql-view="${p.view}" src="generated/${p.view}.png" alt="${p.name} — تصيير ثلاثي الأبعاد محلي" loading="lazy">
          </div>
          <div class="product-body">
            <span class="product-cat">${p.categoryLabel}</span>
            <h3 class="product-name">${p.name}</h3>
            <p class="product-sub">${p.subtitle}</p>
            ${tags.length ? `<div class="product-notes">${tags.map(t => `<span class="note-tag">${t}</span>`).join("")}</div>` : ""}
            <div class="product-price-row">
              <span class="price-label ${p.priceStatus === "cited" ? "cited" : ""}">${p.priceText}</span>
              <div class="card-actions">
                <button type="button" class="btn btn-primary btn-sm" id="add-${p.id}" data-add="${p.id}">أضف للسلة</button>
                <button type="button" class="btn btn-outline btn-sm" id="open-${p.id}" data-open="${p.id}">التفاصيل</button>
              </div>
            </div>
          </div>
        </article>
      `;
    }).join("");
    bindTiltAndReveal(productGrid);

    productGrid.querySelectorAll("[data-open]").forEach(node => {
      node.addEventListener("click", () => openDetail(node.dataset.open, true));
      if (node.getAttribute("role") === "button") {
        node.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(node.dataset.open, true); }
        });
      }
    });
    productGrid.querySelectorAll("[data-add]").forEach(btn => {
      btn.addEventListener("click", () => {
        const p = DATA.products.find(x => x.id === btn.dataset.add);
        if (p) addToCart(p, p.options?.[0] || "استفسار قياسي", btn.closest(".product-card")?.querySelector("img"));
      });
    });
  }

  // --- Facebook Videos & Reels Showcase ---
  function renderReelTabs() {
    if (!reelFilterTabs) return;
    reelFilterTabs.innerHTML = DATA.reelCategories.map(c => `
      <button type="button" class="filter-tab ${c.id === activeReelCategory ? "active" : ""}"
              data-rcat="${c.id}" role="tab" aria-selected="${c.id === activeReelCategory}">
        ${c.label}
      </button>
    `).join("");
    reelFilterTabs.querySelectorAll(".filter-tab").forEach(btn => {
      btn.addEventListener("click", () => {
        activeReelCategory = btn.dataset.rcat;
        renderReelTabs();
        renderReels();
      });
    });
  }

  function openReelPlayer(reelId) {
    const r = DATA.reels.find(x => x.id === reelId);
    if (!r || !reelPlayerPanel) return;
    const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(r.url)}&show_text=false&width=360`;
    const prod = r.productId ? DATA.products.find(p => p.id === r.productId) : null;

    reelPlayerPanel.hidden = false;
    reelPlayerPanel.innerHTML = `
      <div class="reel-player-grid">
        <div class="reel-embed-wrap">
          <iframe src="${embedUrl}" title="${r.title}" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" allowfullscreen></iframe>
        </div>
        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="detail-top-bar">
            <span class="pill-badge">ريلز فيسبوك · ${r.views} مشاهدة</span>
            <button type="button" class="btn btn-ghost btn-sm" id="close-reel-player">إغلاق ×</button>
          </div>
          <h3 class="detail-title">${r.title}</h3>
          <p class="product-sub" style="font-size:0.9rem">
            التفاعلات الظاهرة: ${r.reactions} · التعليقات: ${r.comments}${r.date ? " · " + r.date : ""}
          </p>
          <p class="detail-desc">${r.caption}</p>
          <div class="honesty-note" style="margin:0">
            <span>إذا منع المتصفح أو فيسبوك تشغيل المقطع المضمّن محلياً، اضغط على زر «مشاهدة على فيسبوك ↗» أدناه لفتحه مباشرة على المنصة الرسمية.</span>
          </div>
          <div class="detail-actions">
            <a class="btn btn-primary" href="${r.url}" target="_blank" rel="noopener">مشاهدة على فيسبوك ↗</a>
            ${prod ? `<button type="button" class="btn btn-outline" id="reel-goto-product">عرض تفاصيل المنتج في الكتالوج</button>` : ""}
          </div>
        </div>
      </div>
    `;
    el("close-reel-player").addEventListener("click", () => {
      reelPlayerPanel.hidden = true;
      reelPlayerPanel.innerHTML = "";
    });
    if (prod) {
      el("reel-goto-product").addEventListener("click", () => {
        openDetail(prod.id, true);
      });
    }
    reelPlayerPanel.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
  }

  function renderReels() {
    if (!reelsGrid) return;
    const list = DATA.reels.filter(r => activeReelCategory === "all" || r.category === activeReelCategory);
    reelsGrid.innerHTML = list.map((r, idx) => `
      <article class="reel-card saql-reveal" style="--card-accent:${r.accent};--float-delay:${(idx % 4) * -1.2}s;--sheen-delay:${(idx % 5) * 1.4}s;--rev-delay:${(idx % 4) * 60}ms">
        <div class="reel-media saql-tilt" data-play-reel="${r.id}" role="button" tabindex="0" aria-label="تشغيل فيديو ${r.title}">
          <span class="card-badge">${r.views} مشاهدة</span>
          <img data-saql-view="${r.view}" src="generated/${r.view}.png" alt="${r.title}" loading="lazy">
          <span class="reel-play-btn" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"></path></svg>
          </span>
          <span class="reel-stats-pill">♥ ${r.reactions} · 💬 ${r.comments}</span>
        </div>
        <div class="reel-body">
          <h3 class="reel-title">${r.title}</h3>
          <p class="reel-caption">${r.caption}</p>
          <div class="reel-actions">
            <button type="button" class="btn btn-primary btn-sm" id="play-reel-${r.id}" data-play-reel="${r.id}">تشغيل الفيديو</button>
            <a class="btn btn-ghost btn-sm" href="${r.url}" target="_blank" rel="noopener" aria-label="فتح ${r.title} على فيسبوك">فيسبوك ↗</a>
          </div>
        </div>
      </article>
    `).join("");

    reelsGrid.querySelectorAll("[data-play-reel]").forEach(node => {
      node.addEventListener("click", () => openReelPlayer(node.dataset.playReel));
      if (node.getAttribute("role") === "button") {
        node.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openReelPlayer(node.dataset.playReel); }
        });
      }
    });
    bindTiltAndReveal(reelsGrid);
  }

  // --- SAQL Motion: Pointer-Tracked 3D Tilt + Softbox Glare + Scroll Reveal ---
  let revealObserver = null;
  if (!reducedMotion && "IntersectionObserver" in window) {
    revealObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      }
    }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });
  }

  function bindTiltAndReveal(scope) {
    scope.querySelectorAll(".saql-reveal").forEach(elNode => {
      if (reducedMotion || !revealObserver) {
        elNode.classList.add("is-visible");
      } else {
        revealObserver.observe(elNode);
      }
    });
    if (reducedMotion) return;
    scope.querySelectorAll(".saql-tilt").forEach(box => {
      if (box.dataset.tiltBound) return;
      box.dataset.tiltBound = "1";
      box.addEventListener("pointermove", (e) => {
        if (e.pointerType === "touch") return;
        const r = box.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        const ry = (px - 0.5) * 14;
        const rx = (0.5 - py) * 12;
        box.style.setProperty("--rx", rx.toFixed(2) + "deg");
        box.style.setProperty("--ry", ry.toFixed(2) + "deg");
        box.style.setProperty("--sx", (-ry * 0.8).toFixed(1) + "px");
        box.style.setProperty("--gx", (px * 100).toFixed(1) + "%");
        box.style.setProperty("--gy", (py * 100).toFixed(1) + "%");
        box.style.setProperty("--glare", "1");
      });
      box.addEventListener("pointerleave", () => {
        box.style.setProperty("--rx", "0deg");
        box.style.setProperty("--ry", "0deg");
        box.style.setProperty("--sx", "0px");
        box.style.setProperty("--glare", "0");
      });
    });
  }

  function flyToCart(sourceImg) {
    if (reducedMotion || !sourceImg) return;
    const cartBtn = el("header-cart-btn");
    if (!cartBtn) return;
    const sRect = sourceImg.getBoundingClientRect();
    const tRect = cartBtn.getBoundingClientRect();
    if (!sRect.width || !sRect.height) return;
    const ghost = document.createElement("img");
    ghost.src = sourceImg.currentSrc || sourceImg.src;
    ghost.className = "fly-thumb";
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.left = sRect.left + "px";
    ghost.style.top = sRect.top + "px";
    ghost.style.width = sRect.width + "px";
    ghost.style.height = sRect.height + "px";
    document.body.appendChild(ghost);
    const dx = (tRect.left + tRect.width / 2) - (sRect.left + sRect.width / 2);
    const dy = (tRect.top + tRect.height / 2) - (sRect.top + sRect.height / 2);
    requestAnimationFrame(() => {
      ghost.style.transform = `translate(${dx}px, ${dy}px) scale(0.16) rotate(-14deg)`;
      ghost.style.opacity = "0.2";
    });
    const cleanup = () => {
      ghost.remove();
      cartBtn.classList.remove("pulse");
      void cartBtn.offsetWidth;
      cartBtn.classList.add("pulse");
    };
    setTimeout(cleanup, 640);
  }

  function openDetail(productId, scroll) {
    const p = DATA.products.find(x => x.id === productId);
    if (!p) return;
    selectedProductId = productId;
    let activeOption = p.options?.[0] || "استفسار قياسي";

    const pyramidHtml = p.notes?.top ? `
      <div class="pyramid-grid">
        <div class="pyramid-box"><h4>المقدمة</h4><p>${p.notes.top.join(" · ")}</p></div>
        <div class="pyramid-box"><h4>القلب</h4><p>${p.notes.heart.join(" · ")}</p></div>
        <div class="pyramid-box"><h4>القاعدة</h4><p>${p.notes.base.join(" · ")}</p></div>
      </div>
    ` : p.notes?.blend ? `
      <div class="product-notes">${p.notes.blend.map(n => `<span class="note-tag" style="font-size:0.84rem;padding:4px 12px">${n}</span>`).join("")}</div>
    ` : "";

    const specsHtml = p.specs?.length ? `
      <table class="specs-table" aria-label="مواصفات المنتج الموثقة">
        <tbody>
          ${p.specs.map(s => `<tr><th>${s.k}</th><td>${s.v}</td></tr>`).join("")}
        </tbody>
      </table>
    ` : "";

    const waText = encodeURIComponent(
      `السلام عليكم ورحمة الله وبركاته،\nأرغب بالاستفسار / الطلب من الزريقي للعطور والبخور:\n• المنتج: ${p.name}\n• الخيار: ${activeOption}\n• السعر الموضح بالموقع: ${p.priceText}\nيرجى تأكيد السعر والتوفر وطريقة الدفع.`
    );

    detailPanel.hidden = false;
    detailPanel.style.setProperty("--detail-accent", p.accent);
    detailPanel.innerHTML = `
      <div class="detail-grid">
        <div class="detail-media-col">
          <img data-saql-view="${p.view}" src="generated/${p.view}.png" alt="${p.name}">
          <button type="button" class="btn btn-outline btn-sm" id="detail-view-3d">معاينة تفاعلية ثلاثية الأبعاد ↑</button>
        </div>
        <div class="detail-content-col">
          <div class="detail-top-bar">
            <span class="pill-badge">${p.categoryLabel} · ${p.badge}</span>
            <button type="button" class="btn btn-ghost btn-sm" id="detail-close" aria-label="إغلاق تفاصيل المنتج">إغلاق ×</button>
          </div>
          <h3 class="detail-title">${p.name}</h3>
          <p class="product-sub" style="font-size:0.95rem">${p.subtitle}</p>
          <p class="detail-desc">${p.description}</p>
          ${pyramidHtml}
          ${specsHtml}
          <div class="field">
            <label>الخيار / نوع الطلب (حسب المتاح بالصفحة):</label>
            <div class="option-pills" id="detail-options">
              ${(p.options || ["استفسار قياسي"]).map((opt, idx) => `
                <button type="button" class="option-pill ${idx === 0 ? "active" : ""}" data-opt="${opt}">${opt}</button>
              `).join("")}
            </div>
          </div>
          <div class="detail-price-box">
            <strong>${p.priceText}</strong>
            ${p.priceNote ? `<small>${p.priceNote}</small>` : `<small>الدفع وتأكيد السعر النهائي عبر واتساب المتجر الرسمي <span class="ltr">${DATA.brand.primaryWhatsAppDisplay}</span></small>`}
          </div>
          <div class="detail-actions">
            <button type="button" class="btn btn-primary" id="detail-add-cart">أضف إلى سلة الطلب</button>
            <a class="btn btn-wa" id="detail-wa-direct" href="https://wa.me/${DATA.brand.primaryWhatsApp}?text=${waText}" target="_blank" rel="noopener">اطلب مباشرة عبر واتساب</a>
            <a class="btn btn-ghost btn-sm" href="${p.sourcePost}" target="_blank" rel="noopener">مصدر فيسبوك ↗</a>
          </div>
        </div>
      </div>
    `;

    el("detail-close").addEventListener("click", () => {
      detailPanel.hidden = true;
      selectedProductId = null;
      if (location.hash.startsWith("#product=")) history.replaceState(null, "", "#catalog");
    });

    el("detail-view-3d").addEventListener("click", () => previewProductOnStage(p));

    detailPanel.querySelectorAll(".option-pill").forEach(btn => {
      btn.addEventListener("click", () => {
        activeOption = btn.dataset.opt;
        detailPanel.querySelectorAll(".option-pill").forEach(x => x.classList.toggle("active", x === btn));
        const msg = encodeURIComponent(
          `السلام عليكم ورحمة الله وبركاته،\nأرغب بالاستفسار / الطلب من الزريقي للعطور والبخور:\n• المنتج: ${p.name}\n• الخيار: ${activeOption}\n• السعر الموضح بالموقع: ${p.priceText}\nيرجى تأكيد السعر والتوفر وطريقة الدفع.`
        );
        el("detail-wa-direct").href = `https://wa.me/${DATA.brand.primaryWhatsApp}?text=${msg}`;
      });
    });

    el("detail-add-cart").addEventListener("click", () => addToCart(p, activeOption, detailPanel.querySelector(".detail-media-col img")));
    detailPanel.querySelector(".detail-media-col")?.classList.add("saql-tilt");
    bindTiltAndReveal(detailPanel);

    if (scroll) {
      history.replaceState(null, "", `#product=${encodeURIComponent(p.id)}`);
      detailPanel.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
    }
  }

  function renderBranches() {
    branchesGrid.innerHTML = DATA.brand.branches.map(b => `
      <article class="branch-card">
        <h3>${b.name}</h3>
        <p>${b.address}</p>
        <div class="phone-list">
          ${b.phones.map(ph => `<a class="phone-chip" href="tel:${ph}">${ph}</a>`).join("")}
        </div>
      </article>
    `).join("");
  }

  // --- Cart Logic ---
  function addToCart(product, option, sourceImg) {
    const key = `${product.id}__${option}`;
    const existing = cart.find(it => it.key === key);
    if (existing) {
      existing.qty += 1;
    } else {
      cart.push({
        key,
        id: product.id,
        view: product.view,
        name: product.name,
        option,
        priceText: product.priceText,
        qty: 1
      });
    }
    saveCart();
    renderCart();
    flyToCart(sourceImg);
    showToast(`تمت إضافة «${product.name}» إلى سلة الطلب`);
  }

  function buildOrderMessage() {
    const branch = orderBranchEl.value;
    const city = orderCityEl.value;
    const note = orderNoteEl.value.trim();
    if (!cart.length) {
      return `السلام عليكم ورحمة الله وبركاته،\nأرغب في الاستفسار عن منتجات الزريقي للعطور والبخور والأسعار وطريقة الدفع.\nالمدينة / المحافظة: ${city}\nالاستلام المفضل: ${branch}${note ? "\nملاحظات: " + note : ""}`;
    }
    const lines = cart.map((it, idx) =>
      `${idx + 1}. ${it.name} — (${it.option}) × ${it.qty}\n   الحالة السعرية: ${it.priceText}`
    );
    return [
      "السلام عليكم ورحمة الله وبركاته،",
      "أرغب بتأكيد الطلب / الاستفسار من موقع الزريقي للعطور و البخور:",
      "",
      ...lines,
      "",
      `الاستلام / الفرع المفضل: ${branch}`,
      `المدينة / المحافظة: ${city}`,
      note ? `ملاحظات: ${note}` : null,
      "يرجى تأكيد الأسعار النهائية والتوفر وطريقة الدفع والتوصيل."
    ].filter(Boolean).join("\n");
  }

  function updateWaLinks() {
    const encoded = encodeURIComponent(buildOrderMessage());
    sendWaPrimary.href = `https://wa.me/${DATA.brand.primaryWhatsApp}?text=${encoded}`;
    sendWaSecondary.href = `https://wa.me/${DATA.brand.secondaryWhatsApp}?text=${encoded}`;
  }

  function renderCart() {
    const totalQty = cart.reduce((s, it) => s + it.qty, 0);
    cartCountEl.textContent = String(totalQty);
    cartSummaryCountEl.textContent = `عدد القطع المختارة: ${totalQty} (${cart.length} صنف)`;

    if (!cart.length) {
      cartItemsEl.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 12px">سلة الطلب فارغة حالياً.</p>
          <a class="btn btn-outline btn-sm" href="#catalog">تصفّح الكتالوج وأضف منتجاتك</a>
        </div>
      `;
      cartPriceStatusEl.textContent = "التسعير النهائي والدفع عبر واتساب";
      updateWaLinks();
      return;
    }

    const hasCited = cart.some(it => it.id === "rannat-khalkhal" || it.id === "bottle-764" || it.id === "bottle-765");
    cartPriceStatusEl.textContent = hasCited
      ? "يشمل أصنافاً ورد لها رقم بتعليق فيسبوك دون عملة محددة — يرجى التأكيد عبر واتساب"
      : "السعر الإجمالي يؤكَّد مباشرة عبر واتساب المتجر";

    cartItemsEl.innerHTML = cart.map(it => `
      <div class="cart-item" data-key="${it.key}">
        <img data-saql-view="${it.view}" src="generated/${it.view}.png" alt="${it.name}">
        <div>
          <h4>${it.name}</h4>
          <div class="meta">${it.option}</div>
          <div class="price-tag">${it.priceText}</div>
        </div>
        <div class="qty-controls">
          <button type="button" class="qty-btn" data-dec="${it.key}" aria-label="إنقاص كمية ${it.name}">−</button>
          <span class="qty-val">${it.qty}</span>
          <button type="button" class="qty-btn" data-inc="${it.key}" aria-label="زيادة كمية ${it.name}">+</button>
          <button type="button" class="remove-btn" data-rem="${it.key}" aria-label="حذف ${it.name}">حذف</button>
        </div>
      </div>
    `).join("");

    cartItemsEl.querySelectorAll("[data-inc]").forEach(btn => {
      btn.addEventListener("click", () => {
        const it = cart.find(x => x.key === btn.dataset.inc);
        if (it) { it.qty += 1; saveCart(); renderCart(); }
      });
    });
    cartItemsEl.querySelectorAll("[data-dec]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = cart.findIndex(x => x.key === btn.dataset.dec);
        if (idx >= 0) {
          if (cart[idx].qty > 1) cart[idx].qty -= 1;
          else cart.splice(idx, 1);
          saveCart(); renderCart();
        }
      });
    });
    cartItemsEl.querySelectorAll("[data-rem]").forEach(btn => {
      btn.addEventListener("click", () => {
        cart = cart.filter(x => x.key !== btn.dataset.rem);
        saveCart(); renderCart();
      });
    });

    updateWaLinks();
  }

  orderBranchEl.addEventListener("change", updateWaLinks);
  orderCityEl.addEventListener("change", updateWaLinks);
  orderNoteEl.addEventListener("input", updateWaLinks);

  clearCartBtn.addEventListener("click", () => {
    cart = [];
    saveCart();
    renderCart();
  });

  copyOrderBtn.addEventListener("click", async () => {
    const txt = buildOrderMessage();
    try {
      await navigator.clipboard.writeText(txt);
      showToast("تم نسخ نص الطلب جاهزاً للصق في واتساب");
    } catch {
      showToast("يمكنك الضغط على زر الإرسال عبر واتساب مباشرة");
    }
  });

  catalogSearch.addEventListener("input", () => {
    searchQuery = catalogSearch.value;
    renderCatalog();
  });

  // Mobile nav
  menuToggle.addEventListener("click", () => {
    const open = mobileNav.classList.toggle("open");
    menuToggle.setAttribute("aria-expanded", open ? "true" : "false");
  });
  mobileNav.querySelectorAll("a").forEach(a => {
    a.addEventListener("click", () => {
      mobileNav.classList.remove("open");
      menuToggle.setAttribute("aria-expanded", "false");
    });
  });

  // Hash routing (supports shareable #product=<id> & back/forward)
  function syncFromHash() {
    const h = decodeURIComponent(location.hash || "");
    if (h.startsWith("#product=")) {
      const pid = h.slice("#product=".length);
      if (DATA.products.some(p => p.id === pid)) {
        openDetail(pid, false);
      }
    }
    const navId = h.startsWith("#product=") ? "catalog" : (h.slice(1) || "home");
    document.querySelectorAll(".main-nav .nav-link").forEach(a => {
      a.classList.toggle("active", a.dataset.nav === navId);
    });
  }
  window.addEventListener("hashchange", syncFromHash);

  // Boot
  renderPresets();
  renderFilterTabs();
  renderCatalog();
  renderReelTabs();
  renderReels();
  renderBranches();
  renderCart();
  document.querySelector(".heritage-crest")?.classList.add("saql-tilt");
  bindTiltAndReveal(document);
  initWebGL();
  syncFromHash();
})();
