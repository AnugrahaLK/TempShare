import { Router, type IRouter, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import {
  CreateTextShareBody,
  CreateTextShareResponse,
  CreateFileSharesBody,
  CreateFileSharesResponse,
  GetShareParams,
  GetShareResponse,
  GetShareStatsResponse,
} from "@workspace/api-zod";
import {
  db,
  sharesTable,
  shareFilesTable,
  type ShareRow,
  type ShareFileRow,
} from "@workspace/db";
import { and, eq, gt, sql } from "drizzle-orm";

const router: IRouter = Router();

const MAX_ENC_TEXT_LENGTH = 400_000;

const lookupLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many lookup attempts. Please slow down." },
});

async function deleteExpiredShares(): Promise<void> {
  await db.delete(sharesTable).where(sql`${sharesTable.expiresAt} <= NOW()`);
}

async function isKeyTaken(key: string): Promise<boolean> {
  const existing = await db
    .select({ key: sharesTable.key })
    .from(sharesTable)
    .where(eq(sharesTable.key, key))
    .limit(1);
  return existing.length > 0;
}

router.post("/shares/text", async (req: Request, res: Response) => {
  try {
    const parsed = CreateTextShareBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request body" });
      return;
    }
    const { key, encText, encryption, expiryMinutes } = parsed.data;

    if (encText.length > MAX_ENC_TEXT_LENGTH) {
      res
        .status(400)
        .json({ error: `Text payload too large (max ${MAX_ENC_TEXT_LENGTH} chars of base64)` });
      return;
    }

    await deleteExpiredShares();

    if (await isKeyTaken(key)) {
      res.status(409).json({ error: "Key collision, please retry" });
      return;
    }

    const expiresAt = new Date(Date.now() + expiryMinutes * 60_000);

    await db.insert(sharesTable).values({
      key,
      type: "text",
      encText,
      wrappedKey: encryption.wrappedKey,
      salt: encryption.salt,
      keyIv: encryption.keyIv,
      contentIv: encryption.contentIv,
      expiresAt,
    });

    res.json(
      CreateTextShareResponse.parse({
        key,
        expiresAt: expiresAt.toISOString(),
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Error creating text share");
    res.status(500).json({ error: "Failed to create text share" });
  }
});

router.post("/shares/files", async (req: Request, res: Response) => {
  try {
    const parsed = CreateFileSharesBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request body" });
      return;
    }
    const { shares: groups, expiryMinutes } = parsed.data;

    await deleteExpiredShares();

    const seenKeys = new Set<string>();
    for (const g of groups) {
      if (seenKeys.has(g.key)) {
        res.status(400).json({ error: "Duplicate keys in submission" });
        return;
      }
      seenKeys.add(g.key);
      if (await isKeyTaken(g.key)) {
        res
          .status(409)
          .json({ error: `Key collision on ${g.key}, please retry` });
        return;
      }
    }

    const expiresAt = new Date(Date.now() + expiryMinutes * 60_000);
    const created: { key: string; expiresAt: string; filenames: string[] }[] = [];

    for (const g of groups) {
      await db.insert(sharesTable).values({
        key: g.key,
        type: "files",
        expiresAt,
      });
      await db.insert(shareFilesTable).values(
        g.items.map((it) => ({
          shareKey: g.key,
          filename: it.filename,
          mimeType: it.mimeType,
          size: it.size,
          objectPath: it.objectPath,
          wrappedKey: it.encryption.wrappedKey,
          salt: it.encryption.salt,
          keyIv: it.encryption.keyIv,
          contentIv: it.encryption.contentIv,
        })),
      );
      created.push({
        key: g.key,
        expiresAt: expiresAt.toISOString(),
        filenames: g.items.map((i) => i.filename),
      });
    }

    res.json(CreateFileSharesResponse.parse({ shares: created }));
  } catch (error) {
    req.log.error({ err: error }, "Error creating file shares");
    res.status(500).json({ error: "Failed to create file shares" });
  }
});

router.get("/shares/stats/recent", async (req: Request, res: Response) => {
  try {
    await deleteExpiredShares();

    const [counts] = await db
      .select({
        activeShares: sql<number>`COUNT(*)::int`,
        textShares: sql<number>`COALESCE(SUM(CASE WHEN ${sharesTable.type} = 'text' THEN 1 ELSE 0 END), 0)::int`,
        fileShares: sql<number>`COALESCE(SUM(CASE WHEN ${sharesTable.type} = 'files' THEN 1 ELSE 0 END), 0)::int`,
      })
      .from(sharesTable);

    const [fileAgg] = await db
      .select({
        activeFiles: sql<number>`COUNT(*)::int`,
        totalBytes: sql<number>`COALESCE(SUM(${shareFilesTable.size}), 0)::bigint`,
      })
      .from(shareFilesTable)
      .innerJoin(
        sharesTable,
        and(
          eq(sharesTable.key, shareFilesTable.shareKey),
          gt(sharesTable.expiresAt, sql`NOW()`),
        ),
      );

    const totalBytesNum = Number(fileAgg?.totalBytes ?? 0);

    res.json(
      GetShareStatsResponse.parse({
        activeShares: counts?.activeShares ?? 0,
        activeFiles: fileAgg?.activeFiles ?? 0,
        totalBytes: Number.isFinite(totalBytesNum) ? totalBytesNum : 0,
        textShares: counts?.textShares ?? 0,
        fileShares: counts?.fileShares ?? 0,
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Error fetching share stats");
    res.status(500).json({ error: "Failed to fetch share stats" });
  }
});

router.get("/shares/:key", lookupLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = GetShareParams.safeParse({ key: req.params.key });
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid key format" });
      return;
    }
    const { key } = parsed.data;

    await deleteExpiredShares();

    const rows = await db
      .select()
      .from(sharesTable)
      .where(
        and(eq(sharesTable.key, key), gt(sharesTable.expiresAt, sql`NOW()`)),
      )
      .limit(1);

    const share: ShareRow | undefined = rows[0];
    if (!share) {
      res.status(404).json({ error: "Share not found or expired" });
      return;
    }

    let files: ShareFileRow[] = [];
    if (share.type === "files") {
      files = await db
        .select()
        .from(shareFilesTable)
        .where(eq(shareFilesTable.shareKey, key));
    }

    const shareEnv =
      share.wrappedKey && share.salt && share.keyIv && share.contentIv
        ? {
            wrappedKey: share.wrappedKey,
            salt: share.salt,
            keyIv: share.keyIv,
            contentIv: share.contentIv,
          }
        : null;

    res.json(
      GetShareResponse.parse({
        key: share.key,
        type: share.type,
        createdAt: share.createdAt.toISOString(),
        expiresAt: share.expiresAt.toISOString(),
        encText: share.encText,
        encryption: shareEnv,
        files: files.map((f) => ({
          id: f.id,
          filename: f.filename,
          mimeType: f.mimeType,
          size: f.size,
          downloadPath: `/storage${f.objectPath}`,
          encryption: {
            wrappedKey: f.wrappedKey ?? "",
            salt: f.salt ?? "",
            keyIv: f.keyIv ?? "",
            contentIv: f.contentIv ?? "",
          },
        })),
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Error fetching share");
    res.status(500).json({ error: "Failed to fetch share" });
  }
});

export default router;
