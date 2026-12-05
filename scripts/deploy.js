/**
 * Deploys the whole SkillChain platform and wires it together.
 *
 *   npx hardhat run scripts/deploy.js --network localhost   # deploys mock USDC + test-mode VRF too
 *   npx hardhat run scripts/deploy.js --network amoy        # Chainlink VRF if VRF_SUBSCRIPTION_ID is set,
 *                                                           # otherwise test-mode randomness; see .env.example
 *
 * Writes deployments/<network>.json and copies addresses + ABIs into web/src/contracts/ for the frontend.
 */
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers, network } = hre;

const AMOY = {
  vrfCoordinator: "0x343300b5d84D444B2ADc9116FEF1bED02BE49Cf2",
  keyHash: "0x816bedba8a50b294e5cbd47842baf240c2385f2eaf719edbd4f250a137a8c899", // 500 gwei lane
};

const DAY = 24 * 60 * 60;
const isLocal = ["hardhat", "localhost"].includes(network.name);

function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

async function deploy(name, args = []) {
  const c = await (await ethers.getContractFactory(name)).deploy(...args);
  await c.waitForDeployment();
  const address = await c.getAddress();
  console.log(`${name.padEnd(24)} ${address}`);
  return c;
}

async function main() {
  const [deployer] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  console.log(`Deploying to ${network.name} (chain ${chainId}) from ${deployer.address}\n`);

  const admin = env("ADMIN_ADDRESS", deployer.address); // use a Safe multisig in production
  const treasury = env("TREASURY_ADDRESS", deployer.address);
  const feeBps = Number(env("PLATFORM_FEE_BPS", "250"));

  // Payment + stake token
  let usdcAddress = env("USDC_ADDRESS");
  if (!usdcAddress) {
    const usdc = await deploy("MockUSDC");
    usdcAddress = await usdc.getAddress();
  } else {
    console.log(`${"USDC (existing)".padEnd(24)} ${usdcAddress}`);
  }
  const usdc = await ethers.getContractAt("IERC20Metadata", usdcAddress);
  const decimals = Number(await usdc.decimals());
  const units = (n) => ethers.parseUnits(String(n), decimals);

  // Randomness for juror draws. With VRF_SUBSCRIPTION_ID set we use Chainlink VRF v2.5; otherwise
  // (and always on a local chain) a test-only coordinator that anyone can trigger.
  let vrfCoordinator, keyHash, subId;
  const vrfTestMode = isLocal || !env("VRF_SUBSCRIPTION_ID");
  if (vrfTestMode) {
    const testVrf = await deploy("TestnetVRFCoordinator");
    vrfCoordinator = await testVrf.getAddress();
    keyHash = ethers.ZeroHash;
    subId = 0n;
    if (!isLocal) console.log("  (test-mode randomness: set VRF_SUBSCRIPTION_ID to use Chainlink VRF)");
  } else {
    vrfCoordinator = env("VRF_COORDINATOR", AMOY.vrfCoordinator);
    keyHash = env("VRF_KEY_HASH", AMOY.keyHash);
    subId = BigInt(env("VRF_SUBSCRIPTION_ID"));
  }

  const skillChain = await deploy("SkillChain");
  const profiles = await deploy("ProfileRegistry");
  const escrow = await deploy("SkillEscrow", [deployer.address, treasury, feeBps]);
  const params = {
    minStake: units(env("JUROR_MIN_STAKE", "100")),
    arbitrationFee: units(env("ARBITRATION_FEE", "20")),
    largeDisputeThreshold: units(env("LARGE_DISPUTE_THRESHOLD", "1000")),
    slashBps: Number(env("JUROR_SLASH_BPS", "2000")),
    // Short windows in test mode so a whole dispute can be tried in one sitting.
    commitDuration: Number(env("COMMIT_DURATION", vrfTestMode ? String(15 * 60) : String(2 * DAY))),
    revealDuration: Number(env("REVEAL_DURATION", vrfTestMode ? String(15 * 60) : String(DAY))),
  };
  const resolver = await deploy("DisputeResolver", [vrfCoordinator, usdcAddress, treasury, params, subId, keyHash]);

  // Wiring
  await (await resolver.setEscrow(await escrow.getAddress())).wait();
  await (await escrow.setDisputeResolver(await resolver.getAddress())).wait();
  await (await escrow.setAllowedToken(usdcAddress, true)).wait();

  // Hand admin rights to ADMIN_ADDRESS (e.g. a Safe) if it differs from the deployer.
  if (admin.toLowerCase() !== deployer.address.toLowerCase()) {
    const ADMIN_ROLE = await escrow.DEFAULT_ADMIN_ROLE();
    const PAUSER_ROLE = await escrow.PAUSER_ROLE();
    await (await escrow.grantRole(ADMIN_ROLE, admin)).wait();
    await (await escrow.grantRole(PAUSER_ROLE, admin)).wait();
    await (await escrow.renounceRole(PAUSER_ROLE, deployer.address)).wait();
    await (await escrow.renounceRole(ADMIN_ROLE, deployer.address)).wait();
    await (await resolver.transferOwnership(admin)).wait(); // admin must call acceptOwnership()
    console.log(`\nAdmin handed to ${admin} (call acceptOwnership() on DisputeResolver from it)`);
  }

  const out = {
    network: network.name,
    chainId,
    deployedAt: new Date().toISOString(),
    contracts: {
      SkillChain: await skillChain.getAddress(),
      ProfileRegistry: await profiles.getAddress(),
      SkillEscrow: await escrow.getAddress(),
      DisputeResolver: await resolver.getAddress(),
      USDC: usdcAddress,
      VRFCoordinator: vrfCoordinator,
    },
    usdcIsMock: !env("USDC_ADDRESS"),
    vrfTestMode,
    vrfSubscriptionId: subId.toString(),
  };

  const depDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(depDir, { recursive: true });
  fs.writeFileSync(path.join(depDir, `${network.name}.json`), JSON.stringify(out, null, 2));

  if (network.name !== "hardhat") exportToFrontend(chainId, out);

  if (!vrfTestMode) {
    console.log(`\nNext: add ${out.contracts.DisputeResolver} as a consumer of VRF subscription ${subId} at https://vrf.chain.link`);
    console.log("Verify with: npx hardhat run scripts/verify.js --network " + network.name);
  }
}

/** Merges this deployment into web/src/contracts/deployments.json and refreshes the ABIs. */
function exportToFrontend(chainId, out) {
  const webDir = path.join(__dirname, "..", "web", "src", "contracts");
  if (!fs.existsSync(path.join(__dirname, "..", "web"))) return;
  fs.mkdirSync(webDir, { recursive: true });
  const file = path.join(webDir, "deployments.json");
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  all[chainId] = { ...out.contracts, usdcIsMock: out.usdcIsMock, vrfTestMode: out.vrfTestMode };
  fs.writeFileSync(file, JSON.stringify(all, null, 2) + "\n");

  const names = ["SkillChain", "ProfileRegistry", "SkillEscrow", "DisputeResolver", "MockUSDC", "TestnetVRFCoordinator"];
  const abis = {};
  for (const n of names) abis[n] = hre.artifacts.readArtifactSync(n).abi;
  fs.writeFileSync(
    path.join(webDir, "abis.ts"),
    "// Generated by scripts/deploy.js and scripts/export-abis.js. Do not edit.\n" +
      names.map((n) => `export const ${n}Abi = ${JSON.stringify(abis[n])} as const;`).join("\n") +
      "\n"
  );
  console.log(`\nWrote addresses and ABIs to web/src/contracts/ for chain ${chainId}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}

module.exports = { exportToFrontend };
