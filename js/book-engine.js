/* ============================================================
   HEIRLOOM 3D BOOK ENGINE
   - Exact auto-pagination (zero scrollbars on paper)
   - Unified 3D hardcover opening & closing
   - Real-time interactive 3D drag-to-turn & click page flip
   - Dynamic curved specular light & cast shadows
   - Dynamic paper stack thickness & silk ribbon bookmark
   - Ambient warm lamp dust motes
   ============================================================ */

(() => {
  const DATA = window.BOOK_DATA;
  const AUDIO = window.bookAudio;

  const STORAGE = {
    bookmark: "zuzu_heirloom_bookmark_v1"
  };

  // DOM References
  const bookScene = document.getElementById("book-scene");
  const bookAssembly = document.getElementById("book-assembly");
  const frontCoverLeaf = document.getElementById("front-cover-leaf");
  const coverOuter = document.getElementById("cover-outer");
  const coverBookmarkPill = document.getElementById("cover-bookmark-pill");

  const leftBasePage = document.getElementById("left-base-page");
  const rightBasePage = document.getElementById("right-base-page");
  const leftPageHost = document.getElementById("left-page-host");
  const rightPageHost = document.getElementById("right-page-host");
  const castShadowLeft = document.getElementById("cast-shadow-left");
  const castShadowRight = document.getElementById("cast-shadow-right");
  const cornerLeft = document.getElementById("corner-left");
  const cornerRight = document.getElementById("corner-right");

  const flipLeaf = document.getElementById("flip-leaf");
  const flipFrontHost = document.getElementById("flip-front-host");
  const flipBackHost = document.getElementById("flip-back-host");
  const flipFrontLight = document.getElementById("flip-front-light");
  const flipBackLight = document.getElementById("flip-back-light");

  const silkRibbon = document.getElementById("silk-ribbon");
  const measurer = document.getElementById("pagination-measurer");

  const btnCover = document.getElementById("btn-cover");
  const btnPrev = document.getElementById("btn-prev");
  const btnNext = document.getElementById("btn-next");
  const btnChapters = document.getElementById("btn-chapters");
  const pageCounter = document.getElementById("page-counter");

  const chaptersDrawer = document.getElementById("chapters-drawer");
  const chaptersList = document.getElementById("chapters-list");
  const drawerClose = document.getElementById("drawer-close");

  const photoLightbox = document.getElementById("photo-lightbox");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxClose = document.getElementById("lightbox-close");

  // Book State
  let bookState = "closed"; // closed | opening | open | closing
  let isMobile = window.innerWidth <= 860;
  let bookPages = [];
  let chapterStartPages = [];
  let currentSpread = 0; // On desktop: spread index (pages 2*i and 2*i+1). On mobile: single page index.
  let savedBookmarkPage = loadNumber(STORAGE.bookmark, 0);
  let totalNumberedPages = 0;

  // Active 3D Flip State
  const flip = {
    active: false,
    dragging: false,
    pendingSwipe: false,
    dir: 1, // 1 = forward (right->left), -1 = backward (left->right)
    progress: 0, // 0 = flat right, 1 = flat left
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocity: 0,
    moved: false,
    targetSpread: 0,
    rafId: null
  };

  /* ============================================================
     HELPERS & STORAGE
     ============================================================ */
  function loadString(key, fallback) {
    try {
      const val = localStorage.getItem(key);
      return val !== null ? val : fallback;
    } catch {
      return fallback;
    }
  }

  function loadNumber(key, fallback) {
    const raw = loadString(key, "");
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  function saveValue(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {}
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function getMaxSpread() {
    if (isMobile) return Math.max(0, bookPages.length - 1);
    return Math.max(0, Math.ceil(bookPages.length / 2) - 1);
  }

  /* ============================================================
     POPULATE COVER METADATA & PREFERENCES
     ============================================================ */
  function initCoverMetadata() {
    document.getElementById("cover-title").textContent = DATA.bookInfo.title;
    const subEl = document.getElementById("cover-subtitle");
    if (subEl) subEl.textContent = DATA.bookInfo.subtitle;
    document.getElementById("cover-author").textContent = DATA.bookInfo.author;
    const exLbl = document.getElementById("ex-libris-label");
    if (exLbl) exLbl.textContent = DATA.bookInfo.exLibris || "Ex Libris";
    const exName = document.getElementById("ex-libris-name");
    if (exName) exName.textContent = DATA.bookInfo.dedication || "Pentru Deea";
    AUDIO.setEnabled(true);
  }

  /* ============================================================
     REAL-BOOK AUTO-PAGINATION ENGINE
     Measures live page geometry so text flows cleanly like print
     ============================================================ */
  function getMeasurerMetrics() {
    // Use un-transformed layout dimensions so 3D cover tilt never skews pagination metrics
    const pageW = Math.max(240, rightBasePage.offsetWidth || (isMobile ? 340 : 480));
    const pageH = Math.max(360, rightBasePage.offsetHeight || 580);
    const padTop = isMobile ? 22 : 26;
    const padBottom = isMobile ? 18 : 24;
    const padLeft = isMobile ? 28 : 44;
    const padRight = isMobile ? 24 : 34;

    const innerW = pageW - padLeft - padRight;
    // Folio (20 + 10) + 8px descender breathing room = 38px (running head removed)
    const availableProseH = pageH - padTop - padBottom - 38;
    return { innerW, availableProseH };
  }

  function setupMeasurer(innerW) {
    measurer.style.width = `${innerW}px`;
    measurer.innerHTML = "";
  }

  function measureChapterHeaderHeight(title) {
    measurer.innerHTML = `
      <div class="chapter-header">
        <h2 class="chapter-title">${escapeHtml(title)}</h2>
      </div>
    `;
    const el = measurer.firstElementChild;
    const style = window.getComputedStyle(el);
    return el.getBoundingClientRect().height + parseFloat(style.marginBottom || "16");
  }

  function renderProseMeasureHtml(items) {
    return `<div class="page-prose">${items
      .map((item) => {
        const cls = item.dropcap ? "has-dropcap" : item.indent ? "indent" : "";
        return `<p class="${cls}">${escapeHtml(item.text)}</p>`;
      })
      .join("")}</div>`;
  }

  function measureItemsHeight(items) {
    measurer.innerHTML = renderProseMeasureHtml(items);
    return measurer.firstElementChild.getBoundingClientRect().height;
  }

  function paginateBook() {
    isMobile = window.innerWidth <= 860;
    const { innerW, availableProseH } = getMeasurerMetrics();
    setupMeasurer(innerW);

    const newPages = [];
    const newChapterStarts = [];

    if (!isMobile) {
      newPages.push({ type: "endpaper" });
      newPages.push({ type: "title" });
    } else {
      newPages.push({ type: "title" });
    }

    let printedPageNum = 1;

    DATA.chapters.forEach((chapter, chapterIdx) => {
      newChapterStarts[chapterIdx] = newPages.length;

      const rawParagraphs = chapter.body
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);

      let isChapterStart = true;
      let headerH = measureChapterHeaderHeight(chapter.title);
      let maxH = Math.max(120, availableProseH - headerH - 4);
      let currentItems = [];
      let isFirstParagraphOfChapter = true;

      const flushPage = () => {
        newPages.push({
          type: "chapter",
          chapterIdx,
          chapterTitle: chapter.title,
          isChapterStart,
          items: currentItems,
          pageNumber: printedPageNum++
        });
        currentItems = [];
        isChapterStart = false;
        maxH = Math.max(140, availableProseH - 4);
      };

      for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
        let remainingText = rawParagraphs[pIdx];
        let isContinuation = false;

        while (remainingText.length > 0) {
          const itemSpec = {
            text: remainingText,
            dropcap: isFirstParagraphOfChapter && !isContinuation,
            indent: !isFirstParagraphOfChapter && !isContinuation && !/^\d+\./.test(remainingText)
          };

          const candidate = [...currentItems, itemSpec];
          if (measureItemsHeight(candidate) <= maxH) {
            currentItems.push(itemSpec);
            remainingText = "";
            isFirstParagraphOfChapter = false;
          } else {
            // Binary search exact word split that fits cleanly
            const words = remainingText.split(/\s+/);
            let low = 1;
            let high = words.length - 1;
            let bestFit = 0;

            while (low <= high) {
              const mid = (low + high) >> 1;
              const sliceText = words.slice(0, mid).join(" ");
              const testSpec = { ...itemSpec, text: sliceText };
              if (measureItemsHeight([...currentItems, testSpec]) <= maxH) {
                bestFit = mid;
                low = mid + 1;
              } else {
                high = mid - 1;
              }
            }

            if (bestFit === 0) {
              // Nothing fits on current page; if current page already has content, flush it and retry on fresh page
              if (currentItems.length > 0) {
                flushPage();
              } else {
                // Fallback: force at least a few words to prevent infinite loop
                const forceWords = words.slice(0, Math.min(8, words.length)).join(" ");
                currentItems.push({ ...itemSpec, text: forceWords });
                remainingText = words.slice(Math.min(8, words.length)).join(" ");
                isFirstParagraphOfChapter = false;
                isContinuation = true;
                flushPage();
              }
            } else {
              const fitText = words.slice(0, bestFit).join(" ");
              currentItems.push({ ...itemSpec, text: fitText });
              remainingText = words.slice(bestFit).join(" ");
              isFirstParagraphOfChapter = false;
              isContinuation = true;
              flushPage();
            }
          }
        }
      }

      if (currentItems.length > 0) {
        flushPage();
      }
    });

    totalNumberedPages = printedPageNum - 1;

    // Closing poetic page
    newPages.push({ type: "closing" });

    // Ensure even page count on desktop so back cover endpaper completes the last spread
    if (!isMobile && newPages.length % 2 !== 0) {
      newPages.push({ type: "back-endpaper" });
    }

    bookPages = newPages;
    chapterStartPages = newChapterStarts;

    // Clamp currentSpread and savedBookmarkPage cleanly
    const maxSpread = getMaxSpread();
    currentSpread = clamp(currentSpread, 0, maxSpread);
    savedBookmarkPage = clamp(savedBookmarkPage, 0, bookPages.length - 1);

    updateCoverBookmarkPill();
    buildChaptersDrawer();
    renderCurrentSpread();
  }

  /* ============================================================
     PAGE HTML RENDERERS
     ============================================================ */
  function lilySvgMarkup() {
    return `
      <svg class="flyleaf-lily" viewBox="0 0 120 76" aria-hidden="true">
        <g fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent-cap)">
          <path d="M60 66 C60 46 60 32 60 12"/>
          <path d="M60 44 C46 36 36 22 38 10 C48 14 57 26 60 40"/>
          <path d="M60 44 C74 36 84 22 82 10 C72 14 63 26 60 40"/>
          <path d="M60 46 C44 46 28 38 20 26 C34 26 48 34 60 44"/>
          <path d="M60 46 C76 46 92 38 100 26 C86 26 72 34 60 44"/>
          <path d="M60 38 C53 26 53 16 60 6 C67 16 67 26 60 38"/>
          <path d="M60 40 C55 30 51 24 48 20" stroke-width="0.9"/>
          <path d="M60 40 C65 30 69 24 72 20" stroke-width="0.9"/>
          <circle cx="47.5" cy="19.5" r="1.4" fill="currentColor"/>
          <circle cx="72.5" cy="19.5" r="1.4" fill="currentColor"/>
          <circle cx="60" cy="14" r="1.4" fill="currentColor"/>
          <path d="M36 62 Q48 56 60 62 Q72 56 84 62" stroke-width="0.95" opacity="0.7"/>
        </g>
      </svg>
    `;
  }

  function renderPageMarkup(page, side) {
    if (!page) return "";

    if (page.type === "endpaper") {
      return `
        <div class="page-special-endpaper">
          <div class="endpaper-marble"></div>
        </div>
      `;
    }

    if (page.type === "back-endpaper") {
      return `
        <div class="page-special-endpaper">
          <div class="endpaper-marble"></div>
        </div>
      `;
    }

    if (page.type === "title") {
      return `
        <div class="page-special-title">
          <div class="flyleaf-center">
            ${lilySvgMarkup()}
            <h2 class="flyleaf-title">${escapeHtml(DATA.bookInfo.title)}</h2>
          </div>
          <div class="flyleaf-bottom">
            <span class="flyleaf-author">— ${escapeHtml(DATA.bookInfo.author)}</span>
          </div>
        </div>
      `;
    }

    if (page.type === "closing") {
      const ks = DATA.keepsake || { caption: "", photos: [] };
      const photosHtml = (ks.photos || [])
        .map((ph, idx) => `
          <button type="button" class="keepsake-photo keepsake-photo-${idx}" data-photo-src="${escapeHtml(ph.src)}" aria-label="${escapeHtml(ph.alt || "Deschide poza")}">
            <img src="${escapeHtml(ph.src)}" alt="${escapeHtml(ph.alt || "")}" loading="eager" />
          </button>
        `)
        .join("");
      return `
        <div class="page-special-closing page-keepsake">
          <p class="keepsake-caption">${escapeHtml(ks.caption || "")}</p>
          <div class="keepsake-gallery">${photosHtml}</div>
        </div>
      `;
    }

    // Standard printed chapter page
    const headerMarkup = page.isChapterStart
      ? `
        <div class="chapter-header">
          <h2 class="chapter-title">${escapeHtml(page.chapterTitle)}</h2>
        </div>
      `
      : "";

    const paragraphsMarkup = page.items
      .map((item) => {
        const cls = item.dropcap ? "has-dropcap" : item.indent ? "indent" : "";
        return `<p class="${cls}">${escapeHtml(item.text)}</p>`;
      })
      .join("");

    return `
      ${headerMarkup}
      <div class="page-prose">${paragraphsMarkup}</div>
      <div class="page-folio">${page.pageNumber}</div>
    `;
  }

  function setPageHost(hostEl, page, side) {
    hostEl.innerHTML = renderPageMarkup(page, side);
    const surface = hostEl.closest(".paper-surface");
    if (surface) {
      const isEndpaper = page && (page.type === "endpaper" || page.type === "back-endpaper");
      surface.classList.toggle("is-endpaper-surface", Boolean(isEndpaper));
    }
  }

  /* ============================================================
     SPREAD RENDERING, DYNAMIC STACK THICKNESS & UI UPDATES
     ============================================================ */
  function getSpreadPages(spreadIdx) {
    if (isMobile) {
      return { left: null, right: bookPages[spreadIdx] || null };
    }
    return {
      left: bookPages[spreadIdx * 2] || null,
      right: bookPages[spreadIdx * 2 + 1] || null
    };
  }

  function updatePageStacks() {
    const maxSpread = Math.max(1, getMaxSpread());
    const ratio = clamp(currentSpread / maxSpread, 0, 1);
    const leftPx = Math.round(3 + ratio * 12);
    const rightPx = Math.round(15 - ratio * 12);
    bookAssembly.style.setProperty("--left-stack-px", `${leftPx}px`);
    bookAssembly.style.setProperty("--right-stack-px", `${rightPx}px`);
  }

  function updateNavigationUI() {
    const maxSpread = getMaxSpread();

    if (bookState === "closed") {
      btnCover.disabled = true;
      btnPrev.disabled = true;
      btnNext.disabled = false;
      pageCounter.textContent = "Copertă";
      return;
    }

    btnCover.disabled = false;
    btnPrev.disabled = false; // Pressing prev on spread 0 smoothly closes cover
    btnNext.disabled = currentSpread >= maxSpread;

    cornerLeft.classList.toggle("disabled", false);
    cornerRight.classList.toggle("disabled", currentSpread >= maxSpread);

    const { left, right } = getSpreadPages(currentSpread);
    if (isMobile) {
      if (right && right.type === "title") {
        pageCounter.textContent = "Titlu";
      } else if (right && right.type === "closing") {
        pageCounter.textContent = "Pentru tine";
      } else if (right && right.pageNumber) {
        pageCounter.textContent = `pag. ${right.pageNumber} / ${DATA.displayTotalPages}`;
      }
    } else {
      const nums = [];
      if (left && left.pageNumber) nums.push(left.pageNumber);
      if (right && right.pageNumber) nums.push(right.pageNumber);

      if (nums.length === 2) {
        pageCounter.textContent = `pag. ${nums[0]}–${nums[1]} / ${DATA.displayTotalPages}`;
      } else if (nums.length === 1) {
        pageCounter.textContent = `pag. ${nums[0]} / ${DATA.displayTotalPages}`;
      } else if (right && right.type === "title") {
        pageCounter.textContent = "Pagină de titlu";
      } else {
        pageCounter.textContent = "Pentru tine";
      }
    }

    // Highlight silk ribbon if current spread contains saved bookmark
    const activeStartIdx = isMobile ? currentSpread : currentSpread * 2;
    const activeEndIdx = isMobile ? currentSpread : currentSpread * 2 + 1;
    const hasBookmarkHere =
      savedBookmarkPage > 0 &&
      savedBookmarkPage >= activeStartIdx &&
      savedBookmarkPage <= activeEndIdx;
    silkRibbon.classList.toggle("bookmarked", hasBookmarkHere);
  }

  function renderCurrentSpread() {
    const { left, right } = getSpreadPages(currentSpread);
    if (!isMobile) setPageHost(leftPageHost, left, "left");
    setPageHost(rightPageHost, right, "right");
    updatePageStacks();
    updateNavigationUI();
    highlightCurrentChapterInDrawer();
  }

  function saveCurrentBookmark(explicit = false) {
    const { left, right } = getSpreadPages(currentSpread);
    let targetIdx = isMobile ? currentSpread : currentSpread * 2;
    if (!isMobile && (!left || !left.pageNumber) && right && right.pageNumber) {
      targetIdx = currentSpread * 2 + 1;
    }
    savedBookmarkPage = targetIdx;
    saveValue(STORAGE.bookmark, targetIdx);
    updateCoverBookmarkPill();
    updateNavigationUI();
    if (explicit) AUDIO.playPaperRustle();
  }

  function updateCoverBookmarkPill() {
    const p = bookPages[savedBookmarkPage];
    if (p && p.pageNumber) {
      coverBookmarkPill.style.display = "inline-block";
      coverBookmarkPill.textContent = `Semn de carte · pagina ${p.pageNumber}`;
    } else {
      coverBookmarkPill.style.display = "none";
    }
  }

  /* ============================================================
     CHAPTERS DRAWER
     ============================================================ */
  function buildChaptersDrawer() {
    chaptersList.innerHTML = "";
    DATA.chapters.forEach((ch, idx) => {
      const pageIdx = chapterStartPages[idx];
      const pageObj = bookPages[pageIdx];
      const btn = document.createElement("button");
      btn.className = "chapter-item-btn";
      btn.dataset.chapterIdx = String(idx);
      btn.innerHTML = `
        <span>${escapeHtml(ch.title)}</span>
        <span class="chapter-item-page">pag. ${pageObj ? pageObj.pageNumber : idx + 1}</span>
      `;
      btn.addEventListener("click", () => {
        toggleDrawer(false);
        jumpToPageIndex(pageIdx);
      });
      chaptersList.appendChild(btn);
    });
    highlightCurrentChapterInDrawer();
  }

  function highlightCurrentChapterInDrawer() {
    const { left, right } = getSpreadPages(currentSpread);
    const activeChapters = new Set();
    if (left && typeof left.chapterIdx === "number") activeChapters.add(left.chapterIdx);
    if (right && typeof right.chapterIdx === "number") activeChapters.add(right.chapterIdx);

    chaptersList.querySelectorAll(".chapter-item-btn").forEach((btn) => {
      const idx = parseInt(btn.dataset.chapterIdx, 10);
      btn.classList.toggle("current", activeChapters.has(idx));
    });
  }

  function toggleDrawer(force) {
    const open = typeof force === "boolean" ? force : !chaptersDrawer.classList.contains("visible");
    if (open) highlightCurrentChapterInDrawer();
    chaptersDrawer.classList.toggle("visible", open);
  }

  function jumpToPageIndex(pageIdx) {
    const targetSpread = isMobile ? pageIdx : Math.floor(pageIdx / 2);
    const clamped = clamp(targetSpread, 0, getMaxSpread());

    if (bookState === "closed") {
      openBookToSpread(clamped);
      return;
    }

    if (bookState !== "open" || flip.active || clamped === currentSpread) return;

    const dir = clamped > currentSpread ? 1 : -1;
    animateFlipToSpread(clamped, dir);
  }

  /* ============================================================
     3D HARDCOVER OPENING & CLOSING
     ============================================================ */
  function openBookToSpread(targetSpreadOverride = null) {
    if (bookState !== "closed") return;
    toggleDrawer(false);

    if (targetSpreadOverride !== null) {
      currentSpread = clamp(targetSpreadOverride, 0, getMaxSpread());
    } else if (savedBookmarkPage > 0 && bookPages[savedBookmarkPage]) {
      currentSpread = isMobile
        ? clamp(savedBookmarkPage, 0, getMaxSpread())
        : clamp(Math.floor(savedBookmarkPage / 2), 0, getMaxSpread());
    } else {
      currentSpread = 0;
    }

    renderCurrentSpread();
    AUDIO.playCoverThud(true);

    bookState = "opening";
    bookScene.classList.add("is-open");
    bookAssembly.classList.remove("state-closed", "state-closing", "tilting");
    bookAssembly.classList.add("state-opening");
    updateNavigationUI();

    setTimeout(() => {
      if (bookState !== "opening") return;
      bookState = "open";
      bookAssembly.classList.remove("state-opening");
      bookAssembly.classList.add("state-open");
      saveCurrentBookmark(false);
      updateNavigationUI();
    }, 920);
  }

  function closeToCover() {
    if (bookState !== "open" || flip.active) return;
    toggleDrawer(false);
    saveCurrentBookmark(false);
    AUDIO.playCoverThud(false);

    bookState = "closing";
    bookScene.classList.remove("is-open");
    bookAssembly.classList.remove("state-open");
    bookAssembly.classList.add("state-closing");
    // Ensure cover leaf starts visibly at -180deg before animating shut
    frontCoverLeaf.style.visibility = "visible";
    void frontCoverLeaf.offsetWidth;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        bookAssembly.classList.remove("state-closing");
        bookAssembly.classList.add("state-closed");
      });
    });

    setTimeout(() => {
      frontCoverLeaf.style.visibility = "";
      bookState = "closed";
      updateNavigationUI();
    }, 920);
  }

  /* ============================================================
     3D INTERACTIVE PAGE FLIP ENGINE (LIVE DRAG + SMOOTH ANIMATE)
     ============================================================ */
  function applyFlipVisuals(progress) {
    const p = clamp(progress, 0, 1);
    const maxAngle = isMobile ? -158 : -180;
    const angle = maxAngle * p;
    const liftZ = 5 + Math.sin(p * Math.PI) * 18;

    flipLeaf.style.transform = `translateZ(${liftZ.toFixed(2)}px) rotateY(${angle.toFixed(2)}deg)`;

    // Realistic curved paper specular sheen & shadow on the turning leaf itself
    if (p <= 0.5) {
      const k = p * 2; // 0 -> 1 as leaf lifts from flat to 90deg
      flipFrontLight.style.opacity = String((k * 0.72).toFixed(3));
      flipFrontLight.style.background = `linear-gradient(90deg, rgba(255,250,238,${(0.18 * (1 - k)).toFixed(3)}) 0%, rgba(42,26,12,${(0.32 * k).toFixed(3)}) 100%)`;
      flipBackLight.style.opacity = "0";
    } else {
      const k = (1 - p) * 2; // 1 -> 0 as leaf lands from 90deg to flat
      flipFrontLight.style.opacity = "0";
      flipBackLight.style.opacity = String((k * 0.72).toFixed(3));
      flipBackLight.style.background = `linear-gradient(90deg, rgba(42,26,12,${(0.32 * k).toFixed(3)}) 0%, rgba(255,250,238,${(0.16 * (1 - k)).toFixed(3)}) 100%)`;
    }

    // Cast shadows onto the stationary base pages underneath
    const rightShadow = p < 0.65 ? Math.sin((p / 0.65) * Math.PI) * 0.78 : 0;
    const leftShadow = p > 0.35 ? Math.sin(((p - 0.35) / 0.65) * Math.PI) * 0.78 : 0;

    castShadowRight.style.opacity = rightShadow.toFixed(3);
    castShadowLeft.style.opacity = isMobile ? "0" : leftShadow.toFixed(3);
  }

  function prepareFlip(targetSpread, dir) {
    flip.active = true;
    flip.dir = dir;
    flip.targetSpread = targetSpread;
    flip.progress = dir === 1 ? 0 : 1;

    const cur = getSpreadPages(currentSpread);
    const next = getSpreadPages(targetSpread);

    if (isMobile) {
      if (dir === 1) {
        setPageHost(flipFrontHost, cur.right, "right");
        flipBackHost.innerHTML = "";
        setPageHost(rightPageHost, next.right, "right");
      } else {
        setPageHost(flipFrontHost, next.right, "right");
        flipBackHost.innerHTML = "";
        setPageHost(rightPageHost, cur.right, "right");
      }
    } else {
      if (dir === 1) {
        setPageHost(flipFrontHost, cur.right, "right");
        setPageHost(flipBackHost, next.left, "left");
        setPageHost(leftPageHost, cur.left, "left");
        setPageHost(rightPageHost, next.right, "right");
      } else {
        setPageHost(flipFrontHost, next.right, "right");
        setPageHost(flipBackHost, cur.left, "left");
        setPageHost(leftPageHost, next.left, "left");
        setPageHost(rightPageHost, cur.right, "right");
      }
    }

    flipLeaf.classList.add("active");
    applyFlipVisuals(flip.progress);
  }

  function finishFlip(commit) {
    if (flip.rafId) {
      cancelAnimationFrame(flip.rafId);
      flip.rafId = null;
    }

    if (commit) {
      currentSpread = flip.targetSpread;
      saveCurrentBookmark(false);
    }

    flip.active = false;
    flip.dragging = false;
    flipLeaf.classList.remove("active");
    flipLeaf.style.transform = "";
    castShadowLeft.style.opacity = "0";
    castShadowRight.style.opacity = "0";
    flipFrontLight.style.opacity = "0";
    flipBackLight.style.opacity = "0";

    renderCurrentSpread();
  }

  function animateFlipProgress(fromP, toP, commit, durationMs = 560) {
    if (flip.rafId) cancelAnimationFrame(flip.rafId);
    const start = performance.now();
    const delta = toP - fromP;

    const tick = (now) => {
      const t = clamp((now - start) / durationMs, 0, 1);
      // Organic paper ease-in-out with crisp landing deceleration
      const eased = t < 0.5
        ? 4 * t * t * t
        : 1 - Math.pow(-2 * t + 2, 3) / 2;

      flip.progress = fromP + delta * eased;
      applyFlipVisuals(flip.progress);

      if (t < 1) {
        flip.rafId = requestAnimationFrame(tick);
      } else {
        finishFlip(commit);
      }
    };

    flip.rafId = requestAnimationFrame(tick);
  }

  function animateFlipToSpread(targetSpread, dir) {
    if (bookState !== "open" || flip.active) return;
    prepareFlip(targetSpread, dir);
    AUDIO.playPageTurn(1);
    animateFlipProgress(dir === 1 ? 0 : 1, dir === 1 ? 1 : 0, true, 620);
  }

  function turnNext() {
    if (bookState === "closed") {
      openBookToSpread(null);
      return;
    }
    if (bookState !== "open" || flip.active) return;
    toggleDrawer(false);
    const maxSpread = getMaxSpread();
    if (currentSpread >= maxSpread) return;
    animateFlipToSpread(currentSpread + 1, 1);
  }

  function turnPrev() {
    if (bookState !== "open" || flip.active) return;
    toggleDrawer(false);
    if (currentSpread <= 0) {
      closeToCover();
      return;
    }
    animateFlipToSpread(currentSpread - 1, -1);
  }

  /* ============================================================
     POINTER & TOUCH INTERACTIONS (TILT, DRAG-TO-TURN, CORNERS)
     ============================================================ */
  // Subtle 3D leather cover tilt & moving gold specular highlight when closed
  bookScene.addEventListener("pointermove", (e) => {
    if (bookState !== "closed") return;
    const rect = coverOuter.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    bookAssembly.classList.add("tilting");
    const nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);

    const tiltY = (nx - 0.5) * 14 - 4;
    const tiltX = (0.5 - ny) * 10 + 2;
    bookAssembly.style.setProperty("--tilt-x", `${tiltX.toFixed(2)}deg`);
    bookAssembly.style.setProperty("--tilt-y", `${tiltY.toFixed(2)}deg`);
    coverOuter.style.setProperty("--gx", `${(nx * 100).toFixed(1)}%`);
    coverOuter.style.setProperty("--gy", `${(ny * 100).toFixed(1)}%`);
  });

  bookScene.addEventListener("pointerleave", () => {
    if (bookState !== "closed") return;
    bookAssembly.classList.remove("tilting");
    bookAssembly.style.setProperty("--tilt-x", "2deg");
    bookAssembly.style.setProperty("--tilt-y", "-4deg");
  });

  // Closed Cover Click / Drag to Open
  let coverDownX = 0;
  frontCoverLeaf.addEventListener("pointerdown", (e) => {
    if (bookState !== "closed") return;
    coverDownX = e.clientX;
  });

  frontCoverLeaf.addEventListener("pointerup", (e) => {
    if (bookState !== "closed") return;
    const dx = e.clientX - coverDownX;
    if (Math.abs(dx) < 12 || dx < -22) {
      openBookToSpread(null);
    }
  });

  frontCoverLeaf.addEventListener("keydown", (e) => {
    if (bookState === "closed" && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      openBookToSpread(null);
    }
  });

  // Interactive Open Book Drag-to-Turn (Works on Mouse & Touch, including swipe-anywhere on mobile!)
  function beginFlipDrag(clientX, dir) {
    if (bookState !== "open" || flip.active) return false;

    const maxSpread = getMaxSpread();
    if (dir === 1 && currentSpread >= maxSpread) return false;
    if (dir === -1 && currentSpread <= 0) {
      closeToCover();
      return false;
    }

    toggleDrawer(false);
    const targetSpread = currentSpread + dir;
    prepareFlip(targetSpread, dir);

    flip.dragging = true;
    flip.pendingSwipe = false;
    flip.startX = clientX;
    flip.lastX = clientX;
    flip.lastTime = performance.now();
    flip.velocity = 0;

    AUDIO.playPaperRustle();
    return true;
  }

  bookAssembly.addEventListener("pointerdown", (e) => {
    if (bookState !== "open" || flip.active) return;
    if (e.target.closest(".silk-ribbon, .keepsake-photo")) return;

    const rect = bookAssembly.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;

    // On mobile, allow swiping left/right from ANYWHERE on the page
    if (isMobile) {
      flip.pendingSwipe = true;
      flip.startX = e.clientX;
      flip.startY = e.clientY;
      flip.lastX = e.clientX;
      flip.lastTime = performance.now();
      flip.moved = false;
      return;
    }

    flip.moved = false;
    if (e.target.closest("#corner-right") || relX > 0.62) {
      beginFlipDrag(e.clientX, 1);
    } else if (e.target.closest("#corner-left") || relX < 0.38) {
      beginFlipDrag(e.clientX, -1);
    }
  });

  window.addEventListener("pointermove", (e) => {
    // On mobile, detect horizontal swipe direction dynamically from anywhere on the page
    if (flip.pendingSwipe && !flip.dragging) {
      const dx = e.clientX - flip.startX;
      const dy = e.clientY - flip.startY;
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 0.9) {
        const swipeDir = dx < 0 ? 1 : -1;
        flip.moved = true;
        if (!beginFlipDrag(flip.startX, swipeDir)) {
          flip.pendingSwipe = false;
          return;
        }
      } else {
        return;
      }
    }

    if (!flip.dragging) return;
    const dx = e.clientX - flip.startX;
    if (Math.abs(dx) > 7) flip.moved = true;

    const now = performance.now();
    const dt = Math.max(8, now - flip.lastTime);
    flip.velocity = (e.clientX - flip.lastX) / dt; // px/ms
    flip.lastX = e.clientX;
    flip.lastTime = now;

    const rect = bookAssembly.getBoundingClientRect();
    const dragSpan = Math.max(170, rect.width * (isMobile ? 0.82 : 0.72));

    let nextP;
    if (flip.dir === 1) {
      nextP = clamp(-dx / dragSpan, 0.01, 0.99);
    } else {
      nextP = clamp(1 - dx / dragSpan, 0.01, 0.99);
    }

    flip.progress = nextP;
    applyFlipVisuals(nextP);
  });

  function handlePointerRelease(e) {
    // Handle quick tap on mobile (left third = prev, right side = next)
    if (flip.pendingSwipe && !flip.dragging) {
      flip.pendingSwipe = false;
      if (bookState === "open" && e && typeof e.clientX === "number") {
        const rect = bookAssembly.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;
        if (relX > 0.62) turnNext();
        else if (relX < 0.34) turnPrev();
      }
      return;
    }

    if (!flip.dragging) return;
    flip.dragging = false;

    if (!flip.moved) {
      // Clean click on corner/edge -> complete full page turn
      AUDIO.playPageTurn(1);
      animateFlipProgress(flip.progress, flip.dir === 1 ? 1 : 0, true, 560);
      return;
    }

    const fastFlickForward = flip.dir === 1 && flip.velocity < -0.35;
    const fastFlickBack = flip.dir === -1 && flip.velocity > 0.35;

    const shouldComplete =
      (flip.dir === 1 && (flip.progress > 0.25 || fastFlickForward)) ||
      (flip.dir === -1 && (flip.progress < 0.75 || fastFlickBack));

    if (shouldComplete) {
      const targetP = flip.dir === 1 ? 1 : 0;
      const remaining = Math.abs(targetP - flip.progress);
      AUDIO.playPageTurn(1.15);
      animateFlipProgress(flip.progress, targetP, true, Math.max(220, Math.round(remaining * 520)));
    } else {
      const cancelP = flip.dir === 1 ? 0 : 1;
      const remaining = Math.abs(cancelP - flip.progress);
      animateFlipProgress(flip.progress, cancelP, false, Math.max(180, Math.round(remaining * 420)));
    }
  }

  window.addEventListener("pointerup", handlePointerRelease);
  window.addEventListener("pointercancel", () => {
    flip.pendingSwipe = false;
    if (flip.dragging) {
      flip.dragging = false;
      const cancelP = flip.dir === 1 ? 0 : 1;
      animateFlipProgress(flip.progress, cancelP, false, 220);
    }
  });

  // Subtle rustle when hovering page corners
  let lastHoverSound = 0;
  [cornerLeft, cornerRight].forEach((zone) => {
    zone.addEventListener("pointerenter", () => {
      const now = performance.now();
      if (bookState === "open" && !flip.active && now - lastHoverSound > 450) {
        lastHoverSound = now;
        AUDIO.playPaperRustle();
      }
    });
  });

  // Silk Ribbon Bookmark Click
  silkRibbon.addEventListener("click", (e) => {
    e.stopPropagation();
    if (bookState !== "open") return;
    saveCurrentBookmark(true);
  });

  // Navigation Bar & Keyboard
  btnCover.addEventListener("click", closeToCover);
  btnPrev.addEventListener("click", turnPrev);
  btnNext.addEventListener("click", turnNext);
  btnChapters.addEventListener("click", () => toggleDrawer());
  drawerClose.addEventListener("click", () => toggleDrawer(false));

  document.addEventListener("click", (e) => {
    if (
      chaptersDrawer.classList.contains("visible") &&
      !e.target.closest("#chapters-drawer") &&
      !e.target.closest("#btn-chapters")
    ) {
      toggleDrawer(false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (chaptersDrawer.classList.contains("visible")) {
        toggleDrawer(false);
      } else if (bookState === "open") {
        closeToCover();
      }
      return;
    }

    if (bookState === "closed") {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") {
        e.preventDefault();
        openBookToSpread(null);
      }
      return;
    }

    if (bookState === "open") {
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        turnNext();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        turnPrev();
      }
    }
  });

  // Keepsake photo click-to-zoom lightbox
  function closePhotoLightbox() {
    if (!photoLightbox) return;
    photoLightbox.classList.remove("open");
    photoLightbox.setAttribute("aria-hidden", "true");
  }

  bookAssembly.addEventListener("click", (e) => {
    const btn = e.target.closest(".keepsake-photo");
    if (!btn || !photoLightbox || !lightboxImg) return;
    e.stopPropagation();
    const src = btn.getAttribute("data-photo-src");
    if (!src) return;
    lightboxImg.src = src;
    const imgEl = btn.querySelector("img");
    lightboxImg.alt = imgEl ? (imgEl.alt || "") : "";
    photoLightbox.classList.add("open");
    photoLightbox.setAttribute("aria-hidden", "false");
  });

  if (lightboxClose) {
    lightboxClose.addEventListener("click", closePhotoLightbox);
  }
  if (photoLightbox) {
    photoLightbox.addEventListener("click", (e) => {
      if (e.target === photoLightbox) closePhotoLightbox();
    });
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && photoLightbox && photoLightbox.classList.contains("open")) {
      closePhotoLightbox();
    }
  });

  /* ============================================================
     AMBIENT FLOATING DUST MOTES (WARM LAMP / COOL STARLIGHT)
     ============================================================ */
  function initAmbientDust() {
    const canvas = document.getElementById("ambient-dust-canvas");
    const ctx = canvas.getContext("2d");
    let cw = 0, ch = 0, dpr = 1;
    const motes = [];

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cw = window.innerWidth;
      ch = window.innerHeight;
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    for (let i = 0; i < 42; i++) {
      motes.push({
        x: Math.random(),
        y: Math.random(),
        r: Math.random() * 1.9 + 0.6,
        vx: (Math.random() - 0.5) * 0.00018,
        vy: -(Math.random() * 0.00016 + 0.00004),
        phase: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.018 + 0.008
      });
    }

    let t = 0;
    function frame() {
      if (!document.hidden) {
        t++;
        ctx.clearRect(0, 0, cw, ch);

        for (let i = 0; i < motes.length; i++) {
          const m = motes[i];
          m.x += m.vx + Math.sin(t * 0.006 + m.phase) * 0.00006;
          m.y += m.vy;
          if (m.y < -0.04) { m.y = 1.04; m.x = Math.random(); }
          if (m.x < -0.04) m.x = 1.04;
          if (m.x > 1.04) m.x = -0.04;

          const glow = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * m.speed + m.phase));
          const px = m.x * cw;
          const py = m.y * ch;
          const alpha = glow * 0.34;

          const grad = ctx.createRadialGradient(px, py, 0, px, py, m.r * 3.2);
          grad.addColorStop(0, `rgba(244, 218, 168, ${alpha})`);
          grad.addColorStop(1, "rgba(244, 218, 168, 0)");

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, m.r * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize);
    requestAnimationFrame(frame);
  }

  /* ============================================================
     BOOTSTRAP & RESPONSIVE RE-PAGINATION
     ============================================================ */
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (flip.active) finishFlip(false);
      // Remember current chapter so resizing keeps reader in same chapter
      const { left, right } = getSpreadPages(currentSpread);
      const activeChapter =
        (left && typeof left.chapterIdx === "number")
          ? left.chapterIdx
          : (right && typeof right.chapterIdx === "number" ? right.chapterIdx : null);

      paginateBook();

      if (activeChapter !== null && chapterStartPages[activeChapter] !== undefined) {
        const targetIdx = chapterStartPages[activeChapter];
        currentSpread = isMobile ? targetIdx : Math.floor(targetIdx / 2);
        renderCurrentSpread();
      }
    }, 180);
  });

  function init() {
    initCoverMetadata();
    initAmbientDust();
    paginateBook();

    // Re-paginate once web fonts finish loading so page line-wrapping is pixel-accurate
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!flip.active) paginateBook();
      });
    }
  }

  init();
})();
