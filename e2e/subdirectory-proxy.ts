import http from "node:http";
import net from "node:net";

/**
 * Stands in for a customer's own server in the subdirectory test: it serves its own home page and
 * forwards `<basePath>/*` and `/_moult/*` to the workspace's Moult subdomain, exactly as the
 * recipes in /docs/guides/subdirectory do. The Host header is set to the subdomain.
 */
export function startCustomerSite(options: { port: number; basePath: string; upstreamHost: string; upstreamPort: number }) {
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    const forward = url === options.basePath || url.startsWith(`${options.basePath}/`) || url.startsWith(`${options.basePath}?`) || url.startsWith("/_moult/");
    if (!forward) {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html><title>Customer site</title><h1>Customer home</h1>");
      return;
    }
    const upstream = http.request(
      { host: "127.0.0.1", port: options.upstreamPort, path: url, method: req.method, headers: { ...req.headers, host: options.upstreamHost } },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      },
    );
    upstream.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  // WebSocket upgrades (the dev server's hot reload) pass straight through.
  server.on("upgrade", (req, socket, head) => {
    const upstream = net.connect(options.upstreamPort, "127.0.0.1", () => {
      const headers = Object.entries({ ...req.headers, host: options.upstreamHost }).map(([key, value]) => `${key}: ${value}`);
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers.join("\r\n")}\r\n\r\n`);
      upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });
  return new Promise<http.Server>((resolve) => server.listen(options.port, "127.0.0.1", () => resolve(server)));
}
