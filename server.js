// server.js - czysta wersja bez problemów TLS
require("dotenv").config();
const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3001;

// NIE UŻYWAJ tego w produkcji - usuń jeśli masz!
// process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

// Podstawowa konfiguracja CORS
const corsOptions = {
  origin: function(origin, callback) {
    const allowedOrigins = [
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:5173',
      'https://ep-03.onrender.com'
    ];
    
    // Pozwól na requesty bez origin (np. Postman)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      console.log('Blocked origin:', origin);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  optionsSuccessStatus: 200
};

// Aplikuj CORS
app.use(cors(corsOptions));

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});

// Routes - upewnij się że pliki istnieją!
try {
  const chatRoutes = require("./routes/chat");
  app.use("/api", chatRoutes);
  console.log('✅ Chat routes loaded');
} catch (err) {
  console.error('❌ Error loading chat routes:', err.message);
}

try {
  const deployRoutes = require("./routes/deploy");
  app.use("/api", deployRoutes);
  console.log('✅ Deploy routes loaded');
} catch (err) {
  console.error('❌ Error loading deploy routes:', err.message);
}

try {
  const googleAdsRoutes = require("./routes/googleAds");
  app.use("/api/google-ads", googleAdsRoutes);
  console.log('✅ Google Ads routes loaded');
} catch (err) {
  console.error('❌ Error loading Google Ads routes:', err.message);
}

// Root endpoint
app.get("/", (req, res) => {
  res.json({
    message: "API is running",
    version: "1.0.0",
    endpoints: [
      "GET /health",
      "POST /api/chat",
      "GET /api/google-ads"
    ]
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not Found',
    path: req.path,
    timestamp: new Date().toISOString()
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Error:', err.stack);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error',
    timestamp: new Date().toISOString()
  });
});

// Start server
const server = app.listen(PORT, () => {
  console.log(`
========================================
🚀 Server is running
📍 Port: ${PORT}
🌍 Environment: ${process.env.NODE_ENV || 'development'}
🕐 Started: ${new Date().toISOString()}
========================================
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Received SIGTERM, shutting down gracefully...');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

module.exports = app;