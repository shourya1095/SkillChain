# SkillChain

A Web3 freelancing platform on Polygon. Clients lock USDC in escrow for each milestone,
freelancers get paid when work is approved (or automatically if the client goes quiet), and
disagreements go to a jury of staked users drawn at random with Chainlink VRF. Freelancers keep an
IPFS portfolio and on-chain skill credentials on their profile.

## What's in the box

| Part | What it does |
| --- | --- |
| `contracts/escrow/SkillEscrow.sol` | Milestone escrow in an allow-listed ERC-20 (USDC). Fund, submit, approve, auto-release after the review window, refund missed deadlines, freelancer hand-back, disputes. Platform fee to a treasury. OpenZeppelin AccessControl, Pausable, ReentrancyGuard, SafeERC20. |
| `contracts/disputes/DisputeResolver.sol` | Juror staking, Chainlink VRF v2.5 juror draw (3 jurors, or 5 for disputes at or above a threshold), commit-reveal voting, majority ruling (ties split 50/50), rewards for the majority and slashing for the minority and non-revealers. |
| `contracts/SkillChain.sol` | Skill credentials: approved issuers issue and revoke, anyone verifies. Shown on profiles. |
| `contracts/profiles/ProfileRegistry.sol` | Maps each address to the IPFS CID of its latest portfolio. |
| `web/` | Next.js app with wagmi, viem and RainbowKit: jobs, milestones, jury, credentials, profiles and portfolio editor. Uploads go to IPFS through Pinata from a server route, so the key never reaches the browser. |

### How a job works

```
client: createJob (locks all milestones)
  └─ milestone: Funded ──submit──▶ Submitted ──approve / review window passes──▶ Released
                  │                    │
                  │                    └─ client or freelancer disputes ──▶ Disputed ──jury──▶ Resolved
                  ├─ deadline passes, client refunds ──▶ Refunded
                  └─ freelancer hands it back ──────────▶ Refunded
```

### How a dispute works

1. The party who disputes pays the arbitration fee (in USDC) and the resolver asks Chainlink VRF for randomness.
2. VRF picks 3 or 5 jurors from the pool. The client and freelancer are never picked, and each juror needs
   `minStake` of free stake, which is locked for the dispute. If too few jurors are eligible, anyone can call `redraw` later.
3. Jurors commit `keccak256(disputeId, juror, vote, salt)`, then reveal. Reveal opens early once everyone has committed.
4. Anyone calls `finalize`: the majority decides who gets the milestone (a tie splits it 50/50). Jurors in the majority
   share the fee plus penalties; jurors in the minority or who didn't reveal lose `slashBps` of their locked stake.

## Getting started

```bash
git clone https://github.com/shourya1095/skillchain.git
cd skillchain
npm install
npx hardhat compile
npx hardhat test          # 49 tests
npm run coverage
```

### Run everything locally

```bash
npx hardhat node                 # terminal 1
npm run deploy:local             # terminal 2: deploys mocks + contracts, writes web/src/contracts/
npm run seed:local               # gives accounts 0-9 test USDC and stakes accounts 5-9 as jurors

cd web
npm install
cp .env.example .env.local       # optional locally; see below
npm run dev                      # http://localhost:3000
```

In MetaMask, add the network `http://127.0.0.1:8545` (chain ID 31337) and import a few Hardhat
test accounts (`npx hardhat node` prints their keys). Account 0 is the admin and an approved
credential issuer.

Chainlink VRF doesn't exist on a local chain, so local deploys use `TestnetVRFCoordinator`:
open the dispute page and press **Draw jurors** (or run `npm run vrf:local`).

Without a `PINATA_JWT`, the dev server keeps uploads in `web/.local-ipfs/` and serves them itself,
so you can try portfolios and job descriptions without an account. Production builds refuse to do this.

## Deploying to Polygon Amoy

### Quick test deploy (no Chainlink setup)

1. Copy `.env.example` to `.env` and set a testnet-only `DEPLOYER_PRIVATE_KEY` funded with about
   0.5 Amoy POL (from the [Polygon faucet](https://faucet.polygon.technology)). An Alchemy or Infura
   `AMOY_RPC_URL` is more reliable than the public one.
2. Leave `VRF_SUBSCRIPTION_ID` and `USDC_ADDRESS` empty and run `npm run deploy:amoy`. This deploys
   `MockUSDC` (anyone can mint test USDC from the app's header) and `TestnetVRFCoordinator`, which lets
   anyone trigger a juror draw with the **Draw jurors** button. Commit and reveal windows are 15 minutes each.
3. Optional: `npm run demo-jurors:amoy` creates three staked juror wallets and saves their keys in
   `deployments/amoy-demo-jurors.json`. Import them into MetaMask to play every role in a dispute yourself.

Test-mode randomness is predictable and anyone can trigger it, so it's for testing only.

### With Chainlink VRF

1. Create a VRF v2.5 subscription at [vrf.chain.link](https://vrf.chain.link), fund it with testnet LINK
   from [faucets.chain.link](https://faucets.chain.link), and put its ID in `VRF_SUBSCRIPTION_ID`.
2. Pick a token: leave `USDC_ADDRESS` empty to deploy `MockUSDC`, or use Circle's Amoy test USDC.
3. Deploy, then add the printed `DisputeResolver` address as a consumer on your VRF subscription:

   ```bash
   npm run deploy:amoy
   npm run verify:amoy     # needs POLYGONSCAN_API_KEY
   ```

### Frontend

The deploy writes the addresses to `deployments/amoy.json` and `web/src/contracts/deployments.json`.
Commit the latter and deploy `web/` (e.g. on Vercel with `web` as the root directory) with
`NEXT_PUBLIC_CHAINS=amoy`. Without `PINATA_JWT` the site still works: job descriptions and portfolios
are stored inline instead of on IPFS, and file uploads are turned off.

Set `ADMIN_ADDRESS` to a Safe multisig for anything beyond a demo: the deploy hands it the escrow's
admin and pauser roles, and starts the resolver's ownership transfer (the Safe then calls `acceptOwnership`).

## Configuration

Contract parameters (all in `.env.example`): platform fee (max 10%, snapshotted per job), juror
minimum stake, arbitration fee, the amount at which disputes get 5 jurors instead of 3, slash rate,
and the commit and reveal windows. The admin can change them later; disputes keep the fee and stake
lock they were opened with.

Frontend settings are in `web/.env.example`. `PINATA_JWT` is server-only; never prefix it with `NEXT_PUBLIC_`.

## Project structure

```
contracts/
  escrow/        SkillEscrow
  disputes/      DisputeResolver
  profiles/      ProfileRegistry
  interfaces/    Escrow <-> resolver interfaces
  mocks/         MockUSDC, Chainlink VRF mock import
  SkillChain.sol credentials
scripts/         deploy, verify, seed-local, fulfill-vrf (local), export-abis
test/            Hardhat tests
web/             Next.js frontend
```

## Before mainnet

These contracts haven't been audited. Before real money: add fuzz and invariant tests (e.g. Foundry),
run Slither, get an external audit or a public contest, use a Safe for admin with a timelock, and use
real USDC. Also consider an appeal round for disputes and per-juror stake weighting.

## Contributing

1. Fork the repo and create a branch: `git checkout -b feature/my-change`
2. Run `npx hardhat test` and `cd web && npm run build`.
3. Open a pull request.

## License

MIT
