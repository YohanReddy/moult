import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMdx } from "@moult/mdx";
import type { UpdateFile } from "@moult/mdx/files";
import { SiteFrame } from "@/components/site/site-frame";
import { FeedEntry, UpdateArticle, type SiteUpdate } from "@/components/site/update-views";
import { DEFAULT_THEME } from "@/lib/theme/schema";
import { loadUpdates, localImageIssues, type BrokenFile } from "./files";

/** Serves a folder of updates with the public site's own components and default theme. Files are read again on every request. */

const label = (slug: string) => (slug.charAt(0).toUpperCase() + slug.slice(1)).replaceAll("-", " ");

function asSiteUpdate(file: UpdateFile): SiteUpdate {
  const parsed = parseMdx(file.content);
  return {
    slug: file.slug,
    title: file.title,
    summary: file.summary,
    productName: file.product ? label(file.product) : "Default product",
    publishedAt: file.releaseDate ?? file.publishedAt ?? file.scheduledFor ?? new Date(),
    tree: parsed.ok ? parsed.tree : null,
    version: file.version,
    categoryName: file.category ? label(file.category) : null,
    // Colors belong to the workspace, which a folder knows nothing about.
    categoryColor: file.category ? "gray" : null,
  };
}

function Problems({ files }: { files: BrokenFile[] }) {
  if (!files.length) return null;
  return (
    <section aria-label="Problems" className="mx-auto max-w-site px-5 pt-8 sm:px-8">
      <div className="flex flex-col gap-3 rounded-lg bg-danger-subtle px-4 py-3 text-sm text-danger-subtle-fg">
        <h2 className="font-semibold">These files will not publish</h2>
        <ul className="flex flex-col gap-2">
          {files.map((file) => (
            <li key={file.path}>
              <span className="font-mono">{file.path}</span>
              <ul className="list-disc pl-5">
                {file.issues.map((issue, index) => (
                  <li key={index}>
                    {issue.line ? `Line ${issue.line}: ` : ""}
                    {issue.message}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function page(title: string, badgeHref: string, children: ReactNode) {
  return `<!DOCTYPE html>${renderToStaticMarkup(
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <link rel="icon" href="data:," />
        <link rel="stylesheet" href="/_moult/preview.css" />
      </head>
      <body>
        <SiteFrame name="Preview" homeHref="/" theme={DEFAULT_THEME} images={{ logoLight: null, logoDark: null }} stylesheet="" badgeHref={badgeHref}>
          {children}
        </SiteFrame>
      </body>
    </html>,
  )}`;
}

const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

async function respond(target: string, badgeHref: string, pathname: string): Promise<{ status: number; type: string; body: string | Buffer }> {
  if (pathname === "/_moult/preview.css") return { status: 200, type: "text/css; charset=utf-8", body: __PREVIEW_CSS__ };
  if (pathname.startsWith("/assets/")) {
    // The images of an unpacked export, and nothing else from the disk.
    const root = path.resolve(target, "assets");
    const file = path.resolve(root, `.${pathname.slice("/assets".length)}`);
    const type = IMAGE_TYPES[path.extname(file).toLowerCase()];
    const body = type && file.startsWith(root + path.sep) ? await readFile(file).catch(() => null) : null;
    return body ? { status: 200, type, body } : { status: 404, type: "text/plain", body: "Not found." };
  }
  const html = (status: number, title: string, children: ReactNode) => ({ status, type: "text/html; charset=utf-8", body: page(title, badgeHref, children) });
  const { good, broken } = await loadUpdates(target);
  const problems = [...broken, ...good.map((entry) => ({ path: entry.path, issues: localImageIssues(entry.file) })).filter((entry) => entry.issues.length)];
  const updates = good.map(({ file }) => ({ ...asSiteUpdate(file), tags: file.tags })).sort((a, b) => Number(new Date(b.publishedAt!)) - Number(new Date(a.publishedAt!)));
  if (pathname === "/") {
    return html(
      200,
      "Preview",
      <>
        <Problems files={problems} />
        <div className="mx-auto max-w-site px-5 pt-10 pb-16 sm:px-8 sm:pt-14">
          <h1 className="pb-8 font-site-display text-3xl font-medium tracking-tight">Changelog</h1>
          <ol className="flex flex-col">
            {updates.map((update) => (
              <FeedEntry key={update.slug} update={update} href={`/${update.slug}`} />
            ))}
          </ol>
        </div>
      </>,
    );
  }
  const index = updates.findIndex((update) => pathname === `/${update.slug}`);
  if (index === -1) return html(404, "Not found", <p className="mx-auto max-w-prose px-5 py-16">There is no update at this address. A file with errors has no page until they are fixed.</p>);
  return html(
    200,
    updates[index].title,
    <UpdateArticle
      update={updates[index]}
      homeHref="/"
      newer={updates[index - 1] ?? null}
      older={updates[index + 1] ?? null}
      tags={updates[index].tags.map((name) => ({ id: name, name }))}
      hrefFor={(slug) => `/${slug}`}
    />,
  );
}

export async function startPreview(target: string, port: number, badgeHref: string) {
  // Reports a wrong folder now rather than in the browser.
  await loadUpdates(target);
  const server = http.createServer(async (request, response) => {
    const send = (status: number, type: string, body: string | Buffer) =>
      response.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src * data:; font-src 'self'" }).end(body);
    // Other sites cannot read unreleased notes by pointing a name of theirs at this machine.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? "")) return send(403, "text/plain", "Open this preview at localhost.");
    try {
      const { status, type, body } = await respond(target, badgeHref, decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname));
      send(status, type, body);
    } catch (error) {
      send(500, "text/plain; charset=utf-8", (error as Error).message);
    }
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  const address = server.address();
  return `http://localhost:${typeof address === "object" && address ? address.port : port}`;
}
