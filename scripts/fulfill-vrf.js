// Test mode only: delivers randomness for every dispute waiting on the TestnetVRFCoordinator, so
// jurors get drawn. The frontend has a "Draw jurors" button that does the same thing.
//   npx hardhat run scripts/fulfill-vrf.js --network localhost   (or --network amoy)
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `${hre.network.name}.json`), "utf8"));
  if (!d.vrfTestMode) throw new Error("This deployment uses Chainlink VRF; Chainlink delivers randomness itself.");
  const vrf = await hre.ethers.getContractAt("TestnetVRFCoordinator", d.contracts.VRFCoordinator);
  const resolver = await hre.ethers.getContractAt("DisputeResolver", d.contracts.DisputeResolver);
  const count = Number(await resolver.disputeCount());
  let n = 0;
  for (let id = 1; id <= count; id++) {
    const dispute = await resolver.getDispute(id);
    if (dispute.status === 1n && dispute.requestId !== 0n) {
      await (await vrf.fulfill(dispute.requestId)).wait();
      const jurors = await resolver.getJurors(id);
      console.log(`Dispute ${id}: drew ${jurors.length ? jurors.join(", ") : "nobody (not enough staked jurors; stake more and call redraw)"}`);
      n++;
    }
  }
  if (!n) console.log("No disputes waiting for randomness.");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
