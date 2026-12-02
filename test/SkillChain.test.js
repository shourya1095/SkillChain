const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SkillChain", function () {
  let sc, owner, issuer, holder, other;

  beforeEach(async () => {
    [owner, issuer, holder, other] = await ethers.getSigners();
    const F = await ethers.getContractFactory("SkillChain");
    sc = await F.deploy();
    await sc.waitForDeployment();
    await sc.addIssuer(issuer.address);
  });

  it("lets an approved issuer issue and anyone verify", async () => {
    await sc.connect(issuer).issueCredential(holder.address, "Solidity", "ipfs://cid");
    expect(await sc.verifyCredential(1)).to.equal(true);
    const c = await sc.getCredential(1);
    expect(c.holder).to.equal(holder.address);
    expect(c.skill).to.equal("Solidity");
    expect((await sc.credentialsOf(holder.address)).length).to.equal(1);
  });

  it("rejects issuing from non-issuers", async () => {
    await expect(
      sc.connect(other).issueCredential(holder.address, "X", "")
    ).to.be.revertedWith("Not an approved issuer");
  });

  it("only the original issuer can revoke, and revoked fails verification", async () => {
    await sc.connect(issuer).issueCredential(holder.address, "React", "");
    await expect(sc.connect(other).revokeCredential(1)).to.be.revertedWith("Only issuer can revoke");
    await sc.connect(issuer).revokeCredential(1);
    expect(await sc.verifyCredential(1)).to.equal(false);
  });

  it("fails verification if the issuer is removed", async () => {
    await sc.connect(issuer).issueCredential(holder.address, "Go", "");
    await sc.removeIssuer(issuer.address);
    expect(await sc.verifyCredential(1)).to.equal(false);
  });

  it("only owner manages issuers", async () => {
    await expect(sc.connect(other).addIssuer(other.address)).to.be.revertedWith("Not owner");
  });
});
