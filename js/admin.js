/**
 * Craft Creator — Synchronized Studio Media Console
 * Designed & Developed by Yash Shevde
 *
 * Architecture:
 * - Single source of truth: /config/site-data.json on ImageKit (with data/site-data.json fallback).
 * - Authenticated via server-side HttpOnly signed session cookie (/api/admin-login).
 * - Mutations call Netlify Functions: /api/imagekit-auth, /api/image-delete,
 *   /api/image-rename, /api/site-data-save, /api/admin-password.
 */

const IMAGEKIT_CDN_BASE = "https://ik.imagekit.io/psigw9slj";
const REMOTE_SITE_DATA_URL = `${IMAGEKIT_CDN_BASE}/config/site-data.json`;
const FALLBACK_SITE_DATA_URL = "data/site-data.json";
const GALLERY_CATEGORIES = ["motion", "nature", "product", "urban", "instagram"];

let siteData = {
  version: 2,
  updatedAt: "",
  hero: { title: "", subtitle: "" },
  about: { biography: "", portraitUrl: "images/studio-monogram.svg" },
  contact: {
    phone: "",
    phoneAlt: "",
    whatsapp: "",
    email: "",
    emailAlt: "",
    location: "",
    instagramHandle: "craftcreator",
    instagramUrl: "https://www.instagram.com/craft._.creator/?__pwa=1",
    linkedinUrl: "https://www.linkedin.com/in/anujgurav05/",
  },
  gallery: [],
};

let activeCategory = "all";
let selectedFile = null;
let siteDataSource = "checking";
let serverConfig = {
  authConfigured: false,
  imagekitConfigured: false,
};

/* ==========================================================================
   Helpers & Notifications
   ========================================================================== */
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body && typeof options.body === "string"
        ? { "Content-Type": "application/json" }
        : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function showFeedback(elementId, type, message) {
  const el = document.getElementById(elementId);
  if (!el) return;
  if (!message) {
    el.className = "form-feedback";
    el.textContent = "";
    return;
  }
  el.className = `form-feedback is-visible ${
    type === "success" ? "is-success" : "is-error"
  }`;
  el.textContent = message;
}

function resolvePreviewSrc(item) {
  if (item.url) {
    const sep = item.url.includes("?") ? "&" : "?";
    return `${item.url}${sep}tr=w-400,q-75,f-auto`;
  }
  if (item.ikPath) {
    const clean = item.ikPath.replace(/^\/+/, "");
    return `${IMAGEKIT_CDN_BASE}/portfolio/${clean}?tr=w-400,q-75,f-auto`;
  }
  return item.localPath || "";
}

function deduplicateGallery(items) {
  const seen = new Set();
  const result = [];
  for (const item of items || []) {
    if (!item || !item.category) continue;
    const key = item.fileId || item.ikPath || item.url || item.id;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push({
      id: item.id || `${item.category}-${result.length + 1}`,
      fileId: item.fileId || "",
      name: item.name || item.filename || "",
      filename: item.filename || item.name || "",
      ikPath: item.ikPath || "",
      localPath: item.localPath || "",
      url:
        item.url ||
        (item.ikPath
          ? `${IMAGEKIT_CDN_BASE}/portfolio/${item.ikPath.replace(/^\/+/, "")}`
          : ""),
      caption: item.caption || "",
      category: item.category,
    });
  }
  return result;
}

/* ==========================================================================
   Configuration Status & Statistics (Real Backend State)
   ========================================================================== */
