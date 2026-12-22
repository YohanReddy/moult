import { env } from "@/lib/env";

/*
 * Content Security Policy for public sites and the appearance preview, the pages that render
 * customer content and custom CSS (CLAUDE.md, D32). Proxy sets it per request with a fresh nonce;
 * Next.js reads the nonce from the request's CSP header and puts it on its own scripts and styles,
 * and the site frame puts it on the theme stylesheet. No inline script or style runs without it.
 */

const appOrigin = new URL(env.APP_URL).origin;
const dev = env.NODE_ENV === "development";

export function newNonce() {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
}

export function siteCsp(nonce: string, opts: { framedByApp?: boolean; host?: string } = {}) {
  return [
    "default-src 'self'",
    // React uses eval for error overlays in development only.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // Uploaded logos and content images are served from the app host. Content may embed https images.
    `img-src 'self' data: blob: https: ${appOrigin}`,
    "font-src 'self'",
    // The host that rendered the page, which is not the page's own under subdirectory hosting.
    `connect-src 'self'${opts.host ? ` ${new URL(env.APP_URL).protocol}//${opts.host}` : ""}${dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Public sites are never framed. The appearance preview is framed by the app only.
    `frame-ancestors ${opts.framedByApp ? "'self'" : "'none'"}`,
  ].join("; ");
}
