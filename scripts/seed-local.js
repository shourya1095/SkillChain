// Local only: gives the first 10 Hardhat accounts mock USDC and stakes accounts 5-9 as jurors,
// so you can try a full dispute in the UI straight away.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `${hre.network.name}.json`), "utf8"));
  const usdc = await hre.ethers.getContractAt("MockUSDC", d.contracts.USDC);
  const resolver = await hre.ethers.getContractAt("DisputeResolver", d.contracts.DisputeResolver);
  const signers = (await hre.ethers.getSigners()).slice(0, 10);
  for (const s of signers) await (await usdc.faucet(s.address, 10_000n * 10n ** 6n)).wait();
  for (const s of signers.slice(5, 10)) {
    await (await usdc.connect(s).approve(d.contracts.DisputeResolver, hre.ethers.MaxUint256)).wait();
    await (await resolver.connect(s).stake(500n * 10n ** 6n)).wait();
  }
  console.log("Funded accounts 0-9 with 10,000 USDC; accounts 5-9 staked 500 USDC as jurors.");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
