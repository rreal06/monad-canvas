// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Base64.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

/**
 * @title MonadCanvas
 * @notice A 30×30 collaborative canvas supporting multi-cell items on Monad.
 *         Overlapping is allowed — newest item renders on top in the frontend.
 *
 *         The canvas runs in timed "rounds". While a round is active, anyone
 *         can place items. Once the round's duration has elapsed, anyone may
 *         call `finalizeRound()`, which mints an on-chain-rendered ERC-721
 *         snapshot of that round's canvas to a fixed collection address and
 *         starts the next round.
 */
contract MonadCanvas is ERC721, Ownable {
    uint8 public constant CANVAS_SIZE = 30;

    enum ItemType {
        ColorBlock,   // 1×1
        EmojiBlock,   // 2×2
        TextNote,     // 2×3 (width=2, height=3)
        StickerBlock, // 3×3 — content is an image URL
        GifBlock      // 3×3 — content is a GIF URL
    }

    struct Item {
        uint256 itemId;
        uint8 x;
        uint8 y;
        uint8 width;
        uint8 height;
        ItemType itemType;
        string content;
        uint8 colorId;
        address creator;
        uint256 createdAt;
        uint256 roundId;
    }

    string[16] private PALETTE = [
        "#ef4444", "#f97316", "#f59e0b", "#eab308",
        "#84cc16", "#22c55e", "#10b981", "#14b8a6",
        "#06b6d4", "#3b82f6", "#6366f1", "#8b5cf6",
        "#a855f7", "#d946ef", "#ec4899", "#f43f5e"
    ];

    Item[] public items;
    uint256 public nextItemId;

    // --- Round state ---
    uint256 public currentRoundId = 1;
    uint256 public roundStartedAt;
    uint256 public roundDuration; // seconds; owner-adjustable
    address public nftRecipient;  // fixed collection address minted NFTs go to

    // --- Revenue / fee state ---
    uint256 public placementFee;  // wei required per placeItem call (0 = free)
    address public feeRecipient;  // fixed address that receives placement fees

    // itemIds placed during each round, used to render that round's snapshot
    mapping(uint256 => uint256[]) public roundItemIds;

    event ItemPlaced(
        uint256 indexed itemId,
        uint8 x,
        uint8 y,
        uint8 width,
        uint8 height,
        ItemType itemType,
        string content,
        uint8 colorId,
        address indexed creator,
        uint256 createdAt,
        uint256 roundId
    );

    event RoundFinalized(
        uint256 indexed roundId,
        address indexed nftRecipient,
        uint256 itemCount,
        uint256 finalizedAt
    );

    event RoundDurationUpdated(uint256 newDuration);
    event NftRecipientUpdated(address newRecipient);
    event PlacementFeeUpdated(uint256 newFee);
    event FeeRecipientUpdated(address newRecipient);

    constructor(
        uint256 _roundDuration,
        address _nftRecipient
    ) ERC721("MonadCanvas Snapshot", "MCANVAS") Ownable(msg.sender) {
        require(_roundDuration > 0, "Duration must be > 0");
        require(_nftRecipient != address(0), "Invalid recipient");
        roundDuration = _roundDuration;
        nftRecipient = _nftRecipient;
        roundStartedAt = block.timestamp;
        feeRecipient = msg.sender; // owner can change this later via setFeeRecipient
    }

    /**
     * @notice Place an item on the canvas during the current round.
     * @param x       Top-left column (0-indexed)
     * @param y       Top-left row    (0-indexed)
     * @param itemType The type of item (determines width × height)
     * @param content  Emoji string, short text, or an image/GIF URL (StickerBlock/GifBlock)
     * @param colorId  Palette index 0–15
     */
    function placeItem(
        uint8 x,
        uint8 y,
        ItemType itemType,
        string calldata content,
        uint8 colorId
    ) external payable {
        require(
            block.timestamp < roundStartedAt + roundDuration,
            "Round has ended, call finalizeRound() first"
        );
        require(msg.value == placementFee, "Send exact placement fee");
        require(colorId < 16, "Invalid colorId (0-15)");

        (uint8 w, uint8 h) = _getDimensions(itemType);

        // Boundary check: item must fit entirely within the 30×30 canvas
        require(
            uint16(x) + uint16(w) <= CANVAS_SIZE,
            "Item exceeds canvas width"
        );
        require(
            uint16(y) + uint16(h) <= CANVAS_SIZE,
            "Item exceeds canvas height"
        );

        // Content validation
        if (itemType == ItemType.TextNote) {
            require(bytes(content).length > 0, "TextNote needs content");
            require(bytes(content).length <= 32, "TextNote max 32 chars");
        } else if (
            itemType == ItemType.StickerBlock || itemType == ItemType.GifBlock
        ) {
            require(bytes(content).length > 0, "Link content required");
            require(bytes(content).length <= 200, "Link max 200 chars");
        }

        uint256 id = nextItemId++;
        uint256 ts = block.timestamp;
        uint256 roundId = currentRoundId;

        items.push(
            Item({
                itemId: id,
                x: x,
                y: y,
                width: w,
                height: h,
                itemType: itemType,
                content: content,
                colorId: colorId,
                creator: msg.sender,
                createdAt: ts,
                roundId: roundId
            })
        );
        roundItemIds[roundId].push(id);

        emit ItemPlaced(id, x, y, w, h, itemType, content, colorId, msg.sender, ts, roundId);

        // Forward the placement fee straight to the fee recipient. Done last
        // (checks-effects-interactions) so the external call can't interfere
        // with the state updates above.
        if (msg.value > 0) {
            (bool sent, ) = feeRecipient.call{value: msg.value}("");
            require(sent, "Fee transfer failed");
        }
    }

    /**
     * @notice Once the current round's duration has elapsed, anyone can call
     *         this to mint an on-chain NFT snapshot of that round to
     *         `nftRecipient` and start the next round.
     */
    function finalizeRound() external {
        require(
            block.timestamp >= roundStartedAt + roundDuration,
            "Round not over yet"
        );

        uint256 finishedRoundId = currentRoundId;
        _safeMint(nftRecipient, finishedRoundId);

        emit RoundFinalized(
            finishedRoundId,
            nftRecipient,
            roundItemIds[finishedRoundId].length,
            block.timestamp
        );

        currentRoundId += 1;
        roundStartedAt = block.timestamp;
    }

    /**
     * @notice Seconds remaining in the current round (0 if it has ended).
     */
    function getRoundTimeLeft() external view returns (uint256) {
        uint256 endsAt = roundStartedAt + roundDuration;
        if (block.timestamp >= endsAt) {
            return 0;
        }
        return endsAt - block.timestamp;
    }

    /**
     * @notice Owner-only: adjust how long each round lasts. Applies
     *         immediately, including to the round currently in progress.
     */
    function setRoundDuration(uint256 newDuration) external onlyOwner {
        require(newDuration > 0, "Duration must be > 0");
        roundDuration = newDuration;
        emit RoundDurationUpdated(newDuration);
    }

    /**
     * @notice Owner-only: change the fixed address that receives each
     *         round's minted NFT snapshot.
     */
    function setNftRecipient(address newRecipient) external onlyOwner {
        require(newRecipient != address(0), "Invalid recipient");
        nftRecipient = newRecipient;
        emit NftRecipientUpdated(newRecipient);
    }

    /**
     * @notice Owner-only: set how much MON (in wei) each placeItem call
     *         costs. 0 means placing items is free.
     */
    function setPlacementFee(uint256 newFee) external onlyOwner {
        placementFee = newFee;
        emit PlacementFeeUpdated(newFee);
    }

    /**
     * @notice Owner-only: change the fixed address that receives placement
     *         fees.
     */
    function setFeeRecipient(address newRecipient) external onlyOwner {
        require(newRecipient != address(0), "Invalid recipient");
        feeRecipient = newRecipient;
        emit FeeRecipientUpdated(newRecipient);
    }

    /**
     * @notice Returns the total number of items ever placed (across all rounds).
     */
    function getItemCount() external view returns (uint256) {
        return items.length;
    }

    /**
     * @notice Batch-fetch items for efficient frontend loading.
     * @param start Index to start from
     * @param count Number of items to return
     */
    function getItemsBatch(
        uint256 start,
        uint256 count
    ) external view returns (Item[] memory) {
        uint256 total = items.length;
        if (start >= total) {
            return new Item[](0);
        }
        uint256 end = start + count;
        if (end > total) {
            end = total;
        }
        uint256 len = end - start;
        Item[] memory batch = new Item[](len);
        for (uint256 i = 0; i < len; i++) {
            batch[i] = items[start + i];
        }
        return batch;
    }

    /**
     * @notice Returns how many items were placed during a given round.
     */
    function getRoundItemCount(uint256 roundId) external view returns (uint256) {
        return roundItemIds[roundId].length;
    }

    /**
     * @dev On-chain-rendered SVG snapshot of a finalized round, returned as a
     *      base64 data-URI JSON metadata document (no external server needed).
     */
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);

        string memory svg = _renderRoundSvg(tokenId);
        string memory image = string(
            abi.encodePacked(
                "data:image/svg+xml;base64,",
                Base64.encode(bytes(svg))
            )
        );

        string memory json = string(
            abi.encodePacked(
                '{"name":"MonadCanvas Round #', Strings.toString(tokenId),
                '","description":"On-chain snapshot of a MonadCanvas round.",',
                '"image":"', image, '"}'
            )
        );

        return string(
            abi.encodePacked(
                "data:application/json;base64,",
                Base64.encode(bytes(json))
            )
        );
    }

    function _renderRoundSvg(uint256 roundId) internal view returns (string memory) {
        uint256 cell = 10; // px per canvas cell
        uint256 size = uint256(CANVAS_SIZE) * cell;

        bytes memory svg = abi.encodePacked(
            "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ", Strings.toString(size),
            " ", Strings.toString(size), "'>",
            "<rect width='100%' height='100%' fill='#0f1115'/>"
        );

        uint256[] memory ids = roundItemIds[roundId];
        for (uint256 i = 0; i < ids.length; i++) {
            Item memory it = items[ids[i]];
            uint256 px = uint256(it.x) * cell;
            uint256 py = uint256(it.y) * cell;
            uint256 pw = uint256(it.width) * cell;
            uint256 ph = uint256(it.height) * cell;

            if (it.itemType == ItemType.StickerBlock || it.itemType == ItemType.GifBlock) {
                svg = abi.encodePacked(
                    svg,
                    "<image x='", Strings.toString(px), "' y='", Strings.toString(py),
                    "' width='", Strings.toString(pw), "' height='", Strings.toString(ph),
                    "' href='", it.content, "' preserveAspectRatio='xMidYMid slice'/>"
                );
            } else {
                svg = abi.encodePacked(
                    svg,
                    "<rect x='", Strings.toString(px), "' y='", Strings.toString(py),
                    "' width='", Strings.toString(pw), "' height='", Strings.toString(ph),
                    "' fill='", PALETTE[it.colorId], "' rx='1'/>"
                );
                if (it.itemType != ItemType.ColorBlock && bytes(it.content).length > 0) {
                    svg = abi.encodePacked(
                        svg,
                        "<text x='", Strings.toString(px + pw / 2), "' y='", Strings.toString(py + ph / 2),
                        "' font-size='", Strings.toString(cell), "' text-anchor='middle' dominant-baseline='middle'>",
                        it.content,
                        "</text>"
                    );
                }
            }
        }

        svg = abi.encodePacked(svg, "</svg>");
        return string(svg);
    }

    /**
     * @dev Derive width and height from ItemType.
     *      Dimensions are enforced by the contract, not user-supplied.
     */
    function _getDimensions(
        ItemType itemType
    ) internal pure returns (uint8 w, uint8 h) {
        if (itemType == ItemType.ColorBlock) {
            return (1, 1);
        } else if (itemType == ItemType.EmojiBlock) {
            return (2, 2);
        } else if (itemType == ItemType.TextNote) {
            return (2, 3);
        } else if (itemType == ItemType.StickerBlock) {
            return (3, 3);
        } else if (itemType == ItemType.GifBlock) {
            return (3, 3);
        }
        revert("Unknown ItemType");
    }
}
