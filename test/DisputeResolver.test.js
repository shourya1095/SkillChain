const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { USDC, DAY, Vote, Status, DisputeStatus, PARAMS, FEE_BPS, deployPlatform, createJob, salt } = require("./helpers/fixture");

const fee = (amount) => (amount * BigInt(FEE_BPS)) / 10000n;
const PENALTY = (PARAMS.minStake * BigInt(PARAMS.slashBps)) / 10000n;

async function withStakedJurors() {
  const ctx = await deployPlatform();
  for (const j of ctx.jurors.slice(0, 6)) await ctx.resolver.connect(j).stake(USDC(200));
  return ctx;
}

/** Opens a dispute on a fresh job and lets the VRF mock answer. Returns the drawn jurors as signers. */
async function openDispute(ctx, { amount = 100, opener = "client", words } = {}) {
  const { jobId } = await createJob(ctx, [amount]);
  await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "ipfs://work");
  await ctx.escrow.connect(ctx[opener]).raiseDispute(jobId, 0);
  const disputeId = await ctx.resolver.disputeCount();
  const d = await ctx.resolver.getDispute(disputeId);
  const resolverAddr = await ctx.resolver.getAddress();
  if (words) await ctx.vrf.fulfillRandomWordsWithOverride(d.requestId, resolverAddr, words);
  else await ctx.vrf.fulfillRandomWords(d.requestId, resolverAddr);
  const addrs = await ctx.resolver.getJurors(disputeId);
  const all = await ethers.getSigners();
  const drawn = addrs.map((a) => all.find((s) => s.address === a));
  return { jobId, disputeId, drawn };
}

async function commit(ctx, disputeId, juror, vote, label = juror.address) {
  const h = await ctx.resolver.hashVote(disputeId, juror.address, vote, salt(label));
  return ctx.resolver.connect(juror).commitVote(disputeId, h);
}

async function reveal(ctx, disputeId, juror, vote, label = juror.address) {
  return ctx.resolver.connect(juror).revealVote(disputeId, vote, salt(label));
}

async function voteAll(ctx, disputeId, jurors, votes) {
  for (let i = 0; i < jurors.length; i++) if (votes[i] !== undefined) await commit(ctx, disputeId, jurors[i], votes[i]);
}

