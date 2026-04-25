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
- **quickshare** — React+Vite web app for no-sign-in temporary file/text sharing. 6-digit access keys, 5min–5hr auto-expiry, grouped or per-file keys, in-browser PDF page picking (`pdf-lib` + `pdfjs-dist`) and audio/video trimming (`@ffmpeg/ffmpeg` loaded from CDN). Light/dark green theme.

## QuickShare Data Model

- `shares` (`key` PK varchar(6), `type` text|files, `text_content`, `created_at`, `expires_at`)
- `share_files` (`id` uuid, `share_key` FK CASCADE, `filename`, `mime_type`, `size` bigint, `object_path`)
- Expired shares are swept on every `/api/shares/*` request via `deleteExpiredShares()`.
