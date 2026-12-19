# Craft Creator — Anuj Gurav Photography Portfolio

Editorial photography portfolio for **Anuj Gurav (Craft Creator)** — an Electronics and Telecommunication (EXTC) Engineering graduate and Mumbai-based photographer rooted in Maharashtra's Kolhapur and Satara visual heritage. Built with a zero-build static frontend, ImageKit CDN delivery, and Netlify Functions for secure ImageKit media management.

## Project Structure

```text
portfolio-upgraded/
├── index.html                  # Homepage (Hero, Services, Projects, Instagram strip, About, Contact for Bookings)
├── projects.html               # Filterable 60-plate archive with hover/tap focus & fullscreen lightbox
├── admin.html                  # Protected ImageKit Media Manager
├── favicon.svg                 # Editorial monogram favicon
├── robots.txt                  # Search engine directives (blocks /admin.html & /api/)
├── sitemap.xml                 # Public sitemap
├── netlify.toml                # Publish config, /api/* redirects, security & cache headers
├── .env.example                # Environment variable template
├── .gitignore                  # Excludes .env, node_modules, .netlify, OS artifacts
├── css/
│   └── styles.css              # Editorial charcoal/paper/terracotta design system & responsive rules
├── js/
│   ├── main.js                 # Gallery loader, hover/tap focus, lightbox, scroll reveal
│   └── admin.js                # Server-authenticated ImageKit media console
├── data/
│   └── gallery.json            # 68-item gallery manifest (60 archive + 8 Instagram plates)
├── images/                     # Local fallback backups (68 gallery/instagram + 6 root assets)
└── netlify/
    └── functions/
        ├── _lib/
        │   └── auth.js         # Timing-safe ADMIN_PASSWORD verification & HMAC-SHA256 HttpOnly cookie sessions
        ├── admin-login.js      # POST /api/admin-login (rate-limited)
        ├── admin-logout.js     # POST /api/admin-logout
        ├── admin-session.js    # GET  /api/admin-session
        └── imagekit-auth.js    # GET  /api/imagekit-auth (admin-only upload signature)
```

## 1. ImageKit CDN Setup

- CDN Base: `https://ik.imagekit.io/psigw9slj/portfolio/`
- Grid transformation: `?tr=w-900,q-80,f-auto`
- Lightbox transformation: `?tr=w-1600,q-85,f-auto`
- Folders: `portfolio/motion`, `portfolio/nature`, `portfolio/product`, `portfolio/urban`, `portfolio/instagram`.

## 2. Simple Netlify Environment Variables Setup

No CLI commands, password hash generators, or extra software are required. In **Netlify Dashboard -> Site configuration -> Environment variables**, add these 4 variables:

| Variable | Value |
|---|---|
| `ADMIN_PASSWORD` | Your chosen studio admin password |
| `IMAGEKIT_URL_ENDPOINT` | `https://ik.imagekit.io/psigw9slj` |
| `IMAGEKIT_PUBLIC_KEY` | Your ImageKit public key |
| `IMAGEKIT_PRIVATE_KEY` | Your ImageKit private key (server-side signing only) |

The server automatically handles:
- Timing-safe verification of `ADMIN_PASSWORD`
- Server-side `HttpOnly` signed session cookie generation (deriving the signing key securely on the server)
- Login rate limiting (max 6 attempts per 15 minutes per IP)
- Short-lived ImageKit upload signatures without exposing `IMAGEKIT_PRIVATE_KEY` to the browser

## 3. Netlify Deployment (Free Tier)

1. Connect `Shevdeyash/anuj-gurav-photography` to Netlify.
2. Branch: `main`
3. Build command: *(leave empty)*
4. Publish directory: `.`
5. Functions directory: `netlify/functions` (configured in `netlify.toml`).
6. Add the 4 environment variables above and deploy.
