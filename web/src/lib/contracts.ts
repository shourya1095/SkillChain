import { useChainId } from "wagmi";
import type { Address } from "viem";
import deployments from "@/contracts/deployments.json";
import { DisputeResolverAbi, MockUSDCAbi, ProfileRegistryAbi, SkillChainAbi, SkillEscrowAbi, TestnetVRFCoordinatorAbi } from "@/contracts/abis";

export type Deployment = {
  SkillChain: Address;
  ProfileRegistry: Address;
  SkillEscrow: Address;
  DisputeResolver: Address;
  USDC: Address;
  VRFCoordinator: Address;
  usdcIsMock: boolean;
  /** Juror draws use TestnetVRFCoordinator (anyone can trigger them) instead of Chainlink VRF. */
  vrfTestMode?: boolean;
};

export const abis = {
  skillChain: SkillChainAbi,
  profiles: ProfileRegistryAbi,
  escrow: SkillEscrowAbi,
  resolver: DisputeResolverAbi,
  usdc: MockUSDCAbi,
  testVrf: TestnetVRFCoordinatorAbi,
};

export function getDeployment(chainId: number): Deployment | undefined {
  return (deployments as Record<string, Deployment>)[String(chainId)];
}

/** Addresses for the wallet's current chain, or undefined if SkillChain isn't deployed there. */
export function useDeployment() {
  const chainId = useChainId();
  return { chainId, deployment: getDeployment(chainId) };
}

export const USDC_DECIMALS = 6;

export const MilestoneStatus = ["Funded", "Submitted", "Released", "Refunded", "Disputed", "Resolved"] as const;
export const DisputeStatus = ["None", "Waiting for jurors", "Voting", "Resolved"] as const;
export const Vote = { None: 0, Client: 1, Freelancer: 2 } as const;
