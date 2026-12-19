# Craft Creator — Anuj Gurav Photography & Videography Portfolio

Production editorial portfolio for **Anuj Gurav (Craft Creator)** — a Mumbai-based Marathi photographer, videographer, and Electronics & Telecommunication Engineer. Built with a zero-build static frontend, ImageKit CDN delivery, Netlify Functions, and Supabase PostgreSQL for booking enquiry management (Option B).

## Project Structure

```text
portfolio-upgraded/
├── index.html                  # Homepage (Hero, Services, Projects, Instagram strip, About, Booking)
├── projects.html               # Filterable 60-plate archive & fullscreen keyboard lightbox
├── admin.html                  # Protected Studio Console (Enquiries + ImageKit Media Manager)
├── favicon.svg                 # Editorial monogram favicon
├── robots.txt                  # Search engine directives (blocks /admin.html & /api/)
├── sitemap.xml                 # Public sitemap
├── netlify.toml                # Publish config, /api/* redirects, security & cache headers
├── .env.example                # Required environment variable template
├── .gitignore                  # Excludes .env, node_modules, .netlify, OS artifacts
├── css/
│   └── styles.css              # Editorial charcoal/paper design system & responsive rules
├── js/
│   ├── main.js                 # Gallery loader, lightbox, scroll reveal, Option B booking form
│   └── admin.js                # Server-authenticated studio console & ImageKit upload client
├── data/
│   └── gallery.json            # 68-item gallery manifest (60 archive + 8 Instagram plates)
├── images/                     # Local fallback backups (68 gallery/instagram + 6 root assets)
├── supabase/
│   └── schema.sql              # PostgreSQL schema & strict RLS policies for enquiries & gallery
└── netlify/
    └── functions/
        ├── _lib/
        │   ├── auth.js         # Salted scrypt verification, HMAC-SHA256 HttpOnly cookie sessions
        │   ├── rateLimit.js    # Sliding-window rate limiter
        │   └── supabase.js     # Server-side Supabase PostgREST helper
        ├── admin-login.js      # POST /api/admin-login
        ├── admin-logout.js     # POST /api/admin-logout
        ├── admin-session.js    # GET  /api/admin-session
        ├── booking-submit.js   # POST /api/booking-submit (validation, honeypot, rate limit, DB insert)
        ├── enquiries.js        # GET/PATCH/DELETE /api/enquiries (admin-only)
        ├── gallery.js          # GET/POST/PATCH/DELETE /api/gallery
        └── imagekit-auth.js    # GET  /api/imagekit-auth (admin-only upload signature)
```

## 1. ImageKit CDN Setup

- CDN Base: `https://ik.imagekit.io/psigw9slj/portfolio/`
- Grid transformation: `?tr=w-900,q-80,f-auto`
- Lightbox transformation: `?tr=w-1600,q-85,f-auto`
- Folders: `portfolio/motion`, `portfolio/nature`, `portfolio/product`, `portfolio/urban`, `portfolio/instagram`.
- For authenticated uploads from `admin.html`, set `IMAGEKIT_URL_ENDPOINT`, `IMAGEKIT_PUBLIC_KEY`, and `IMAGEKIT_PRIVATE_KEY` in Netlify Environment Variables. Never expose the private key in frontend code.

## 2. Supabase Database Setup (Option B Booking Management)

1. Create a free-tier project at [supabase.com](https://supabase.com/).
2. Open the **SQL Editor** and run the entire contents of `supabase/schema.sql`.
3. This creates `public.enquiries` and `public.gallery_items` with Row Level Security (RLS) enabled and all `anon`/`authenticated` access revoked—only server-side Netlify Functions using `SUPABASE_SERVICE_ROLE_KEY` can read or write data.
4. Copy your **Project URL** (`SUPABASE_URL`) and **Service Role Key** (`SUPABASE_SERVICE_ROLE_KEY`) into Netlify Environment Variables.

## 3. Admin Authentication Setup

`admin.html` is unlinked from public navigation, marked `noindex, nofollow`, and protected by server-side authentication (`POST /api/admin-login`) issuing an `HttpOnly`, `SameSite=Lax`, `Secure` HMAC-SHA256 session cookie.

Generate your secrets before deploying:

1. **Session Secret (`SESSION_SECRET`)**: 64+ random hex characters.
2. **Admin Password Hash (`ADMIN_PASSWORD_HASH`)**: salted scrypt hash in the format `<salt_hex>:<scrypt_hash_hex>`.

Example using Node.js:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "const c=require('crypto'),p='YOUR_STRONG_PASSWORD',s=c.randomBytes(16).toString('hex');console.log(s+':'+c.scryptSync(p,s,64).toString('hex'))"
```

## 4. Environment Variables (Netlify)

Set these in **Netlify Dashboard -> Site configuration -> Environment variables** (see `.env.example`):

| Variable | Purpose |
|---|---|
| `ADMIN_PASSWORD_HASH` | Salted scrypt hash for studio console login |
| `SESSION_SECRET` | Secret key for signing HttpOnly session cookies |
| `ADMIN_EMAIL` | Optional display email in console header |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase key (never exposed to browser) |
| `IMAGEKIT_URL_ENDPOINT` | `https://ik.imagekit.io/psigw9slj` |
| `IMAGEKIT_PUBLIC_KEY` | ImageKit public key |
| `IMAGEKIT_PRIVATE_KEY` | ImageKit private key (server-side signing only) |

## 5. Netlify Deployment (Free Tier)

1. Connect the GitHub repository `Shevdeyash/anuj-gurav-photography` to Netlify.
2. Branch: `main`
3. Build command: *(leave empty — static HTML/CSS/JS + Netlify Functions)*
4. Publish directory: `.`
5. Functions directory: `netlify/functions` (auto-detected from `netlify.toml`).
6. Add the environment variables above and trigger a deploy.
