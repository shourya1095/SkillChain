// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VRFV2PlusClient} from "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";

interface IRawFulfill {
    function rawFulfillRandomWords(uint256 requestId, uint256[] calldata randomWords) external;
}

/// @title TestnetVRFCoordinator
/// @notice TEST ONLY. Stands in for Chainlink's VRF coordinator on local chains and testnets so juror
///         draws work without a LINK-funded subscription. Anyone can call `fulfill`, and the randomness
///         comes from block data, which a block producer can influence. Never use it with real money:
///         point DisputeResolver at Chainlink's coordinator instead.
contract TestnetVRFCoordinator {
    uint256 public nextRequestId = 1;
    mapping(uint256 => address) public consumerOf;

    event RandomWordsRequested(uint256 indexed requestId, address indexed consumer);
    event RandomWordsFulfilled(uint256 indexed requestId, address indexed consumer, bool success);

    function requestRandomWords(VRFV2PlusClient.RandomWordsRequest calldata) external returns (uint256 requestId) {
        requestId = nextRequestId++;
        consumerOf[requestId] = msg.sender;
        emit RandomWordsRequested(requestId, msg.sender);
    }

    /// @notice Delivers pseudo-random words for a pending request. Callable by anyone.
    function fulfill(uint256 requestId) external {
        address consumer = consumerOf[requestId];
        require(consumer != address(0), "Unknown or fulfilled request");
        delete consumerOf[requestId];
        uint256[] memory words = new uint256[](1);
        words[0] = uint256(keccak256(abi.encode(blockhash(block.number - 1), block.prevrandao, requestId, msg.sender)));
        IRawFulfill(consumer).rawFulfillRandomWords(requestId, words);
        emit RandomWordsFulfilled(requestId, consumer, true);
    }
}
