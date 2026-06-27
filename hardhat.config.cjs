require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const { PRIVATE_KEY, MONAD_TESTNET_RPC_URL } = process.env;

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      evmVersion: "cancun",
    },
  },
  networks: {
    hardhat: {},
    ...(PRIVATE_KEY && {
      monadTestnet: {
        url: MONAD_TESTNET_RPC_URL || "https://testnet-rpc.monad.xyz",
        chainId: 10143,
        accounts: [PRIVATE_KEY],
      },
    }),
  },
};