function renderConfigStatus(config) {
  serverConfig = config || serverConfig;
  const authBadge = document.getElementById("cfg-auth");
  const ikBadge = document.getElementById("cfg-imagekit");
  const sdBadge = document.getElementById("cfg-sitedata");
  const setupNotice = document.getElementById("admin-setup-notice");

  if (authBadge) {
    authBadge.textContent = serverConfig.authConfigured
      ? "Auth: Verified Session"
      : "Auth: Missing ADMIN_PASSWORD";
    authBadge.className = `config-badge ${
      serverConfig.authConfigured ? "is-ok" : "is-warn"
    }`;
  }

  if (ikBadge) {
    ikBadge.textContent = serverConfig.imagekitConfigured
      ? "ImageKit: Connected"
      : "ImageKit: Missing Keys";
    ikBadge.className = `config-badge ${
      serverConfig.imagekitConfigured ? "is-ok" : "is-warn"
    }`;
  }

  if (sdBadge) {
    if (siteDataSource === "imagekit") {
      sdBadge.textContent = "Site Data: ImageKit Synced";
      sdBadge.className = "config-badge is-ok";
    } else if (siteDataSource === "fallback") {
      sdBadge.textContent = "Site Data: Local Fallback (Save to Sync)";
      sdBadge.className = "config-badge is-warn";
    } else {
      sdBadge.textContent = "Site Data: Checking...";
      sdBadge.className = "config-badge";
    }
  }

  if (setupNotice) {
    if (!serverConfig.imagekitConfigured) {
      setupNotice.innerHTML =
        "<strong>ImageKit Server Keys Missing:</strong> Set <code>IMAGEKIT_URL_ENDPOINT</code>, <code>IMAGEKIT_PUBLIC_KEY</code>, and <code>IMAGEKIT_PRIVATE_KEY</code> in Netlify Environment Variables to enable live ImageKit uploads, renames, deletions, and configuration saves.";
      setupNotice.hidden = false;
    } else {
      setupNotice.hidden = true;
    }
  }
}

function updateStats() {
  const byCat = { motion: 0, nature: 0, product: 0, urban: 0, instagram: 0 };
  siteData.gallery.forEach((item) => {
    if (Object.prototype.hasOwnProperty.call(byCat, item.category)) {
      byCat[item.category] += 1;
    }
  });

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };

  setText("stat-total-plates", siteData.gallery.length);
  setText("stat-motion", byCat.motion);
  setText("stat-nature", byCat.nature);
  setText("stat-product", byCat.product);
  setText("stat-urban", byCat.urban);
  setText("stat-instagram", byCat.instagram);
}

/* ==========================================================================
   Site Data Persistence (/api/site-data-save)
   ========================================================================== */
async function persistSiteDataToImageKit(feedbackId = "catalog-feedback") {
  if (!serverConfig.imagekitConfigured) {
    showFeedback(
      feedbackId,
      "error",
      "ImageKit server credentials are not configured. Cannot persist site-data.json."
    );
    return false;
  }

  const res = await apiFetch("/api/site-data-save", {
    method: "POST",
    body: JSON.stringify({ siteData }),
  });

  if (!res.ok || !res.data.saved) {
    showFeedback(
      feedbackId,
      "error",
      res.data.error || "Failed to save site-data.json to ImageKit."
    );
    return false;
  }

  siteData.updatedAt = res.data.updatedAt || new Date().toISOString();
  siteDataSource = "imagekit";
  renderConfigStatus(serverConfig);
  return true;
}

async function loadSiteDataIntoAdmin() {
  let loaded = null;

  try {
    const remoteRes = await fetch(`${REMOTE_SITE_DATA_URL}?v=${Date.now()}`, {
      cache: "no-store",
    });
    if (remoteRes.ok) {
      loaded = await remoteRes.json();
      siteDataSource = "imagekit";
    }
  } catch {
    // Fall back to local data/site-data.json
  }

  if (!loaded) {
    try {
      const localRes = await fetch(`${FALLBACK_SITE_DATA_URL}?v=${Date.now()}`, {
        cache: "no-store",
      });
      if (localRes.ok) {
        loaded = await localRes.json();
        siteDataSource = "fallback";
      }
    } catch (err) {
      console.error("Failed to load site-data.json:", err);
    }
  }

  if (loaded && typeof loaded === "object") {
    siteData = {
      ...siteData,
      ...loaded,
      hero: { ...siteData.hero, ...(loaded.hero || {}) },
      about: { ...siteData.about, ...(loaded.about || {}) },
      contact: { ...siteData.contact, ...(loaded.contact || {}) },
      gallery: deduplicateGallery(loaded.gallery || []),
    };
  }

  // Enrich missing fileIds from ImageKit when authenticated & configured
  if (serverConfig.imagekitConfigured && siteData.gallery.some((g) => !g.fileId)) {
    const enrichRes = await apiFetch("/api/site-data-get");
    if (enrichRes.ok && enrichRes.data.filesByIkPath) {
      const map = enrichRes.data.filesByIkPath;
      siteData.gallery.forEach((item) => {
        if (!item.fileId && item.ikPath && map[item.ikPath]) {
          item.fileId = map[item.ikPath].fileId;
          if (map[item.ikPath].url) item.url = map[item.ikPath].url;
        }
      });
    }
  }

  renderConfigStatus(serverConfig);
  populateSiteDetailsForm();
  updateStats();
  renderManifestList();
}

