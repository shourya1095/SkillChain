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

const wcProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;

export const config = getDefaultConfig({
  appName: "SkillChain",
  // RainbowKit requires a value. Without a real WalletConnect project ID only browser-extension
  // wallets are offered (MetaMask, Coinbase, and "Browser Wallet" for Brave, Rabby, Frame…).
  projectId: wcProjectId || "skillchain-dev",
  wallets: [
    {
      groupName: "Recommended",
      wallets: wcProjectId
        ? [metaMaskWallet, injectedWallet, coinbaseWallet, rainbowWallet, walletConnectWallet]
        : [metaMaskWallet, injectedWallet, coinbaseWallet],
    },
  ],
  chains: chains as [Chain, ...Chain[]],
  transports: {
    [polygonAmoy.id]: http(process.env.NEXT_PUBLIC_AMOY_RPC_URL || undefined),
    [hardhat.id]: http("http://127.0.0.1:8545"),
  },
  ssr: true,
});
