/**
 * Craft Creator — Main Frontend Module
 * Designed & Developed by Yash Shevde
 *
 * Single Source of Truth:
 * - Fetches /config/site-data.json from ImageKit with cache-busting (?v=timestamp).
 * - Falls back cleanly to data/site-data.json if ImageKit config is unreachable.
 */

const IMAGEKIT_CDN_BASE = "https://ik.imagekit.io/psigw9slj";
const REMOTE_SITE_DATA_URL = `${IMAGEKIT_CDN_BASE}/config/site-data.json`;
const FALLBACK_SITE_DATA_URL = "data/site-data.json";

const GALLERY_CATEGORIES = ["motion", "nature", "product", "urban"];

function resolveImageUrl(item, variant = "grid") {
  const transform =
    variant === "lightbox" ? "tr=w-1600,q-85,f-auto" : "tr=w-900,q-80,f-auto";

  if (item.url) {
    const sep = item.url.includes("?") ? "&" : "?";
    return `${item.url}${sep}${transform}`;
  }
  if (item.ikPath) {
    const cleanPath = item.ikPath.replace(/^\/+/, "");
    return `${IMAGEKIT_CDN_BASE}/portfolio/${cleanPath}?${transform}`;
  }
  return item.localPath || "";
}

/* ==========================================================================
   Navigation Drawer
   ========================================================================== */
function initNavigation() {
  const menuBtn = document.getElementById("menu-btn");
  const menu = document.getElementById("menu");
  if (!menuBtn || !menu) return;

  menuBtn.addEventListener("click", () => {
    const isOpen = menu.classList.toggle("is-open");
    menuBtn.setAttribute("aria-expanded", String(isOpen));
  });

  menu.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      menu.classList.remove("is-open");
      menuBtn.setAttribute("aria-expanded", "false");
    });
  });
}

/* ==========================================================================
   Subtle Editorial Scroll Reveal (Respects prefers-reduced-motion)
   ========================================================================== */
