// routes/googleAds/auth.js - OAuth 2.0 autoryzacja

const express = require("express");
const { OAuth2Client } = require("google-auth-library");
const router = express.Router();

console.log('🔄 Inicjalizacja modułu auth.js...');

// OAuth 2.0 konfiguracja
const oauth2Client = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/google-ads/oauth/callback'
);

// Przechowywanie tokenów (w produkcji użyj bazy danych)
let storedTokens = null;

// Eksportuj oauth2Client i tokeny dla innych modułów
const getOAuthClient = () => oauth2Client;
const getStoredTokens = () => storedTokens;
const setStoredTokens = (tokens) => { storedTokens = tokens; };

// GET /debug-env - sprawdź zmienne środowiskowe
router.get("/debug-env", (req, res) => {
  console.log('📥 Żądanie GET /debug-env');
  
  const envVars = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || "❌ BRAK",
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || "❌ BRAK", 
    GOOGLE_REDIRECT_URI: process.env.GOOGLE_REDIRECT_URI || "❌ BRAK",
    DEVELOPER_TOKEN: process.env.DEVELOPER_TOKEN || "❌ BRAK",
    LOGIN_CUSTOMER_ID: process.env.LOGIN_CUSTOMER_ID || "❌ BRAK"
  };

  // Ukryj części wrażliwych danych
  const maskedVars = {};
  Object.keys(envVars).forEach(key => {
    const value = envVars[key];
    if (value === "❌ BRAK") {
      maskedVars[key] = value;
    } else if (value.length > 10) {
      maskedVars[key] = value.slice(0, 6) + "..." + value.slice(-4);
    } else {
      maskedVars[key] = value;
    }
  });

  const status = {
    all_required_vars_set: !Object.values(envVars).includes("❌ BRAK"),
    missing_vars: Object.keys(envVars).filter(key => envVars[key] === "❌ BRAK"),
    masked_values: maskedVars
  };

  res.json({
    status: status.all_required_vars_set ? "✅ WSZYSTKO OK" : "❌ BRAKUJE ZMIENNYCH",
    ...status
  });
});

// GET /auth - rozpocznij autoryzację OAuth
router.get("/auth", (req, res) => {
  console.log('📥 Żądanie GET /auth');
  
  const scopes = [
    'https://www.googleapis.com/auth/adwords'
  ];

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: scopes,
    prompt: 'consent'
  });

  res.json({ 
    auth_url: authUrl,
    instructions: "Otwórz ten URL w przeglądarce i autoryzuj aplikację"
  });
});

// GET /oauth/callback - callback OAuth
router.get("/oauth/callback", async (req, res) => {
  console.log('📥 Żądanie GET /oauth/callback');
  
  const { code } = req.query;

  if (!code) {
    return res.status(400).json({ error: "Brak kodu autoryzacji" });
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);
    storedTokens = tokens;

    console.log("✅ Tokens obtained:", {
      access_token: tokens.access_token ? "SET" : "NOT_SET",
      refresh_token: tokens.refresh_token ? "SET" : "NOT_SET"
    });

    res.json({ 
      success: true, 
      message: "Autoryzacja zakończona pomyślnie!",
      has_refresh_token: !!tokens.refresh_token,
      next_step: "Teraz możesz użyć GET /api/google-ads/customers"
    });
  } catch (error) {
    console.error("❌ Błąd podczas wymiany kodu:", error);
    res.status(500).json({ error: "Błąd autoryzacji: " + error.message });
  }
});

// GET /status - sprawdź status autoryzacji
router.get("/status", (req, res) => {
  console.log('📥 Żądanie GET /status');
  
  res.json({
    authorized: !!storedTokens,
    has_access_token: !!(storedTokens?.access_token),
    has_refresh_token: !!(storedTokens?.refresh_token),
    token_expires: storedTokens?.expiry_date ? new Date(storedTokens.expiry_date).toISOString() : null,
    message: storedTokens ? "✅ Autoryzowany" : "❌ Brak autoryzacji"
  });
});

console.log('✅ Moduł auth.js zainicjalizowany');

module.exports = {
  router,
  getOAuthClient,
  getStoredTokens,
  setStoredTokens
};