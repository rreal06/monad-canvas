const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const ONE_DAY = 24 * 60 * 60;

describe("MonadCanvas", function () {
  let canvas;
  let owner, addr1, vault;

  beforeEach(async function () {
    [owner, addr1, vault] = await ethers.getSigners();
    const MonadCanvas = await ethers.getContractFactory("MonadCanvas");
    // Long round duration by default so placement tests aren't affected by
    // round expiry; round-specific tests below use their own short-duration
    // deployment instead.
    canvas = await MonadCanvas.deploy(ONE_DAY, owner.address);
    await canvas.waitForDeployment();
  });

  describe("Canvas constants", function () {
    it("should have CANVAS_SIZE of 30", async function () {
      expect(await canvas.CANVAS_SIZE()).to.equal(30);
    });

    it("should start with 0 items", async function () {
      expect(await canvas.getItemCount()).to.equal(0);
    });
  });

  describe("Placing items", function () {
    it("should place a 1x1 ColorBlock", async function () {
      const tx = await canvas.placeItem(0, 0, 0, "", 5); // ColorBlock at (0,0), colorId=5
      await tx.wait();

      expect(await canvas.getItemCount()).to.equal(1);

      const items = await canvas.getItemsBatch(0, 1);
      expect(items[0].x).to.equal(0);
      expect(items[0].y).to.equal(0);
      expect(items[0].width).to.equal(1);
      expect(items[0].height).to.equal(1);
      expect(items[0].itemType).to.equal(0);
      expect(items[0].colorId).to.equal(5);
      expect(items[0].creator).to.equal(owner.address);
    });

    it("should place a 2x2 EmojiBlock", async function () {
      const tx = await canvas.placeItem(5, 5, 1, "🔥", 0); // EmojiBlock
      await tx.wait();

      const items = await canvas.getItemsBatch(0, 1);
      expect(items[0].width).to.equal(2);
      expect(items[0].height).to.equal(2);
      expect(items[0].content).to.equal("🔥");
    });

    it("should place a 2x3 TextNote", async function () {
      const tx = await canvas.placeItem(10, 10, 2, "Hello Monad!", 3); // TextNote
      await tx.wait();

      const items = await canvas.getItemsBatch(0, 1);
      expect(items[0].width).to.equal(2);
      expect(items[0].height).to.equal(3);
      expect(items[0].content).to.equal("Hello Monad!");
    });

    it("should place a 3x3 StickerBlock with a URL", async function () {
      const url = "https://example.com/sticker.png";
      const tx = await canvas.placeItem(0, 0, 3, url, 7); // StickerBlock
      await tx.wait();

      const items = await canvas.getItemsBatch(0, 1);
      expect(items[0].width).to.equal(3);
      expect(items[0].height).to.equal(3);
      expect(items[0].content).to.equal(url);
    });

    it("should place a 3x3 GifBlock with a URL", async function () {
      const url = "https://example.com/funny.gif";
      const tx = await canvas.placeItem(2, 2, 4, url, 9); // GifBlock
      await tx.wait();

      const items = await canvas.getItemsBatch(0, 1);
      expect(items[0].width).to.equal(3);
      expect(items[0].height).to.equal(3);
      expect(items[0].itemType).to.equal(4);
      expect(items[0].content).to.equal(url);
    });

    it("should place a ColorBlock at max valid position (29,29)", async function () {
      const tx = await canvas.placeItem(29, 29, 0, "", 0); // 1x1 at corner
      await tx.wait();
      expect(await canvas.getItemCount()).to.equal(1);
    });

    it("should place a 2x2 EmojiBlock at (28,28)", async function () {
      const tx = await canvas.placeItem(28, 28, 1, "😎", 0); // 28+2=30 ✓
      await tx.wait();
      expect(await canvas.getItemCount()).to.equal(1);
    });

    it("should emit ItemPlaced event with correct data", async function () {
      await expect(canvas.placeItem(3, 7, 1, "🚀", 2))
        .to.emit(canvas, "ItemPlaced")
        .withArgs(
          0,           // itemId
          3, 7,        // x, y
          2, 2,        // width, height (EmojiBlock)
          1,           // itemType
          "🚀",        // content
          2,           // colorId
          owner.address,
          (ts) => ts > 0, // createdAt > 0
          1             // roundId
        );
    });

    it("should allow overlapping items", async function () {
      await (await canvas.placeItem(0, 0, 0, "", 1)).wait();
      await (await canvas.placeItem(0, 0, 1, "🎉", 2)).wait(); // overlaps first
      expect(await canvas.getItemCount()).to.equal(2);
    });

    it("should increment itemId for each placement", async function () {
      await (await canvas.placeItem(0, 0, 0, "", 0)).wait();
      await (await canvas.placeItem(1, 1, 0, "", 1)).wait();
      await (await canvas.placeItem(2, 2, 0, "", 2)).wait();

      const items = await canvas.getItemsBatch(0, 3);
      expect(items[0].itemId).to.equal(0);
      expect(items[1].itemId).to.equal(1);
      expect(items[2].itemId).to.equal(2);
    });
  });

  describe("Boundary checks", function () {
    it("should reject ColorBlock at x=30", async function () {
      await expect(
        canvas.placeItem(30, 0, 0, "", 0)
      ).to.be.revertedWith("Item exceeds canvas width");
    });

    it("should reject ColorBlock at y=30", async function () {
      await expect(
        canvas.placeItem(0, 30, 0, "", 0)
      ).to.be.revertedWith("Item exceeds canvas height");
    });

    it("should reject 2x2 EmojiBlock at x=29 (29+2=31 > 30)", async function () {
      await expect(
        canvas.placeItem(29, 0, 1, "😀", 0)
      ).to.be.revertedWith("Item exceeds canvas width");
    });

    it("should reject 2x2 EmojiBlock at y=29 (29+2=31 > 30)", async function () {
      await expect(
        canvas.placeItem(0, 29, 1, "😀", 0)
      ).to.be.revertedWith("Item exceeds canvas height");
    });

    it("should reject 2x3 TextNote at x=29 (29+2=31 > 30)", async function () {
      await expect(
        canvas.placeItem(29, 0, 2, "test", 0)
      ).to.be.revertedWith("Item exceeds canvas width");
    });

    it("should reject 2x3 TextNote at y=28 (28+3=31 > 30)", async function () {
      await expect(
        canvas.placeItem(0, 28, 2, "test", 0)
      ).to.be.revertedWith("Item exceeds canvas height");
    });

    it("should reject 3x3 StickerBlock at x=28 (28+3=31 > 30)", async function () {
      await expect(
        canvas.placeItem(28, 0, 3, "https://example.com/icon.png", 0)
      ).to.be.revertedWith("Item exceeds canvas width");
    });

    it("should reject 3x3 StickerBlock at y=28 (28+3=31 > 30)", async function () {
      await expect(
        canvas.placeItem(0, 28, 3, "https://example.com/icon.png", 0)
      ).to.be.revertedWith("Item exceeds canvas height");
    });

    it("should reject 3x3 GifBlock at x=28 (28+3=31 > 30)", async function () {
      await expect(
        canvas.placeItem(28, 0, 4, "https://example.com/icon.gif", 0)
      ).to.be.revertedWith("Item exceeds canvas width");
    });

    it("should reject 3x3 GifBlock at y=28 (28+3=31 > 30)", async function () {
      await expect(
        canvas.placeItem(0, 28, 4, "https://example.com/icon.gif", 0)
      ).to.be.revertedWith("Item exceeds canvas height");
    });
  });

  describe("Validation", function () {
    it("should reject colorId >= 16", async function () {
      await expect(
        canvas.placeItem(0, 0, 0, "", 16)
      ).to.be.revertedWith("Invalid colorId (0-15)");
    });

    it("should reject TextNote with empty content", async function () {
      await expect(
        canvas.placeItem(0, 0, 2, "", 0)
      ).to.be.revertedWith("TextNote needs content");
    });

    it("should reject TextNote with content > 32 bytes", async function () {
      const longText = "A".repeat(33);
      await expect(
        canvas.placeItem(0, 0, 2, longText, 0)
      ).to.be.revertedWith("TextNote max 32 chars");
    });

    it("should accept TextNote with exactly 32 bytes", async function () {
      const text = "A".repeat(32);
      const tx = await canvas.placeItem(0, 0, 2, text, 0);
      await tx.wait();
      expect(await canvas.getItemCount()).to.equal(1);
    });

    it("should reject StickerBlock with empty content", async function () {
      await expect(
        canvas.placeItem(0, 0, 3, "", 0)
      ).to.be.revertedWith("Link content required");
    });

    it("should reject GifBlock with empty content", async function () {
      await expect(
        canvas.placeItem(0, 0, 4, "", 0)
      ).to.be.revertedWith("Link content required");
    });

    it("should reject GifBlock with content > 200 bytes", async function () {
      const longUrl = "https://example.com/" + "a".repeat(190) + ".gif";
      await expect(
        canvas.placeItem(0, 0, 4, longUrl, 0)
      ).to.be.revertedWith("Link max 200 chars");
    });

    it("should accept GifBlock with content exactly 200 bytes", async function () {
      const url = "https://example.com/" + "a".repeat(176) + ".gif"; // 200 bytes total
      expect(url.length).to.equal(200);
      const tx = await canvas.placeItem(0, 0, 4, url, 0);
      await tx.wait();
      expect(await canvas.getItemCount()).to.equal(1);
    });
  });

  describe("Batch retrieval", function () {
    beforeEach(async function () {
      // Place 5 items
      for (let i = 0; i < 5; i++) {
        await (await canvas.placeItem(i, i, 0, "", i)).wait();
      }
    });

    it("should return all items with getItemsBatch(0, 5)", async function () {
      const items = await canvas.getItemsBatch(0, 5);
      expect(items.length).to.equal(5);
    });

    it("should return subset with getItemsBatch(2, 2)", async function () {
      const items = await canvas.getItemsBatch(2, 2);
      expect(items.length).to.equal(2);
      expect(items[0].itemId).to.equal(2);
      expect(items[1].itemId).to.equal(3);
    });

    it("should return empty array when start >= total", async function () {
      const items = await canvas.getItemsBatch(100, 10);
      expect(items.length).to.equal(0);
    });

    it("should clamp count when start + count > total", async function () {
      const items = await canvas.getItemsBatch(3, 100);
      expect(items.length).to.equal(2); // items[3] and items[4]
    });
  });

  describe("Multiple users", function () {
    it("should track different creators", async function () {
      await (await canvas.placeItem(0, 0, 0, "", 0)).wait();
      await (await canvas.connect(addr1).placeItem(1, 1, 0, "", 1)).wait();

      const items = await canvas.getItemsBatch(0, 2);
      expect(items[0].creator).to.equal(owner.address);
      expect(items[1].creator).to.equal(addr1.address);
    });
  });

  describe("Rounds & NFT minting", function () {
    const SHORT_ROUND = 60; // seconds

    async function deployShortRound(recipient) {
      const MonadCanvas = await ethers.getContractFactory("MonadCanvas");
      const c = await MonadCanvas.deploy(SHORT_ROUND, recipient);
      await c.waitForDeployment();
      return c;
    }

    it("should start at round 1 and report time left", async function () {
      expect(await canvas.currentRoundId()).to.equal(1);
      const left = Number(await canvas.getRoundTimeLeft());
      expect(left).to.be.greaterThan(0);
      expect(left).to.be.lessThanOrEqual(ONE_DAY);
    });

    it("should reject placeItem once the round has ended", async function () {
      const c = await deployShortRound(owner.address);
      await time.increase(SHORT_ROUND + 1);
      await expect(
        c.placeItem(0, 0, 0, "", 0)
      ).to.be.revertedWith("Round has ended, call finalizeRound() first");
    });

    it("should reject finalizeRound before the round has ended", async function () {
      await expect(canvas.finalizeRound()).to.be.revertedWith("Round not over yet");
    });

    it("should mint an NFT to the fixed recipient on finalizeRound", async function () {
      const c = await deployShortRound(vault.address);
      await (await c.placeItem(0, 0, 0, "", 3)).wait();
      await time.increase(SHORT_ROUND + 1);

      await expect(c.connect(addr1).finalizeRound())
        .to.emit(c, "RoundFinalized")
        .withArgs(1, vault.address, 1, (ts) => ts > 0);

      expect(await c.ownerOf(1)).to.equal(vault.address);
      expect(await c.currentRoundId()).to.equal(2);
    });

    it("should produce a tokenURI with base64 SVG image after finalizing", async function () {
      const c = await deployShortRound(vault.address);
      await (await c.placeItem(0, 0, 0, "", 3)).wait();
      await time.increase(SHORT_ROUND + 1);
      await (await c.finalizeRound()).wait();

      const uri = await c.tokenURI(1);
      expect(uri).to.match(/^data:application\/json;base64,/);
      const json = Buffer.from(uri.split(",")[1], "base64").toString("utf8");
      const meta = JSON.parse(json);
      expect(meta.image).to.match(/^data:image\/svg\+xml;base64,/);
      const svg = Buffer.from(meta.image.split(",")[1], "base64").toString("utf8");
      expect(svg).to.include("<svg");
    });

    it("should allow placing items again in the new round after finalize", async function () {
      const c = await deployShortRound(owner.address);
      await time.increase(SHORT_ROUND + 1);
      await (await c.finalizeRound()).wait();

      const tx = await c.placeItem(0, 0, 0, "", 0);
      await tx.wait();
      const items = await c.getItemsBatch(0, 1);
      expect(items[0].roundId).to.equal(2);
    });

    it("should let the owner change round duration", async function () {
      await (await canvas.setRoundDuration(120)).wait();
      expect(await canvas.roundDuration()).to.equal(120);
    });

    it("should reject setRoundDuration from a non-owner account", async function () {
      await expect(
        canvas.connect(addr1).setRoundDuration(120)
      ).to.be.revertedWithCustomError(canvas, "OwnableUnauthorizedAccount");
    });

    it("should let the owner change the nft recipient", async function () {
      await (await canvas.setNftRecipient(vault.address)).wait();
      expect(await canvas.nftRecipient()).to.equal(vault.address);
    });

    it("should reject setNftRecipient from a non-owner account", async function () {
      await expect(
        canvas.connect(addr1).setNftRecipient(vault.address)
      ).to.be.revertedWithCustomError(canvas, "OwnableUnauthorizedAccount");
    });
  });

  describe("Placement fees", function () {
    it("should default to a free placementFee of 0", async function () {
      expect(await canvas.placementFee()).to.equal(0);
      // existing no-value calls should still work
      await (await canvas.placeItem(0, 0, 0, "", 0)).wait();
      expect(await canvas.getItemCount()).to.equal(1);
    });

    it("should default feeRecipient to the deployer", async function () {
      expect(await canvas.feeRecipient()).to.equal(owner.address);
    });

    it("should let the owner set a placement fee", async function () {
      const fee = ethers.parseEther("0.01");
      await (await canvas.setPlacementFee(fee)).wait();
      expect(await canvas.placementFee()).to.equal(fee);
    });

    it("should reject setPlacementFee from a non-owner account", async function () {
      await expect(
        canvas.connect(addr1).setPlacementFee(ethers.parseEther("0.01"))
      ).to.be.revertedWithCustomError(canvas, "OwnableUnauthorizedAccount");
    });

    it("should reject placeItem without the exact fee once one is set", async function () {
      const fee = ethers.parseEther("0.01");
      await (await canvas.setPlacementFee(fee)).wait();

      await expect(
        canvas.connect(addr1).placeItem(0, 0, 0, "", 0)
      ).to.be.revertedWith("Send exact placement fee");

      await expect(
        canvas.connect(addr1).placeItem(0, 0, 0, "", 0, { value: ethers.parseEther("0.005") })
      ).to.be.revertedWith("Send exact placement fee");
    });

    it("should accept placeItem with the exact fee and forward it to feeRecipient", async function () {
      const fee = ethers.parseEther("0.01");
      await (await canvas.setPlacementFee(fee)).wait();
      await (await canvas.setFeeRecipient(vault.address)).wait();

      await expect(
        canvas.connect(addr1).placeItem(0, 0, 0, "", 0, { value: fee })
      ).to.changeEtherBalances([addr1, vault], [-fee, fee]);

      expect(await canvas.getItemCount()).to.equal(1);
    });

    it("should let the owner change feeRecipient", async function () {
      await (await canvas.setFeeRecipient(vault.address)).wait();
      expect(await canvas.feeRecipient()).to.equal(vault.address);
    });

    it("should reject setFeeRecipient from a non-owner account", async function () {
      await expect(
        canvas.connect(addr1).setFeeRecipient(vault.address)
      ).to.be.revertedWithCustomError(canvas, "OwnableUnauthorizedAccount");
    });
  });
});
