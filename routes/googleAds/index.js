// routes/googleAds/index.js
const express = require("express");
const router = express.Router();

// Import modułów
const { router: authRouter } = require('./auth');
const accountsRouter = require('./accounts');
const campaignsRouter = require('./campaigns');

// Montuj routes
router.use('/', authRouter);
router.use('/', accountsRouter);
router.use('/campaigns', campaignsRouter);

// Główna strona API
router.get('/', (req, res) => {
  res.json({
    message: "🚀 Google Ads API",
    endpoints: {
      "Auth": {
        "GET /debug-env": "Sprawdź env",
        "GET /auth": "Autoryzacja OAuth",
        "GET /status": "Status auth"
      },
      "Accounts": {
        "GET /customers": "Lista kont",
        "GET /account-info": "Info o kontach"
      },
      "Campaigns": {
        "GET /campaigns/:id": "Lista kampanii",
        "POST /campaigns/:id": "Utwórz kampanię"
      }
    }
  });
});

module.exports = router;