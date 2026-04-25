# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## Artifacts

- **api-server** — Express API server (shares CRUD, object storage upload URL endpoints).
- **quickshare** (TempShare brand) — React+Vite web app for no-sign-in temporary file/text sharing. 6-digit access keys, 5min–5hr auto-expiry, grouped or per-file keys, in-browser PDF page picking (`pdf-lib` + `pdfjs-dist`), audio/video trimming (`@ffmpeg/ffmpeg` loaded from CDN), and **client-side AES-256-GCM encryption**. Light/dark green theme. Note: artifact directory is still `artifacts/quickshare`; only the brand surface was renamed.

## TempShare Data Model

- `shares` (`key` PK varchar(6), `type` text|files, `text_content` legacy, `enc_text` base64, `wrapped_key`, `salt`, `key_iv`, `content_iv`, `created_at`, `expires_at`)
- `share_files` (`id` uuid, `share_key` FK CASCADE, `filename`, `mime_type`, `size` bigint, `object_path`, `wrapped_key`, `salt`, `key_iv`, `content_iv`)
- Expired shares are swept on every `/api/shares/*` request via `deleteExpiredShares()`.

## TempShare Security

- **Client-side AES-256-GCM** encryption (`artifacts/quickshare/src/lib/crypto.ts`). The browser generates a random 256-bit content key, encrypts the payload (text or file bytes) with AES-GCM, then wraps the content key with PBKDF2-SHA256 (250 000 iterations) of the user's 6-digit access code + a random 16-byte salt. The server stores ciphertext + envelope (`wrappedKey`, `salt`, `keyIv`, `contentIv`) blindly and never sees the access code or plaintext.
- The **client picks** the 6-digit access code (`generateAccessKey()`), encrypts locally, then claims the code on the server. Server returns 409 on collision; client retries with a new code (up to 5 attempts).
- File ciphertexts are uploaded to Replit object storage with the `.enc` suffix; the download page fetches the ciphertext and decrypts in-browser via `decryptForKey()`.
- Brute-force protection on lookup: `express-rate-limit` on `GET /api/shares/:key` allows 20 requests/min per IP (configured in `artifacts/api-server/src/routes/shares.ts`). Combined with auto-expiry (≤5 hr) and PBKDF2 hardening, this limits practical guessing of the small 6-digit keyspace.
