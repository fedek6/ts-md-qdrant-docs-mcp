# ts-md-qdrant-docs-mcp

A tiny [Model Context Protocol](https://modelcontextprotocol.io) server that gives MCP clients (like OpenCode, Claude, etc.) semantic search over a folder of markdown documentation.

Docs are embedded with [Ollama](https://ollama.com), indexed in [Qdrant](https://qdrant.tech), and served over Streamable HTTP at `POST :8000/mcp`.

## Disclaimer

⚠️ This project was **vibe coded** — largely written by an AI assistant, with small additions and fixes from a human programmer. It works for its intended use, but expect the usual rough edges of AI-generated code: use at your own risk, review before deploying anything serious, and no warranty is provided.

## Content

Put docs in `docs/` (gitignored) and run `pnpm dev` to serve them. Directories need to have the same name as embedded files (embed `nestjs` directory, put docs in `docs/nestjs` directory etc.).

## Tools

| Tool | What it does |
| --- | --- |
| `search_docs` | Semantic search over the indexed docs. Returns deduplicated, best-matching **files** with a snippet each. |
| `get_document` | Reads the full markdown file for a `source` returned by `search_docs`. |

The two-step search → read flow is intentional: search returns partial snippets so the client can fetch whole files only when needed.

## Requirements

- Node.js >= 26
- [pnpm](https://pnpm.io) (enforced via `packageManager`)
- A running Ollama instance with the embedding model you configure (default `bge-m3:latest`)
- A running Qdrant instance with a populated collection

> **Note:** this repo contains no ingestion script — it lives in [ts-md-qdrant-ingest](https://github.com/fedek6/ts-md-qdrant-ingest). You populate the Qdrant collection with it, and the embedding model **must match** whatever was used at ingest time — otherwise search silently returns garbage.

## Setup

1. Install dependencies:

   ```sh
   pnpm install
   ```

2. Copy the environment template and edit it:

   ```sh
   cp .env.example .env
   ```

   | Variable | Default | Description |
   | --- | --- | --- |
   | `OLLAMA_URL` | — (required) | Ollama base URL |
   | `EMBED_MODEL` | `bge-m3:latest` | Embedding model; must match the ingest model |
   | `QDRANT_URL` | `http://localhost` | Qdrant host |
   | `QDRANT_PORT` | `6333` | Qdrant port |
   | `QDRANT_API_KEY` | — | Optional Qdrant API key |
   | `QDRANT_COLLECTION` | `docs` | Collection to search |
   | `DOCS_ROOT` | `./docs` | Markdown files served by `get_document` |

3. Point `DOCS_ROOT` at your markdown docs (this repo keeps them under `docs/`, which is gitignored).

## Run

```sh
pnpm dev      # tsx watch, auto-loads .env — server on :8000/mcp
pnpm build    # compile to dist/
pnpm inspect  # MCP Inspector against the running server
```

Connect any MCP client to `http://localhost:8000/mcp` (Streamable HTTP, stateless — a fresh server per request).

## Architecture

Everything lives in [`src/index.ts`](src/index.ts) on purpose: Express serves the MCP endpoint, each request gets its own `McpServer` + `StreamableHTTPServerTransport`, queries are embedded via Ollama's `/api/embed`, and search results are over-fetched then deduplicated by source file before being returned.
