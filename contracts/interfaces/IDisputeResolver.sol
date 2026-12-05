// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IDisputeResolver {
    /// @notice Called by the escrow when a party disputes a milestone.
    /// @param opener The party who raised the dispute; pays the arbitration fee.
    /// @param amount The disputed amount, used to decide how many jurors to draw.
    function openDispute(
        uint256 jobId,
        uint256 milestoneIndex,
        address client,
        address freelancer,
        address opener,
        uint256 amount
    ) external returns (uint256 disputeId);
}
