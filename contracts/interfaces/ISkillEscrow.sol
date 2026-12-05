// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ISkillEscrow {
    /// @notice Called by the dispute resolver with the jury's ruling.
    /// @param freelancerBps Share of the milestone (in basis points) that goes to the freelancer;
    ///        the rest is returned to the client.
    function resolveDispute(uint256 jobId, uint256 milestoneIndex, uint16 freelancerBps) external;
}
