# Feel the Game — Sportswear E-Commerce Store

Sports-mode e-commerce site built with **Bun** and **Astro SSR**, featuring WhatsApp ordering (`+94 77 669 1965`), a **hidden, strongly authenticated `/admin` panel** (not linked from the storefront) with a **built-in 5-step How-To Guide**, and hardened web security headers.

## Quick Start (Commands to Execute)

> **Note:** On macOS, if `bun` is not in your shell `PATH`, add it first:
> ```bash
> export PATH="$HOME/.bun/bin:$PATH"
> ```

```bash
cd "/Users/bevan/teqniqks/Repos/Johan/Feel The Game"

bun install                  # Install dependencies
bun run admin:setup          # One-time: create strong admin password + optional 2FA in .env
bun run dev                  # Start storefront + /admin locally
bun run catalog:validate     # Validate site.json, products.json & all WebP photos
bun run catalog:clean-orphans # Remove unused photos in public/images/products/
bun run test                 # Run security, auth, TOTP, photo & WhatsApp tests
bun run check                # Run TypeScript checks + catalog validation
bun run build                # Build production server into dist/
bun run start                # Run production server (dist/server/entry.mjs)
```

## Accessing `/admin` (No Storefront Links)

There are **zero links** to `/admin` on the main storefront, and `robots.txt` + `X-Robots-Tag: noindex, nofollow, noarchive` prevent search engines from indexing it.

1. Run **`bun run admin:setup`** once to generate:
   - `ADMIN_USERNAME` (default: `admin`)
   - `ADMIN_PASSWORD_HASH` (**scrypt** salted hash, min 12-character password)
   - `ADMIN_SESSION_SECRET` (32-byte random HMAC signing key)
   - `ADMIN_TOTP_SECRET` (optional **2FA Authenticator App** — Google Authenticator, Authy, 1Password)
   - Saved to `.env` with `chmod 600` (gitignored).
2. Restart the server and open **`http://localhost:4321/admin`** (or `https://yourdomain.com/admin` in production).
3. Inside `/admin`, open the **How-To Guide** tab for the built-in 5-step tutorial covering:
   - Adding sportswear items
   - Drag-and-drop photo uploading & primary cover ordering
   - Sale prices, badges, featured items, and Sold Out toggles
   - Bulk editing, importing, and backing up `products.json` (with copyable template)
   - Cleaning unused photos and editing store settings (`+94 77 669 1965`)

All changes saved in `/admin` take effect **immediately** on the live storefront (no rebuild required).

## Web Security Practices Implemented

- **Fail-Closed Auth**: `/admin` stays locked until `ADMIN_PASSWORD_HASH` and `ADMIN_SESSION_SECRET` are configured (no default passwords).
- **Strong Authentication**: `scrypt` password hashing (`N=16384, r=8, p=1`), optional RFC 6238 **TOTP 2FA** with replay protection, constant-time comparisons (`crypto.timingSafeEqual`), and sliding-window **rate limiting** (5 failed attempts per 15 minutes).
- **Hardened Sessions & Logout**: HMAC-SHA256 signed `HttpOnly; SameSite=Lax` cookies (using the `__Host-` prefix + `Secure` automatically on HTTPS), 8-hour TTL, per-session CSRF token (`X-Admin-CSRF`), server-side revocation, and `Clear-Site-Data` on sign-out.
- **Per-Request Nonce CSP**: `src/middleware.ts` generates a fresh cryptographic nonce on every HTML response (`script-src 'self' 'nonce-...'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `upgrade-insecure-requests` on HTTPS), plus `HSTS`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, and `CORP`.
- **Cross-Site Isolation**: `/api/admin/*` enforces `Sec-Fetch-Site` and `Origin` checks before authentication checks.
- **Safe Photo Pipeline**: Magic-byte validation (JPEG/PNG/WebP/AVIF only — blocks SVGs/HTML/scripts), 10 MB cap, automatic EXIF/GPS metadata stripping, resize to `.webp`, and strict path-traversal containment.
- **Safe DOM & Input Validation**: Zero `innerHTML` with dynamic data, Zod validation on every JSON save, and timestamped backups in `.admin-backups/`.

## Deploying (Docker / Railway / Render / Fly.io / VPS)

Because `/admin` writes live JSON edits and uploaded photos on the server, deploy as a Bun/Node service with a persistent volume mounted at `/data`:

```bash
docker build -t feel-the-game .
docker run -d -p 8080:8080 \
  -v ftg_data:/data \
  -e ADMIN_USERNAME=admin \
  -e ADMIN_PASSWORD_HASH="scrypt$..." \
  -e ADMIN_SESSION_SECRET="..." \
  -e ADMIN_TOTP_SECRET="..." \
  -e FTG_SECURE_COOKIES=true \
  feel-the-game
```

Run `bun run admin:setup` (without `--write`) to print env values ready to paste into your hosting provider's secret manager. Always serve production behind HTTPS.