/* ==========================================================================
   Site Details Editor
   ========================================================================== */
function populateSiteDetailsForm() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val || "";
  };
  setVal("site-hero-title", siteData.hero.title);
  setVal("site-hero-subtitle", siteData.hero.subtitle);
  setVal("site-about-bio", siteData.about.biography);
  setVal("site-contact-email", siteData.contact.email);
  setVal("site-contact-phone", siteData.contact.phone);
  setVal("site-whatsapp", siteData.contact.whatsapp);
  setVal("site-location", siteData.contact.location);
  setVal("site-instagram-handle", siteData.contact.instagramHandle);
}

function initSiteDetailsForm() {
  const form = document.getElementById("site-details-form");
  const saveBtn = document.getElementById("save-site-details-btn");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showFeedback("site-details-feedback", "", "");

    const heroTitle = document.getElementById("site-hero-title")?.value.trim() || "";
    const heroSubtitle = document.getElementById("site-hero-subtitle")?.value.trim() || "";
    const aboutBio = document.getElementById("site-about-bio")?.value.trim() || "";
    const contactEmail = document.getElementById("site-contact-email")?.value.trim() || "";
    const contactPhone = document.getElementById("site-contact-phone")?.value.trim() || "";
    const whatsapp = document.getElementById("site-whatsapp")?.value.trim() || "";
    const location = document.getElementById("site-location")?.value.trim() || "";
    const instagramHandle =
      (document.getElementById("site-instagram-handle")?.value.trim() || "").replace(/^@/, "");

    if (!heroTitle || !heroSubtitle || !aboutBio || !contactEmail || !contactPhone || !location) {
      showFeedback("site-details-feedback", "error", "Please fill in all required site details.");
      return;
    }

    siteData.hero.title = heroTitle;
    siteData.hero.subtitle = heroSubtitle;
    siteData.about.biography = aboutBio;
    siteData.contact.email = contactEmail;
    siteData.contact.phone = contactPhone;
    siteData.contact.whatsapp = whatsapp || contactPhone;
    siteData.contact.location = location;
    siteData.contact.instagramHandle = instagramHandle || "craftcreator";

    const originalText = saveBtn ? saveBtn.textContent : "Save Changes";
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
    }

    const ok = await persistSiteDataToImageKit("site-details-feedback");
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = originalText;
    }

    if (ok) {
      showFeedback(
        "site-details-feedback",
        "success",
        "Site details saved to ImageKit (/config/site-data.json). Refresh the public site to view."
      );
    }
  });
}

/* ==========================================================================
   Gallery Catalog Rendering, Rename, Edit, & Delete
   ========================================================================== */
