import "server-only";
import { render, toPlainText } from "@react-email/render";
import type { Root } from "mdast";
import type { ReactElement, ReactNode } from "react";
import { EMAIL_COLORS as C } from "@/lib/tokens/email";
import { EmailContent } from "./content";

/** What every email about a site carries: how it looks and, by law, who sent it and from where. */
export type EmailBrand = {
  /** The workspace's public name. */
  name: string;
  accent: string;
  accentFg: string;
  logo: { url: string; width: number; height: number } | null;
  siteUrl: string;
  postalAddress: string;
};

const font = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const small = { margin: "0 0 8px", fontSize: 13, lineHeight: "20px", color: C.faint } as const;
const footerLink = { color: C.faint, textDecoration: "underline" } as const;

function Layout({ brand, title, preview, footer, children }: { brand: EmailBrand; title: string; preview: string; footer: ReactNode; children: ReactNode }) {
  return (
    <html lang="en">
      {/* eslint-disable-next-line @next/next/no-head-element -- a whole HTML document for an inbox, not a page */}
      <head>
        <meta httpEquiv="Content-Type" content="text/html; charset=UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <title>{title}</title>
      </head>
      <body style={{ margin: 0, padding: 0, background: C.canvas, fontFamily: font, color: C.fg }}>
        <div data-skip-in-text="true" style={{ display: "none", overflow: "hidden", lineHeight: "1px", maxHeight: 0, maxWidth: 0, opacity: 0 }}>
          {preview}
        </div>
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0}>
          <tbody>
            <tr>
              <td align="center" style={{ padding: "24px 12px" }}>
                <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0} style={{ maxWidth: 600, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10 }}>
                  <tbody>
                    <tr>
                      <td style={{ padding: "24px 28px 0" }}>
                        <a href={brand.siteUrl} style={{ color: C.fg, fontSize: 15, fontWeight: 600, textDecoration: "none" }}>
                          {brand.logo ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={brand.logo.url} alt={brand.name} height={28} width={Math.round((brand.logo.width / brand.logo.height) * 28)} style={{ display: "block", border: 0 }} />
                          ) : (
                            brand.name
                          )}
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <td style={{ padding: "20px 28px 28px", fontSize: 16, lineHeight: "26px" }}>{children}</td>
                    </tr>
                  </tbody>
                </table>
                <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0} style={{ maxWidth: 600 }}>
                  <tbody>
                    <tr>
                      <td style={{ padding: "20px 28px 0" }}>
                        {footer}
                        <p style={{ ...small, whiteSpace: "pre-line" }}>{brand.postalAddress}</p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  );
}

const Title = ({ children }: { children: ReactNode }) => <h1 style={{ margin: "0 0 12px", fontSize: 26, lineHeight: "34px", fontWeight: 600 }}>{children}</h1>;

const Button = ({ href, brand, children }: { href: string; brand: EmailBrand; children: ReactNode }) => (
  <a href={href} style={{ display: "inline-block", padding: "10px 18px", borderRadius: 6, background: brand.accent, color: brand.accentFg, fontSize: 15, fontWeight: 600, textDecoration: "none" }}>
    {children}
  </a>
);

async function toEmail(element: ReactElement) {
  const html = await render(element);
  const text = toPlainText(html, { selectors: ["h1", "h2", "h3", "h4"].map((selector) => ({ selector, options: { uppercase: false } })) });
  return { html, text };
}

export type UpdateEmailContent = {
  title: string;
  summary: string;
  tree: Root;
  /** "Atlas · v2.4.0": the product and version, when the reader needs them. */
  meta: string | null;
  url: string;
  preferencesUrl: string;
  unsubscribeUrl: string;
};

/** The email for a published update. Its links hold whatever addresses it is given; the sender fills them in. */
export function renderUpdateEmail(brand: EmailBrand, content: UpdateEmailContent) {
  const resolve = (url: string) => (url.startsWith("#") ? `${content.url}${url}` : /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : new URL(url, brand.siteUrl).toString());
  return toEmail(
    <Layout
      brand={brand}
      title={content.title}
      preview={content.summary || content.title}
      footer={
        <>
          <p style={small}>You get this because you subscribed to updates from {brand.name}.</p>
          <p style={small}>
            <a href={content.unsubscribeUrl} style={footerLink}>
              Unsubscribe
            </a>
            {" · "}
            <a href={content.preferencesUrl} style={footerLink}>
              Email preferences
            </a>
          </p>
        </>
      }
    >
      {content.meta ? <p style={{ ...small, margin: "0 0 6px" }}>{content.meta}</p> : null}
      <Title>{content.title}</Title>
      {content.summary ? <p style={{ margin: "0 0 20px", fontSize: 17, lineHeight: "28px", color: C.muted }}>{content.summary}</p> : null}
      <EmailContent tree={content.tree} resolve={resolve} accent={brand.accent} />
      <p style={{ margin: "24px 0 0" }}>
        <Button href={content.url} brand={brand}>
          View online
        </Button>
      </p>
    </Layout>,
  );
}

/** Asks the owner of an address to confirm. Only this link starts a subscription. */
export function renderConfirmEmail(brand: EmailBrand, content: { url: string; unsubscribeUrl: string; products: string[]; days: number }) {
  return toEmail(
    <Layout
      brand={brand}
      title="Confirm your subscription"
      preview={`Confirm to get updates from ${brand.name} by email.`}
      footer={
        <>
          <p style={small}>Someone entered this address at {brand.siteUrl}. If it wasn’t you, ignore this email and nothing more will come.</p>
          <p style={small}>
            <a href={content.unsubscribeUrl} style={footerLink}>
              Unsubscribe
            </a>
          </p>
        </>
      }
    >
      <Title>Confirm your subscription</Title>
      <p style={{ margin: "0 0 20px" }}>
        {content.products.length ? `Confirm to get an email when ${brand.name} publishes an update about ${new Intl.ListFormat("en").format(content.products)}.` : `Confirm to get an email when ${brand.name} publishes an update.`}
      </p>
      <p style={{ margin: "0 0 20px" }}>
        <Button href={content.url} brand={brand}>
          Confirm subscription
        </Button>
      </p>
      <p style={{ ...small, margin: 0 }}>The link works for {content.days} days.</p>
    </Layout>,
  );
}

/** Sent when someone who is subscribed fills in the form again. The form itself says nothing about it. */
export function renderAlreadySubscribedEmail(brand: EmailBrand, content: { preferencesUrl: string; unsubscribeUrl: string }) {
  return toEmail(
    <Layout
      brand={brand}
      title="You’re already subscribed"
      preview={`You already get updates from ${brand.name}.`}
      footer={
        <p style={small}>
          <a href={content.unsubscribeUrl} style={footerLink}>
            Unsubscribe
          </a>
        </p>
      }
    >
      <Title>You’re already subscribed</Title>
      <p style={{ margin: "0 0 20px" }}>Someone entered this address in the subscribe form at {brand.siteUrl}. You already get updates from {brand.name}, so there’s nothing to do.</p>
      <p style={{ margin: 0 }}>
        <Button href={content.preferencesUrl} brand={brand}>
          Email preferences
        </Button>
      </p>
    </Layout>,
  );
}
