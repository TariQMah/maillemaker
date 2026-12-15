// One local server: the app (Vite), the MCP endpoint at /mcp, and the /bridge socket to the open tab.
import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer as createVite } from "vite";
import { attachBridge } from "./bridge.ts";
import { createMcpServer } from "./tools.ts";

const PORT = Number(process.env.MAILLEMAKER_PORT ?? 5178);
const HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
const ORIGINS = HOSTS.map((h) => `http://${h}`);

const http = createServer();
const vite = await createVite({ server: { middlewareMode: true, hmr: { server: http } }, appType: "spa" });

async function readJson(req: import("node:http").IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
}

http.on("request", async (req, res) => {
  if (new URL(req.url ?? "/", "http://x").pathname !== "/mcp") {
    vite.middlewares(req, res);
    return;
  }
  try {
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    // stateless: a fresh server + transport per request
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableDnsRebindingProtection: true, allowedHosts: HOSTS });
    const server = createMcpServer();
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, await readJson(req));
  } catch (err) {
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: err instanceof Error ? err.message : String(err) }, id: null }));
  }
});

attachBridge(http, ORIGINS[0] + "/", ORIGINS);
http.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`maillemaker: app ${ORIGINS[0]}/  mcp ${ORIGINS[0]}/mcp\n`);
});
