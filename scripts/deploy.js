const hre = require("hardhat");

async function main() {
  const SkillChain = await hre.ethers.getContractFactory("SkillChain");
  const skillChain = await SkillChain.deploy();
  await skillChain.waitForDeployment();
  console.log("SkillChain deployed to:", await skillChain.getAddress());
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
