import express from "express";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { QdrantClient } from "@qdrant/js-client-rest";

const QDRANT_API_KEY = process.env["QDRANT_API_KEY"] ?? undefined;
const PORT = process.env["PORT"] ? Number(process.env["PORT"]) : 8000;
const HOST = process.env["HOST"] ?? "localhost";

const env = (k: string, d?: string): string => {
  const v = process.env[k] ?? d;
  if (v === undefined) throw new Error(`Missing env ${k}`);
  return v;
};

const OLLAMA_URL = env("OLLAMA_URL");
const MODEL = env("EMBED_MODEL", "bge-m3:latest"); // must match ingest model
const COLLECTION = env("QDRANT_COLLECTION", "docs");
const DOCS_ROOT = path.resolve(env("DOCS_ROOT", "./docs"));
const qdrant = new QdrantClient({
  url: env("QDRANT_URL", "http://localhost"),
  port: Number(env("QDRANT_PORT", "6333")),
  ...(QDRANT_API_KEY ? { apiKey: QDRANT_API_KEY } : undefined),
});

async function embed(text: string): Promise<number[]> {
  const res = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, input: text }),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { embeddings: number[][] };
  return data.embeddings[0] ? data.embeddings[0] : [];
}

function getServer() {
  const server = new McpServer({ name: "qdrant-docs", version: "1.0.0" });

  server.registerTool(
    "search_docs",
    {
      title: "Search docs",
      description:
        "Semantic search over the indexed documentation. Returns the best matching FILES " +
        "(deduplicated) with a short snippet each. Snippets are partial: call get_document " +
        "with the `source` to read the full file before answering.",
      inputSchema: {
        query: z.string().describe("Natural language query"),
        docSet: z
          .string()
          .optional()
          .describe("Restrict to a doc set, e.g. 'nestjs'"),
        limit: z.number().int().min(1).max(20).default(5),
      },
    },
    async ({ query, docSet, limit }) => {
      const vector = await embed(query);

      const { points } = await qdrant.query(COLLECTION, {
        query: vector,
        limit: limit * 4, // over-fetch, then dedupe by file
        with_payload: true,
        ...(docSet !== undefined
          ? { filter: { must: [{ key: "docSet", match: { value: docSet } }] } }
          : {}),
      });

      const bySource = new Map<
        string,
        { score: number; headings: unknown; snippet: string }
      >();
      for (const p of points) {
        const pl = (p.payload ?? {}) as Record<string, any>;
        const source = String(pl["source"] ?? "");
        if (!source || bySource.has(source)) continue; // points come sorted by score
        bySource.set(source, {
          score: p.score,
          headings: pl["headings"],
          snippet: String(pl["text"] ?? "").slice(0, 300),
        });
      }

      const results = [...bySource.entries()]
        .slice(0, limit)
        .map(([source, r]) => ({
          source,
          score: Number(r.score.toFixed(4)),
          headings: r.headings,
          snippet: r.snippet,
        }));
      return {
        content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
      };
    },
  );

  server.registerTool(
    "list_docsets",
    {
      title: "List doc sets",
      description:
        "List all distinct `docSet` values present in the indexed documentation, " +
        "with the number of chunks per set. Pass one of these values as the `docSet` " +
        "argument of search_docs to restrict a search to a single doc set.",
      inputSchema: {},
    },
    async () => {
      try {
        const { hits } = await qdrant.facet(COLLECTION, {
          key: "docSet",
          limit: 100,
        });
        const docSets = hits.map((h) => ({
          docSet: String(h.value),
          chunks: h.count,
        }));
        return {
          content: [{ type: "text", text: JSON.stringify(docSets, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text:
                `Could not list doc sets: ${String(err)}. ` +
                "This usually means the `docSet` payload field is not indexed in Qdrant.",
            },
          ],
        };
      }
    },
  );

  server.registerTool(
    "get_document",
    {
      title: "Get full document",
      description:
        "Return the full markdown file for a `source` value returned by search_docs.",
      inputSchema: {
        source: z.string().describe("Exact `source` from search_docs"),
      },
    },
    async ({ source }) => {
      const full = path.resolve(DOCS_ROOT, source);
      if (!full.startsWith(DOCS_ROOT + path.sep) || !full.endsWith(".md")) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid source path" }],
        };
      }
      try {
        const text = await readFile(full, "utf8");
        return { content: [{ type: "text", text }] };
      } catch {
        return {
          isError: true,
          content: [{ type: "text", text: `Not found: ${source}` }],
        };
      }
    },
  );

  return server;
}

const app = express();
app.use(express.json());

// Stateless: fresh server + transport per request
app.post("/mcp", async (req, res) => {
  const server = getServer();
  const transport = new StreamableHTTPServerTransport({
    // sessionIdGenerator: undefined,
  });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

const notAllowed = (_: express.Request, res: express.Response) =>
  res.status(405).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed." },
    id: null,
  });
app.get("/mcp", notAllowed);
app.delete("/mcp", notAllowed);

app.listen(PORT, HOST, () => console.log(`md-qdrant-docs MCP listening on http://${HOST}:${PORT}/mcp`));
