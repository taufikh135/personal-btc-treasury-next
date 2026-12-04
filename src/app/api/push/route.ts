import { NextResponse } from "next/server";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { sendPushAlertToAll } from "@/lib/push";

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (body?.action === "test") {
      const res = await sendPushAlertToAll({
        title: "BTC Treasury Alert (Test)",
        body: "Notifikasi Web Push aktif. Anda akan diberi tahu jika Health Factor < threshold atau Pegging menyimpang.",
        tag: "treasury-test",
        url: "/",
      });
      return NextResponse.json({ ok: true, ...res });
    }

    const parsed = subscribeSchema.parse(body);
    const existing = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, parsed.endpoint));

    if (existing.length === 0) {
      await db.insert(pushSubscriptions).values({
        endpoint: parsed.endpoint,
        p256dh: parsed.keys.p256dh,
        auth: parsed.keys.auth,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Push subscription failed" },
      { status: 400 }
    );
  }
}
