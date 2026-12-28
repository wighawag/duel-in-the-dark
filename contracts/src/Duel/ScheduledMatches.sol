// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

import {ZKMatches} from "../zk-game/ZKMatches.sol";

/// @title ScheduledMatches
/// @notice Matches whose two players are not there at the same moment: one
///         offers times, the other accepts one, and no clock runs before it.
///
/// THE STEPS. {offerMatch} opens a match with the times its creator can play,
/// and {acceptMatch} takes the other seat for one of them. Nobody is hidden
/// yet: each player does that with {takePlace}, whenever they like and in any
/// order, and the match starts when both have. That IS showing up, so nothing
/// else asks for it.
///
/// THE CLOCK starts at the agreed time at the earliest ({_clockFrom}): two
/// players who are both there may play before it, and nobody can be made to.
/// From the first action on, the usual deadlines say who is missing.
///
/// WHO DOES NOT COME. Taking a place early is not being there at the agreed
/// time, so nobody wins by it alone. When a player is missing `turnDuration`
/// after that time (their place is not taken, or the first turn is theirs and
/// nothing was done in it), the other has `turnDuration` more to take the win,
/// and has to do it themselves. If they do not, or if neither place was taken,
/// nobody wins and both stakes go back ({claimTimeout}).
///
/// CANCELLING is open to both players until `notice` seconds before the agreed
/// time, and only until both are in place: nothing has been shown by then, so
/// nobody escapes a loss by it. The same `notice` is the least warning a
/// player gets: no time closer than it can be accepted.
///
/// A MATCH FOR NOW is {openMatch}: {createMatch} with a moment after which it
/// can no longer be joined, for a creator who will not wait for ever.
///
/// Its storage is in a slot of its own (ERC-7201), so that a game already
/// deployed can adopt it.
abstract contract ScheduledMatches is ZKMatches {
    /// @notice From `from`, for `length` seconds, on `count` days in a row
    ///         (every 24 hours): when a match may start.
    struct Window {
        uint64 from;
        uint32 length;
        uint16 count;
    }

    struct Schedule {
        /// @notice the agreed time; 0 until one is accepted
        uint64 startsAt;
        /// @notice an open match can be joined until then; 0 for no limit
        uint64 joinBefore;
        /// @notice seconds before `startsAt` until which it can be cancelled
        uint32 notice;
        /// @notice the times offered; none for a match that starts when joined
        Window[] windows;
    }

    /// @custom:storage-location erc7201:etherplay.zk-game.scheduled-matches
    struct ScheduledStorage {
        mapping(uint256 matchId => Schedule) schedules;
    }

    // keccak256(abi.encode(uint256(keccak256("etherplay.zk-game.scheduled-matches")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant SCHEDULED_STORAGE =
        keccak256(
            abi.encode(
                uint256(keccak256("etherplay.zk-game.scheduled-matches")) - 1
            )
        ) & ~bytes32(uint256(0xff));

    uint256 internal constant MAX_WINDOWS = 5;

    event MatchOffered(
        uint256 indexed matchId,
        address indexed creator,
        uint32 notice,
        Window[] windows
    );
    event MatchAgreed(
        uint256 indexed matchId,
        address indexed creator,
        address indexed player,
        uint64 startsAt
    );
    event PlaceTaken(uint256 indexed matchId, uint8 seat);

    error BadWindows();
    error OfferExpired(uint64 joinBefore);
    error TimeNotOffered(uint64 startsAt);
    error TooSoon(uint64 startsAt, uint32 notice);
    error TooLateToCancel(uint64 until);
    error NotAgreed(uint256 matchId);
    error NotSeated(address player);
    error PlaceAlreadyTaken(uint256 matchId, uint8 seat);

    // ------------------------------------------------------------------------
    // LIFECYCLE
    // ------------------------------------------------------------------------

    /// @notice {createMatch}, for a match that can be joined until `joinBefore`.
    function openMatch(
        address player,
        bytes32 commitment,
        bytes calldata proof,
        uint64 joinBefore
    ) external payable returns (uint256 matchId) {
        address account = _requireAccountForSender(player);
        _requireFieldElement(commitment);
        _validateInitialCommitment(commitment, proof);
        matchId = _open(account, commitment);
        _schedule(matchId).joinBefore = joinBefore;
    }

    /// @notice Open a match, staking `msg.value`, for another player to accept
    ///         at one of the times in `windows`.
    function offerMatch(
        address player,
        Window[] calldata windows,
        uint32 notice
    ) external payable returns (uint256 matchId) {
        address account = _requireAccountForSender(player);
        if (windows.length == 0 || windows.length > MAX_WINDOWS) {
            revert BadWindows();
        }
        matchId = _open(account, bytes32(0));
        Schedule storage s = _schedule(matchId);
        s.notice = notice;
        for (uint256 i = 0; i < windows.length; i++) {
            if (windows[i].from == 0 || windows[i].count == 0) {
                revert BadWindows();
            }
            s.windows.push(windows[i]);
        }
        emit MatchOffered(matchId, account, notice, windows);
    }

    /// @notice Take the free seat of an offered match, matching its stake, to
    ///         start at `startsAt`, which has to be in its window `window`.
    function acceptMatch(
        uint256 matchId,
        address player,
        uint256 window,
        uint64 startsAt
    ) external payable {
        address account = _requireAccountForSender(player);
        Match storage m = _matches[matchId];
        if (m.status != Status.Open) {
            revert NotOpen(matchId);
        }
        if (msg.value != m.stake) {
            revert WrongStake(m.stake, msg.value);
        }
        address creator = _seats[matchId][0].player;
        if (creator == account) {
            revert AlreadySeated(account);
        }
        Schedule storage s = _schedule(matchId);
        if (
            window >= s.windows.length || !_within(s.windows[window], startsAt)
        ) {
            revert TimeNotOffered(startsAt);
        }
        if (startsAt < block.timestamp + s.notice) {
            revert TooSoon(startsAt, s.notice);
        }
        s.startsAt = startsAt;
        _seats[matchId][1].player = account;
        m.status = Status.Agreed;
        emit MatchJoined(matchId, account, 1);
        emit MatchAgreed(matchId, creator, account, startsAt);
    }

    /// @notice Commit to the hidden initial state of one's seat in an agreed
    ///         match. The second to do so starts it.
    function takePlace(
        uint256 matchId,
        address player,
        bytes32 commitment,
        bytes calldata proof
    ) external {
        address account = _requireAccountForSender(player);
        Match storage m = _matches[matchId];
        if (m.status != Status.Agreed) {
            revert NotAgreed(matchId);
        }
        uint64 until = _placesUntil(matchId);
        if (block.timestamp > until) {
            revert DeadlinePassed(until);
        }
        uint8 seat = _seatOf(matchId, account);
        if (_seats[matchId][seat].commitment != 0) {
            revert PlaceAlreadyTaken(matchId, seat);
        }
        // zero stands for "not yet" here
        if (commitment == 0) {
            revert NotAFieldElement(commitment);
        }
        _requireFieldElement(commitment);
        _validateInitialCommitment(commitment, proof);
        _seats[matchId][seat].commitment = commitment;
        emit PlaceTaken(matchId, seat);

        if (_seats[matchId][_otherSeat(seat)].commitment != 0) {
            m.status = Status.Active;
            _startTurn(matchId, _firstSeat(matchId));
        }
    }

    /// @notice An open match is its creator's to cancel; an agreed one either
    ///         player's, until its notice. Every stake goes back.
    function cancelMatch(uint256 matchId, address player) external override {
        address account = _requireAccountForSender(player);
        Match storage m = _matches[matchId];
        if (m.status == Status.Agreed) {
            _seatOf(matchId, account);
            Schedule storage s = _schedule(matchId);
            if (block.timestamp + s.notice > s.startsAt) {
                revert TooLateToCancel(s.startsAt - s.notice);
            }
            balanceOf[_seats[matchId][1].player] += m.stake;
        } else if (m.status != Status.Open) {
            revert NotOpen(matchId);
        } else if (_seats[matchId][0].player != account) {
            revert NotCreator(account);
        }
        m.status = Status.Cancelled;
        balanceOf[_seats[matchId][0].player] += m.stake;
        emit MatchCancelled(matchId);
    }

    /// @inheritdoc ZKMatches
    /// @dev Until the first action of a match whose time was agreed, only the
    ///      player who came (or their delegate) can take the win, for
    ///      `turnDuration`. After that anyone can end it, for nobody.
    function claimTimeout(uint256 matchId) external override {
        Match storage m = _matches[matchId];
        uint64 until;
        uint8 winner;
        if (m.status == Status.Agreed) {
            until = _placesUntil(matchId);
            winner =
                _seats[matchId][0].commitment != 0
                    ? 0
                    : _seats[matchId][1].commitment != 0
                        ? 1
                        : NO_WINNER;
        } else if (
            m.status == Status.Active &&
            m.turn == 1 &&
            _schedule(matchId).startsAt != 0 &&
            !_hasBegun(matchId)
        ) {
            until = m.deadline;
            winner = _otherSeat(m.turnSeat);
        } else {
            _claimTurnTimeout(matchId);
            return;
        }
        if (block.timestamp <= until) {
            revert DeadlineNotPassed(until);
        }
        if (winner != NO_WINNER) {
            if (block.timestamp > until + turnDuration) {
                winner = NO_WINNER;
            } else {
                _requireAccountForSender(_seats[matchId][winner].player);
            }
        }
        _finish(matchId, winner, true);
    }

    // ------------------------------------------------------------------------
    // VIEWS
    // ------------------------------------------------------------------------

    function getSchedule(
        uint256 matchId
    ) external view returns (Schedule memory) {
        return _schedule(matchId);
    }

    // ------------------------------------------------------------------------
    // HOOKS
    // ------------------------------------------------------------------------

    /// @notice Whether any action was taken in `matchId`, in its first turn.
    function _hasBegun(uint256 matchId) internal view virtual returns (bool);

    /// @notice An offer is accepted, not joined; and an open match may have
    ///         run out.
    function _requireJoinable(uint256 matchId) internal view override {
        Schedule storage s = _schedule(matchId);
        if (s.windows.length != 0) {
            revert NotOpen(matchId);
        }
        if (s.joinBefore != 0 && block.timestamp > s.joinBefore) {
            revert OfferExpired(s.joinBefore);
        }
    }

    function _clockFrom(
        uint256 matchId
    ) internal view override returns (uint64) {
        uint64 startsAt = _schedule(matchId).startsAt;
        return startsAt > block.timestamp ? startsAt : uint64(block.timestamp);
    }

    // ------------------------------------------------------------------------
    // INTERNALS
    // ------------------------------------------------------------------------

    function _schedule(
        uint256 matchId
    ) private view returns (Schedule storage) {
        ScheduledStorage storage $;
        bytes32 slot = SCHEDULED_STORAGE;
        assembly ("memory-safe") {
            $.slot := slot
        }
        return $.schedules[matchId];
    }

    /// @notice When the places of an agreed match must be taken.
    function _placesUntil(uint256 matchId) private view returns (uint64) {
        return _schedule(matchId).startsAt + turnDuration;
    }

    function _seatOf(
        uint256 matchId,
        address account
    ) private view returns (uint8) {
        for (uint8 i = 0; i < SEATS; i++) {
            if (_seats[matchId][i].player == account) {
                return i;
            }
        }
        revert NotSeated(account);
    }

    /// @notice Whether `at` is in `w` on one of its days.
    function _within(Window storage w, uint64 at) private view returns (bool) {
        if (at < w.from) {
            return false;
        }
        uint256 since = at - w.from;
        // a window longer than a day overlaps the next one: the day `at` is
        // counted in is the last that began before it, held to the last day
        uint256 day = since / 1 days;
        if (day >= w.count) {
            day = w.count - 1;
        }
        return since - day * 1 days <= w.length;
    }
}
