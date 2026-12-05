// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice 6-decimal test stablecoin for local and testnet use. Anyone can mint from the faucet,
///         so never use it on mainnet: point the platform at real USDC there.
contract MockUSDC is ERC20 {
    uint256 public constant FAUCET_LIMIT = 10_000e6;

    constructor() ERC20("Mock USD Coin", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function faucet(address to, uint256 amount) external {
        require(amount <= FAUCET_LIMIT, "Faucet limit");
        _mint(to, amount);
    }
}
