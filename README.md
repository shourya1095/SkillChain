# SkillChain

A blockchain-based platform for issuing, holding and verifying skills and credentials.

## Overview

SkillChain lets issuers (colleges, instructors, employers) record verified skill
credentials on-chain, so holders can share them and anyone can verify them
without trusting a central database.

## Features

- Issue tamper-proof skill credentials
- Holders own and share their credentials
- Public verification of any credential
- Issuer approval: only owner-approved issuers can issue; revoked or de-listed issuers fail verification

## Tech Stack

- Smart contracts: Solidity 0.8 + Hardhat
- Frontend: plain HTML + ethers.js (no build step)
- Wallet: MetaMask
- Storage: on-chain, with an optional metadata URI (e.g. IPFS)

## Getting Started

```bash
git clone https://github.com/gdx27983/SkillChainX.git
cd SkillChainX
npm install
npx hardhat compile
npx hardhat test
```

Run locally:

```bash
npx hardhat node                 # terminal 1
npm run deploy:local             # terminal 2, prints the contract address
cd frontend && python3 -m http.server 8000   # open http://localhost:8000
```

In MetaMask, add the network `http://127.0.0.1:8545` (chain ID 31337) and import a
Hardhat test account. The first account is the owner and an approved issuer.

## Project Structure

```
contracts/   Smart contracts
scripts/     Deployment scripts
test/        Contract tests
frontend/    Web app
```

## Contributing

1. Fork the repo and create a branch: `git checkout -b feature/my-change`
2. Commit your changes and open a pull request.

## License

MIT
