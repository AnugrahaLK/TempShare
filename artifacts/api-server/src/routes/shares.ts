import { Router, type IRouter, type Request, type Response } from "express";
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

const MAX_TEXT_LENGTH = 200_000;

function generateKey(): string {
  return Math.floor(Math.random() * 1_000_000)
    .toString()
    .padStart(6, "0");
}

async function generateUniqueKey(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const key = generateKey();
    const existing = await db
      .select({ key: sharesTable.key })
      .from(sharesTable)
      .where(eq(sharesTable.key, key))
      .limit(1);
    if (existing.length === 0) return key;
  }
  throw new Error("Could not generate unique share key");
}

async function deleteExpiredShares(): Promise<void> {
  await db.delete(sharesTable).where(sql`${sharesTable.expiresAt} <= NOW()`);
}

router.post("/shares/text", async (req: Request, res: Response) => {
  try {
    const parsed = CreateTextShareBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request body" });
      return;
    }
    const { content, expiryMinutes } = parsed.data;

    if (content.length > MAX_TEXT_LENGTH) {
      res
        .status(400)
        .json({ error: `Text too long (max ${MAX_TEXT_LENGTH} chars)` });
      return;
    }

    await deleteExpiredShares();

    const key = await generateUniqueKey();
    const expiresAt = new Date(Date.now() + expiryMinutes * 60_000);

    await db.insert(sharesTable).values({
      key,
      type: "text",
      textContent: content,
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
    const { items, grouping, expiryMinutes } = parsed.data;
    if (items.length === 0) {
      res.status(400).json({ error: "No files provided" });
      return;
    }

    await deleteExpiredShares();

    const expiresAt = new Date(Date.now() + expiryMinutes * 60_000);
    const shares: { key: string; expiresAt: string; filenames: string[] }[] = [];

    if (grouping === "grouped") {
      const key = await generateUniqueKey();
      await db.insert(sharesTable).values({
        key,
        type: "files",
        expiresAt,
      });
      await db.insert(shareFilesTable).values(
        items.map((it) => ({
          shareKey: key,
          filename: it.filename,
          mimeType: it.mimeType,
          size: it.size,
          objectPath: it.objectPath,
        })),
      );
      shares.push({
        key,
        expiresAt: expiresAt.toISOString(),
        filenames: items.map((i) => i.filename),
      });
    } else {
      for (const it of items) {
        const key = await generateUniqueKey();
        await db.insert(sharesTable).values({
          key,
          type: "files",
          expiresAt,
        });
        await db.insert(shareFilesTable).values({
          shareKey: key,
          filename: it.filename,
          mimeType: it.mimeType,
          size: it.size,
          objectPath: it.objectPath,
        });
        shares.push({
          key,
          expiresAt: expiresAt.toISOString(),
          filenames: [it.filename],
        });
      }
    }

    res.json(CreateFileSharesResponse.parse({ shares }));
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

router.get("/shares/:key", async (req: Request, res: Response) => {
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

    res.json(
      GetShareResponse.parse({
        key: share.key,
        type: share.type,
        createdAt: share.createdAt.toISOString(),
        expiresAt: share.expiresAt.toISOString(),
        text: share.textContent,
        files: files.map((f) => ({
          id: f.id,
          filename: f.filename,
          mimeType: f.mimeType,
          size: f.size,
          downloadPath: `/storage${f.objectPath}`,
        })),
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Error fetching share");
    res.status(500).json({ error: "Failed to fetch share" });
  }
});

export default router;
