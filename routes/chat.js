// routes/chat.js
const express = require("express");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const router = express.Router();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

// POST /api/chat
router.post("/chat", async (req, res) => {
  try {
    const { message, context } = req.body;
    
    // Walidacja danych wejściowych
    if (!message) {
      return res.status(400).json({ 
        error: "Wiadomość jest wymagana",
        message: "Proszę podać treść wiadomości w polu 'message'",
        timestamp: new Date().toISOString()
      });
    }

    if (message.trim().length === 0) {
      return res.status(400).json({ 
        error: "Wiadomość nie może być pusta",
        message: "Proszę wpisać jakąś treść",
        timestamp: new Date().toISOString()
      });
    }

    // Próba wysłania do AI
    const chat = model.startChat();
    const result = await chat.sendMessage(message);
    const response = result.response.text();

    res.json({ 
      response,
      success: true,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error("AI Error:", error);
    
    // Rozpoznawanie różnych typów błędów i zwracanie odpowiednich komunikatów
    
    // Błąd 503 - model przeciążony
    if (error.message && error.message.includes('503')) {
      return res.status(503).json({ 
        error: "Serwis tymczasowo niedostępny",
        message: "Model AI jest obecnie przeciążony. Proszę spróbować ponownie za chwilę.",
        suggestion: "Spróbuj ponownie za 10-30 sekund",
        retryAfter: 30,
        timestamp: new Date().toISOString()
      });
    }
    
    // Błąd 429 - za dużo requestów
    if (error.message && error.message.includes('429')) {
      return res.status(429).json({ 
        error: "Zbyt wiele zapytań",
        message: "Przekroczono limit zapytań. Proszę zwolnić tempo wysyłania wiadomości.",
        suggestion: "Poczekaj minutę przed następną próbą",
        retryAfter: 60,
        timestamp: new Date().toISOString()
      });
    }
    
    // Błąd 401/403 - problemy z autoryzacją
    if (error.message && (error.message.includes('401') || error.message.includes('403'))) {
      return res.status(401).json({ 
        error: "Błąd autoryzacji",
        message: "Problem z kluczem API. Skontaktuj się z administratorem.",
        timestamp: new Date().toISOString()
      });
    }
    
    // Błąd 400 - nieprawidłowe żądanie
    if (error.message && error.message.includes('400')) {
      return res.status(400).json({ 
        error: "Nieprawidłowe żądanie",
        message: "Wiadomość zawiera nieprawidłowe dane lub jest zbyt długa.",
        suggestion: "Spróbuj skrócić wiadomość lub zmienić jej format",
        timestamp: new Date().toISOString()
      });
    }
    
    // Timeout
    if (error.message && error.message.toLowerCase().includes('timeout')) {
      return res.status(504).json({ 
        error: "Przekroczono limit czasu",
        message: "Odpowiedź AI trwała zbyt długo. Spróbuj z krótszą wiadomością.",
        suggestion: "Podziel długie pytanie na mniejsze części",
        timestamp: new Date().toISOString()
      });
    }
    
    // Problemy z siecią
    if (error.message && (error.message.includes('ECONNREFUSED') || error.message.includes('ENOTFOUND'))) {
      return res.status(502).json({ 
        error: "Błąd połączenia",
        message: "Nie można połączyć się z serwerem AI. Problem może być tymczasowy.",
        suggestion: "Spróbuj ponownie za kilka minut",
        timestamp: new Date().toISOString()
      });
    }
    
    // Domyślny błąd - ale bardziej przyjazny
    res.status(500).json({ 
      error: "Błąd serwera",
      message: "Wystąpił nieoczekiwany błąd podczas przetwarzania wiadomości.",
      suggestion: "Spróbuj ponownie lub skontaktuj się z pomocą techniczną",
      debugInfo: process.env.NODE_ENV === 'development' ? error.message : undefined,
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/health
router.get("/health", (_req, res) => {
  res.json({ 
    status: "OK", 
    message: "Serwer działa poprawnie",
    timestamp: new Date().toISOString() 
  });
});

module.exports = router;