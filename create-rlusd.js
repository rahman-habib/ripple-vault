import xrpl from "xrpl"
import { configDotenv } from "dotenv"
configDotenv();

// Utils
function toHexCurrency(currency) {
    if (/^[A-F0-9]{40}$/.test(currency)) {
        return currency;
    }
    if (currency.length < 3 || currency.length > 6) {
        throw new Error("Currency code must be 3 to 6 characters long.");
    }
    let hex = Buffer.from(currency, "ascii").toString("hex").toUpperCase();
    return hex.padEnd(40, '0'); // Fill with 0 to achieve 160 bits
}


async function main() {
  const client = new xrpl.Client('wss://s.altnet.rippletest.net:51233')
  console.log("🔗 Connecting to XRPL Testnet...")
  await client.connect()

  // Get test wallets ----------------------------------------------------------
  console.log("Requesting addresses from the Testnet faucet...")
  const cold_wallet = (await client.fundWallet()).wallet   // issuer
  const hot_wallet = (await client.fundWallet()).wallet    // distributor
  const customer_one_wallet = (await client.fundWallet()).wallet
  const customer_two_wallet = (await client.fundWallet()).wallet

  console.log(`Issuer (cold): ${cold_wallet.address}`)
  console.log(`Distributor (hot): ${hot_wallet.address}`)
  console.log(`Customer One: ${customer_one_wallet.address}`)
  console.log(`Customer Two: ${customer_two_wallet.address}`)

  // ----------------------------------------------------------------------------
  // STEP 1: Configure issuer (cold wallet) and ENABLE CLAWBACK
  // ----------------------------------------------------------------------------
  const cold_settings_tx = {
    TransactionType: "AccountSet",
    Account: cold_wallet.address,
    TransferRate: 0,
    TickSize: 5,
    Domain: "6578616D706C652E636F6D", // example.com
    SetFlag: (xrpl.AccountSetAsfFlags.asfAllowTrustLineClawback), // ✅ Enable Clawback
    Flags: (xrpl.AccountSetTfFlags.tfDisallowXRP |
            xrpl.AccountSetTfFlags.tfRequireDestTag)
  }

  const cold_prepared = await client.autofill(cold_settings_tx)
  const cold_signed = cold_wallet.sign(cold_prepared)
  console.log("Setting issuer (cold) account flags (Clawback enabled)...")
  const cold_result = await client.submitAndWait(cold_signed.tx_blob)
  if (cold_result.result.meta.TransactionResult === "tesSUCCESS") {
    console.log(`✅ Clawback enabled: https://testnet.xrpl.org/transactions/${cold_signed.hash}`)
  } else {
    throw `❌ Error enabling Clawback: ${cold_result.result.meta.TransactionResult}`
  }

  // ----------------------------------------------------------------------------
  // STEP 2: Configure distributor (hot wallet)
  // ----------------------------------------------------------------------------
  const hot_settings_tx = {
    TransactionType: "AccountSet",
    Account: hot_wallet.address,
    Domain: "6578616D706C652E636F6D",
    SetFlag: xrpl.AccountSetAsfFlags.asfRequireAuth,
    // SetFlag:xrpl.AccountSetAsfFlags.asfAllowTrustLineClawback,
    Flags: (xrpl.AccountSetTfFlags.tfDisallowXRP |
            xrpl.AccountSetTfFlags.tfRequireDestTag)
  }

  const hot_prepared = await client.autofill(hot_settings_tx)
  const hot_signed = hot_wallet.sign(hot_prepared)
  console.log("Setting distributor (hot) account flags...")
  const hot_result = await client.submitAndWait(hot_signed.tx_blob)
  if (hot_result.result.meta.TransactionResult === "tesSUCCESS") {
    console.log(`✅ Distributor configured: https://testnet.xrpl.org/transactions/${hot_signed.hash}`)
  }

  // ----------------------------------------------------------------------------
  // STEP 3: Create trustlines
  // ----------------------------------------------------------------------------
  const currency_code = toHexCurrency("RLUSD");

  const createTrustLine = async (wallet) => {
    const trust_set_tx = {
      TransactionType: "TrustSet",
      Account: wallet.address,
      LimitAmount: {
        currency: currency_code,
        issuer: cold_wallet.address,
        value: "10000000000"
      }
    }

    const prepared = await client.autofill(trust_set_tx)
    const signed = wallet.sign(prepared)
    const result = await client.submitAndWait(signed.tx_blob)
    console.log(`TrustLine created for ${wallet.address}:`, result.result.meta.TransactionResult)
  }

const getTrustLineBalance = async (holderAddress) => {
  const accountLines = await client.request({
    command: "account_lines",
    account: holderAddress.address,         // ✅ required
    peer: cold_wallet.address       // ✅ issuer address
  })

  const line = accountLines.result.lines.find(l => l.currency === currency_code)
  const balance = line ? line.balance : "0"
  console.log(`Holder ${holderAddress.address} balance: ${balance} ${currency_code}`)
  return balance
}


const freezeTrustLine = async (holderAddress) => {
    const balance = await getTrustLineBalance(holderAddress)

  console.log(`Freezing all ${balance} ${currency_code} for holder ${holderAddress.address}...`)

  const freeze_tx = {
    TransactionType: "TrustSet",
    Account: cold_wallet.address, // Issuer freezes
    Flags: xrpl.TrustSetFlags.tfSetFreeze, // 🔒 Freeze flag
    LimitAmount: {
      currency: currency_code,
      issuer: holderAddress.address, // ✅ issuer must be self
      value: "0"
    },
    // Must specify the holder being frozen
    // Destination: holderAddress.address // ✅ correct way to target trust line
  }

  const prepared = await client.autofill(freeze_tx)
  const signed = cold_wallet.sign(prepared)
  const result = await client.submitAndWait(signed.tx_blob)

  if (result.result.meta.TransactionResult === "tesSUCCESS") {
    console.log(`✅ Trust line frozen for ${holderAddress.address}: https://testnet.xrpl.org/transactions/${signed.hash}`)
  } else {
    console.error(`❌ Freeze failed: ${result.result.meta.TransactionResult}`)
  }
}

  console.log("Creating trustlines for all accounts...")
  await createTrustLine(hot_wallet)
  await createTrustLine(customer_one_wallet)
  await createTrustLine(customer_two_wallet)

  // ----------------------------------------------------------------------------
  // STEP 4: Issue tokens (cold → hot)
  // ----------------------------------------------------------------------------
  const issue_quantity = "5000"
  const send_token_tx = {
    TransactionType: "Payment",
    Account: cold_wallet.address,
    Amount: {
      currency: currency_code,
      value: issue_quantity,
      issuer: cold_wallet.address
    },
    Destination: hot_wallet.address,
    DestinationTag: 1
  }

  const pay_prepared = await client.autofill(send_token_tx)
  const pay_signed = cold_wallet.sign(pay_prepared)
  console.log(`Issuing ${issue_quantity} ${currency_code} to distributor...`)
  const pay_result = await client.submitAndWait(pay_signed.tx_blob)
  console.log(`✅ Token issued: https://testnet.xrpl.org/transactions/${pay_signed.hash}`)

  // ----------------------------------------------------------------------------
  // STEP 5: Issiuer sends to Customer One
  // ----------------------------------------------------------------------------
  const send_to_customer_tx = {
    TransactionType: "Payment",
    Account: cold_wallet.address,
    Amount: {
      currency: currency_code,
      value: "100",
      issuer: cold_wallet.address
    },
    Destination: customer_one_wallet.address,
    DestinationTag: 1
  }

  const cust_prepared = await client.autofill(send_to_customer_tx)
  const cust_signed = cold_wallet.sign(cust_prepared)
  const cust_result = await client.submitAndWait(cust_signed.tx_blob)
  console.log(`✅ Sent 100 ${currency_code} to Customer One: https://testnet.xrpl.org/transactions/${cust_signed.hash}`)


// ----------------------------------------------------------------------------
  // STEP 6: locktrutline for  Customer One
  // ----------------------------------------------------------------------------

    await freezeTrustLine(customer_one_wallet)


  // ----------------------------------------------------------------------------
  // STEP 6: Perform a CLAWBACK from Customer One
  // ----------------------------------------------------------------------------
  const clawback_tx = {
    TransactionType: "Clawback",
    Account: cold_wallet.address,
    Amount: {
      currency: currency_code,
      value: "50",
      issuer: customer_one_wallet.address
    },
    // From: customer_one_wallet.address
  }

  const claw_prepared = await client.autofill(clawback_tx)
  const claw_signed = cold_wallet.sign(claw_prepared)
  console.log(`Performing Clawback of 50 ${currency_code} from Customer One...`)
  const claw_result = await client.submitAndWait(claw_signed.tx_blob)

  if (claw_result.result.meta.TransactionResult === "tesSUCCESS") {
    console.log(`✅ Clawback succeeded: https://testnet.xrpl.org/transactions/${claw_signed.hash}`)
  } else {
    console.log(claw_result)
    throw `❌ Clawback failed: ${claw_result.result.meta.TransactionResult}`
  }

  await client.disconnect()
  console.log("🎉 Done.")
}

main()
