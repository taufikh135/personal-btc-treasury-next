import { createPublicClient, http, isAddress, type Address } from "viem";
import { base } from "viem/chains";

// Canonical Aave V3 Base Mainnet addresses
const AAVE_POOL_ADDRESS =
  "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5" as const;
const PROTOCOL_DATA_PROVIDER =
  "0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A" as const;
const AAVE_ORACLE =
  "0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156" as const;

const TRACKED_BASE_ASSETS = [
  {
    symbol: "cbBTC",
    address: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf" as Address,
    decimals: 8,
    isBtc: true,
  },
  {
    symbol: "USDC",
    address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address,
    decimals: 6,
    isBtc: false,
  },
  {
    symbol: "USDT",
    address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2" as Address,
    decimals: 6,
    isBtc: false,
  },
  {
    symbol: "USDbC",
    address: "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA" as Address,
    decimals: 6,
    isBtc: false,
  },
] as const;

const poolAbi = [
  {
    name: "getUserAccountData",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "user", type: "address" }],
    outputs: [
      { name: "totalCollateralBase", type: "uint256" },
      { name: "totalDebtBase", type: "uint256" },
      { name: "availableBorrowsBase", type: "uint256" },
      { name: "currentLiquidationThreshold", type: "uint256" },
      { name: "ltv", type: "uint256" },
      { name: "healthFactor", type: "uint256" },
    ],
  },
] as const;

const dataProviderAbi = [
  {
    name: "getUserReserveData",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "asset", type: "address" },
      { name: "user", type: "address" },
    ],
    outputs: [
      { name: "currentATokenBalance", type: "uint256" },
      { name: "currentStableDebt", type: "uint256" },
      { name: "currentVariableDebt", type: "uint256" },
      { name: "principalStableDebt", type: "uint256" },
      { name: "scaledVariableDebt", type: "uint256" },
      { name: "stableBorrowRate", type: "uint256" },
      { name: "liquidityRate", type: "uint256" },
      { name: "stableRateLastUpdated", type: "uint40" },
      { name: "usageAsCollateralEnabled", type: "bool" },
    ],
  },
  {
    name: "getReserveData",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "asset", type: "address" }],
    outputs: [
      { name: "unbacked", type: "uint256" },
      { name: "accruedToTreasuryScaled", type: "uint256" },
      { name: "totalAToken", type: "uint256" },
      { name: "totalStableDebt", type: "uint256" },
      { name: "totalVariableDebt", type: "uint256" },
      { name: "liquidityRate", type: "uint256" },
      { name: "variableBorrowRate", type: "uint256" },
      { name: "stableBorrowRate", type: "uint256" },
      { name: "averageStableBorrowRate", type: "uint256" },
      { name: "liquidityIndex", type: "uint256" },
      { name: "variableBorrowIndex", type: "uint256" },
      { name: "lastUpdateTimestamp", type: "uint40" },
    ],
  },
  {
    name: "getReserveConfigurationData",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "asset", type: "address" }],
    outputs: [
      { name: "decimals", type: "uint256" },
      { name: "ltv", type: "uint256" },
      { name: "liquidationThreshold", type: "uint256" },
      { name: "liquidationBonus", type: "uint256" },
      { name: "reserveFactor", type: "uint256" },
      { name: "usageAsCollateralEnabled", type: "bool" },
      { name: "borrowingEnabled", type: "bool" },
      { name: "stableBorrowRateEnabled", type: "bool" },
      { name: "isActive", type: "bool" },
      { name: "isFrozen", type: "bool" },
    ],
  },
] as const;

