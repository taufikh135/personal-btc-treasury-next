import { db } from "@/db";
import { marketCache } from "@/db/schema";
import { eq } from "drizzle-orm";

export interface MarketData {
  btcUsd: number;
  usdIdr: number;
  btcIdr: number;
  source: string;
  updatedAt: string;
  isStale: boolean;
}

const CACHE_TTL_MS = 60_000; // 60 seconds
const DEFAULT_BTC_USD = 95000;
const DEFAULT_USD_IDR = 15850;

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveRates(): Promise<{
  btcUsd: number;
  usdIdr: number;
  source: string;
} | null> {
  let btcUsd: number | null = null;
  let usdIdr: number | null = null;
  const sources: string[] = [];

  try {
    const cg = await fetchJsonWithTimeout<{
      bitcoin?: { usd?: number; idr?: number };
    }>("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,idr");
    if (cg.bitcoin?.usd && cg.bitcoin.usd > 0) {
      btcUsd = cg.bitcoin.usd;
      sources.push("CoinGecko");
      if (cg.bitcoin.idr && cg.bitcoin.idr > 0) {
        usdIdr = cg.bitcoin.idr / cg.bitcoin.usd;
      }
    }
  } catch {
    // Fallback below
  }

  // Prefer dedicated FX API for spot USD/IDR
  try {
    const fx = await fetchJsonWithTimeout<{ rates?: { IDR?: number } }>(
      "https://api.frankfurter.app/latest?from=USD&to=IDR"
    );
    if (fx.rates?.IDR && fx.rates.IDR > 0) {
      usdIdr = fx.rates.IDR;
      sources.push("Frankfurter");
    }
  } catch {
    try {
      const er = await fetchJsonWithTimeout<{ rates?: { IDR?: number } }>(
        "https://open.er-api.com/v6/latest/USD"
      );
      if (er.rates?.IDR && er.rates.IDR > 0) {
        usdIdr = er.rates.IDR;
        sources.push("ExchangeRate-API");
      }
    } catch {
      // Ignore if CoinGecko already provided implied USD/IDR
    }
  }

  if (btcUsd && usdIdr) {
    return { btcUsd, usdIdr, source: sources.join("+") || "Live" };
  }
  return null;
}

export async function getMarketData(forceRefresh = false): Promise<MarketData> {
  const now = Date.now();
  let cachedBtc: { price: number; source: string; updatedAt: Date } | null = null;
  let cachedFx: { price: number; source: string; updatedAt: Date } | null = null;

  try {
    const rows = await db.select().from(marketCache);
    for (const row of rows) {
      if (row.pair === "BTC_USD") {
        cachedBtc = {
          price: Number(row.price),
          source: row.source,
          updatedAt: row.updatedAt,
        };
      } else if (row.pair === "USD_IDR") {
        cachedFx = {
          price: Number(row.price),
          source: row.source,
          updatedAt: row.updatedAt,
        };
      }
    }
  } catch {
    // DB might be initializing
  }

  const isFresh =
    !forceRefresh &&
    cachedBtc &&
    cachedFx &&
    now - cachedBtc.updatedAt.getTime() < CACHE_TTL_MS &&
    now - cachedFx.updatedAt.getTime() < CACHE_TTL_MS;

  if (isFresh && cachedBtc && cachedFx) {
    return {
      btcUsd: cachedBtc.price,
      usdIdr: cachedFx.price,
      btcIdr: Math.round(cachedBtc.price * cachedFx.price),
      source: cachedFx.source,
      updatedAt: cachedFx.updatedAt.toISOString(),
      isStale: false,
    };
  }

  const live = await fetchLiveRates();
  if (live) {
    const updatedAt = new Date();
    try {
      await upsertMarketPair("BTC_USD", live.btcUsd, live.source);
      await upsertMarketPair("USD_IDR", live.usdIdr, live.source);
    } catch {
      // Non-fatal
    }
    return {
      btcUsd: live.btcUsd,
      usdIdr: live.usdIdr,
      btcIdr: Math.round(live.btcUsd * live.usdIdr),
      source: live.source,
      updatedAt: updatedAt.toISOString(),
      isStale: false,
    };
  }

  const btcUsd = cachedBtc?.price ?? DEFAULT_BTC_USD;
  const usdIdr = cachedFx?.price ?? DEFAULT_USD_IDR;
  return {
    btcUsd,
    usdIdr,
    btcIdr: Math.round(btcUsd * usdIdr),
    source: cachedFx?.source ?? "Fallback",
    updatedAt: (cachedFx?.updatedAt ?? new Date()).toISOString(),
    isStale: true,
  };
}

async function upsertMarketPair(pair: string, price: number, source: string) {
  const existing = await db
    .select()
    .from(marketCache)
    .where(eq(marketCache.pair, pair));
  if (existing.length > 0) {
    await db
      .update(marketCache)
      .set({ price: price.toFixed(4), source })
      .where(eq(marketCache.pair, pair));
  } else {
    await db.insert(marketCache).values({
      pair,
      price: price.toFixed(4),
      source,
    });
  }
}
