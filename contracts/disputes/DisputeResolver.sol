// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {VRFConsumerBaseV2Plus} from "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import {VRFV2PlusClient} from "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";
import {IDisputeResolver} from "../interfaces/IDisputeResolver.sol";
import {ISkillEscrow} from "../interfaces/ISkillEscrow.sol";

/// @title DisputeResolver
/// @notice Decentralised arbitration for SkillEscrow milestones.
///
/// - Jurors stake `stakeToken` to join the pool. Every dispute locks `minStake` of each drawn juror.
/// - When a dispute opens, Chainlink VRF supplies randomness and 3 jurors (or 5 for disputes worth at
///   least `largeDisputeThreshold`) are drawn from the pool. The client and freelancer can't be drawn.
/// - Jurors commit `keccak256(disputeId, juror, vote, salt)` and later reveal it, so nobody can copy votes.
/// - Majority wins (a tie splits the milestone 50/50). Jurors who voted with the outcome share the
///   arbitration fee plus the penalties slashed from jurors who voted against it or failed to reveal.
///
/// The owner (ConfirmedOwner from Chainlink's base, meant to be a multisig) sets parameters and can pause.
contract DisputeResolver is IDisputeResolver, VRFConsumerBaseV2Plus, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        AwaitingJurors, // waiting for VRF, or for a redraw because the pool was too small
        Voting, // commit, then reveal
        Resolved
    }

    enum Vote {
        None,
        Client,
        Freelancer
    }

    struct Dispute {
        address escrow;
        uint256 jobId;
        uint256 milestoneIndex;
        address client;
        address freelancer;
        address opener;
        uint256 amount;
        uint256 fee;
        uint256 lockPerJuror;
        uint256 requestId;
        uint8 jurorCount;
        Status status;
        uint64 commitDeadline;
        uint64 revealDeadline;
        uint8 commits;
        uint8 reveals;
        uint8 clientVotes;
        uint8 freelancerVotes;
        Vote ruling; // None = tie / split
    }

    struct JurorState {
        bytes32 commitment;
        Vote vote;
        bool drawn;
    }

    struct Juror {
        uint256 stake;
        uint256 locked;
        uint256 poolIndexPlusOne; // 0 = not in pool
    }

    uint16 public constant BPS = 10_000;
    uint8 public constant SMALL_JURY = 3;
    uint8 public constant LARGE_JURY = 5;

    IERC20 public immutable stakeToken;
    address public escrow;
    address public treasury;

    uint256 public minStake;
    uint256 public arbitrationFee;
    uint256 public largeDisputeThreshold;
    uint16 public slashBps;
    uint64 public commitDuration;
    uint64 public revealDuration;

    // Chainlink VRF v2.5 config
    uint256 public subscriptionId;
    bytes32 public keyHash;
    uint32 public callbackGasLimit = 1_500_000;
    uint16 public requestConfirmations = 3;
    bool public nativePayment;

    uint256 public disputeCount;
    address[] internal _pool;
    mapping(address => Juror) public jurors;
    mapping(uint256 => Dispute) internal _disputes;
    mapping(uint256 => address[]) internal _disputeJurors;
    mapping(uint256 => mapping(address => JurorState)) public jurorStates;
    mapping(uint256 => uint256) public disputeOfRequest;
    mapping(address => uint256[]) internal _jurorDisputes;

    event Staked(address indexed juror, uint256 amount, uint256 totalStake);
    event Unstaked(address indexed juror, uint256 amount, uint256 totalStake);
    event DisputeOpened(uint256 indexed disputeId, address indexed escrow, uint256 indexed jobId, uint256 milestoneIndex, address opener, uint8 jurorCount);
    event RandomnessRequested(uint256 indexed disputeId, uint256 requestId);
    event JurorsDrawn(uint256 indexed disputeId, address[] jurors, uint64 commitDeadline, uint64 revealDeadline);
    event NotEnoughJurors(uint256 indexed disputeId);
    event VoteCommitted(uint256 indexed disputeId, address indexed juror);
    event VoteRevealed(uint256 indexed disputeId, address indexed juror, Vote vote);
    event DisputeResolved(uint256 indexed disputeId, Vote ruling, uint16 freelancerBps, uint8 clientVotes, uint8 freelancerVotes);
    event JurorRewarded(uint256 indexed disputeId, address indexed juror, uint256 amount);
    event JurorSlashed(uint256 indexed disputeId, address indexed juror, uint256 amount);
    event ParamsUpdated();

    error NotEscrow();
    error InvalidInput();
    error WrongStatus();
    error NotJuror();
    error AlreadyCommitted();
    error CommitPhaseOver();
    error RevealPhaseNotStarted();
    error RevealPhaseOver();
    error BadReveal();
    error TooEarly();
    error InsufficientFreeStake();

    struct Params {
        uint256 minStake;
        uint256 arbitrationFee;
        uint256 largeDisputeThreshold;
        uint16 slashBps;
        uint64 commitDuration;
        uint64 revealDuration;
    }

    constructor(
        address vrfCoordinator,
        IERC20 stakeToken_,
        address treasury_,
        Params memory params,
        uint256 subscriptionId_,
        bytes32 keyHash_
    ) VRFConsumerBaseV2Plus(vrfCoordinator) {
        if (address(stakeToken_) == address(0) || treasury_ == address(0)) revert InvalidInput();
        stakeToken = stakeToken_;
        treasury = treasury_;
        subscriptionId = subscriptionId_;
        keyHash = keyHash_;
        _setParams(params);
    }

    // ---------------------------------------------------------------------
    // Juror staking
    // ---------------------------------------------------------------------

    function stake(uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert InvalidInput();
        Juror storage j = jurors[msg.sender];
        j.stake += amount;
        if (j.poolIndexPlusOne == 0) {
            _pool.push(msg.sender);
            j.poolIndexPlusOne = _pool.length;
        }
        stakeToken.safeTransferFrom(msg.sender, address(this), amount);
        emit Staked(msg.sender, amount, j.stake);
    }

    /// @notice Withdraw stake that isn't locked in an active dispute.
    function unstake(uint256 amount) external nonReentrant {
        Juror storage j = jurors[msg.sender];
        if (amount == 0 || j.stake - j.locked < amount) revert InsufficientFreeStake();
        j.stake -= amount;
        if (j.stake == 0) _removeFromPool(msg.sender);
        stakeToken.safeTransfer(msg.sender, amount);
        emit Unstaked(msg.sender, amount, j.stake);
    }

    // ---------------------------------------------------------------------
    // Dispute lifecycle
    // ---------------------------------------------------------------------

    /// @inheritdoc IDisputeResolver
    function openDispute(
        uint256 jobId,
        uint256 milestoneIndex,
        address client,
        address freelancer,
        address opener,
        uint256 amount
    ) external nonReentrant whenNotPaused returns (uint256 disputeId) {
        if (msg.sender != escrow) revert NotEscrow();
        disputeId = ++disputeCount;
        Dispute storage d = _disputes[disputeId];
        d.escrow = msg.sender;
        d.jobId = jobId;
        d.milestoneIndex = milestoneIndex;
        d.client = client;
        d.freelancer = freelancer;
        d.opener = opener;
        d.amount = amount;
        d.fee = arbitrationFee;
        d.lockPerJuror = minStake;
        d.jurorCount = amount >= largeDisputeThreshold ? LARGE_JURY : SMALL_JURY;
        d.status = Status.AwaitingJurors;

        if (d.fee > 0) stakeToken.safeTransferFrom(opener, address(this), d.fee);
        emit DisputeOpened(disputeId, msg.sender, jobId, milestoneIndex, opener, d.jurorCount);
        _requestRandomness(disputeId);
    }

    /// @notice Request fresh randomness for a dispute whose draw failed because the pool was too small.
    function redraw(uint256 disputeId) external whenNotPaused {
        Dispute storage d = _disputes[disputeId];
        if (d.status != Status.AwaitingJurors || d.requestId != 0) revert WrongStatus();
        _requestRandomness(disputeId);
    }

    function fulfillRandomWords(uint256 requestId, uint256[] calldata randomWords) internal override {
        uint256 disputeId = disputeOfRequest[requestId];
        Dispute storage d = _disputes[disputeId];
        if (disputeId == 0 || d.status != Status.AwaitingJurors || d.requestId != requestId) return;
        d.requestId = 0;

        address[] memory picked = _drawJurors(d, randomWords[0]);
        if (picked.length < d.jurorCount) {
            emit NotEnoughJurors(disputeId);
            return; // anyone can call redraw() once more jurors have staked
        }

        for (uint256 i; i < picked.length; ++i) {
            address a = picked[i];
            jurors[a].locked += d.lockPerJuror;
            jurorStates[disputeId][a].drawn = true;
            _disputeJurors[disputeId].push(a);
            _jurorDisputes[a].push(disputeId);
        }
        d.status = Status.Voting;
        d.commitDeadline = uint64(block.timestamp) + commitDuration;
        d.revealDeadline = d.commitDeadline + revealDuration;
        emit JurorsDrawn(disputeId, picked, d.commitDeadline, d.revealDeadline);
    }

    /// @param commitment keccak256(abi.encodePacked(disputeId, juror, uint8(vote), salt))
    function commitVote(uint256 disputeId, bytes32 commitment) external whenNotPaused {
        Dispute storage d = _disputes[disputeId];
        if (d.status != Status.Voting) revert WrongStatus();
        if (block.timestamp > d.commitDeadline) revert CommitPhaseOver();
        JurorState storage s = jurorStates[disputeId][msg.sender];
        if (!s.drawn) revert NotJuror();
        if (s.commitment != bytes32(0)) revert AlreadyCommitted();
        if (commitment == bytes32(0)) revert InvalidInput();
        s.commitment = commitment;
        d.commits += 1;
        emit VoteCommitted(disputeId, msg.sender);
    }

    /// @notice Reveal opens when the commit window ends, or as soon as every juror has committed.
    function revealVote(uint256 disputeId, Vote vote, bytes32 salt) external whenNotPaused {
        Dispute storage d = _disputes[disputeId];
        if (d.status != Status.Voting) revert WrongStatus();
        if (block.timestamp <= d.commitDeadline && d.commits < d.jurorCount) revert RevealPhaseNotStarted();
        if (block.timestamp > d.revealDeadline) revert RevealPhaseOver();
        JurorState storage s = jurorStates[disputeId][msg.sender];
        if (!s.drawn) revert NotJuror();
        if (s.vote != Vote.None || s.commitment == bytes32(0)) revert BadReveal();
        if (vote == Vote.None) revert BadReveal();
        if (hashVote(disputeId, msg.sender, vote, salt) != s.commitment) revert BadReveal();

        s.vote = vote;
        d.reveals += 1;
        if (vote == Vote.Client) d.clientVotes += 1;
        else d.freelancerVotes += 1;
        emit VoteRevealed(disputeId, msg.sender, vote);
    }

    /// @notice Anyone can finalise after the reveal window, or once every juror has revealed.
    function finalize(uint256 disputeId) external nonReentrant whenNotPaused {
        Dispute storage d = _disputes[disputeId];
        if (d.status != Status.Voting) revert WrongStatus();
        if (block.timestamp <= d.revealDeadline && d.reveals < d.jurorCount) revert TooEarly();

        d.status = Status.Resolved;
        Vote ruling = d.clientVotes > d.freelancerVotes
            ? Vote.Client
            : (d.freelancerVotes > d.clientVotes ? Vote.Freelancer : Vote.None);
        d.ruling = ruling;
        uint16 freelancerBps = ruling == Vote.Freelancer ? BPS : (ruling == Vote.Client ? 0 : BPS / 2);

        _settleJurors(disputeId, d, ruling);
        ISkillEscrow(d.escrow).resolveDispute(d.jobId, d.milestoneIndex, freelancerBps);
        emit DisputeResolved(disputeId, ruling, freelancerBps, d.clientVotes, d.freelancerVotes);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function hashVote(uint256 disputeId, address juror, Vote vote, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(disputeId, juror, uint8(vote), salt));
    }

    function getDispute(uint256 disputeId) external view returns (Dispute memory) {
        return _disputes[disputeId];
    }

    function getJurors(uint256 disputeId) external view returns (address[] memory) {
        return _disputeJurors[disputeId];
    }

    function disputesOfJuror(address juror) external view returns (uint256[] memory) {
        return _jurorDisputes[juror];
    }

    function poolSize() external view returns (uint256) {
        return _pool.length;
    }

    function freeStake(address juror) public view returns (uint256) {
        Juror storage j = jurors[juror];
        return j.stake - j.locked;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setEscrow(address escrow_) external onlyOwner {
        if (escrow_ == address(0)) revert InvalidInput();
        escrow = escrow_;
        emit ParamsUpdated();
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert InvalidInput();
        treasury = treasury_;
        emit ParamsUpdated();
    }

    /// @notice New values apply to disputes opened afterwards (stake locks and fees are snapshotted).
    function setParams(Params calldata params) external onlyOwner {
        _setParams(params);
    }

    function setVrfConfig(
        uint256 subscriptionId_,
        bytes32 keyHash_,
        uint32 callbackGasLimit_,
        uint16 requestConfirmations_,
        bool nativePayment_
    ) external onlyOwner {
        subscriptionId = subscriptionId_;
        keyHash = keyHash_;
        callbackGasLimit = callbackGasLimit_;
        requestConfirmations = requestConfirmations_;
        nativePayment = nativePayment_;
        emit ParamsUpdated();
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _setParams(Params memory p) internal {
        if (p.minStake == 0 || p.slashBps > BPS || p.commitDuration == 0 || p.revealDuration == 0) revert InvalidInput();
        minStake = p.minStake;
        arbitrationFee = p.arbitrationFee;
        largeDisputeThreshold = p.largeDisputeThreshold;
        slashBps = p.slashBps;
        commitDuration = p.commitDuration;
        revealDuration = p.revealDuration;
        emit ParamsUpdated();
    }

    function _requestRandomness(uint256 disputeId) internal {
        uint256 requestId = s_vrfCoordinator.requestRandomWords(
            VRFV2PlusClient.RandomWordsRequest({
                keyHash: keyHash,
                subId: subscriptionId,
                requestConfirmations: requestConfirmations,
                callbackGasLimit: callbackGasLimit,
                numWords: 1,
                extraArgs: VRFV2PlusClient._argsToBytes(VRFV2PlusClient.ExtraArgsV1({nativePayment: nativePayment}))
            })
        );
        _disputes[disputeId].requestId = requestId;
        disputeOfRequest[requestId] = disputeId;
        emit RandomnessRequested(disputeId, requestId);
    }

    /// @dev Picks distinct eligible jurors by hashing the random seed. Bounded number of attempts so the
    ///      VRF callback never runs out of gas; returns fewer than needed if the pool is too small.
    function _drawJurors(Dispute storage d, uint256 seed) internal view returns (address[] memory picked) {
        uint256 need = d.jurorCount;
        uint256 n = _pool.length;
        address[] memory tmp = new address[](need);
        uint256 count;
        uint256 maxAttempts = need * 10;
        for (uint256 attempt; attempt < maxAttempts && count < need && n > 0; ++attempt) {
            address cand = _pool[uint256(keccak256(abi.encode(seed, attempt))) % n];
            if (cand == d.client || cand == d.freelancer) continue;
            Juror storage j = jurors[cand];
            if (j.stake - j.locked < d.lockPerJuror) continue;
            bool dup;
            for (uint256 k; k < count; ++k) {
                if (tmp[k] == cand) {
                    dup = true;
                    break;
                }
            }
            if (dup) continue;
            tmp[count++] = cand;
        }
        picked = new address[](count);
        for (uint256 i; i < count; ++i) picked[i] = tmp[i];
    }

    function _settleJurors(uint256 disputeId, Dispute storage d, Vote ruling) internal {
        address[] storage list = _disputeJurors[disputeId];
        uint256 penalty = (d.lockPerJuror * slashBps) / BPS;
        uint256 pot = d.fee;
        uint256 coherentCount;

        // First pass: unlock everyone, slash the incoherent, count the coherent.
        for (uint256 i; i < list.length; ++i) {
            address a = list[i];
            Juror storage j = jurors[a];
            j.locked -= d.lockPerJuror;
            Vote v = jurorStates[disputeId][a].vote;
            bool coherent = v != Vote.None && (ruling == Vote.None || v == ruling);
            if (coherent) {
                coherentCount++;
            } else if (penalty > 0) {
                uint256 cut = penalty > j.stake ? j.stake : penalty;
                j.stake -= cut;
                pot += cut;
                emit JurorSlashed(disputeId, a, cut);
            }
        }

        if (pot == 0) return;
        if (coherentCount == 0) {
            stakeToken.safeTransfer(treasury, pot);
            return;
        }

        // Second pass: rewards are added to the juror's stake; they can unstake them any time.
        uint256 share = pot / coherentCount;
        uint256 dust = pot - share * coherentCount;
        for (uint256 i; i < list.length; ++i) {
            address a = list[i];
            Vote v = jurorStates[disputeId][a].vote;
            if (v != Vote.None && (ruling == Vote.None || v == ruling)) {
                Juror storage j = jurors[a];
                j.stake += share;
                if (j.poolIndexPlusOne == 0) {
                    _pool.push(a);
                    j.poolIndexPlusOne = _pool.length;
                }
                emit JurorRewarded(disputeId, a, share);
            }
        }
        if (dust > 0) stakeToken.safeTransfer(treasury, dust);
    }

    function _removeFromPool(address a) internal {
        Juror storage j = jurors[a];
        uint256 idx = j.poolIndexPlusOne;
        if (idx == 0) return;
        address last = _pool[_pool.length - 1];
        _pool[idx - 1] = last;
        jurors[last].poolIndexPlusOne = idx;
        _pool.pop();
        j.poolIndexPlusOne = 0;
    }
}