function renderManifestList() {
  const listEl = document.getElementById("admin-items-list");
  const countEl = document.getElementById("admin-item-count");
  if (!listEl || !countEl) return;

  const filtered =
    activeCategory === "all"
      ? siteData.gallery
      : siteData.gallery.filter((item) => item.category === activeCategory);

  countEl.textContent = String(filtered.length);
  listEl.innerHTML = "";

  if (!filtered.length) {
    listEl.innerHTML =
      '<p class="eyebrow" style="grid-column: 1 / -1; padding: 1.5rem 0;">No items in this category.</p>';
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.forEach((item) => {
    const card = document.createElement("div");
    card.className = "admin-item";

    const img = document.createElement("img");
    img.src = resolvePreviewSrc(item);
    img.alt = item.caption || item.filename;
    img.loading = "lazy";
    img.onerror = () => {
      if (item.localPath && img.src !== item.localPath) {
        img.src = item.localPath;
      }
    };

    const body = document.createElement("div");
    body.className = "admin-item-body";

    const captionInput = document.createElement("input");
    captionInput.type = "text";
    captionInput.value = item.caption || "";
    captionInput.placeholder = "Image caption";
    captionInput.setAttribute("aria-label", `Caption for ${item.filename}`);

    const metaRow = document.createElement("div");
    metaRow.className = "admin-item-controls";

    const categorySelect = document.createElement("select");
    categorySelect.setAttribute("aria-label", `Category for ${item.filename}`);
    GALLERY_CATEGORIES.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat.toUpperCase();
      if (cat === item.category) opt.selected = true;
      categorySelect.appendChild(opt);
    });

    const filenameInput = document.createElement("input");
    filenameInput.type = "text";
    filenameInput.value = item.filename || item.name || "";
    filenameInput.placeholder = "filename.jpg";
    filenameInput.setAttribute("aria-label", `Filename for ${item.filename}`);

    metaRow.append(categorySelect, filenameInput);

    const foot = document.createElement("div");
    foot.className = "admin-item-foot";

    const saveMetaBtn = document.createElement("button");
    saveMetaBtn.type = "button";
    saveMetaBtn.className = "btn-inline-action";
    saveMetaBtn.textContent = "Save";

    saveMetaBtn.addEventListener("click", async () => {
      showFeedback("catalog-feedback", "", "");
      const newCaption = captionInput.value.trim();
      const newCategory = categorySelect.value;
      const requestedFilename = filenameInput.value.trim();
      const currentFilename = item.filename || item.name || "";

      saveMetaBtn.disabled = true;
      saveMetaBtn.textContent = "Saving...";

      try {
        // Only call image-rename if filename actually changed
        if (requestedFilename && requestedFilename !== currentFilename) {
          const renameRes = await apiFetch("/api/image-rename", {
            method: "POST",
            body: JSON.stringify({
              fileId: item.fileId,
              ikPath: item.ikPath,
              newFileName: requestedFilename,
            }),
          });
          if (!renameRes.ok || !renameRes.data.renamed) {
            throw new Error(renameRes.data.error || "ImageKit rename failed.");
          }
          item.fileId = renameRes.data.fileId || item.fileId;
          item.name = renameRes.data.name || requestedFilename;
          item.filename = renameRes.data.name || requestedFilename;
          item.ikPath = renameRes.data.ikPath || item.ikPath;
          item.url = renameRes.data.url || item.url;
        }

        item.caption = newCaption;
        item.category = newCategory;

        const persisted = await persistSiteDataToImageKit("catalog-feedback");
        if (persisted) {
          updateStats();
          renderManifestList();
          showFeedback(
            "catalog-feedback",
            "success",
            `Saved changes for ${item.filename} to ImageKit.`
          );
        }
      } catch (err) {
        showFeedback("catalog-feedback", "error", err.message || "Update failed.");
      } finally {
        saveMetaBtn.disabled = false;
        saveMetaBtn.textContent = "Save";
      }
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-danger-link";
    removeBtn.textContent = "Remove";

    removeBtn.addEventListener("click", async () => {
      if (
        !window.confirm(
          `Permanently delete "${item.filename}" from ImageKit and remove it from the gallery?`
        )
      ) {
        return;
      }

      showFeedback("catalog-feedback", "", "");
      removeBtn.disabled = true;
      removeBtn.textContent = "Deleting...";

      try {
        const delRes = await apiFetch("/api/image-delete", {
          method: "POST",
          body: JSON.stringify({
            fileId: item.fileId,
            ikPath: item.ikPath,
          }),
        });

        if (!delRes.ok || !delRes.data.deleted) {
          throw new Error(
            delRes.data.error || "ImageKit deletion failed. Gallery record preserved."
          );
        }

        const prevGallery = [...siteData.gallery];
        siteData.gallery = siteData.gallery.filter((entry) => entry.id !== item.id);

        const persisted = await persistSiteDataToImageKit("catalog-feedback");
        if (!persisted) {
          siteData.gallery = prevGallery;
          throw new Error("File deleted from ImageKit, but site-data.json save failed.");
        }

        updateStats();
        renderManifestList();
        showFeedback(
          "catalog-feedback",
          "success",
          `Deleted ${item.filename} from ImageKit and updated site-data.json.`
        );
      } catch (err) {
        showFeedback("catalog-feedback", "error", err.message || "Delete failed.");
        removeBtn.disabled = false;
        removeBtn.textContent = "Remove";
      }
    });

    foot.append(saveMetaBtn, removeBtn);
    body.append(captionInput, metaRow, foot);
    card.append(img, body);
    fragment.appendChild(card);
  });

  listEl.appendChild(fragment);
}

function buildExportJson() {
  return JSON.stringify(siteData, null, 2);
}

function exportSiteDataJson() {
  const json = buildExportJson();
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "site-data.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function copySiteDataJson() {
  const copyBtn = document.getElementById("copy-json-btn");
  try {
    await navigator.clipboard.writeText(buildExportJson());
    if (copyBtn) {
      const prev = copyBtn.textContent;
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1500);
    }
  } catch {
    showFeedback("catalog-feedback", "error", "Clipboard write failed. Use Export instead.");
  }
}

