// routes/googleAds/accounts.js - Zarządzanie kontami i diagnostyka

const express = require("express");
const router = express.Router();

// Import funkcji OAuth z auth.js
const { getOAuthClient, getStoredTokens } = require('./auth');

// Helper function do odświeżania tokenów
const refreshTokensAndGetHeaders = async () => {
  const oauth2Client = getOAuthClient();
  const storedTokens = getStoredTokens();
  
  if (!storedTokens) {
    throw new Error("Brak autoryzacji");
  }

  oauth2Client.setCredentials(storedTokens);
  const { credentials } = await oauth2Client.refreshAccessToken();
  
  return {
    'Authorization': `Bearer ${credentials.access_token}`,
    'developer-token': process.env.DEVELOPER_TOKEN,
    'Content-Type': 'application/json',
  };
};

// GET /customers - lista dostępnych klientów
router.get("/customers", async (req, res) => {
  const developerToken = process.env.DEVELOPER_TOKEN;
  
  if (!developerToken) {
    return res.status(500).json({ error: "Brak DEVELOPER_TOKEN w pliku .env" });
  }

  try {
    const headers = await refreshTokensAndGetHeaders();
    
    const url = 'https://googleads.googleapis.com/v20/customers:listAccessibleCustomers';
    const response = await fetch(url, {
      method: 'GET',
      headers
    });

    if (!response.ok) {
      const text = await response.text();
      console.error('❌ Błąd z Google Ads API:', response.status, text);
      return res.status(response.status).json({ error: text });
    }

    const data = await response.json();
    console.log("✅ Otrzymano listę dostępnych klientów:", data);
    res.json(data);

  } catch (error) {
    console.error('❌ Błąd przy pobieraniu listy klientów:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /account-info - sprawdź szczegóły wszystkich kont
router.get("/account-info", async (req, res) => {
  try {
    const headers = await refreshTokensAndGetHeaders();

    // Pobierz listę dostępnych klientów
    const customersResponse = await fetch('https://googleads.googleapis.com/v20/customers:listAccessibleCustomers', {
      method: 'GET',
      headers
    });

    if (!customersResponse.ok) {
      const error = await customersResponse.text();
      return res.status(customersResponse.status).json({ error: "Customers error: " + error });
    }

    const customersData = await customersResponse.json();
    const customerIds = customersData.resourceNames?.map(name => name.replace('customers/', '')) || [];

    console.log('🔍 Sprawdzam szczegóły kont:', customerIds);

    // Sprawdź szczegóły każdego konta
    const accountDetails = [];

    for (const customerId of customerIds) {
      try {
        const url = `https://googleads.googleapis.com/v20/customers/${customerId}/googleAds:searchStream`;
        const detailHeaders = {
          ...headers,
          'login-customer-id': customerId
        };

        const response = await fetch(url, {
          method: 'POST',
          headers: detailHeaders,
          body: JSON.stringify({
            query: `
              SELECT 
                customer.id,
                customer.descriptive_name,
                customer.currency_code,
                customer.time_zone,
                customer.manager,
                customer.test_account,
                customer.auto_tagging_enabled
              FROM customer
              LIMIT 1
            `
          })
        });

        if (response.ok) {
          const data = await response.json();
          const customer = data[0]?.customer;
          
          if (customer) {
            accountDetails.push({
              id: customerId,
              name: customer.descriptive_name || 'Bez nazwy',
              currency: customer.currency_code || 'N/A',
              timezone: customer.time_zone || 'N/A',
              is_manager: customer.manager || false,
              is_test: customer.test_account || false,
              auto_tagging: customer.auto_tagging_enabled || false,
              can_create_campaigns: !customer.manager,
              accessible: true
            });
          }
        } else {
          const errorText = await response.text();
          accountDetails.push({
            id: customerId,
            name: 'Brak dostępu',
            error: errorText.includes('PERMISSION_DENIED') ? 'Brak uprawnień' : 'Błąd dostępu',
            accessible: false
          });
        }
      } catch (error) {
        accountDetails.push({
          id: customerId,
          name: 'Błąd',
          error: error.message,
          accessible: false
        });
      }
    }

    // Analizuj wyniki
    const campaignAccounts = accountDetails.filter(acc => acc.can_create_campaigns);
    const managerAccounts = accountDetails.filter(acc => acc.is_manager);

    res.json({
      summary: {
        total_accounts: accountDetails.length,
        manager_accounts: managerAccounts.length,
        campaign_accounts: campaignAccounts.length,
        current_login_customer: process.env.LOGIN_CUSTOMER_ID
      },
      accounts: accountDetails,
      recommendations: {
        for_campaigns: campaignAccounts.length > 0 
          ? `Użyj kont: ${campaignAccounts.map(acc => acc.id).join(', ')}`
          : 'Brak kont które mogą tworzyć kampanie',
        login_customer_id: managerAccounts.length > 0
          ? `Ustaw LOGIN_CUSTOMER_ID na: ${managerAccounts[0].id} (konto menedżerskie)`
          : 'Brak wykrytych kont menedżerskich'
      }
    });

  } catch (error) {
    console.error('❌ Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /detailed-account-check/:customerId - szczegółowe sprawdzenie konta
router.get("/detailed-account-check/:customerId", async (req, res) => {
  const { customerId } = req.params;

  try {
    const baseHeaders = await refreshTokensAndGetHeaders();
    const headers = {
      ...baseHeaders,
      'login-customer-id': customerId, // Używaj samego konta jako login
    };

    console.log(`🔍 Sprawdzam szczegóły konta ${customerId}...`);

    // Test 1: Sprawdź informacje o koncie
    const customerUrl = `https://googleads.googleapis.com/v20/customers/${customerId}/googleAds:searchStream`;
    
    const customerResponse = await fetch(customerUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query: `
          SELECT 
            customer.id,
            customer.descriptive_name,
            customer.currency_code,
            customer.time_zone,
            customer.manager,
            customer.test_account,
            customer.auto_tagging_enabled,
            customer.optimization_score,
            customer.status
          FROM customer
          LIMIT 1
        `
      })
    });

    let customerInfo = null;
    if (customerResponse.ok) {
      const data = await customerResponse.json();
      customerInfo = data[0]?.customer;
    } else {
      const error = await customerResponse.text();
      return res.json({
        customerId,
        error: `Nie można pobrać informacji o koncie: ${error}`,
        is_accessible: false
      });
    }

    // Test 2: Sprawdź czy może tworzyć budżety (test walidacji)
    const budgetTestUrl = `https://googleads.googleapis.com/v20/customers/${customerId}/campaignBudgets:mutate`;
    const testBudgetOperation = {
      customerId: customerId,
      validateOnly: true, // TYLKO WALIDACJA
      operations: [{
        create: {
          name: `TEST_BUDGET_${Date.now()}`,
          amountMicros: "1000000",
          deliveryMethod: 'STANDARD'
        }
      }]
    };

    const budgetTestResponse = await fetch(budgetTestUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(testBudgetOperation)
    });

    const budgetTest = {
      can_create_budgets: budgetTestResponse.ok,
      budget_error: budgetTestResponse.ok ? null : await budgetTestResponse.text()
    };

    // Test 3: Sprawdź czy może tworzyć kampanie (test walidacji)
    const campaignTestUrl = `https://googleads.googleapis.com/v20/customers/${customerId}/campaigns:mutate`;
    const testCampaignOperation = {
      customerId: customerId,
      validateOnly: true, // TYLKO WALIDACJA
      operations: [{
        create: {
          name: `TEST_CAMPAIGN_${Date.now()}`,
          status: 'PAUSED',
          advertisingChannelType: 'SEARCH',
          campaignBudget: `customers/${customerId}/campaignBudgets/1`, // Dummy resource
          manualCpc: {}
        }
      }]
    };

    const campaignTestResponse = await fetch(campaignTestUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(testCampaignOperation)
    });

    const campaignTest = {
      can_create_campaigns: campaignTestResponse.ok,
      campaign_error: campaignTestResponse.ok ? null : await campaignTestResponse.text()
    };

    // Analiza wyników
    const analysis = {
      account_type: customerInfo?.manager ? 'MANAGER_ACCOUNT (MCC)' : 'CLIENT_ACCOUNT',
      is_manager: customerInfo?.manager || false,
      is_test: customerInfo?.test_account || false,
      can_create_budgets: budgetTest.can_create_budgets,
      can_create_campaigns: campaignTest.can_create_campaigns
    };

    // Rekomendacje
    let recommendations = [];
    
    if (analysis.is_manager) {
      recommendations.push("❌ To konto menedżerskie (MCC) - nie może tworzyć kampanii");
      recommendations.push("✅ Potrzebujesz konta klienta do tworzenia kampanii");
      recommendations.push("🔧 Utwórz podkonto lub użyj istniejącego konta klienta");
    } else if (!analysis.can_create_campaigns) {
      recommendations.push("❌ Konto nie może tworzyć kampanii");
      if (campaignTest.campaign_error?.includes('PERMISSION_DENIED')) {
        recommendations.push("🔐 Problem z uprawnieniami - sprawdź dostęp OAuth");
      }
      if (campaignTest.campaign_error?.includes('DEVELOPER_TOKEN')) {
        recommendations.push("🔑 Problem z DEVELOPER_TOKEN");
      }
    } else {
      recommendations.push("✅ Konto powinno móc tworzyć kampanie");
      recommendations.push("🔧 Problem może być w szczegółach konfiguracji kampanii");
    }

    res.json({
      customerId,
      customer_info: customerInfo,
      tests: {
        budget: budgetTest,
        campaign: campaignTest
      },
      analysis,
      recommendations,
      next_steps: analysis.is_manager 
        ? ["Znajdź konto klienta (nie menedżerskie)", "Użyj konta klienta do tworzenia kampanii"]
        : analysis.can_create_campaigns 
          ? ["Sprawdź szczegóły błędu w kampanii", "Uprość konfigurację kampanii"]
          : ["Sprawdź uprawnienia OAuth", "Zweryfikuj DEVELOPER_TOKEN"]
    });

  } catch (error) {
    console.error('❌ Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /create-sub-account - utwórz podkonto klienta
router.post('/create-sub-account', async (req, res) => {
  const { 
    accountName,
    currencyCode = 'PLN',
    timeZone = 'Europe/Warsaw'
  } = req.body;

  const loginCustomerId = process.env.LOGIN_CUSTOMER_ID;

  if (!accountName) {
    return res.status(400).json({ 
      error: "Wymagane: accountName",
      example: {
        accountName: "Moje Konto Klienta",
        currencyCode: "PLN",
        timeZone: "Europe/Warsaw"
      }
    });
  }

  try {
    const baseHeaders = await refreshTokensAndGetHeaders();
    const headers = {
      ...baseHeaders,
      'login-customer-id': loginCustomerId.replace(/-/g, ''),
    };

    console.log(`🏢 Tworzę podkonto "${accountName}"...`);

    const createAccountUrl = `https://googleads.googleapis.com/v20/customers:createCustomerClient`;
    
    const response = await fetch(createAccountUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        customerId: loginCustomerId.replace(/-/g, ''),
        customerClient: {
          descriptiveName: accountName,
          currencyCode: currencyCode,
          timeZone: timeZone
        }
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('❌ Błąd tworzenia podkonta:', error);
      return res.status(response.status).json({ 
        error: "Nie można utworzyć podkonta",
        details: error,
        suggestion: "Sprawdź czy konto menedżerskie ma uprawnienia do tworzenia podkont"
      });
    }

    const data = await response.json();
    const newCustomerId = data.resourceName.replace('customers/', '');
    
    console.log('✅ Podkonto utworzone:', newCustomerId);

    res.json({
      success: true,
      message: "🎉 Podkonto zostało utworzone!",
      sub_account: {
        id: newCustomerId,
        name: accountName,
        currency: currencyCode,
        timezone: timeZone,
        resourceName: data.resourceName
      },
      next_steps: [
        `✅ Nowe konto klienta: ${newCustomerId}`,
        "🔄 Zaktualizuj LOGIN_CUSTOMER_ID w .env na konto menedżerskie",
        `🎯 Użyj POST /campaigns/${newCustomerId} do tworzenia kampanii`,
        "⚠️ Nowe konto może potrzebować aktywacji przez Google"
      ],
      usage: {
        for_campaigns: `POST /api/google-ads/campaigns/${newCustomerId}`,
        login_customer_id: loginCustomerId,
        target_customer_id: newCustomerId
      }
    });

  } catch (error) {
    console.error('❌ Error:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;