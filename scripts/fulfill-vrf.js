// Local only: the VRF mock never answers on its own. After a dispute is raised on localhost,
// run this to deliver randomness for every pending request so jurors get drawn.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `${hre.network.name}.json`), "utf8"));
  const vrf = await hre.ethers.getContractAt("VRFCoordinatorV2_5Mock", d.contracts.VRFCoordinator);
  const resolver = await hre.ethers.getContractAt("DisputeResolver", d.contracts.DisputeResolver);
  const count = Number(await resolver.disputeCount());
  let n = 0;
  for (let id = 1; id <= count; id++) {
    const dispute = await resolver.getDispute(id);
    if (dispute.status === 1n && dispute.requestId !== 0n) {
      await (await vrf.fulfillRandomWords(dispute.requestId, d.contracts.DisputeResolver)).wait();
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
