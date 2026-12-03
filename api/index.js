'use strict';

// Vercel Serverless Function giriş noktası (`npm run build` çıktısını kullanır; zero SQLite / Gateway).
const { vercelApp } = require('../dist/web/vercelApp');

module.exports = vercelApp;
