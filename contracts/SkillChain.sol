// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title SkillChain
/// @notice Issue, hold and verify skill credentials on-chain.
contract SkillChain {
    struct Credential {
        uint256 id;
        address issuer;
        address holder;
        string skill;
        string metadataURI; // e.g. ipfs://... certificate details
        uint64 issuedAt;
        bool revoked;
    }

    address public owner;
    uint256 public credentialCount;

    mapping(address => bool) public isIssuer;
    mapping(uint256 => Credential) private credentials;
    mapping(address => uint256[]) private holderCredentials;

    event IssuerAdded(address indexed issuer);
    event IssuerRemoved(address indexed issuer);
    event CredentialIssued(uint256 indexed id, address indexed issuer, address indexed holder, string skill);
    event CredentialRevoked(uint256 indexed id, address indexed issuer);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyIssuer() {
        require(isIssuer[msg.sender], "Not an approved issuer");
        _;
    }

    constructor() {
        owner = msg.sender;
        isIssuer[msg.sender] = true;
        emit IssuerAdded(msg.sender);
    }

    function addIssuer(address issuer) external onlyOwner {
        require(issuer != address(0), "Zero address");
        isIssuer[issuer] = true;
        emit IssuerAdded(issuer);
    }

    function removeIssuer(address issuer) external onlyOwner {
        isIssuer[issuer] = false;
        emit IssuerRemoved(issuer);
    }

    function issueCredential(
        address holder,
        string calldata skill,
        string calldata metadataURI
    ) external onlyIssuer returns (uint256 id) {
        require(holder != address(0), "Zero address");
        require(bytes(skill).length > 0, "Skill required");

        id = ++credentialCount;
        credentials[id] = Credential({
            id: id,
            issuer: msg.sender,
            holder: holder,
            skill: skill,
            metadataURI: metadataURI,
            issuedAt: uint64(block.timestamp),
            revoked: false
        });
        holderCredentials[holder].push(id);

        emit CredentialIssued(id, msg.sender, holder, skill);
    }

    /// @notice Only the original issuer can revoke a credential.
    function revokeCredential(uint256 id) external {
        Credential storage c = credentials[id];
        require(c.id != 0, "Credential not found");
        require(c.issuer == msg.sender, "Only issuer can revoke");
        require(!c.revoked, "Already revoked");
        c.revoked = true;
        emit CredentialRevoked(id, msg.sender);
    }

    function getCredential(uint256 id) external view returns (Credential memory) {
        require(credentials[id].id != 0, "Credential not found");
        return credentials[id];
    }

    /// @notice Anyone can verify: true if the credential exists, is not revoked,
    ///         and was issued by a currently approved issuer.
    function verifyCredential(uint256 id) external view returns (bool) {
        Credential storage c = credentials[id];
        return c.id != 0 && !c.revoked && isIssuer[c.issuer];
    }

    function credentialsOf(address holder) external view returns (uint256[] memory) {
        return holderCredentials[holder];
    }
}