const oracleAbi = [
  {
    name: "getAssetPrice",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "asset", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

export interface AavePositionAsset {
  symbol: string;
  underlyingAsset: string;
  collateralAmount: number;
  collateralUsd: number;
  debtAmount: number;
  debtUsd: number;
  borrowApyPct: number;
  liquidationThresholdPct: number;
  oraclePriceUsd: number;
}

export interface AavePositionData {
  isConfigured: boolean;
  walletAddress: string;
  network: "Base Mainnet";
  totalCollateralUsd: number;
  totalBtcCollateral: number;
  totalDebtUsd: number;
  availableBorrowsUsd: number;
  healthFactor: number;
  liquidationThresholdPct: number;
  ltvPct: number;
  weightedBorrowApyPct: number;
  btcLiquidationPriceUsd: number | null;
  assets: AavePositionAsset[];
  fetchedAt: string;
  error?: string;
}

const RAY = 1e27;
const AAVE_CACHE_TTL_MS = 60_000;

const globalForAave = globalThis as unknown as {
  aavePositionCache?: Map<string, { data: AavePositionData; cachedAt: number }>;
};

const aaveCache =
  globalForAave.aavePositionCache ??
  new Map<string, { data: AavePositionData; cachedAt: number }>();
globalForAave.aavePositionCache = aaveCache;

function getClient() {
  const rpcUrl = process.env.BASE_RPC_URL || "https://mainnet.base.org";
  return createPublicClient({
    chain: base,
    transport: http(rpcUrl, { timeout: 8000 }),
  });
}

export async function getAaveBasePosition(
  walletAddress?: string | null,
  forceRefresh = false
): Promise<AavePositionData> {
  const fetchedAt = new Date().toISOString();
  if (!walletAddress || !isAddress(walletAddress)) {
    return {
      isConfigured: false,
      walletAddress: walletAddress ?? "",
      network: "Base Mainnet",
      totalCollateralUsd: 0,
      totalBtcCollateral: 0,
      totalDebtUsd: 0,
      availableBorrowsUsd: 0,
      healthFactor: 999,
      liquidationThresholdPct: 78,
      ltvPct: 73,
      weightedBorrowApyPct: 0,
      btcLiquidationPriceUsd: null,
      assets: [],
      fetchedAt,
    };
  }

  const user = walletAddress as Address;
  const cacheKey = user.toLowerCase();
  const cached = aaveCache.get(cacheKey);
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.cachedAt < AAVE_CACHE_TTL_MS
  ) {
    return cached.data;
  }
  const client = getClient();

  try {
    const accountData = await client.readContract({
      address: AAVE_POOL_ADDRESS,
      abi: poolAbi,
      functionName: "getUserAccountData",
      args: [user],
    });

    const totalCollateralUsd = Number(accountData[0]) / 1e8;
    const totalDebtUsd = Number(accountData[1]) / 1e8;
    const availableBorrowsUsd = Number(accountData[2]) / 1e8;
    const liquidationThresholdPct = Number(accountData[3]) / 100;
    const ltvPct = Number(accountData[4]) / 100;
    const rawHf = Number(accountData[5]) / 1e18;
    const healthFactor = totalDebtUsd === 0 ? 999 : Math.min(rawHf, 999);

    let totalBtcCollateral = 0;
    let weightedBorrowApyPct = 0;
    const assets: AavePositionAsset[] = [];

    try {
      const settled = await Promise.allSettled(
        TRACKED_BASE_ASSETS.map(async (asset) => {
          const [userRes, resData, resCfg, priceRaw] = await Promise.all([
            client.readContract({
              address: PROTOCOL_DATA_PROVIDER,
              abi: dataProviderAbi,
              functionName: "getUserReserveData",
              args: [asset.address, user],
            }),
            client.readContract({
              address: PROTOCOL_DATA_PROVIDER,
              abi: dataProviderAbi,
              functionName: "getReserveData",
              args: [asset.address],
            }),
            client.readContract({
              address: PROTOCOL_DATA_PROVIDER,
              abi: dataProviderAbi,
              functionName: "getReserveConfigurationData",
              args: [asset.address],
            }),
            client.readContract({
              address: AAVE_ORACLE,
              abi: oracleAbi,
              functionName: "getAssetPrice",
              args: [asset.address],
            }),
          ]);
          return {
            asset,
            oraclePriceUsd: Number(priceRaw) / 1e8,
            userRes,
            resData,
            resCfg,
          };
        })
      );

      let debtWeightedApySum = 0;
      let debtUsdSum = 0;

      for (const res of settled) {
        if (res.status !== "fulfilled") continue;
        const item = res.value;
        const scale = 10 ** item.asset.decimals;
        const collateralAmount = Number(item.userRes[0]) / scale;
        const debtAmount =
          (Number(item.userRes[1]) + Number(item.userRes[2])) / scale;

        if (collateralAmount > 1e-8 || debtAmount > 1e-8) {
          const collateralUsd = collateralAmount * item.oraclePriceUsd;
          const debtUsd = debtAmount * item.oraclePriceUsd;
          const borrowApyPct = (Number(item.resData[6]) / RAY) * 100;
          const assetLiqThresh = Number(item.resCfg[2]) / 100;

          if (item.asset.isBtc) {
            totalBtcCollateral += collateralAmount;
          }
          if (debtUsd > 0) {
            debtWeightedApySum += debtUsd * borrowApyPct;
            debtUsdSum += debtUsd;
          }

          assets.push({
            symbol: item.asset.symbol,
            underlyingAsset: item.asset.address,
            collateralAmount,
            collateralUsd,
            debtAmount,
            debtUsd,
            borrowApyPct,
            liquidationThresholdPct: assetLiqThresh,
            oraclePriceUsd: item.oraclePriceUsd,
          });
        }
      }

      if (debtUsdSum > 0) {
        weightedBorrowApyPct = debtWeightedApySum / debtUsdSum;
      }
    } catch {
      // Optional enrichment fallback
    }

    let btcLiquidationPriceUsd: number | null = null;
    if (
      totalBtcCollateral > 0 &&
      totalDebtUsd > 0 &&
      liquidationThresholdPct > 0
    ) {
      btcLiquidationPriceUsd =
        totalDebtUsd / (totalBtcCollateral * (liquidationThresholdPct / 100));
    }

    const result: AavePositionData = {
      isConfigured: true,
      walletAddress: user,
      network: "Base Mainnet",
      totalCollateralUsd,
      totalBtcCollateral,
      totalDebtUsd,
      availableBorrowsUsd,
      healthFactor,
      liquidationThresholdPct,
      ltvPct,
      weightedBorrowApyPct,
      btcLiquidationPriceUsd,
      assets,
      fetchedAt,
    };
    aaveCache.set(cacheKey, { data: result, cachedAt: Date.now() });
    return result;
  } catch (err) {
    if (cached) {
      return cached.data;
    }
    return {
      isConfigured: true,
      walletAddress: user,
      network: "Base Mainnet",
      totalCollateralUsd: 0,
      totalBtcCollateral: 0,
      totalDebtUsd: 0,
      availableBorrowsUsd: 0,
      healthFactor: 999,
      liquidationThresholdPct: 78,
      ltvPct: 73,
      weightedBorrowApyPct: 0,
      btcLiquidationPriceUsd: null,
      assets: [],
      fetchedAt,
      error: err instanceof Error ? err.message : "Failed to read Base RPC",
    };
  }
}
