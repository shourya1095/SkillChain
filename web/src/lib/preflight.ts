import { formatEther, type Address } from "viem";
import type { Config } from "wagmi";
import { getAccount, getBalance } from "wagmi/actions";

export const FAUCET_URL = "https://faucet.polygon.technology";

/** Gas money a wallet should hold before we ask it to sign anything (0.005 POL covers several txs). */
const MIN_GAS = 5_000_000_000_000_000n;

/**
 * Fails fast, with a message the user can act on, when the wallet can't possibly send a transaction.
 * Without this MetaMask can sit on a failed gas estimate and the page waits forever.
 */
export async function preflight(config: Config, address: Address) {
  const { chain } = getAccount(config);
  const bal = await getBalance(config, { address });
  if (bal.value < MIN_GAS) {
    const sym = chain?.nativeCurrency.symbol || "POL";
    throw new Error(
      `Your wallet has ${Number(formatEther(bal.value)).toFixed(4)} ${sym}, so it can't pay gas. ` +
        `Get free test ${sym} for ${address} from ${FAUCET_URL}, then try again.`
    );
  }
}

/** Calls `onSlow` if `p` hasn't settled after `ms`, so the UI can explain a missing wallet popup. */
export async function withSlowHint<T>(p: Promise<T>, onSlow: () => void, ms = 15000): Promise<T> {
  const t = setTimeout(onSlow, ms);
  try {
    return await p;
  } finally {
    clearTimeout(t);
  }
}

export const WALLET_HINT =
  "No MetaMask window? Click the MetaMask icon in your browser toolbar to find the request. If MetaMask shows a network error, " +
  "open MetaMask → Settings → Networks → Polygon Amoy and set the RPC URL to https://polygon-amoy-bor-rpc.publicnode.com, then try again.";