/* ==========================================================================
   ImageKit Authenticated Upload + Auto-Sync to site-data.json
   ========================================================================== */
function uploadWithProgress(url, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && typeof onProgress === "function") {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    });
    xhr.onload = () => {
      let body = {};
      try {
        body = JSON.parse(xhr.responseText || "{}");
      } catch {
        body = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body);
      } else {
        reject(new Error(body.message || `ImageKit upload failed (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error during ImageKit upload."));
    xhr.send(formData);
  });
}

function initUploadForm() {
  const form = document.getElementById("upload-form");
  const fileInput = document.getElementById("upload-file");
  const dropzone = document.getElementById("upload-dropzone");
  const previewBox = document.getElementById("upload-preview-box");
  const previewImg = document.getElementById("upload-preview-img");
  const fileMeta = document.getElementById("upload-file-meta");
  const submitBtn = document.getElementById("upload-submit-btn");
  const progressWrap = document.getElementById("upload-progress-wrap");
  const progressBar = document.getElementById("upload-progress-bar");
  const progressPct = document.getElementById("upload-progress-pct");
  if (!form || !fileInput || !dropzone) return;

  function handleFileSelection(file) {
    if (!file || !file.type.startsWith("image/")) {
      showFeedback("upload-feedback", "error", "Please select a valid image file.");
      return;
    }
    selectedFile = file;
    if (fileMeta) {
      const kb = Math.round(file.size / 1024);
      fileMeta.textContent = `${file.name} (${kb} KB)`;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      if (previewImg && previewBox) {
        previewImg.src = e.target.result;
        previewBox.classList.add("is-visible");
      }
    };
    reader.readAsDataURL(file);
  }

  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("is-dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelection(file);
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) handleFileSelection(file);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showFeedback("upload-feedback", "", "");

    if (!serverConfig.imagekitConfigured) {
      showFeedback(
        "upload-feedback",
        "error",
        "ImageKit server credentials are not configured in Netlify Environment Variables."
      );
      return;
    }

    if (!selectedFile) {
      showFeedback("upload-feedback", "error", "Please choose an image file first.");
      return;
    }

    const folder = document.getElementById("upload-folder").value;
    const caption = document.getElementById("upload-caption").value.trim();
    if (!caption) {
      showFeedback("upload-feedback", "error", "Please enter a caption for this plate.");
      return;
    }

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Authenticating...";
    if (progressWrap) progressWrap.hidden = false;
    if (progressBar) progressBar.style.width = "0%";
    if (progressPct) progressPct.textContent = "0%";

    try {
      const authRes = await apiFetch("/api/imagekit-auth");
      if (!authRes.ok || !authRes.data.signature) {
        throw new Error(authRes.data.error || "Failed to obtain ImageKit upload signature.");
      }

      const auth = authRes.data;
      submitBtn.textContent = "Uploading...";

      const payload = new FormData();
      payload.append("file", selectedFile);
      payload.append("fileName", selectedFile.name);
      payload.append("folder", `/portfolio/${folder}`);
      payload.append("publicKey", auth.publicKey);
      payload.append("signature", auth.signature);
      payload.append("expire", String(auth.expire));
      payload.append("token", auth.token);
      payload.append("useUniqueFileName", "false");

      const uploadData = await uploadWithProgress(
        "https://upload.imagekit.io/api/v1/files/upload",
        payload,
        (pct) => {
          if (progressBar) progressBar.style.width = `${pct}%`;
          if (progressPct) progressPct.textContent = `${pct}%`;
        }
      );

      const fileName = uploadData.name || selectedFile.name;
      const newEntry = {
        id: `${folder}-${Date.now()}`,
        fileId: uploadData.fileId || "",
        name: fileName,
        filename: fileName,
        localPath:
          folder === "instagram"
            ? `images/instagram/${fileName}`
            : `images/gallery/${folder}/${fileName}`,
        ikPath: `${folder}/${fileName}`,
        url: uploadData.url || `${IMAGEKIT_CDN_BASE}/portfolio/${folder}/${fileName}`,
        caption,
        category: folder,
      };

      siteData.gallery.unshift(newEntry);
      siteData.gallery = deduplicateGallery(siteData.gallery);

      submitBtn.textContent = "Saving site-data.json...";
      const persisted = await persistSiteDataToImageKit("upload-feedback");
      if (!persisted) {
        throw new Error("Image uploaded to ImageKit, but saving site-data.json failed.");
      }

      updateStats();
      renderManifestList();

      form.reset();
      selectedFile = null;
      if (previewBox) previewBox.classList.remove("is-visible");
      if (fileMeta) fileMeta.textContent = "JPG, JPEG, PNG, WEBP";

      showFeedback(
        "upload-feedback",
        "success",
        `Uploaded ${fileName} to /portfolio/${folder} and synchronized site-data.json.`
      );
    } catch (error) {
      showFeedback("upload-feedback", "error", error.message || "ImageKit upload failed.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
      setTimeout(() => {
        if (progressWrap) progressWrap.hidden = true;
      }, 1200);
    }
  });
}

/* ==========================================================================
   Settings — Change Admin Password
   ========================================================================== */
function initChangePasswordForm() {
  const form = document.getElementById("change-password-form");
  const submitBtn = document.getElementById("save-password-btn");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showFeedback("password-feedback", "", "");

    const currentPassword = document.getElementById("current-password")?.value || "";
    const newPassword = document.getElementById("new-password")?.value || "";
    const confirmPassword = document.getElementById("confirm-password")?.value || "";

    if (!currentPassword || !newPassword || !confirmPassword) {
      showFeedback("password-feedback", "error", "Please fill in all password fields.");
      return;
    }

    if (newPassword.length < 8) {
      showFeedback("password-feedback", "error", "New password must be at least 8 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      showFeedback("password-feedback", "error", "New password and confirmation do not match.");
      return;
    }

    if (newPassword === currentPassword) {
      showFeedback("password-feedback", "error", "New password must differ from the current password.");
      return;
    }

    const originalText = submitBtn ? submitBtn.textContent : "Update Password";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Updating...";
    }

    try {
      const res = await apiFetch("/api/admin-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });

      if (!res.ok || !res.data.success) {
        throw new Error(res.data.error || "Unable to update password.");
      }

      form.reset();
      showFeedback(
        "password-feedback",
        "success",
        res.data.message || "Admin password updated successfully."
      );
    } catch (error) {
      showFeedback("password-feedback", "error", error.message || "Password update failed.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      }
    }
  });
}

/* ==========================================================================
   Session Gate & Initialization
   ========================================================================== */
function showWorkspace(sessionData) {
  const gate = document.getElementById("admin-gate");
  const app = document.getElementById("admin-app");
  const logoutBtn = document.getElementById("admin-logout-btn");
  const userBadge = document.getElementById("admin-user-badge");

  if (gate) gate.hidden = true;
  if (app) app.hidden = false;
  if (logoutBtn) logoutBtn.hidden = false;
  if (userBadge && sessionData?.email) {
    userBadge.textContent = sessionData.email;
    userBadge.hidden = false;
  }

  renderConfigStatus(sessionData?.config);
  loadSiteDataIntoAdmin();
}

function showLoginGate(authConfigured = true) {
  const gate = document.getElementById("admin-gate");
  const app = document.getElementById("admin-app");
  const logoutBtn = document.getElementById("admin-logout-btn");
  const userBadge = document.getElementById("admin-user-badge");
  const authWarn = document.getElementById("auth-config-warning");

  if (gate) gate.hidden = false;
  if (app) app.hidden = true;
  if (logoutBtn) logoutBtn.hidden = true;
  if (userBadge) userBadge.hidden = true;
  if (authWarn) authWarn.hidden = Boolean(authConfigured);
}

document.addEventListener("DOMContentLoaded", async () => {
  const loginForm = document.getElementById("admin-login-form");
  const passcodeInput = document.getElementById("admin-passcode");
  const loginSubmit = document.getElementById("admin-login-submit");
  const loginError = document.getElementById("admin-login-error");
  const logoutBtn = document.getElementById("admin-logout-btn");
  const filterTabs = document.getElementById("admin-filter-tabs");
  const exportBtn = document.getElementById("export-json-btn");
  const copyBtn = document.getElementById("copy-json-btn");
  const syncBtn = document.getElementById("sync-sitedata-btn");

  const sessionRes = await apiFetch("/api/admin-session");
  if (sessionRes.ok && sessionRes.data.authenticated) {
    showWorkspace(sessionRes.data);
  } else {
    showLoginGate(sessionRes.data?.authConfigured ?? true);
  }

  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (loginError) loginError.textContent = "";

    const password = passcodeInput?.value || "";
    if (!password) {
      if (loginError) loginError.textContent = "Please enter the studio password.";
      return;
    }

    if (loginSubmit) {
      loginSubmit.disabled = true;
      loginSubmit.textContent = "Signing in...";
    }

    const res = await apiFetch("/api/admin-login", {
      method: "POST",
      body: JSON.stringify({ password }),
    });

    if (loginSubmit) {
      loginSubmit.disabled = false;
      loginSubmit.textContent = "Sign In";
    }

    if (!res.ok || !res.data.authenticated) {
      if (loginError) {
        loginError.textContent = res.data.error || "Invalid credentials.";
      }
      return;
    }

    if (passcodeInput) passcodeInput.value = "";
    showWorkspace(res.data);
  });

  logoutBtn?.addEventListener("click", async () => {
    await apiFetch("/api/admin-logout", { method: "POST" });
    showLoginGate(true);
  });

  filterTabs?.addEventListener("click", (event) => {
    const btn = event.target.closest(".filter-btn");
    if (!btn) return;
    activeCategory = btn.dataset.category || "all";
    filterTabs.querySelectorAll(".filter-btn").forEach((el) => {
      el.classList.toggle("is-active", el === btn);
    });
    renderManifestList();
  });

  syncBtn?.addEventListener("click", async () => {
    showFeedback("catalog-feedback", "", "");
    syncBtn.disabled = true;
    syncBtn.textContent = "Saving...";
    const ok = await persistSiteDataToImageKit("catalog-feedback");
    syncBtn.disabled = false;
    syncBtn.textContent = "Save Catalog";
    if (ok) {
      showFeedback("catalog-feedback", "success", "Catalog saved to ImageKit /config/site-data.json.");
    }
  });

  exportBtn?.addEventListener("click", exportSiteDataJson);
  copyBtn?.addEventListener("click", copySiteDataJson);

  initUploadForm();
  initSiteDetailsForm();
  initChangePasswordForm();
});