describe("DisputeResolver", function () {
  describe("staking", function () {
    it("jurors stake into the pool and can withdraw free stake", async () => {
      const ctx = await loadFixture(deployPlatform);
      const [a, b] = ctx.jurors;
      await expect(ctx.resolver.connect(a).stake(0)).to.be.revertedWithCustomError(ctx.resolver, "InvalidInput");
      await expect(ctx.resolver.connect(a).stake(USDC(150))).to.emit(ctx.resolver, "Staked").withArgs(a.address, USDC(150), USDC(150));
      await ctx.resolver.connect(b).stake(USDC(100));
      expect(await ctx.resolver.poolSize()).to.equal(2);
      await ctx.resolver.connect(a).unstake(USDC(50));
      expect((await ctx.resolver.jurors(a.address)).stake).to.equal(USDC(100));
      await ctx.resolver.connect(a).unstake(USDC(100));
      expect(await ctx.resolver.poolSize()).to.equal(1);
      await expect(ctx.resolver.connect(a).unstake(1)).to.be.revertedWithCustomError(ctx.resolver, "InsufficientFreeStake");
      // b was moved into a's old slot and can still leave cleanly
      await ctx.resolver.connect(b).unstake(USDC(100));
      expect(await ctx.resolver.poolSize()).to.equal(0);
    });

    it("stake locked in a dispute can't be withdrawn until it's settled", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx);
      const j = drawn[0];
      expect(await ctx.resolver.freeStake(j.address)).to.equal(USDC(100));
      await expect(ctx.resolver.connect(j).unstake(USDC(101))).to.be.revertedWithCustomError(ctx.resolver, "InsufficientFreeStake");
      await voteAll(ctx, disputeId, drawn, [Vote.Freelancer, Vote.Freelancer, Vote.Freelancer]);
      for (const x of drawn) await reveal(ctx, disputeId, x, Vote.Freelancer);
      await ctx.resolver.finalize(disputeId);
      expect(await ctx.resolver.freeStake(j.address)).to.equal(USDC(210)); // 200 + 30 fee / 3
      await ctx.resolver.connect(j).unstake(USDC(210));
    });
  });

  describe("opening disputes and drawing jurors", function () {
    it("only the escrow can open a dispute", async () => {
      const ctx = await loadFixture(withStakedJurors);
      await expect(
        ctx.resolver.openDispute(1, 0, ctx.client.address, ctx.freelancer.address, ctx.client.address, 1)
      ).to.be.revertedWithCustomError(ctx.resolver, "NotEscrow");
    });

    it("charges the opener the arbitration fee", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const before = await ctx.usdc.balanceOf(ctx.freelancer.address);
      const { jobId } = await createJob(ctx, [100]);
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
      await ctx.escrow.connect(ctx.freelancer).raiseDispute(jobId, 0);
      expect(await ctx.usdc.balanceOf(ctx.freelancer.address)).to.equal(before - PARAMS.arbitrationFee);
      const d = await ctx.resolver.getDispute(1);
      expect(d.opener).to.equal(ctx.freelancer.address);
      expect(d.status).to.equal(DisputeStatus.AwaitingJurors);
    });

    it("draws 3 distinct jurors for small disputes and locks their stake", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx, { amount: 100 });
      expect(drawn.length).to.equal(3);
      expect(new Set(drawn.map((d) => d.address)).size).to.equal(3);
      for (const j of drawn) {
        expect((await ctx.resolver.jurors(j.address)).locked).to.equal(PARAMS.minStake);
        expect((await ctx.resolver.jurorStates(disputeId, j.address)).drawn).to.equal(true);
        expect(await ctx.resolver.disputesOfJuror(j.address)).to.deep.equal([disputeId]);
      }
      const d = await ctx.resolver.getDispute(disputeId);
      expect(d.status).to.equal(DisputeStatus.Voting);
      expect(d.revealDeadline - d.commitDeadline).to.equal(PARAMS.revealDuration);
    });

    it("draws 5 jurors for disputes at or above the threshold", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { drawn } = await openDispute(ctx, { amount: 1000 });
      expect(drawn.length).to.equal(5);
    });

    it("never draws the client or freelancer, whatever the randomness", async () => {
      const ctx = await loadFixture(deployPlatform);
      await ctx.resolver.connect(ctx.client).stake(USDC(500));
      await ctx.resolver.connect(ctx.freelancer).stake(USDC(500));
      for (const j of ctx.jurors.slice(0, 3)) await ctx.resolver.connect(j).stake(USDC(500));
      for (let seed = 1; seed <= 5; seed++) {
        const { drawn } = await openDispute(ctx, { words: [BigInt(seed) * 7919n] });
        const set = drawn.map((d) => d.address);
        expect(set).to.not.include(ctx.client.address);
        expect(set).to.not.include(ctx.freelancer.address);
      }
    });

    it("waits for more jurors when the pool is too small, then redraws", async () => {
      const ctx = await loadFixture(deployPlatform);
      for (const j of ctx.jurors.slice(0, 2)) await ctx.resolver.connect(j).stake(USDC(200));
      const { jobId } = await createJob(ctx, [100]);
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
      await ctx.escrow.connect(ctx.client).raiseDispute(jobId, 0);
      let d = await ctx.resolver.getDispute(1);
      await expect(ctx.resolver.redraw(1)).to.be.revertedWithCustomError(ctx.resolver, "WrongStatus"); // request pending
      await expect(ctx.vrf.fulfillRandomWords(d.requestId, await ctx.resolver.getAddress())).to.emit(ctx.resolver, "NotEnoughJurors").withArgs(1);
      expect((await ctx.resolver.getDispute(1)).status).to.equal(DisputeStatus.AwaitingJurors);
      expect((await ctx.resolver.jurors(ctx.jurors[0].address)).locked).to.equal(0);

      await ctx.resolver.connect(ctx.jurors[2]).stake(USDC(200));
      await ctx.resolver.connect(ctx.jurors[3]).stake(USDC(200));
      await ctx.resolver.redraw(1);
      d = await ctx.resolver.getDispute(1);
      await ctx.vrf.fulfillRandomWords(d.requestId, await ctx.resolver.getAddress());
      expect((await ctx.resolver.getDispute(1)).status).to.equal(DisputeStatus.Voting);
      expect((await ctx.resolver.getJurors(1)).length).to.equal(3);
    });

    it("skips jurors whose free stake is below the minimum", async () => {
      const ctx = await loadFixture(deployPlatform);
      await ctx.resolver.connect(ctx.jurors[0]).stake(USDC(99));
      for (const j of ctx.jurors.slice(1, 4)) await ctx.resolver.connect(j).stake(USDC(100));
      const { drawn } = await openDispute(ctx);
      expect(drawn.map((d) => d.address)).to.not.include(ctx.jurors[0].address);
    });
  });

  describe("commit-reveal voting", function () {
    it("enforces phases, juror membership and matching reveals", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx);
      const outsider = ctx.jurors.find((j) => !drawn.some((d) => d.address === j.address));
      const [a, b, c] = drawn;

      await expect(commit(ctx, disputeId, outsider, Vote.Client)).to.be.revertedWithCustomError(ctx.resolver, "NotJuror");
      await expect(ctx.resolver.connect(a).commitVote(disputeId, ethers.ZeroHash)).to.be.revertedWithCustomError(ctx.resolver, "InvalidInput");
      await commit(ctx, disputeId, a, Vote.Client);
      await expect(commit(ctx, disputeId, a, Vote.Client)).to.be.revertedWithCustomError(ctx.resolver, "AlreadyCommitted");
      // reveal is closed while the commit window is open and not everyone has committed
      await expect(reveal(ctx, disputeId, a, Vote.Client)).to.be.revertedWithCustomError(ctx.resolver, "RevealPhaseNotStarted");
      await commit(ctx, disputeId, b, Vote.Freelancer);
      await commit(ctx, disputeId, c, Vote.Freelancer);
      // everyone committed: reveals open early
      await expect(reveal(ctx, disputeId, a, Vote.Freelancer)).to.be.revertedWithCustomError(ctx.resolver, "BadReveal");
      await expect(reveal(ctx, disputeId, a, Vote.Client, "wrong salt")).to.be.revertedWithCustomError(ctx.resolver, "BadReveal");
      await expect(reveal(ctx, disputeId, a, Vote.None)).to.be.revertedWithCustomError(ctx.resolver, "BadReveal");
      await expect(reveal(ctx, disputeId, a, Vote.Client)).to.emit(ctx.resolver, "VoteRevealed").withArgs(disputeId, a.address, Vote.Client);
      await expect(reveal(ctx, disputeId, a, Vote.Client)).to.be.revertedWithCustomError(ctx.resolver, "BadReveal");
      await expect(ctx.resolver.finalize(disputeId)).to.be.revertedWithCustomError(ctx.resolver, "TooEarly");
    });

    it("closes commits after the commit window and reveals after the reveal window", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx);
      await commit(ctx, disputeId, drawn[0], Vote.Client);
      await time.increase(PARAMS.commitDuration + 1);
      await expect(commit(ctx, disputeId, drawn[1], Vote.Client)).to.be.revertedWithCustomError(ctx.resolver, "CommitPhaseOver");
      await time.increase(PARAMS.revealDuration);
      await expect(reveal(ctx, disputeId, drawn[0], Vote.Client)).to.be.revertedWithCustomError(ctx.resolver, "RevealPhaseOver");
    });
  });

  describe("rulings, rewards and penalties", function () {
    it("freelancer majority: freelancer is paid, the dissenting juror is slashed and the rest share the pot", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { jobId, disputeId, drawn } = await openDispute(ctx);
      const [a, b, c] = drawn;
      await voteAll(ctx, disputeId, drawn, [Vote.Freelancer, Vote.Freelancer, Vote.Client]);
      for (const [j, v] of [[a, Vote.Freelancer], [b, Vote.Freelancer], [c, Vote.Client]]) await reveal(ctx, disputeId, j, v);

      const fBefore = await ctx.usdc.balanceOf(ctx.freelancer.address);
      const cBefore = await ctx.usdc.balanceOf(ctx.client.address);
      await expect(ctx.resolver.connect(ctx.other).finalize(disputeId))
        .to.emit(ctx.resolver, "DisputeResolved")
        .withArgs(disputeId, Vote.Freelancer, 10000, 1, 2);

      expect(await ctx.usdc.balanceOf(ctx.freelancer.address)).to.equal(fBefore + USDC(100) - fee(USDC(100)));
      expect(await ctx.usdc.balanceOf(ctx.client.address)).to.equal(cBefore);
      expect((await ctx.escrow.getMilestones(jobId))[0].status).to.equal(Status.Resolved);

      const reward = (PARAMS.arbitrationFee + PENALTY) / 2n;
      expect((await ctx.resolver.jurors(a.address)).stake).to.equal(USDC(200) + reward);
      expect((await ctx.resolver.jurors(b.address)).stake).to.equal(USDC(200) + reward);
      expect((await ctx.resolver.jurors(c.address)).stake).to.equal(USDC(200) - PENALTY);
      for (const j of drawn) expect((await ctx.resolver.jurors(j.address)).locked).to.equal(0);
      expect((await ctx.resolver.getDispute(disputeId)).status).to.equal(DisputeStatus.Resolved);
      await expect(ctx.resolver.finalize(disputeId)).to.be.revertedWithCustomError(ctx.resolver, "WrongStatus");
    });

    it("client majority: the client gets the milestone back", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx, { opener: "freelancer" });
      await voteAll(ctx, disputeId, drawn, [Vote.Client, Vote.Client, Vote.Client]);
      for (const j of drawn) await reveal(ctx, disputeId, j, Vote.Client);
      const cBefore = await ctx.usdc.balanceOf(ctx.client.address);
      const fBefore = await ctx.usdc.balanceOf(ctx.freelancer.address);
      await ctx.resolver.finalize(disputeId);
      expect(await ctx.usdc.balanceOf(ctx.client.address)).to.equal(cBefore + USDC(100));
      expect(await ctx.usdc.balanceOf(ctx.freelancer.address)).to.equal(fBefore);
      expect(await ctx.usdc.balanceOf(await ctx.escrow.getAddress())).to.equal(0);
    });

    it("a tie splits the milestone 50/50 and slashes the juror who didn't reveal", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx);
      const [a, b, c] = drawn;
      await voteAll(ctx, disputeId, drawn, [Vote.Client, Vote.Freelancer, Vote.Client]);
      await time.increase(PARAMS.commitDuration + 1);
      await reveal(ctx, disputeId, a, Vote.Client);
      await reveal(ctx, disputeId, b, Vote.Freelancer);
      await time.increase(PARAMS.revealDuration);

      const cBefore = await ctx.usdc.balanceOf(ctx.client.address);
      const fBefore = await ctx.usdc.balanceOf(ctx.freelancer.address);
      await expect(ctx.resolver.finalize(disputeId)).to.emit(ctx.resolver, "DisputeResolved").withArgs(disputeId, Vote.None, 5000, 1, 1);
      expect(await ctx.usdc.balanceOf(ctx.client.address)).to.equal(cBefore + USDC(50));
      expect(await ctx.usdc.balanceOf(ctx.freelancer.address)).to.equal(fBefore + USDC(50) - fee(USDC(50)));
      const reward = (PARAMS.arbitrationFee + PENALTY) / 2n;
      expect((await ctx.resolver.jurors(a.address)).stake).to.equal(USDC(200) + reward);
      expect((await ctx.resolver.jurors(b.address)).stake).to.equal(USDC(200) + reward);
      expect((await ctx.resolver.jurors(c.address)).stake).to.equal(USDC(200) - PENALTY);
    });

    it("if nobody reveals, the milestone splits and the fee and penalties go to the treasury", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx);
      const tBefore = await ctx.usdc.balanceOf(ctx.treasury.address);
      await time.increase(PARAMS.commitDuration + PARAMS.revealDuration + 1);
      await ctx.resolver.finalize(disputeId);
      const platformFee = fee(USDC(50));
      expect(await ctx.usdc.balanceOf(ctx.treasury.address)).to.equal(tBefore + PARAMS.arbitrationFee + PENALTY * 3n + platformFee);
      for (const j of drawn) expect((await ctx.resolver.jurors(j.address)).stake).to.equal(USDC(200) - PENALTY);
    });

    it("five-juror dispute: 3-2 majority wins, the 2 are slashed and reward dust goes to the treasury", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx, { amount: 1000 });
      const votes = [Vote.Client, Vote.Client, Vote.Client, Vote.Freelancer, Vote.Freelancer];
      await voteAll(ctx, disputeId, drawn, votes);
      for (let i = 0; i < 5; i++) await reveal(ctx, disputeId, drawn[i], votes[i]);
      const tBefore = await ctx.usdc.balanceOf(ctx.treasury.address);
      await ctx.resolver.finalize(disputeId);
      const pot = PARAMS.arbitrationFee + PENALTY * 2n;
      const share = pot / 3n;
      for (let i = 0; i < 3; i++) expect((await ctx.resolver.jurors(drawn[i].address)).stake).to.equal(USDC(200) + share);
      for (let i = 3; i < 5; i++) expect((await ctx.resolver.jurors(drawn[i].address)).stake).to.equal(USDC(200) - PENALTY);
      expect(await ctx.usdc.balanceOf(ctx.treasury.address)).to.equal(tBefore + (pot - share * 3n));
    });

    it("token accounting: resolver holds exactly the jurors' stakes after settlement", async () => {
      const ctx = await loadFixture(withStakedJurors);
      const { disputeId, drawn } = await openDispute(ctx, { amount: 1000 });
      const votes = [Vote.Client, Vote.Freelancer, Vote.Client, Vote.Freelancer, Vote.Client];
      await voteAll(ctx, disputeId, drawn, votes.slice(0, 4));
      await time.increase(PARAMS.commitDuration + 1);
      for (let i = 0; i < 4; i++) await reveal(ctx, disputeId, drawn[i], votes[i]);
      await time.increase(PARAMS.revealDuration);
      await ctx.resolver.finalize(disputeId);
      let total = 0n;
      for (const j of ctx.jurors) total += (await ctx.resolver.jurors(j.address)).stake;
      expect(await ctx.usdc.balanceOf(await ctx.resolver.getAddress())).to.equal(total);
    });
  });

  describe("admin", function () {
    it("only the owner can change parameters, and they are validated", async () => {
      const ctx = await loadFixture(deployPlatform);
      await expect(ctx.resolver.connect(ctx.other).setParams(PARAMS)).to.be.revertedWith("Only callable by owner");
      await expect(ctx.resolver.setParams({ ...PARAMS, minStake: 0 })).to.be.revertedWithCustomError(ctx.resolver, "InvalidInput");
      await expect(ctx.resolver.setParams({ ...PARAMS, slashBps: 10001 })).to.be.revertedWithCustomError(ctx.resolver, "InvalidInput");
      await ctx.resolver.setParams({ ...PARAMS, arbitrationFee: 0 });
      expect(await ctx.resolver.arbitrationFee()).to.equal(0);
      await expect(ctx.resolver.setEscrow(ethers.ZeroAddress)).to.be.revertedWithCustomError(ctx.resolver, "InvalidInput");
      await ctx.resolver.setVrfConfig(1, ethers.ZeroHash, 600000, 5, true);
      expect(await ctx.resolver.callbackGasLimit()).to.equal(600000);
    });

    it("pause blocks staking and voting", async () => {
      const ctx = await loadFixture(deployPlatform);
      await ctx.resolver.pause();
      await expect(ctx.resolver.connect(ctx.jurors[0]).stake(1)).to.be.revertedWithCustomError(ctx.resolver, "EnforcedPause");
      await ctx.resolver.unpause();
      await ctx.resolver.connect(ctx.jurors[0]).stake(1);
    });
  });
});

