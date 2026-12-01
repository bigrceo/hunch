// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title HunchBook — yes/no markets on Hyperliquid prices, staked in native HYPE on Elysium.
/// "Will BTC close above 90,000 at 16:00 UTC?" Parimutuel: winners split the losing pool pro rata.
/// The keeper lists markets every hour/day and settles them at the Hyperliquid mark price.
/// Safety: if a market is not settled 24h after close, anyone can void it and every stake is refunded.
contract HunchBook {
    uint256 public constant FEE_BPS = 200; // 2% of the losing pool, only when a market resolves
    uint256 public constant GRACE = 24 hours;
    uint256 public constant MIN_STAKE = 0.01 ether;

    enum State { Open, Yes, No, Void }

    struct Market {
        bytes32 asset;    // "BTC", "xyz:NVDA" ...
        uint128 strike;   // price * 1e8
        uint64 lockTime;  // no stakes after this
        uint64 closeTime; // settles at the HL mark at this instant
        uint128 yesPool;
        uint128 noPool;
        uint128 settlePx; // price * 1e8
        State state;
    }

    address public owner;
    address public keeper;
    address public treasury;
    Market[] public markets;
    mapping(uint256 => mapping(address => uint256[2])) public stakes; // [no, yes]
    mapping(uint256 => mapping(address => bool)) public claimed;
    mapping(bytes32 => bool) public roundListed; // one listing per round key, so a double keeper tick cannot duplicate markets

    event Listed(uint256 indexed id, bytes32 asset, uint128 strike, uint64 lockTime, uint64 closeTime);
    event Staked(uint256 indexed id, address indexed user, bool yes, uint256 amount);
    event Settled(uint256 indexed id, uint128 settlePx, State state);
    event Claimed(uint256 indexed id, address indexed user, uint256 amount);

    error NotKeeper();
    error NotOwner();
    error BadMarket();
    error Locked();
    error TooEarly();
    error AlreadySettled();
    error Nothing();

    modifier onlyKeeper() { if (msg.sender != keeper && msg.sender != owner) revert NotKeeper(); _; }
    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }

    constructor(address _keeper, address _treasury) {
        owner = msg.sender;
        keeper = _keeper;
        treasury = _treasury;
    }

    function count() external view returns (uint256) { return markets.length; }

    function list(bytes32 asset, uint128 strike, uint64 lockTime, uint64 closeTime) public onlyKeeper returns (uint256 id) {
        if (strike == 0 || lockTime > closeTime || closeTime <= block.timestamp) revert BadMarket();
        id = markets.length;
        markets.push(Market(asset, strike, lockTime, closeTime, 0, 0, 0, State.Open));
        emit Listed(id, asset, strike, lockTime, closeTime);
    }

    function listMany(bytes32 round, bytes32[] calldata assets, uint128[] calldata strikes, uint64 lockTime, uint64 closeTime) external onlyKeeper {
        if (roundListed[round]) revert BadMarket();
        roundListed[round] = true;
        for (uint256 i; i < assets.length; i++) list(assets[i], strikes[i], lockTime, closeTime);
    }

    function stake(uint256 id, bool yes) external payable {
        if (id >= markets.length) revert BadMarket();
        Market storage m = markets[id];
        if (m.state != State.Open || block.timestamp >= m.lockTime) revert Locked();
        if (msg.value < MIN_STAKE) revert Nothing();
        if (yes) m.yesPool += uint128(msg.value); else m.noPool += uint128(msg.value);
        stakes[id][msg.sender][yes ? 1 : 0] += msg.value;
        emit Staked(id, msg.sender, yes, msg.value);
    }

    /// Keeper posts the Hyperliquid mark at closeTime. YES wins only if the mark is strictly above the strike.
    /// A one-sided market resolves as Void (everyone refunded, no fee).
    function settle(uint256 id, uint128 px) public onlyKeeper {
        if (id >= markets.length) revert BadMarket();
        Market storage m = markets[id];
        if (m.state != State.Open) revert AlreadySettled();
        if (block.timestamp < m.closeTime) revert TooEarly();
        if (px == 0) revert BadMarket();
        m.settlePx = px;
        bool yesWins = px > m.strike;
        uint256 win = yesWins ? m.yesPool : m.noPool;
        uint256 lose = yesWins ? m.noPool : m.yesPool;
        if (win == 0 || lose == 0) {
            m.state = State.Void;
        } else {
            m.state = yesWins ? State.Yes : State.No;
            uint256 fee = lose * FEE_BPS / 10_000;
            if (fee > 0) _send(treasury, fee);
        }
        emit Settled(id, px, m.state);
    }

    function settleMany(uint256[] calldata ids, uint128[] calldata pxs) external onlyKeeper {
        for (uint256 i; i < ids.length; i++) settle(ids[i], pxs[i]);
    }

    /// Escape hatch: anyone can void a market the keeper failed to settle within 24h.
    function voidStale(uint256 id) external {
        Market storage m = markets[id];
        if (m.state != State.Open) revert AlreadySettled();
        if (block.timestamp < m.closeTime + GRACE && msg.sender != owner) revert TooEarly();
        m.state = State.Void;
        emit Settled(id, 0, State.Void);
    }

    function payout(uint256 id, address user) public view returns (uint256) {
        Market storage m = markets[id];
        uint256[2] storage s = stakes[id][user];
        if (m.state == State.Void) return s[0] + s[1];
        if (m.state == State.Open) return 0;
        bool yes = m.state == State.Yes;
        uint256 mine = s[yes ? 1 : 0];
        if (mine == 0) return 0;
        uint256 win = yes ? m.yesPool : m.noPool;
        uint256 lose = yes ? m.noPool : m.yesPool;
        uint256 net = lose - lose * FEE_BPS / 10_000;
        return mine + mine * net / win;
    }

    function claim(uint256 id) external {
        if (claimed[id][msg.sender]) revert Nothing();
        uint256 amt = payout(id, msg.sender);
        if (amt == 0) revert Nothing();
        claimed[id][msg.sender] = true;
        _send(msg.sender, amt);
        emit Claimed(id, msg.sender, amt);
    }

    function claimMany(uint256[] calldata ids) external {
        uint256 total;
        for (uint256 i; i < ids.length; i++) {
            uint256 id = ids[i];
            if (claimed[id][msg.sender]) continue;
            uint256 amt = payout(id, msg.sender);
            if (amt == 0) continue;
            claimed[id][msg.sender] = true;
            total += amt;
            emit Claimed(id, msg.sender, amt);
        }
        if (total == 0) revert Nothing();
        _send(msg.sender, total);
    }

    function setKeeper(address k) external onlyOwner { keeper = k; }
    function setTreasury(address t) external onlyOwner { treasury = t; }
    function transferOwnership(address o) external onlyOwner { owner = o; }

    function _send(address to, uint256 amt) internal {
        (bool ok,) = to.call{value: amt}("");
        require(ok, "send");
    }
}
