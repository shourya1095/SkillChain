// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IDisputeResolver} from "../interfaces/IDisputeResolver.sol";
import {ISkillEscrow} from "../interfaces/ISkillEscrow.sol";

/// @title SkillEscrow
/// @notice Milestone-based escrow for freelance jobs, paid in an allow-listed ERC-20 (e.g. USDC).
///
/// Flow per milestone:
///   Funded --submit--> Submitted --approve / review period passes--> Released
///   Funded --deadline passes, client refunds--> Refunded
///   Funded|Submitted --freelancer gives back--> Refunded
///   Submitted --either party disputes during review--> Disputed --jury ruling--> Resolved
contract SkillEscrow is ISkillEscrow, AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint16 public constant MAX_FEE_BPS = 1_000; // 10%
    uint16 public constant BPS = 10_000;
    uint8 public constant MAX_MILESTONES = 20;
    uint64 public constant MIN_REVIEW_PERIOD = 1 hours;
    uint64 public constant MAX_REVIEW_PERIOD = 30 days;

    enum MilestoneStatus {
        Funded,
        Submitted,
        Released,
        Refunded,
        Disputed,
        Resolved
    }

    struct Milestone {
        uint256 amount;
        uint64 deadline; // freelancer must submit by this time
        uint64 submittedAt;
        MilestoneStatus status;
        string deliverableURI; // e.g. ipfs://... link to the work
        uint256 disputeId;
    }

    struct Job {
        address client;
        address freelancer;
        IERC20 token;
        uint64 reviewPeriod; // client has this long to approve or dispute after a submission
        uint16 feeBps; // platform fee snapshotted at creation
        uint32 openMilestones;
        uint256 totalAmount;
        uint256 releasedAmount;
        uint256 refundedAmount;
        uint64 createdAt;
        string metadataURI; // job title/description, e.g. ipfs://...
    }

    uint256 public jobCount;
    address public treasury;
    uint16 public feeBps;
    IDisputeResolver public disputeResolver;

    mapping(address => bool) public allowedToken;
    mapping(uint256 => Job) private _jobs;
    mapping(uint256 => Milestone[]) private _milestones;
    mapping(address => uint256[]) private _clientJobs;
    mapping(address => uint256[]) private _freelancerJobs;

    event JobCreated(
        uint256 indexed jobId,
        address indexed client,
        address indexed freelancer,
        address token,
        uint256 totalAmount,
        uint256 milestoneCount,
        string metadataURI
    );
    event MilestoneSubmitted(uint256 indexed jobId, uint256 indexed index, string deliverableURI);
    event MilestoneReleased(uint256 indexed jobId, uint256 indexed index, uint256 toFreelancer, uint256 fee, bool auto_);
    event MilestoneRefunded(uint256 indexed jobId, uint256 indexed index, uint256 amount);
    event MilestoneDisputed(uint256 indexed jobId, uint256 indexed index, uint256 indexed disputeId, address openedBy);
    event DisputeSettled(uint256 indexed jobId, uint256 indexed index, uint256 toFreelancer, uint256 toClient, uint256 fee);
    event TokenAllowed(address indexed token, bool allowed);
    event FeeUpdated(uint16 feeBps);
    event TreasuryUpdated(address treasury);
    event DisputeResolverUpdated(address resolver);

    error NotClient();
    error NotFreelancer();
    error NotParty();
    error NotResolver();
    error InvalidInput();
    error TokenNotAllowed();
    error WrongStatus();
    error DeadlinePassed();
    error DeadlineNotPassed();
    error ReviewPeriodActive();
    error ReviewPeriodOver();
    error NoResolver();

    constructor(address admin, address treasury_, uint16 feeBps_) {
        if (admin == address(0) || treasury_ == address(0) || feeBps_ > MAX_FEE_BPS) revert InvalidInput();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        treasury = treasury_;
        feeBps = feeBps_;
    }

    // ---------------------------------------------------------------------
    // Client / freelancer actions
    // ---------------------------------------------------------------------

    /// @notice Create a job and fund all milestones in one transaction.
    ///         The client must first `approve` this contract for the total amount.
    function createJob(
        address freelancer,
        IERC20 token,
        uint256[] calldata amounts,
        uint64[] calldata deadlines,
        uint64 reviewPeriod,
        string calldata metadataURI
    ) external nonReentrant whenNotPaused returns (uint256 jobId) {
        if (freelancer == address(0) || freelancer == msg.sender) revert InvalidInput();
        if (!allowedToken[address(token)]) revert TokenNotAllowed();
        uint256 n = amounts.length;
        if (n == 0 || n > MAX_MILESTONES || n != deadlines.length) revert InvalidInput();
        if (reviewPeriod < MIN_REVIEW_PERIOD || reviewPeriod > MAX_REVIEW_PERIOD) revert InvalidInput();

        jobId = ++jobCount;
        uint256 total;
        Milestone[] storage ms = _milestones[jobId];
        for (uint256 i; i < n; ++i) {
            if (amounts[i] == 0 || deadlines[i] <= block.timestamp) revert InvalidInput();
            total += amounts[i];
            ms.push(Milestone({
                amount: amounts[i],
                deadline: deadlines[i],
                submittedAt: 0,
                status: MilestoneStatus.Funded,
                deliverableURI: "",
                disputeId: 0
            }));
        }

        _jobs[jobId] = Job({
            client: msg.sender,
            freelancer: freelancer,
            token: token,
            reviewPeriod: reviewPeriod,
            feeBps: feeBps,
            openMilestones: uint32(n),
            totalAmount: total,
            releasedAmount: 0,
            refundedAmount: 0,
            createdAt: uint64(block.timestamp),
            metadataURI: metadataURI
        });
        _clientJobs[msg.sender].push(jobId);
        _freelancerJobs[freelancer].push(jobId);

        token.safeTransferFrom(msg.sender, address(this), total);
        emit JobCreated(jobId, msg.sender, freelancer, address(token), total, n, metadataURI);
    }

    /// @notice Freelancer submits work for a milestone before its deadline.
    function submitMilestone(uint256 jobId, uint256 index, string calldata deliverableURI) external whenNotPaused {
        Job storage job = _job(jobId);
        if (msg.sender != job.freelancer) revert NotFreelancer();
        Milestone storage m = _milestone(jobId, index);
        if (m.status != MilestoneStatus.Funded) revert WrongStatus();
        if (block.timestamp > m.deadline) revert DeadlinePassed();
        if (bytes(deliverableURI).length == 0) revert InvalidInput();
        m.status = MilestoneStatus.Submitted;
        m.submittedAt = uint64(block.timestamp);
        m.deliverableURI = deliverableURI;
        emit MilestoneSubmitted(jobId, index, deliverableURI);
    }

    /// @notice Client approves a milestone and pays the freelancer. Works before submission too
    ///         (e.g. paying for work delivered off-platform).
    function approveMilestone(uint256 jobId, uint256 index) external nonReentrant whenNotPaused {
        Job storage job = _job(jobId);
        if (msg.sender != job.client) revert NotClient();
        Milestone storage m = _milestone(jobId, index);
        if (m.status != MilestoneStatus.Submitted && m.status != MilestoneStatus.Funded) revert WrongStatus();
        _release(jobId, index, job, m, false);
    }

    /// @notice Anyone can release a submitted milestone once the client's review period has passed
    ///         without an approval or a dispute.
    function autoRelease(uint256 jobId, uint256 index) external nonReentrant whenNotPaused {
        Job storage job = _job(jobId);
        Milestone storage m = _milestone(jobId, index);
        if (m.status != MilestoneStatus.Submitted) revert WrongStatus();
        if (block.timestamp <= uint256(m.submittedAt) + job.reviewPeriod) revert ReviewPeriodActive();
        _release(jobId, index, job, m, true);
    }

    /// @notice Client reclaims a milestone the freelancer did not submit before its deadline.
    function refundMilestone(uint256 jobId, uint256 index) external nonReentrant whenNotPaused {
        Job storage job = _job(jobId);
        if (msg.sender != job.client) revert NotClient();
        Milestone storage m = _milestone(jobId, index);
        if (m.status != MilestoneStatus.Funded) revert WrongStatus();
        if (block.timestamp <= m.deadline) revert DeadlineNotPassed();
        _refund(jobId, index, job, m);
    }

    /// @notice Freelancer voluntarily returns a milestone to the client (amicable cancellation).
    function cancelMilestoneByFreelancer(uint256 jobId, uint256 index) external nonReentrant whenNotPaused {
        Job storage job = _job(jobId);
        if (msg.sender != job.freelancer) revert NotFreelancer();
        Milestone storage m = _milestone(jobId, index);
        if (m.status != MilestoneStatus.Funded && m.status != MilestoneStatus.Submitted) revert WrongStatus();
        _refund(jobId, index, job, m);
    }

    /// @notice Either party disputes a submitted milestone during the review period.
    ///         The opener must have approved the resolver for its arbitration fee.
    function raiseDispute(uint256 jobId, uint256 index) external nonReentrant whenNotPaused returns (uint256 disputeId) {
        Job storage job = _job(jobId);
        if (msg.sender != job.client && msg.sender != job.freelancer) revert NotParty();
        if (address(disputeResolver) == address(0)) revert NoResolver();
        Milestone storage m = _milestone(jobId, index);
        if (m.status != MilestoneStatus.Submitted) revert WrongStatus();
        if (block.timestamp > uint256(m.submittedAt) + job.reviewPeriod) revert ReviewPeriodOver();

        m.status = MilestoneStatus.Disputed;
        disputeId = disputeResolver.openDispute(jobId, index, job.client, job.freelancer, msg.sender, m.amount);
        m.disputeId = disputeId;
        emit MilestoneDisputed(jobId, index, disputeId, msg.sender);
    }

    /// @inheritdoc ISkillEscrow
    function resolveDispute(uint256 jobId, uint256 index, uint16 freelancerBps) external nonReentrant {
        if (msg.sender != address(disputeResolver)) revert NotResolver();
        if (freelancerBps > BPS) revert InvalidInput();
        Job storage job = _job(jobId);
        Milestone storage m = _milestone(jobId, index);
        if (m.status != MilestoneStatus.Disputed) revert WrongStatus();

        m.status = MilestoneStatus.Resolved;
        job.openMilestones -= 1;

        uint256 freelancerGross = (m.amount * freelancerBps) / BPS;
        uint256 fee = (freelancerGross * job.feeBps) / BPS;
        uint256 toFreelancer = freelancerGross - fee;
        uint256 toClient = m.amount - freelancerGross;
        job.releasedAmount += freelancerGross;
        job.refundedAmount += toClient;

        if (fee > 0) job.token.safeTransfer(treasury, fee);
        if (toFreelancer > 0) job.token.safeTransfer(job.freelancer, toFreelancer);
        if (toClient > 0) job.token.safeTransfer(job.client, toClient);
        emit DisputeSettled(jobId, index, toFreelancer, toClient, fee);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function getJob(uint256 jobId) external view returns (Job memory) {
        return _job(jobId);
    }

    function getMilestones(uint256 jobId) external view returns (Milestone[] memory) {
        _job(jobId);
        return _milestones[jobId];
    }

    function jobsOfClient(address client) external view returns (uint256[] memory) {
        return _clientJobs[client];
    }

    function jobsOfFreelancer(address freelancer) external view returns (uint256[] memory) {
        return _freelancerJobs[freelancer];
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setAllowedToken(address token, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (token == address(0)) revert InvalidInput();
        allowedToken[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    /// @notice Only affects jobs created after the change.
    function setFee(uint16 feeBps_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (feeBps_ > MAX_FEE_BPS) revert InvalidInput();
        feeBps = feeBps_;
        emit FeeUpdated(feeBps_);
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (treasury_ == address(0)) revert InvalidInput();
        treasury = treasury_;
        emit TreasuryUpdated(treasury_);
    }

    function setDisputeResolver(address resolver) external onlyRole(DEFAULT_ADMIN_ROLE) {
        disputeResolver = IDisputeResolver(resolver);
        emit DisputeResolverUpdated(resolver);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _job(uint256 jobId) internal view returns (Job storage job) {
        job = _jobs[jobId];
        if (job.client == address(0)) revert InvalidInput();
    }

    function _milestone(uint256 jobId, uint256 index) internal view returns (Milestone storage) {
        if (index >= _milestones[jobId].length) revert InvalidInput();
        return _milestones[jobId][index];
    }

    function _release(uint256 jobId, uint256 index, Job storage job, Milestone storage m, bool auto_) internal {
        m.status = MilestoneStatus.Released;
        job.openMilestones -= 1;
        job.releasedAmount += m.amount;
        uint256 fee = (m.amount * job.feeBps) / BPS;
        uint256 net = m.amount - fee;
        if (fee > 0) job.token.safeTransfer(treasury, fee);
        job.token.safeTransfer(job.freelancer, net);
        emit MilestoneReleased(jobId, index, net, fee, auto_);
    }

    function _refund(uint256 jobId, uint256 index, Job storage job, Milestone storage m) internal {
        m.status = MilestoneStatus.Refunded;
        job.openMilestones -= 1;
        job.refundedAmount += m.amount;
        job.token.safeTransfer(job.client, m.amount);
        emit MilestoneRefunded(jobId, index, m.amount);
    }
}