describe("TestnetVRFCoordinator", function () {
  it("lets anyone deliver randomness for a pending request, once", async () => {
    const [owner, treasury, client, freelancer, ...rest] = await ethers.getSigners();
    const { USDC, PARAMS, createJob } = require("./helpers/fixture");
    const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    const escrow = await (await ethers.getContractFactory("SkillEscrow")).deploy(owner.address, treasury.address, 250);
    const vrf = await (await ethers.getContractFactory("TestnetVRFCoordinator")).deploy();
    const resolver = await (await ethers.getContractFactory("DisputeResolver")).deploy(
      await vrf.getAddress(), await usdc.getAddress(), treasury.address, PARAMS, 0, ethers.ZeroHash
    );
    await resolver.setEscrow(await escrow.getAddress());
    await escrow.setDisputeResolver(await resolver.getAddress());
    await escrow.setAllowedToken(await usdc.getAddress(), true);
    for (const s of [client, freelancer, ...rest.slice(0, 3)]) {
      await usdc.faucet(s.address, USDC(1000));
      await usdc.connect(s).approve(await escrow.getAddress(), ethers.MaxUint256);
      await usdc.connect(s).approve(await resolver.getAddress(), ethers.MaxUint256);
    }
    for (const j of rest.slice(0, 3)) await resolver.connect(j).stake(USDC(100));
    const { jobId } = await createJob({ escrow, usdc, client, freelancer }, [100]);
    await escrow.connect(freelancer).submitMilestone(jobId, 0, "x");
    await escrow.connect(client).raiseDispute(jobId, 0);
    const d = await resolver.getDispute(1);
    await vrf.connect(rest[5]).fulfill(d.requestId);
    expect((await resolver.getDispute(1)).status).to.equal(DisputeStatus.Voting);
    expect((await resolver.getJurors(1)).length).to.equal(3);
    await expect(vrf.fulfill(d.requestId)).to.be.revertedWith("Unknown or fulfilled request");
  });
});
