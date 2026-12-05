// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ProfileRegistry
/// @notice Each address points to its latest portfolio document, normally an IPFS URI (ipfs://CID).
///         The document itself (name, bio, skills, projects) lives on IPFS; the chain only keeps the
///         pointer, so anyone can check that the portfolio shown is the one its owner published.
///         Up to 4 KB is accepted so a small inline data: URI also works where IPFS isn't set up.
contract ProfileRegistry {
    uint256 public constant MAX_URI_LENGTH = 4096;

    mapping(address => string) private _portfolioCid;
    mapping(address => uint64) public updatedAt;

    event PortfolioUpdated(address indexed account, string cid);

    function setPortfolio(string calldata cid) external {
        require(bytes(cid).length > 0 && bytes(cid).length <= MAX_URI_LENGTH, "Bad CID");
        _portfolioCid[msg.sender] = cid;
        updatedAt[msg.sender] = uint64(block.timestamp);
        emit PortfolioUpdated(msg.sender, cid);
    }

    function portfolioOf(address account) external view returns (string memory) {
        return _portfolioCid[account];
    }
}
