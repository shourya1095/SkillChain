const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ProfileRegistry", function () {
  it("stores the latest portfolio CID per address", async () => {
    const [a, b] = await ethers.getSigners();
    const reg = await (await ethers.getContractFactory("ProfileRegistry")).deploy();
    expect(await reg.portfolioOf(a.address)).to.equal("");
    await expect(reg.setPortfolio("bafyfirst")).to.emit(reg, "PortfolioUpdated").withArgs(a.address, "bafyfirst");
    await reg.setPortfolio("bafysecond");
    expect(await reg.portfolioOf(a.address)).to.equal("bafysecond");
    expect(await reg.updatedAt(a.address)).to.be.greaterThan(0);
    expect(await reg.portfolioOf(b.address)).to.equal("");
  });

  it("rejects empty or oversized CIDs", async () => {
    const reg = await (await ethers.getContractFactory("ProfileRegistry")).deploy();
    await expect(reg.setPortfolio("")).to.be.revertedWith("Bad CID");
    await expect(reg.setPortfolio("x".repeat(4097))).to.be.revertedWith("Bad CID");
  });
});

describe("MockUSDC", function () {
  it("has 6 decimals and a capped faucet", async () => {
    const [a] = await ethers.getSigners();
    const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    expect(await usdc.decimals()).to.equal(6);
    await usdc.faucet(a.address, 10_000_000_000n);
    await expect(usdc.faucet(a.address, 10_000_000_001n)).to.be.revertedWith("Faucet limit");
  });
});
