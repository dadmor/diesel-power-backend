// routes/googleAds/campaigns.js - Zarządzanie kampaniami

const express = require("express");
const router = express.Router();

// Import funkcji OAuth z auth.js
const { getOAuthClient, getStoredTokens } = require('./auth');

// Helper function do odświeżania tokenów
const refreshTokensAndGetHeaders = async (customerId = null) => {
  const oauth2Client = getOAuthClient();
  const storedTokens = getStoredTokens();
  
  if (!storedTokens) {
    throw new Error("Brak autoryzacji");
  }

  oauth2Client.setCredentials(storedTokens);
  const { credentials } = await oauth2Client.refreshAccessToken();
  
  const headers = {
    'Authorization': `Bearer ${credentials.access_token}`,
    'developer-token': process.env.DEVELOPER_TOKEN,
    'Content-Type': 'application/json',
  };

  // Dodaj login-customer-id jeśli podano
  if (customerId) {
    headers['login-customer-id'] = process.env.LOGIN_CUSTOMER_ID?.replace(/-/g, '');
  }

  return headers;
};

// GET /campaigns/:customerId - lista kampanii
router.get('/:customerId', async (req, res) => {
  const { customerId } = req.params;
  const developerToken = process.env.DEVELOPER_TOKEN;
  const loginCustomerId = process.env.LOGIN_CUSTOMER_ID;

  if (!developerToken || !loginCustomerId) {
    return res.status(500).json({ error: "Brak DEVELOPER_TOKEN lub LOGIN_CUSTOMER_ID w pliku .env" });
  }

  try {
    const headers = await refreshTokensAndGetHeaders(customerId);

    const url = `https://googleads.googleapis.com/v20/customers/${customerId}/googleAds:searchStream`;
    const body = JSON.stringify({
      query: `
        SELECT 
          campaign.id, 
          campaign.name, 
          campaign.status,
          campaign.advertising_channel_type,
          campaign_budget.amount_micros
        FROM campaign
        ORDER BY campaign.name
      `
    });

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body
    });

    if (!response.ok) {
      const text = await response.text();
      console.error('❌ Błąd z Google Ads API:', response.status, text);
      return res.status(response.status).json({ error: text });
    }

    const data = await response.json();
    console.log("✅ Otrzymano listę kampanii");
    res.json({
      customerId,
      campaigns: data,
      count: data.length,
      summary: `Znaleziono ${data.length} kampanii`
    });

  } catch (error) {
    console.error('❌ Błąd ogólny:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /campaigns/:customerId - tworzenie kampanii
router.post('/:customerId', async (req, res) => {
  const { customerId } = req.params;
  const { 
    campaignName, 
    budget,
    maxCpcBid = 1000000, // 1 PLN
    campaignType = 'SEARCH' 
  } = req.body;

  // Walidacja
  if (!campaignName || !budget) {
    return res.status(400).json({ 
      error: "Wymagane: campaignName, budget",
      example: {
        campaignName: "Test Campaign",
        budget: 5000000  // 50 PLN
      }
    });
  }

  if (!process.env.DEVELOPER_TOKEN || !process.env.LOGIN_CUSTOMER_ID) {
    return res.status(500).json({ error: "Brak DEVELOPER_TOKEN lub LOGIN_CUSTOMER_ID" });
  }

  try {
    const headers = await refreshTokensAndGetHeaders(customerId);

    console.log(`🚀 Rozpoczynam tworzenie kampanii "${campaignName}" dla konta ${customerId}...`);

    // KROK 1: Budżet
    console.log('💰 Tworzę budżet kampanii...');
    const budgetName = `Budget_${campaignName}_${Date.now()}`;
    
    const budgetResponse = await fetch(`https://googleads.googleapis.com/v20/customers/${customerId}/campaignBudgets:mutate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        customerId: customerId,
        operations: [{
          create: {
            name: budgetName,
            amountMicros: budget.toString(),
            deliveryMethod: 'STANDARD'
          }
        }]
      })
    });

    if (!budgetResponse.ok) {
      const error = await budgetResponse.text();
      console.error('❌ Błąd budżetu:', error);
      return res.status(budgetResponse.status).json({ 
        error: "Błąd tworzenia budżetu",
        details: error 
      });
    }

    const budgetData = await budgetResponse.json();
    const budgetResourceName = budgetData.results[0].resourceName;
    console.log('✅ Budżet utworzony:', budgetResourceName);

    // KROK 2: Kampania 
    console.log('🎯 Tworzę kampanię...');
    
    const campaignResponse = await fetch(`https://googleads.googleapis.com/v20/customers/${customerId}/campaigns:mutate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        customerId: customerId,
        operations: [{
          create: {
            name: campaignName,
            status: 'PAUSED', // Bezpieczne rozpoczęcie
            advertisingChannelType: 'SEARCH',
            campaignBudget: budgetResourceName,
            manualCpc: {
              enhancedCpcEnabled: false
            },
            // Podstawowe ustawienia sieciowe
            networkSettings: {
              targetGoogleSearch: true,
              targetSearchNetwork: false,
              targetContentNetwork: false,
              targetPartnerSearchNetwork: false
            }
          }
        }]
      })
    });

    if (!campaignResponse.ok) {
      const error = await campaignResponse.text();
      console.error('❌ Błąd kampanii:', error);
      return res.status(campaignResponse.status).json({ 
        error: "Błąd tworzenia kampanii",
        details: error 
      });
    }

    const campaignData = await campaignResponse.json();
    const campaignResourceName = campaignData.results[0].resourceName;
    const campaignId = campaignResourceName.split('/')[3];
    console.log('✅ Kampania utworzona:', campaignResourceName, 'ID:', campaignId);

    // KROK 3: Grupa reklam
    console.log('📁 Tworzę grupę reklam...');
    const adGroupName = `AdGroup_${campaignName}`;
    
    const adGroupResponse = await fetch(`https://googleads.googleapis.com/v20/customers/${customerId}/adGroups:mutate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        customerId: customerId,
        operations: [{
          create: {
            name: adGroupName,
            campaign: campaignResourceName,
            status: 'PAUSED',
            type: 'SEARCH_STANDARD',
            cpcBidMicros: maxCpcBid.toString()
          }
        }]
      })
    });

    let adGroupResourceName = null;
    let adGroupId = null;
    
    if (adGroupResponse.ok) {
      const adGroupData = await adGroupResponse.json();
      adGroupResourceName = adGroupData.results[0].resourceName;
      adGroupId = adGroupResourceName.split('/')[3];
      console.log('✅ Grupa reklam utworzona:', adGroupResourceName, 'ID:', adGroupId);
    } else {
      const error = await adGroupResponse.text();
      console.warn('⚠️ Nie udało się utworzyć grupy reklam:', error);
    }

    // SUKCES - kompletna odpowiedź
    res.json({
      success: true,
      message: "🎉 Kampania została pomyślnie utworzona!",
      campaign: {
        name: campaignName,
        id: campaignId,
        resourceName: campaignResourceName,
        status: 'PAUSED',
        type: 'SEARCH',
        budget: {
          name: budgetName,
          resourceName: budgetResourceName,
          amountMicros: budget,
          amountPLN: (budget / 1000000).toFixed(2)
        }
      },
      adGroup: adGroupResourceName ? {
        name: adGroupName,
        id: adGroupId,
        resourceName: adGroupResourceName,
        maxCpcMicros: maxCpcBid,
        maxCpcPLN: (maxCpcBid / 1000000).toFixed(2)
      } : null,
      next_steps: [
        "✅ Kampania i grupa reklam utworzone (status: PAUSED)",
        "🔸 Dodaj słowa kluczowe do grupy reklam",
        "🔸 Utwórz reklamy tekstowe",
        "🔸 Aktywuj kampanię używając: POST /campaigns/:customerId/activate",
        `🔗 Sprawdź kampanię: GET /campaigns/${customerId}`
      ],
      activation: {
        endpoint: `POST /api/google-ads/campaigns/${customerId}/activate`,
        payload: { campaignId: campaignId }
      }
    });

  } catch (error) {
    console.error('❌ Błąd ogólny:', error);
    res.status(500).json({ 
      error: "Nieoczekiwany błąd podczas tworzenia kampanii",
      message: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// POST /campaigns/:customerId/activate - aktywuj kampanię
router.post('/:customerId/activate', async (req, res) => {
  const { customerId } = req.params;
  const { campaignId } = req.body;

  if (!campaignId) {
    return res.status(400).json({ 
      error: "Wymagane: campaignId",
      example: { campaignId: "1234567890" }
    });
  }

  try {
    const headers = await refreshTokensAndGetHeaders(customerId);

    console.log(`🚀 Aktywuję kampanię ${campaignId}...`);

    const response = await fetch(`https://googleads.googleapis.com/v20/customers/${customerId}/campaigns:mutate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        customerId: customerId,
        operations: [{
          update: {
            resourceName: `customers/${customerId}/campaigns/${campaignId}`,
            status: 'ENABLED'
          },
          updateMask: 'status'
        }]
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('❌ Błąd aktywacji:', error);
      return res.status(response.status).json({ 
        error: "Błąd aktywacji kampanii",
        details: error 
      });
    }

    console.log('✅ Kampania aktywowana!');

    res.json({
      success: true,
      message: "🚀 Kampania została aktywowana!",
      campaignId: campaignId,
      status: 'ENABLED',
      warning: "Kampania jest teraz aktywna i może generować koszty",
      next_steps: [
        "✅ Kampania jest aktywna",
        "💰 Monitoruj wydatki i wyniki",
        `🔗 Sprawdź status: GET /campaigns/${customerId}`
      ]
    });

  } catch (error) {
    console.error('❌ Błąd aktywacji:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /campaigns/:customerId/:campaignId - szczegóły konkretnej kampanii
router.get('/:customerId/:campaignId', async (req, res) => {
  const { customerId, campaignId } = req.params;

  try {
    const headers = await refreshTokensAndGetHeaders(customerId);

    const url = `https://googleads.googleapis.com/v20/customers/${customerId}/googleAds:searchStream`;
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query: `
          SELECT 
            campaign.id,
            campaign.name,
            campaign.status,
            campaign.advertising_channel_type,
            campaign_budget.amount_micros,
            campaign_budget.name,
            metrics.impressions,
            metrics.clicks,
            metrics.cost_micros
          FROM campaign
          WHERE campaign.id = ${campaignId}
        `
      })
    });

    if (!response.ok) {
      const error = await response.text();
      return res.status(response.status).json({ error: error });
    }

    const data = await response.json();
    
    if (data.length === 0) {
      return res.status(404).json({ 
        error: `Kampania ${campaignId} nie została znaleziona` 
      });
    }

    res.json({
      customerId,
      campaignId,
      campaign: data[0],
      message: "✅ Szczegóły kampanii"
    });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;