// Testnet helper: creates N juror wallets, sends each a little gas money and test USDC from the
// deployer, and stakes them, so one person can try a full dispute. Their keys are written to
// deployments/<network>-demo-jurors.json (git-ignored): import them into MetaMask to vote as them.
//   npx hardhat run scripts/demo-jurors.js --network amoy
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

async function main() {
  const n = Number(process.env.DEMO_JURORS || 3);
  const gasEach = ethers.parseEther(process.env.DEMO_JUROR_GAS || "0.03");
  const dir = path.join(__dirname, "..", "deployments");
  const d = JSON.parse(fs.readFileSync(path.join(dir, `${hre.network.name}.json`), "utf8"));
  if (!d.usdcIsMock) throw new Error("Demo jurors need the mock USDC faucet");
  const [deployer] = await ethers.getSigners();
  const usdc = await ethers.getContractAt("MockUSDC", d.contracts.USDC);
  const resolver = await ethers.getContractAt("DisputeResolver", d.contracts.DisputeResolver);
  const stake = (await resolver.minStake()) * 3n;

  const file = path.join(dir, `${hre.network.name}-demo-jurors.json`);
  const existing = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
  const out = [...existing];
  for (let i = 0; i < n; i++) {
    const w = ethers.Wallet.createRandom().connect(ethers.provider);
    await (await deployer.sendTransaction({ to: w.address, value: gasEach })).wait();
    await (await usdc.faucet(w.address, stake)).wait();
    await (await usdc.connect(w).approve(d.contracts.DisputeResolver, stake)).wait();
    await (await resolver.connect(w).stake(stake)).wait();
    out.push({ address: w.address, privateKey: w.privateKey });
    console.log(`Juror ${existing.length + i + 1}: ${w.address} staked ${ethers.formatUnits(stake, 6)} USDC`);
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`\nKeys saved to ${path.relative(process.cwd(), file)} (testnet only, never reuse them)`);
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
