const { ethers } = require("hardhat");

const USDC = (n) => ethers.parseUnits(String(n), 6);
const DAY = 24 * 60 * 60;
const Vote = { None: 0, Client: 1, Freelancer: 2 };
const Status = { Funded: 0, Submitted: 1, Released: 2, Refunded: 3, Disputed: 4, Resolved: 5 };
const DisputeStatus = { None: 0, AwaitingJurors: 1, Voting: 2, Resolved: 3 };

const PARAMS = {
  minStake: USDC(100),
  arbitrationFee: USDC(30),
  largeDisputeThreshold: USDC(1000),
  slashBps: 2000, // 20% of the locked stake
  commitDuration: DAY,
  revealDuration: DAY,
};
const FEE_BPS = 250; // 2.5% platform fee

async function deployPlatform() {
  const signers = await ethers.getSigners();
  const [owner, treasury, client, freelancer, other, ...rest] = signers;
  const jurors = rest.slice(0, 8);

  const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
  const escrow = await (await ethers.getContractFactory("SkillEscrow")).deploy(owner.address, treasury.address, FEE_BPS);

  const vrf = await (await ethers.getContractFactory("VRFCoordinatorV2_5Mock")).deploy(
    ethers.parseEther("0.1"),
    1_000_000_000n,
    4_000_000_000_000_000n
  );
  const tx = await vrf.createSubscription();
  const rc = await tx.wait();
  const subId = rc.logs.map((l) => vrf.interface.parseLog(l)).find((l) => l && l.name === "SubscriptionCreated").args.subId;
  await vrf.fundSubscription(subId, ethers.parseEther("1000"));

  const resolver = await (await ethers.getContractFactory("DisputeResolver")).deploy(
    await vrf.getAddress(),
    await usdc.getAddress(),
    treasury.address,
    PARAMS,
    subId,
    ethers.ZeroHash
  );
  await vrf.addConsumer(subId, await resolver.getAddress());
  await resolver.setEscrow(await escrow.getAddress());
  await escrow.setDisputeResolver(await resolver.getAddress());
  await escrow.setAllowedToken(await usdc.getAddress(), true);

  for (const s of [client, freelancer, other, ...jurors]) {
    await usdc.faucet(s.address, USDC(10000));
    await usdc.connect(s).approve(await escrow.getAddress(), ethers.MaxUint256);
    await usdc.connect(s).approve(await resolver.getAddress(), ethers.MaxUint256);
  }

  return { owner, treasury, client, freelancer, other, jurors, usdc, escrow, vrf, subId, resolver };
}

async function now() {
  return (await ethers.provider.getBlock("latest")).timestamp;
}

/** Client creates a job with the given milestone amounts (USDC numbers), each due `days` days apart. */
async function createJob(ctx, amounts = [100, 200], { reviewPeriod = 3 * DAY, days = 7 } = {}) {
  const t = await now();
  const deadlines = amounts.map((_, i) => t + (i + 1) * days * DAY);
  const tx = await ctx.escrow
    .connect(ctx.client)
    .createJob(ctx.freelancer.address, await ctx.usdc.getAddress(), amounts.map(USDC), deadlines, reviewPeriod, "ipfs://job");
  await tx.wait();
  return { jobId: await ctx.escrow.jobCount(), deadlines };
}

function salt(label) {
  return ethers.keccak256(ethers.toUtf8Bytes(label));
}

module.exports = { USDC, DAY, Vote, Status, DisputeStatus, PARAMS, FEE_BPS, deployPlatform, createJob, now, salt };
