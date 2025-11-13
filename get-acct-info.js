// Import the library
import xrpl from "xrpl"
import { configDotenv } from "dotenv"
configDotenv();

const connect=async()=>{

// Define the network client
const SERVER_URL = "wss://s.altnet.rippletest.net:51233/"
const client = new xrpl.Client(SERVER_URL)
await client.connect()
console.log("Connected to Testnet")

// Create a wallet and fund it with the Testnet faucet:
console.log("\nCreating a new wallet and funding it with Testnet XRP...")
const fund_result = await client.fundWallet()
const test_wallet = fund_result.wallet
console.log(`Wallet: ${test_wallet.address}`)
console.log(`Balance: ${fund_result.balance}`)
console.log('Account Testnet Explorer URL:')
console.log(`  https://testnet.xrpl.org/accounts/${test_wallet.address}`)

// To generate a wallet without funding it, uncomment the code below
// const test_wallet = xrpl.Wallet.generate()

// To provide your own seed, replace the test_wallet value with the below
const test_wallet1 = xrpl.Wallet.fromSecret(process.env.SECRET1)
const res=await client.getBalances(test_wallet1.address)
console.log(`Wallet: ${test_wallet1.address}`)
console.log(`Balance: ${JSON.stringify(res)}`)

// Get info from the ledger about the address we just funded
console.log("\nGetting account info...")
const response = await client.request({
  "command": "account_info",
  "account": test_wallet.address,
  "ledger_index": "validated"
})
console.log(JSON.stringify(response, null, 2))

// Listen to ledger close events
console.log("\nListening for ledger close events...")
client.request({
  "command": "subscribe",
  "streams": ["ledger"]
})
client.on("ledgerClosed", async (ledger) => {
  console.log(`Ledger #${ledger.ledger_index} validated ` +
              `with ${ledger.txn_count} transactions!`)
})

// Disconnect when done so Node.js can end the process.
// Delay this by 10 seconds to give the ledger event listener time to receive
// and display some ledger events.
setTimeout(async () => {
  await client.disconnect();
  console.log('\nDisconnected');
}, 10000);

}

connect();

// defa
// rsbKzT6rovowZPRoz3YCQLaeYTEL2pPriF
// sEdVEt11Uvp1kbadhQVXrj91woMv2th
// "00B888991C6E3F34DA9C7A0FE771960E3EB239908D9F7F48"

// defa
// rsbKzT6rovowZPRoz3YCQLaeYTEL2pPriF
// sEdVEt11Uvp1kbadhQVXrj91woMv2th
// "00B8889A1C6E3F34DA9C7A0FE771960E3EB239908D9F7F48"