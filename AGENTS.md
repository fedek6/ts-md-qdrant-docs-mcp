# AGENTS.md

Single-file MCP server (`src/index.ts`): semantic search over markdown docs via Qdrant + Ollama embeddings, exposed as Streamable HTTP on `POST :8000/mcp` (stateless: fresh server+transport per request).

## Toolchain

- pnpm is enforced (`packageManager`, `devEngines`). Node >= 26. ESM (`"type": "module"`).
- No tests — `pnpm test` exits 1 by design. Verification is `pnpm build` (tsc) only.
- tsconfig is strict beyond defaults: `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`. This is why env access uses `process.env["KEY"]` and optional client options use conditional spread — keep that style.

## Commands

- `pnpm dev` — tsx watch, auto-loads `.env` (repo-root, gitignored).
- `pnpm build` — tsc to `dist/` (gitignored; `dist/` in the working tree is stale build output, don't hand-edit).
- `pnpm inspect` — MCP Inspector against the running server.

## Runtime prerequisites (external — not in this repo)

- A running Qdrant (collection from `QDRANT_COLLECTION`, default `docs`) **already populated**, and an Ollama endpoint with the embed model from `EMBED_MODEL` (default `bge-m3:latest`). Ingestion lives outside this repo; the ingest script is in https://github.com/fedek6/ts-md-qdrant-ingest. The embed model **must match** whatever populated the collection, or search returns junk silently.
- `DOCS_ROOT` (default `./docs`) must contain the markdown files on disk at request time: `get_document` reads files from disk, while `search_docs` reads Qdrant. If these diverge, `get_document` 404s on sources returned by search.
- `docs/*` is gitignored except `docs/.gitkeep` — doc content is not part of the repo.
- Env vars: `OLLAMA_URL` (required, no default), `EMBED_MODEL`, `QDRANT_COLLECTION`, `QDRANT_URL`, `QDRANT_PORT`, `QDRANT_API_KEY` (optional), `DOCS_ROOT`.
