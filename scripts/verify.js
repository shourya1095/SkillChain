// Verifies the contracts from deployments/<network>.json on Polygonscan.
// Constructor args must match what scripts/deploy.js used, so run it with the same .env.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const file = path.join(__dirname, "..", "deployments", `${hre.network.name}.json`);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const [deployer] = await hre.ethers.getSigners();
  const c = d.contracts;
  const treasury = process.env.TREASURY_ADDRESS || deployer.address;
  const resolver = await hre.ethers.getContractAt("DisputeResolver", c.DisputeResolver);
  const params = {
    minStake: await resolver.minStake(),
    arbitrationFee: await resolver.arbitrationFee(),
    largeDisputeThreshold: await resolver.largeDisputeThreshold(),
    slashBps: await resolver.slashBps(),
    commitDuration: await resolver.commitDuration(),
    revealDuration: await resolver.revealDuration(),
  };
  const jobs = [
    [c.SkillChain, []],
    [c.ProfileRegistry, []],
    [c.SkillEscrow, [deployer.address, treasury, Number(process.env.PLATFORM_FEE_BPS || 250)]],
    [c.DisputeResolver, [c.VRFCoordinator, c.USDC, treasury, params, d.vrfSubscriptionId, await resolver.keyHash()]],
  ];
  if (d.usdcIsMock) jobs.push([c.USDC, []]);
  for (const [address, constructorArguments] of jobs) {
    try {
      await hre.run("verify:verify", { address, constructorArguments });
    } catch (e) {
      console.log(`${address}: ${e.message}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
