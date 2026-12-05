import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, metaMaskWallet, rainbowWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { http } from "wagmi";
import { hardhat, polygonAmoy } from "wagmi/chains";
import type { Chain } from "viem";

const wanted = (process.env.NEXT_PUBLIC_CHAINS || "local,amoy").split(",").map((s) => s.trim());
const chains: Chain[] = [];
if (wanted.includes("amoy")) chains.push(polygonAmoy);
if (wanted.includes("local")) chains.push(hardhat);
if (chains.length === 0) chains.push(polygonAmoy);

export const config = getDefaultConfig({
  appName: "SkillChain",
  // RainbowKit requires a value; MetaMask's injected connector works even with this placeholder.
  projectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "skillchain-dev",
  // "Browser wallet" covers Brave, Rabby, Frame and any other injected wallet.
  wallets: [{ groupName: "Recommended", wallets: [metaMaskWallet, injectedWallet, coinbaseWallet, rainbowWallet, walletConnectWallet] }],
  chains: chains as [Chain, ...Chain[]],
  transports: {
    [polygonAmoy.id]: http(process.env.NEXT_PUBLIC_AMOY_RPC_URL || undefined),
    [hardhat.id]: http("http://127.0.0.1:8545"),
  },
  ssr: true,
});
