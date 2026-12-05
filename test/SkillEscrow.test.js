const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { USDC, DAY, Status, FEE_BPS, deployPlatform, createJob, now } = require("./helpers/fixture");

const fee = (amount) => (amount * BigInt(FEE_BPS)) / 10000n;

describe("SkillEscrow", function () {
  describe("createJob", function () {
    it("funds every milestone from the client in one transaction", async () => {
      const ctx = await loadFixture(deployPlatform);
      const before = await ctx.usdc.balanceOf(ctx.client.address);
      const { jobId } = await createJob(ctx, [100, 200, 300]);

      expect(await ctx.usdc.balanceOf(ctx.client.address)).to.equal(before - USDC(600));
      expect(await ctx.usdc.balanceOf(await ctx.escrow.getAddress())).to.equal(USDC(600));
      const job = await ctx.escrow.getJob(jobId);
      expect(job.client).to.equal(ctx.client.address);
      expect(job.freelancer).to.equal(ctx.freelancer.address);
      expect(job.totalAmount).to.equal(USDC(600));
      expect(job.openMilestones).to.equal(3);
      expect(job.feeBps).to.equal(FEE_BPS);
      const ms = await ctx.escrow.getMilestones(jobId);
      expect(ms.length).to.equal(3);
      expect(ms.every((m) => m.status === BigInt(Status.Funded))).to.equal(true);
      expect(await ctx.escrow.jobsOfClient(ctx.client.address)).to.deep.equal([jobId]);
      expect(await ctx.escrow.jobsOfFreelancer(ctx.freelancer.address)).to.deep.equal([jobId]);
    });

    it("emits JobCreated", async () => {
      const ctx = await loadFixture(deployPlatform);
      const t = await now();
      await expect(
        ctx.escrow
          .connect(ctx.client)
          .createJob(ctx.freelancer.address, await ctx.usdc.getAddress(), [USDC(50)], [t + DAY], DAY, "ipfs://x")
      )
        .to.emit(ctx.escrow, "JobCreated")
        .withArgs(1, ctx.client.address, ctx.freelancer.address, await ctx.usdc.getAddress(), USDC(50), 1, "ipfs://x");
    });

    it("rejects bad input", async () => {
      const ctx = await loadFixture(deployPlatform);
      const usdc = await ctx.usdc.getAddress();
      const t = await now();
      const e = ctx.escrow.connect(ctx.client);
      await expect(e.createJob(ethers.ZeroAddress, usdc, [USDC(1)], [t + DAY], DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(e.createJob(ctx.client.address, usdc, [USDC(1)], [t + DAY], DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(e.createJob(ctx.freelancer.address, usdc, [], [], DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(e.createJob(ctx.freelancer.address, usdc, [USDC(1)], [t + DAY, t + 2 * DAY], DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(e.createJob(ctx.freelancer.address, usdc, [0], [t + DAY], DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(e.createJob(ctx.freelancer.address, usdc, [USDC(1)], [t - 1], DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(e.createJob(ctx.freelancer.address, usdc, [USDC(1)], [t + DAY], 60, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(e.createJob(ctx.freelancer.address, usdc, [USDC(1)], [t + DAY], 31 * DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      const many = Array(21).fill(USDC(1));
      await expect(e.createJob(ctx.freelancer.address, usdc, many, Array(21).fill(t + DAY), DAY, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
    });

    it("only accepts allow-listed tokens", async () => {
      const ctx = await loadFixture(deployPlatform);
      const other = await (await ethers.getContractFactory("MockUSDC")).deploy();
      const t = await now();
      await expect(
        ctx.escrow.connect(ctx.client).createJob(ctx.freelancer.address, await other.getAddress(), [USDC(1)], [t + DAY], DAY, "")
      ).to.be.revertedWithCustomError(ctx.escrow, "TokenNotAllowed");
    });
  });

  describe("submit and release", function () {
    it("pays the freelancer minus the platform fee when the client approves", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx);
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "ipfs://work");
      const fBefore = await ctx.usdc.balanceOf(ctx.freelancer.address);
      const tBefore = await ctx.usdc.balanceOf(ctx.treasury.address);

      await expect(ctx.escrow.connect(ctx.client).approveMilestone(jobId, 0))
        .to.emit(ctx.escrow, "MilestoneReleased")
        .withArgs(jobId, 0, USDC(100) - fee(USDC(100)), fee(USDC(100)), false);

      expect(await ctx.usdc.balanceOf(ctx.freelancer.address)).to.equal(fBefore + USDC(100) - fee(USDC(100)));
      expect(await ctx.usdc.balanceOf(ctx.treasury.address)).to.equal(tBefore + fee(USDC(100)));
      const m = (await ctx.escrow.getMilestones(jobId))[0];
      expect(m.status).to.equal(Status.Released);
      expect(m.deliverableURI).to.equal("ipfs://work");
      const job = await ctx.escrow.getJob(jobId);
      expect(job.releasedAmount).to.equal(USDC(100));
      expect(job.openMilestones).to.equal(1);
    });

    it("lets the client pay a milestone before it is submitted", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx);
      await ctx.escrow.connect(ctx.client).approveMilestone(jobId, 1);
      expect((await ctx.escrow.getMilestones(jobId))[1].status).to.equal(Status.Released);
    });

    it("only the freelancer can submit, only before the deadline, only once", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId, deadlines } = await createJob(ctx);
      await expect(ctx.escrow.connect(ctx.client).submitMilestone(jobId, 0, "x")).to.be.revertedWithCustomError(ctx.escrow, "NotFreelancer");
      await expect(ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 5, "x")).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
      await expect(ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x")).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
      await time.increaseTo(deadlines[1] + 1);
      await expect(ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 1, "x")).to.be.revertedWithCustomError(ctx.escrow, "DeadlinePassed");
    });

    it("only the client can approve, and never twice", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx);
      await expect(ctx.escrow.connect(ctx.freelancer).approveMilestone(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "NotClient");
      await ctx.escrow.connect(ctx.client).approveMilestone(jobId, 0);
      await expect(ctx.escrow.connect(ctx.client).approveMilestone(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
    });

    it("reverts for unknown jobs", async () => {
      const ctx = await loadFixture(deployPlatform);
      await expect(ctx.escrow.getJob(99)).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(ctx.escrow.connect(ctx.client).approveMilestone(99, 0)).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
    });
  });

  describe("auto-release on timeout", function () {
    it("anyone can release after the review period if the client stays silent", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx, [100], { reviewPeriod: 3 * DAY });
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "ipfs://work");

      await expect(ctx.escrow.connect(ctx.other).autoRelease(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "ReviewPeriodActive");
      await time.increase(3 * DAY + 1);
      await expect(ctx.escrow.connect(ctx.other).autoRelease(jobId, 0))
        .to.emit(ctx.escrow, "MilestoneReleased")
        .withArgs(jobId, 0, USDC(100) - fee(USDC(100)), fee(USDC(100)), true);
      expect((await ctx.escrow.getJob(jobId)).openMilestones).to.equal(0);
    });

    it("can't auto-release a milestone that was never submitted", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx, [100]);
      await time.increase(30 * DAY);
      await expect(ctx.escrow.autoRelease(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
    });
  });

  describe("refunds", function () {
    it("client gets a refund once a deadline passes with no submission", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId, deadlines } = await createJob(ctx, [100]);
      await expect(ctx.escrow.connect(ctx.client).refundMilestone(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "DeadlineNotPassed");
      await time.increaseTo(deadlines[0] + 1);
      await expect(ctx.escrow.connect(ctx.freelancer).refundMilestone(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "NotClient");
      const before = await ctx.usdc.balanceOf(ctx.client.address);
      await expect(ctx.escrow.connect(ctx.client).refundMilestone(jobId, 0)).to.emit(ctx.escrow, "MilestoneRefunded").withArgs(jobId, 0, USDC(100));
      expect(await ctx.usdc.balanceOf(ctx.client.address)).to.equal(before + USDC(100));
      expect((await ctx.escrow.getJob(jobId)).refundedAmount).to.equal(USDC(100));
    });

    it("client can't refund work that was submitted", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId, deadlines } = await createJob(ctx, [100]);
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
      await time.increaseTo(deadlines[0] + 1);
      await expect(ctx.escrow.connect(ctx.client).refundMilestone(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
    });

    it("freelancer can hand a milestone back to the client at any time", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx, [100, 50]);
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 1, "x");
      await expect(ctx.escrow.connect(ctx.client).cancelMilestoneByFreelancer(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "NotFreelancer");
      const before = await ctx.usdc.balanceOf(ctx.client.address);
      await ctx.escrow.connect(ctx.freelancer).cancelMilestoneByFreelancer(jobId, 0);
      await ctx.escrow.connect(ctx.freelancer).cancelMilestoneByFreelancer(jobId, 1);
      expect(await ctx.usdc.balanceOf(ctx.client.address)).to.equal(before + USDC(150));
      expect(await ctx.usdc.balanceOf(await ctx.escrow.getAddress())).to.equal(0);
    });
  });

  describe("disputes (escrow side)", function () {
    it("only parties can dispute, only a submitted milestone, only during review", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx, [100, 100]);
      await expect(ctx.escrow.connect(ctx.client).raiseDispute(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 1, "x");
      await expect(ctx.escrow.connect(ctx.other).raiseDispute(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "NotParty");
      await time.increase(3 * DAY + 1);
      await expect(ctx.escrow.connect(ctx.client).raiseDispute(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "ReviewPeriodOver");
    });

    it("a disputed milestone is frozen until the resolver rules", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx, [100]);
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
      await expect(ctx.escrow.connect(ctx.client).raiseDispute(jobId, 0)).to.emit(ctx.escrow, "MilestoneDisputed").withArgs(jobId, 0, 1, ctx.client.address);
      const m = (await ctx.escrow.getMilestones(jobId))[0];
      expect(m.status).to.equal(Status.Disputed);
      expect(m.disputeId).to.equal(1);
      await time.increase(10 * DAY);
      await expect(ctx.escrow.autoRelease(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
      await expect(ctx.escrow.connect(ctx.client).approveMilestone(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
      await expect(ctx.escrow.connect(ctx.freelancer).cancelMilestoneByFreelancer(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "WrongStatus");
      await expect(ctx.escrow.connect(ctx.client).resolveDispute(jobId, 0, 10000)).to.be.revertedWithCustomError(ctx.escrow, "NotResolver");
    });

    it("fails clearly when no resolver is configured", async () => {
      const ctx = await loadFixture(deployPlatform);
      await ctx.escrow.setDisputeResolver(ethers.ZeroAddress);
      const { jobId } = await createJob(ctx, [100]);
      await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
      await expect(ctx.escrow.connect(ctx.client).raiseDispute(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "NoResolver");
    });
  });

  describe("admin", function () {
    it("pause stops user actions; only pausers can pause", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx, [100]);
      await expect(ctx.escrow.connect(ctx.other).pause()).to.be.revertedWithCustomError(ctx.escrow, "AccessControlUnauthorizedAccount");
      await ctx.escrow.pause();
      await expect(ctx.escrow.connect(ctx.client).approveMilestone(jobId, 0)).to.be.revertedWithCustomError(ctx.escrow, "EnforcedPause");
      await expect(createJob(ctx, [1])).to.be.revertedWithCustomError(ctx.escrow, "EnforcedPause");
      await ctx.escrow.unpause();
      await ctx.escrow.connect(ctx.client).approveMilestone(jobId, 0);
    });

    it("fee changes only affect new jobs and are capped", async () => {
      const ctx = await loadFixture(deployPlatform);
      const { jobId } = await createJob(ctx, [100]);
      await expect(ctx.escrow.setFee(1001)).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(ctx.escrow.connect(ctx.other).setFee(0)).to.be.revertedWithCustomError(ctx.escrow, "AccessControlUnauthorizedAccount");
      await ctx.escrow.setFee(0);
      expect((await ctx.escrow.getJob(jobId)).feeBps).to.equal(FEE_BPS);
      const { jobId: j2 } = await createJob(ctx, [100]);
      const before = await ctx.usdc.balanceOf(ctx.freelancer.address);
      await ctx.escrow.connect(ctx.client).approveMilestone(j2, 0);
      expect(await ctx.usdc.balanceOf(ctx.freelancer.address)).to.equal(before + USDC(100));
    });

    it("admin setters validate input", async () => {
      const ctx = await loadFixture(deployPlatform);
      await expect(ctx.escrow.setTreasury(ethers.ZeroAddress)).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await expect(ctx.escrow.setAllowedToken(ethers.ZeroAddress, true)).to.be.revertedWithCustomError(ctx.escrow, "InvalidInput");
      await ctx.escrow.setTreasury(ctx.other.address);
      expect(await ctx.escrow.treasury()).to.equal(ctx.other.address);
    });
  });

  it("escrow balance always equals the sum of open milestones", async () => {
    const ctx = await loadFixture(deployPlatform);
    const { jobId } = await createJob(ctx, [100, 200, 300, 400]);
    await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 0, "x");
    await ctx.escrow.connect(ctx.client).approveMilestone(jobId, 0);
    await ctx.escrow.connect(ctx.freelancer).cancelMilestoneByFreelancer(jobId, 1);
    await ctx.escrow.connect(ctx.freelancer).submitMilestone(jobId, 2, "x");
    await time.increase(3 * DAY + 1);
    await ctx.escrow.autoRelease(jobId, 2);
    expect(await ctx.usdc.balanceOf(await ctx.escrow.getAddress())).to.equal(USDC(400));
    const job = await ctx.escrow.getJob(jobId);
    expect(job.releasedAmount + job.refundedAmount + USDC(400)).to.equal(job.totalAmount);
  });
});