function initRevealAnimations() {
  const nodes = document.querySelectorAll("[data-reveal]");
  if (!nodes.length) return;

  const prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (prefersReduced || !("IntersectionObserver" in window)) {
    nodes.forEach((el) => el.classList.add("is-revealed"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-revealed");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
  );

  nodes.forEach((el) => observer.observe(el));
}

/* ==========================================================================
   Fullscreen Keyboard-Navigable Lightbox
   ========================================================================== */
const Lightbox = (() => {
  let items = [];
  let activeIndex = 0;
  let lastTrigger = null;

  const root = document.getElementById("lightbox");
  const imgEl = document.getElementById("lightbox-img");
  const counterEl = document.getElementById("lightbox-counter");
  const captionEl = document.getElementById("lightbox-caption");
  const closeBtn = document.getElementById("lightbox-close");
  const prevBtn = document.getElementById("lightbox-prev");
  const nextBtn = document.getElementById("lightbox-next");

  function render() {
    if (!items.length || !root || !imgEl) return;
    const item = items[activeIndex];
    const src = resolveImageUrl(item, "lightbox");
    imgEl.src = src;
    imgEl.alt = item.caption || `${item.category} photograph`;
    imgEl.onerror = () => {
      if (item.localPath && imgEl.src !== item.localPath) {
        imgEl.src = item.localPath;
      }
    };

    if (counterEl) {
      const current = String(activeIndex + 1).padStart(2, "0");
      const total = String(items.length).padStart(2, "0");
      counterEl.textContent = `${current} / ${total}`;
    }
    if (captionEl) {
      captionEl.textContent = item.caption || item.filename || item.name || "";
    }
  }

  function open(list, index = 0, triggerEl = null) {
    if (!root || !list.length) return;
    items = list;
    activeIndex = Math.max(0, Math.min(index, list.length - 1));
    lastTrigger = triggerEl || document.activeElement;
    render();
    root.hidden = false;
    root.classList.add("is-open");
    document.body.style.overflow = "hidden";
    closeBtn?.focus();
  }

  function close() {
    if (!root) return;
    root.classList.remove("is-open");
    root.hidden = true;
    document.body.style.overflow = "";
    if (imgEl) imgEl.src = "";
    if (lastTrigger && typeof lastTrigger.focus === "function") {
      lastTrigger.focus();
    }
  }

  function step(delta) {
    if (!items.length) return;
    activeIndex = (activeIndex + delta + items.length) % items.length;
    render();
  }

  function init() {
    if (!root) return;
    closeBtn?.addEventListener("click", close);
    prevBtn?.addEventListener("click", () => step(-1));
    nextBtn?.addEventListener("click", () => step(1));

    root.addEventListener("click", (event) => {
      if (event.target === root || event.target.classList.contains("lightbox-figure")) {
        close();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (!root.classList.contains("is-open")) return;
      if (event.key === "Escape") {
        close();
      } else if (event.key === "ArrowLeft") {
        step(-1);
      } else if (event.key === "ArrowRight") {
        step(1);
      }
    });
  }

  return { init, open, close };
})();

/* ==========================================================================
   Central Site Data Loader (ImageKit /config/site-data.json + local fallback)
   ========================================================================== */
async function fetchSiteData() {
  const bust = `v=${Date.now()}`;
  try {
    const remoteRes = await fetch(`${REMOTE_SITE_DATA_URL}?${bust}`, {
      cache: "no-store",
    });
    if (remoteRes.ok) {
      const data = await remoteRes.json();
      if (data && Array.isArray(data.gallery)) {
        return data;
      }
    }
  } catch {
    // Fall back to local data/site-data.json
  }

  try {
    const localRes = await fetch(`${FALLBACK_SITE_DATA_URL}?${bust}`, {
      cache: "no-store",
    });
    if (localRes.ok) {
      const data = await localRes.json();
      if (data && Array.isArray(data.gallery)) {
        return data;
      }
    }
  } catch (err) {
    console.error("Failed to load site-data.json:", err);
  }

  return { hero: {}, about: {}, contact: {}, gallery: [] };
}

function applySiteContent(siteData) {
  const hero = siteData.hero || {};
  const about = siteData.about || {};
  const contact = siteData.contact || {};
  const gallery = Array.isArray(siteData.gallery) ? siteData.gallery : [];

  // Hero
  const heroTitleEl = document.getElementById("hero-title");
  if (heroTitleEl && hero.title) {
    if (hero.title === "Hello, My Name is Anuj Gurav.") {
      heroTitleEl.innerHTML = 'Hello, My Name is <span class="display-italic">Anuj Gurav.</span>';
    } else {
      heroTitleEl.textContent = hero.title;
    }
  }

  const heroSubEl = document.getElementById("hero-subtitle");
  if (heroSubEl && hero.subtitle) {
    heroSubEl.textContent = hero.subtitle;
  }

  // About
  const aboutBioEl = document.getElementById("about-bio");
  if (aboutBioEl && about.biography) {
    aboutBioEl.textContent = about.biography;
  }
  const aboutPortraitEl = document.getElementById("about-portrait");
  if (aboutPortraitEl && about.portraitUrl) {
    aboutPortraitEl.src = about.portraitUrl;
  }

  // Contact
  const cleanDigits = (v) => String(v || "").replace(/\D/g, "");

  if (contact.phone) {
    const el = document.getElementById("contact-phone-primary");
    if (el) {
      el.href = `tel:+${cleanDigits(contact.phone)}`;
      el.textContent = `Call: ${contact.phone}`;
    }
  }
  if (contact.phoneAlt) {
    const el = document.getElementById("contact-phone-alt");
    if (el) {
      el.href = `tel:+${cleanDigits(contact.phoneAlt)}`;
      el.textContent = `Call: ${contact.phoneAlt}`;
    }
  }

  if (contact.whatsapp) {
    const waUrl = `https://wa.me/${cleanDigits(contact.whatsapp)}`;
    const waLedger = document.getElementById("contact-whatsapp-ledger");
    if (waLedger) {
      waLedger.href = waUrl;
      waLedger.textContent = `WhatsApp: ${contact.whatsapp}`;
    }
    const waCard = document.getElementById("contact-whatsapp-card");
    if (waCard) waCard.href = waUrl;
    const waVal = document.getElementById("contact-whatsapp-value");
    if (waVal) waVal.textContent = contact.whatsapp;
  }

  if (contact.email) {
    const mailUrl = `mailto:${contact.email}`;
    const emailPrimary = document.getElementById("contact-email-primary");
    if (emailPrimary) {
      emailPrimary.href = mailUrl;
      emailPrimary.textContent = contact.email;
    }
    const emailCard = document.getElementById("contact-email-card");
    if (emailCard) emailCard.href = mailUrl;
    const emailVal = document.getElementById("contact-email-value");
    if (emailVal) emailVal.textContent = contact.email;
  }
  if (contact.emailAlt) {
    const el = document.getElementById("contact-email-alt");
    if (el) {
      el.href = `mailto:${contact.emailAlt}`;
      el.textContent = contact.emailAlt;
    }
  }

  if (contact.location) {
    const locEl = document.getElementById("contact-location");
    if (locEl) locEl.textContent = contact.location;
  }

  if (contact.instagramHandle || contact.instagramUrl) {
    const handle = (contact.instagramHandle || "craftcreator").replace(/^@/, "");
    const igUrl = contact.instagramUrl || `https://www.instagram.com/${handle}/`;
    const ctaLink = document.getElementById("insta-cta-link");
    if (ctaLink) {
      ctaLink.href = igUrl;
      ctaLink.innerHTML = `@${handle} on Instagram &rarr;`;
    }
    const dmLink = document.getElementById("contact-instagram-dm");
    if (dmLink) {
      dmLink.href = igUrl;
      dmLink.innerHTML = `DM @${handle} on Instagram &rarr;`;
    }
  }

  // Dynamic Project Series Counts & Archive Total
  const seriesLabels = [
    { key: "product", numeral: "Series I" },
    { key: "motion", numeral: "Series II" },
    { key: "urban", numeral: "Series III" },
    { key: "nature", numeral: "Series IV" },
  ];

  let archiveTotal = 0;
  seriesLabels.forEach(({ key, numeral }) => {
    const catItems = gallery.filter((item) => item.category === key);
    archiveTotal += catItems.length;
    const countEl = document.getElementById(`series-count-${key}`);
    if (countEl) {
      countEl.textContent = `${numeral} · ${catItems.length} Plate${catItems.length === 1 ? "" : "s"}`;
    }
    const thumbEl = document.getElementById(`series-thumb-${key}`);
    if (thumbEl && catItems.length > 0) {
      thumbEl.src = resolveImageUrl(catItems[0], "grid");
      thumbEl.addEventListener("error", () => {
        if (catItems[0].localPath && !thumbEl.dataset.fallbackApplied) {
          thumbEl.dataset.fallbackApplied = "1";
          thumbEl.src = catItems[0].localPath;
        }
      });
    }
  });

  const archiveLabelEl = document.getElementById("archive-total-label");
  if (archiveLabelEl && archiveTotal > 0) {
    archiveLabelEl.textContent = `Explore all ${archiveTotal} plates with category filtering & fullscreen lightbox`;
  }
}

function createGalleryImg(item) {
  const img = document.createElement("img");
  img.src = resolveImageUrl(item, "grid");
  img.alt = item.caption || `${item.category} photograph`;
  img.loading = "lazy";
  img.decoding = "async";
  img.addEventListener("error", () => {
    if (item.localPath && !img.dataset.fallbackApplied) {
      img.dataset.fallbackApplied = "1";
      img.src = item.localPath;
    }
  });
  return img;
}

/* ==========================================================================
   Instagram Filmstrip with Prev/Next Controls & Snap Scroll (index.html)
   ========================================================================== */
function renderInstagramStrip(allItems) {
  const strip = document.getElementById("instaScroll");
  if (!strip) return;

  const instaItems = allItems.filter((item) => item.category === "instagram");
  if (!instaItems.length) return;

  const fragment = document.createDocumentFragment();
  instaItems.forEach((item, idx) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "insta-tile";
    tile.setAttribute("aria-label", `View ${item.caption || "Instagram photo"}`);
    tile.appendChild(createGalleryImg(item));
    tile.addEventListener("click", () => Lightbox.open(instaItems, idx, tile));
    fragment.appendChild(tile);
  });

  strip.innerHTML = "";
  strip.appendChild(fragment);

  const prevBtn = document.getElementById("insta-prev");
  const nextBtn = document.getElementById("insta-next");
  const stepWidth = 220;

  prevBtn?.addEventListener("click", () => {
    strip.scrollBy({ left: -stepWidth, behavior: "smooth" });
  });
  nextBtn?.addEventListener("click", () => {
    strip.scrollBy({ left: stepWidth, behavior: "smooth" });
  });
}

/* ==========================================================================
   Projects Archive Gallery & Category Filters (projects.html)
   ========================================================================== */
function initArchiveGallery(allItems) {
  const grid = document.getElementById("gallery-grid");
  const filterWrap = document.getElementById("gallery-filters");
  const countEl = document.getElementById("gallery-count");
  if (!grid || !filterWrap) return;

  const archiveItems = allItems.filter((item) =>
    GALLERY_CATEGORIES.includes(item.category)
  );

  const buttons = Array.from(filterWrap.querySelectorAll(".filter-btn"));

  function updateButtonCounts() {
    buttons.forEach((btn) => {
      const cat = btn.dataset.category;
      const label = cat.charAt(0).toUpperCase() + cat.slice(1);
      const total =
        cat === "all"
          ? archiveItems.length
          : archiveItems.filter((i) => i.category === cat).length;
      btn.textContent = `${label} (${total})`;
    });
  }

  function renderCategory(category) {
    const normalized =
      category === "all" || GALLERY_CATEGORIES.includes(category)
        ? category
        : "all";

    buttons.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.category === normalized);
    });

    const filtered =
      normalized === "all"
        ? archiveItems
        : archiveItems.filter((item) => item.category === normalized);

    if (countEl) {
      countEl.textContent = `Showing ${filtered.length} plate${filtered.length === 1 ? "" : "s"}`;
    }

    if (!filtered.length) {
      grid.innerHTML =
        '<p class="eyebrow" style="grid-column: 1 / -1; padding: 3rem 0;">No photographs found in this series.</p>';
      return;
    }

    const fragment = document.createDocumentFragment();
    filtered.forEach((item, index) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "gallery-card";
      card.setAttribute("aria-label", `Open ${item.caption || item.filename || item.name}`);

      const media = document.createElement("div");
      media.className = "gallery-media";
      media.appendChild(createGalleryImg(item));

      const meta = document.createElement("div");
      meta.className = "gallery-caption-row";

      const caption = document.createElement("span");
      caption.className = "gallery-caption";
      caption.textContent = item.caption || item.filename || item.name;

      const tag = document.createElement("span");
      tag.className = "gallery-cat-tag";
      tag.textContent = item.category;

      meta.append(caption, tag);
      card.append(media, meta);
      card.addEventListener("click", (event) => {
        const isTouchLike =
          window.matchMedia &&
          window.matchMedia("(hover: none), (pointer: coarse)").matches;

        if (isTouchLike && !card.classList.contains("is-focused")) {
          event.preventDefault();
          grid.querySelectorAll(".gallery-card.is-focused").forEach((el) => {
            el.classList.remove("is-focused");
          });
          grid.classList.add("has-focus");
          card.classList.add("is-focused");
          return;
        }
        Lightbox.open(filtered, index, card);
      });
      fragment.appendChild(card);
    });

    grid.classList.remove("has-focus");
    grid.innerHTML = "";
    grid.appendChild(fragment);
  }

  document.addEventListener("click", (event) => {
    if (!event.target.closest("#gallery-grid .gallery-card")) {
      grid.classList.remove("has-focus");
      grid.querySelectorAll(".gallery-card.is-focused").forEach((el) => {
        el.classList.remove("is-focused");
      });
    }
  });

  filterWrap.addEventListener("click", (event) => {
    const btn = event.target.closest(".filter-btn");
    if (!btn) return;
    const cat = btn.dataset.category || "all";
    history.replaceState(null, "", `#${cat}`);
    renderCategory(cat);
  });

  window.addEventListener("hashchange", () => {
    const hashCat = window.location.hash.replace("#", "").toLowerCase();
    renderCategory(hashCat || "all");
  });

  updateButtonCounts();
  const initialHash = window.location.hash.replace("#", "").toLowerCase();
  renderCategory(initialHash || "all");
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */
document.addEventListener("DOMContentLoaded", async () => {
  initNavigation();
  initRevealAnimations();
  Lightbox.init();

  const siteData = await fetchSiteData();
  applySiteContent(siteData);
  renderInstagramStrip(siteData.gallery || []);
  initArchiveGallery(siteData.gallery || []);
});
