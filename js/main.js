/**
 * Craft Creator — Main Frontend Module
 * Designed & Developed by Yash Shevde
 */

// ImageKit portfolio base URL (clear to "" to serve local fallback images from images/)
const IMAGEKIT_BASE_URL = "https://ik.imagekit.io/psigw9slj/portfolio/";

const BOOKING_ENDPOINT = "/api/booking-submit";
const GALLERY_API_URL = "/api/gallery";
const GALLERY_MANIFEST_URL = "data/gallery.json";

const GALLERY_CATEGORIES = ["motion", "nature", "product", "urban"];

function isImageKitConfigured() {
  const trimmed = IMAGEKIT_BASE_URL.trim();
  return (
    trimmed.length > 0 &&
    !trimmed.includes("YOUR_IMAGEKIT_URL_ENDPOINT")
  );
}

function resolveImageUrl(item, variant = "grid") {
  if (isImageKitConfigured()) {
    const base = IMAGEKIT_BASE_URL.trim().replace(/\/+$/, "") + "/";
    const transform =
      variant === "lightbox" ? "tr=w-1600,q-85,f-auto" : "tr=w-900,q-80,f-auto";
    if (item.ikPath) {
      const cleanPath = item.ikPath.replace(/^\/+/, "");
      return `${base}${cleanPath}?${transform}`;
    }
    if (item.url) {
      const sep = item.url.includes("?") ? "&" : "?";
      return `${item.url}${sep}${transform}`;
    }
  }
  return item.localPath || item.url || "";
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
      captionEl.textContent = item.caption || item.filename || "";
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
   Gallery Manifest Loader (Supabase API with static gallery.json fallback)
   ========================================================================== */
async function fetchGalleryItems() {
  try {
    const apiRes = await fetch(GALLERY_API_URL, { cache: "no-store" });
    if (apiRes.ok) {
      const apiData = await apiRes.json();
      if (Array.isArray(apiData.items) && apiData.items.length > 0) {
        return apiData.items;
      }
    }
  } catch {
    // Static hosting / offline fallback to data/gallery.json
  }

  try {
    const response = await fetch(GALLERY_MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    return Array.isArray(data.items) ? data.items : [];
  } catch (err) {
    console.error("Failed to load gallery manifest:", err);
    return [];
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
   Instagram Filmstrip (index.html)
   ========================================================================== */
function renderInstagramStrip(allItems) {
  const strip = document.getElementById("instaScroll");
  if (!strip) return;

  const instaItems = allItems.filter((item) => item.category === "instagram");
  if (!instaItems.length) return;

  const fragment = document.createDocumentFragment();
  for (let pass = 0; pass < 2; pass++) {
    instaItems.forEach((item, idx) => {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "insta-tile";
      tile.setAttribute("aria-label", `View ${item.caption || "Instagram photo"}`);
      tile.appendChild(createGalleryImg(item));
      tile.addEventListener("click", () => Lightbox.open(instaItems, idx, tile));
      fragment.appendChild(tile);
    });
  }
  strip.innerHTML = "";
  strip.appendChild(fragment);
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
      card.setAttribute("aria-label", `Open ${item.caption || item.filename}`);

      const media = document.createElement("div");
      media.className = "gallery-media";
      media.appendChild(createGalleryImg(item));

      const meta = document.createElement("div");
      meta.className = "gallery-caption-row";

      const caption = document.createElement("span");
      caption.className = "gallery-caption";
      caption.textContent = item.caption || item.filename;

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
   Integrated Booking Form (Option B: Database-backed via /api/booking-submit)
   ========================================================================== */
function initBookingForm() {
  const form = document.getElementById("booking-form");
  if (!form) return;

  const dateInput = document.getElementById("booking-date");
  const submitBtn = document.getElementById("booking-submit");
  const feedbackEl = document.getElementById("booking-feedback");

  if (dateInput) {
    const today = new Date().toISOString().split("T")[0];
    dateInput.min = today;
  }

  function setFieldError(fieldName, message) {
    const wrapper = form.querySelector(`[data-field="${fieldName}"]`);
    if (!wrapper) return;
    const errEl = wrapper.querySelector(".field-error");
    wrapper.classList.toggle("has-error", Boolean(message));
    if (errEl) errEl.textContent = message || "";
  }

  function showFeedback(type, message) {
    if (!feedbackEl) return;
    feedbackEl.className = `form-feedback is-visible ${
      type === "success" ? "is-success" : "is-error"
    }`;
    feedbackEl.textContent = message;
  }

  function validateForm(values) {
    let valid = true;
    const fields = ["name", "email", "phone", "service", "eventDate", "location", "message"];
    fields.forEach((f) => setFieldError(f, ""));

    if (!values.name || values.name.length < 2) {
      setFieldError("name", "Please enter your name (at least 2 characters).");
      valid = false;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(values.email)) {
      setFieldError("email", "Please enter a valid email address.");
      valid = false;
    }

    const digits = values.phone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) {
      setFieldError("phone", "Please enter a valid phone or WhatsApp number (7-15 digits).");
      valid = false;
    }

    if (!values.service) {
      setFieldError("service", "Please select a photography or videography service.");
      valid = false;
    }

    if (!values.eventDate) {
      setFieldError("eventDate", "Please choose an event or project date.");
      valid = false;
    } else {
      const today = new Date().toISOString().split("T")[0];
      if (values.eventDate < today) {
        setFieldError("eventDate", "Event date cannot be in the past.");
        valid = false;
      }
    }

    if (!values.location || values.location.length < 2) {
      setFieldError("location", "Please enter the event or shoot location.");
      valid = false;
    }

    if (!values.message || values.message.length < 10) {
      setFieldError("message", "Please share a brief note (at least 10 characters).");
      valid = false;
    }

    return valid;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (feedbackEl) feedbackEl.className = "form-feedback";

    const values = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      phone: form.phone.value.trim(),
      service: form.service.value.trim(),
      eventDate: form.eventDate.value.trim(),
      location: form.location.value.trim(),
      message: form.message.value.trim(),
      website: form.website ? form.website.value.trim() : "",
    };

    if (!validateForm(values)) {
      showFeedback("error", "Please review the highlighted fields before submitting.");
      return;
    }

    const originalLabel = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting...";

    try {
      const response = await fetch(BOOKING_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(values),
      });

      const result = await response.json().catch(() => ({}));
      if (result.fields && typeof result.fields === "object") {
        Object.entries(result.fields).forEach(([field, msg]) => setFieldError(field, msg));
      }

      if (!response.ok || result.success !== true) {
        throw new Error(
          result.error || "Unable to save your booking enquiry right now."
        );
      }

      form.reset();
      showFeedback(
        "success",
        result.message ||
          "Thank you — your booking enquiry has been saved. Anuj will respond within 24 hours."
      );
    } catch (error) {
      showFeedback(
        "error",
        error.message ||
          "Submission failed. Please try again or reach out via WhatsApp / email."
      );
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;
    }
  });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */
document.addEventListener("DOMContentLoaded", async () => {
  initNavigation();
  initRevealAnimations();
  Lightbox.init();
  initBookingForm();

  const items = await fetchGalleryItems();
  renderInstagramStrip(items);
  initArchiveGallery(items);
});
