// routes/googleAds.js

// # POBRANIE TOKENU - to musiei sie dziac raz na godzinę
// http://localhost:3001/api/google-ads/token

// # lista customerId
// GET https://googleads.googleapis.com/v17/customers:listAccessibleCustomers

const express = require("express");
const { JWT } = require("google-auth-library");
const path = require("path");
const router = express.Router();

// JSON key - patrz GOOGLE_ADS_END_TO_END_KEY
const keyFilePath = path.join(__dirname, "../keys/wiseads-4c94110996be.json");

let serviceAccount;
try {
  serviceAccount = require(keyFilePath);
} catch (error) {
  console.error(
    "KRYTYCZNY BŁĄD: Nie można wczytać pliku klucza konta usługi.",
    error
  );
  throw new Error(`Nie znaleziono pliku klucza w ścieżce: ${keyFilePath}`);
}

// Inicjalizacja klienta JWT
const jwtClient = new JWT({
  email: serviceAccount.client_email,
  key: serviceAccount.private_key,
  scopes: ["https://www.googleapis.com/auth/adwords"],
});

// GET /api/google-ads/token
router.get("/token", async (_req, res) => {
  try {
    const credentials = await jwtClient.authorize();
    const accessToken = credentials.access_token;

    if (!accessToken) {
      return res
        .status(500)
        .json({
          error: "Nie udało się pobrać tokena, mimo pomyślnej autoryzacji.",
        });
    }
    return res.json({ access_token: accessToken });
  } catch (err) {
    return res
      .status(500)
      .json({ error: "Błąd autoryzacji Google Ads: " + err.message });
  }
});

router.get('/campaigns/:customerId', async (req, res) => {
    const { customerId } = req.params;
    const developerToken = process.env.DEVELOPER_TOKEN;
    const loginCustomerId = process.env.LOGIN_CUSTOMER_ID;
  
    if (!developerToken || !loginCustomerId) {
      return res.status(500).json({ error: "Brak DEVELOPER_TOKEN lub LOGIN_CUSTOMER_ID w pliku .env" });
    }
  
    try {
      // POPRAWKA: Używaj tej samej struktury co w endpoincie /token
      const credentials = await jwtClient.authorize();
      const access_token = credentials.access_token;
      
      if (!access_token) {
        throw new Error('Nie udało się uzyskać tokena dostępu.');
      }
  
      const api_version = 'v17';
      const url = `https://googleads.googleapis.com/${api_version}/customers/${customerId}/googleAds:searchStream`;
      const headers = {
        'Authorization': `Bearer ${access_token}`,
        'developer-token': developerToken,
        'login-customer-id': loginCustomerId.replace(/-/g, ''),
        'Content-Type': 'application/json',
      };
      const body = JSON.stringify({
        query: `
          SELECT campaign.id, campaign.name, campaign.status
          FROM campaign
          ORDER BY campaign.name
        `
      });
  
      // Wysłanie zapytania przez fetch
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body
      });
  
      if (!response.ok) {
        const text = await response.text();
        console.error('Błąd z Google Ads API:', response.status, text);
        return res.status(response.status).send(text);
      }
  
      // Parsowanie i zwrócenie danych
      const data = await response.json();
      console.log("Otrzymano pomyślną odpowiedź od Google Ads API.");
      res.json(data);
  
    } catch (error) {
      console.error('Błąd ogólny:', error);
      res.status(500).json({ error: error.message });
    }
});

module.exports = router;