const hre = require("hardhat");

// Default round length: 24 hours. The contract owner (deployer) can change
// this later via setRoundDuration(). NFT snapshots are minted to NFT_RECIPIENT
// (defaults to the deployer's own address — change via setNftRecipient()).
const ROUND_DURATION_SECONDS = process.env.ROUND_DURATION_SECONDS
  ? Number(process.env.ROUND_DURATION_SECONDS)
  : 24 * 60 * 60;

async function main() {
  console.log("Deploying MonadCanvas...");

  const [deployer] = await hre.ethers.getSigners();
  const nftRecipient = process.env.NFT_RECIPIENT || deployer.address;

  const MonadCanvas = await hre.ethers.getContractFactory("MonadCanvas");
  const canvas = await MonadCanvas.deploy(ROUND_DURATION_SECONDS, nftRecipient);
  await canvas.waitForDeployment();

  const address = await canvas.getAddress();
  console.log(`MonadCanvas deployed to: ${address}`);
  console.log("Canvas size:", (await canvas.CANVAS_SIZE()).toString());
  console.log("Owner (can change round duration / fees):", deployer.address);
  console.log("Round duration (seconds):", ROUND_DURATION_SECONDS);
  console.log("NFT recipient:", nftRecipient);

  // Placement fee defaults to 0 (free) and feeRecipient defaults to the
  // deployer address. Both can be changed later from the frontend's
  // owner-only settings panel, or here at deploy time via PLACEMENT_FEE_WEI /
  // FEE_RECIPIENT env vars.
  if (process.env.PLACEMENT_FEE_WEI) {
    const fee = BigInt(process.env.PLACEMENT_FEE_WEI);
    await (await canvas.setPlacementFee(fee)).wait();
    console.log("Placement fee set to (wei):", fee.toString());
  }
  if (process.env.FEE_RECIPIENT) {
    await (await canvas.setFeeRecipient(process.env.FEE_RECIPIENT)).wait();
    console.log("Fee recipient set to:", process.env.FEE_RECIPIENT);
  }
  console.log("Fee recipient (current):", await canvas.feeRecipient());
  console.log("Placement fee (current, wei):", (await canvas.placementFee()).toString());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
