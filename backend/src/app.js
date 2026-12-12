const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
dotenv.config(); // Charge le .env du dossier courant (backend/)
dotenv.config({ path: __dirname + '/../../.env' }); // Fallback vers le root

const usersRouter = require('./routes/users');
const productsRouter = require('./routes/products');
const categoriesRouter = require('./routes/categories');
const analyticsRouter = require('./routes/analytics');
const cartsRouter = require('./routes/carts');
const contactsRouter = require('./routes/contacts');
const adminRouter = require('./routes/admin');
const adminUsersRouter = require('./routes/adminUsers');
const adminRolesRouter = require('./routes/adminRoles');
const ordersRouter = require('./routes/orders');
const adminOrdersRouter = require('./routes/adminOrders');
const adminCartsRouter = require('./routes/adminCarts');
const adminClientsRouter = require('./routes/adminClients');
const clientsRouter = require('./routes/clients');
const adminStockMovementsRouter = require('./routes/adminStockMovements');
const adminRapportsRouter = require('./routes/adminRapports');
const adminServicesRouter = require('./routes/adminServices');
const adminDepensesRouter = require('./routes/adminDepenses');
const adminAgentRouter    = require('./routes/adminAgent');
const adminInvoicesRouter = require('./routes/adminInvoices');
const funnelsRouter = require('./routes/funnels');
const adminFunnelsRouter = require('./routes/adminFunnels');
const { expireReservations } = require('./services/funnelService');
const adminWhatsappRouter = require('./routes/adminWhatsapp');
const adminImmoRouter = require('./routes/adminImmo');
const adminMobileRouter = require('./routes/adminMobile');
const adminDemandesRouter = require('./routes/adminDemandes');
const adminEquipeRouter = require('./routes/adminEquipe');
const appDownloadRouter = require('./routes/appDownload');
const adminRhRouter = require('./routes/adminRh');
const adminAchatsRouter = require('./routes/adminAchats');
const portailRouter = require('./routes/portail');
const { runDailyHr } = require('./services/hr/hrService');
const { runAutomation: runImmoAutomation } = require('./services/immo/immoService');
const { runAchatsAlerts } = require('./services/achats/alertsService');
const whatsappService = require('./services/whatsappService');
const { sendDailyBusinessReport } = require('./services/dailyBusinessReport');
const uploadsRouter = require('./routes/uploads');

const cron = require('node-cron');
const { generateAndSendDailyReport } = require('./services/dailyReportService');

const app = express();
const PORT = process.env.PORT || 4000;

// small performance improvements
const compression = require('compression');

app.use(compression());

// ── Sécurité : headers HTTP ──────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false, // géré côté frontend
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Derrière nginx : sans ça, req.ip vaut 127.0.0.1 pour tout le monde et
// tous les visiteurs/employés partagent le même compteur de rate limit.
app.set('trust proxy', 1);

// ── Rate limiting global (toutes les routes API) ─────────────────────────────
// Utilisateur connecté : compteur par session (un bureau derrière une même box
// ne se bloque pas mutuellement). Visiteur anonyme : compteur par IP.
const bearerToken = (req) => {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
};
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: (req) => (bearerToken(req) ? 3000 : 600),
  keyGenerator: (req) => {
    const token = bearerToken(req);
    return token
      ? 'sess:' + crypto.createHash('sha256').update(token).digest('hex')
      : 'ip:' + req.ip;
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de requêtes, réessayez dans quelques minutes.' },
  skip: (req) => process.env.NODE_ENV !== 'production' && (req.ip === '127.0.0.1' || req.ip === '::1'),
});
app.use('/api/', globalLimiter);

// ── Rate limiting strict pour login / register ───────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.' },
  keyGenerator: (req) => req.ip + ':' + (req.body?.email || ''),
});
app.use('/api/users/login', authLimiter);
app.use('/api/users/register', authLimiter);

// CORS configuration
// Support a single FRONTEND_ORIGIN or a comma-separated FRONTEND_ORIGINS env var.
// If none provided, default to allowing all origins (development convenience).
const rawOrigins = process.env.FRONTEND_ORIGINS || process.env.FRONTEND_ORIGIN || 'https://realtechprint.com';
const allowedOrigins = rawOrigins
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
// Accepter aussi la variante www / sans www de chaque origine : le site répond sur les deux,
// et Safari (Mac/iPhone) ouvre souvent www.realtechprint.com, ce qui bloquait la connexion.
for (const o of [...allowedOrigins]) {
  try {
    const u = new URL(o);
    if (u.hostname === 'localhost' || /^[\d.]+$/.test(u.hostname)) continue;
    u.hostname = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
    const variant = u.origin;
    if (!allowedOrigins.includes(variant)) allowedOrigins.push(variant);
  } catch (e) {
    // origine mal formée : ignorée
  }
}

const corsOptions = {
  // handle preflight success status for older browsers
  optionsSuccessStatus: 200,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
  origin: (origin, callback) => {
    // allow requests with no origin (like mobile apps or curl)
    if (!origin) return callback(null, true);
    // Autoriser localhost sur n'importe quel port (Vite change de port si 8080 est pris).
    // Sans risque en prod : seul le navigateur de la machine du développeur est concerné.
    try {
      const host = new URL(origin).hostname;
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return callback(null, true);
      }
    } catch (e) {
      // if origin is not a valid URL, fall through to configured allowlist
    }

    // if no specific origins configured, allow all
    if (allowedOrigins.length === 0) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    const err = new Error('CORS_NOT_ALLOWED');
    err.origin = origin;
    err.allowed = allowedOrigins;
    return callback(err);
  },
};

app.use((req, res, next) => {
  // quick debug header when CORS blocked externally
  res.setHeader('X-App-Server', 'realtech-backend');
  next();
});

app.use(cors(corsOptions));

app.get('/', (req, res) => res.json({ ok: true, message: 'Backend API for Site Web RealTech' }));

app.use('/api/users', usersRouter);
app.use('/api/uploads', uploadsRouter);
app.use('/api/products', productsRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/analytics', analyticsRouter);
// legacy/fallback path used by frontend
app.use('/api/analytics_visits', analyticsRouter);
app.use('/api/carts', cartsRouter);
app.use('/api/contacts', contactsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/admin/users', adminUsersRouter);
app.use('/api/admin/roles', adminRolesRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/admin/orders', adminOrdersRouter);
app.use('/api/admin/carts', adminCartsRouter);
app.use('/api/admin/clients', adminClientsRouter);
app.use('/api/clients', clientsRouter);
app.use('/api/admin/stock-mouvements', adminStockMovementsRouter);
app.use('/api/admin/rapports', adminRapportsRouter);
app.use('/api/admin/services', adminServicesRouter);
app.use('/api/admin/depenses', adminDepensesRouter);
app.use('/api/admin/agent',   adminAgentRouter);
app.use('/api/admin/invoices', adminInvoicesRouter);
app.use('/api/funnels', funnelsRouter);
app.use('/api/admin/funnels', adminFunnelsRouter);
app.use('/api/admin/whatsapp', adminWhatsappRouter);
app.use('/api/admin/immo', adminImmoRouter);
app.use('/api/admin/mobile', adminMobileRouter);
app.use('/api/admin/rh', adminRhRouter);
app.use('/api/admin/achats', adminAchatsRouter);
app.use('/api/admin/demandes', adminDemandesRouter);
app.use('/api/admin/equipe', adminEquipeRouter);
app.use('/api/app', appDownloadRouter);
app.use('/api/portail', portailRouter);

// ─── Rapport journalier automatique à 22h00 ────────────────────────────────
// Route manuelle pour forcer le rapport (admin ou employé ; l'envoi part toujours vers l'adresse configurée)
const adminOrEmployeeAuth = require('./middleware/adminOrEmployeeAuth');
app.post('/api/admin/rapport-journalier/envoyer', adminOrEmployeeAuth, async (req, res) => {
  try {
    const date = req.body.date || null; // optionnel: YYYY-MM-DD
    const result = await generateAndSendDailyReport(date);
    res.json(result);
  } catch (err) {
    console.error('[DailyReport] Erreur manuelle:', err);
    res.status(500).json({ error: err.message });
  }
});

// Cron : chaque jour à 22h00 (heure serveur)
// 22 h : « Point du jour » en PDF sur WhatsApp (session émulée, Admin › WhatsApp).
// Si WhatsApp n'est pas connecté, repli sur l'ancien rapport Excel envoyé via n8n.
cron.schedule('0 22 * * *', async () => {
  try {
    const r = await sendDailyBusinessReport();
    if (r.ok || r.skipped) return;
    console.warn('[PointDuJour] Repli sur le rapport Excel via n8n :', r.error);
  } catch (err) {
    console.error('[PointDuJour] Erreur cron 22h00 :', err);
  }
  try {
    await generateAndSendDailyReport();
  } catch (err) {
    console.error('[DailyReport] Erreur cron 22h00:', err);
  }
}, { timezone: 'Africa/Dakar' });

console.log('[DailyReport] Cron planifié à 22h00 (Africa/Dakar)');

// Funnels promo : réservations non payées expirées toutes les 5 minutes (stock libéré, relance)
cron.schedule('*/5 * * * *', async () => {
  try {
    await expireReservations();
  } catch (err) {
    // Table absente tant que la migration n'est pas passée : on ne bloque pas le serveur
    if (err.code !== '42P01') console.error('[Funnel] Expiration des réservations :', err.message);
  }
});

// Immobilier Al Bouraq : toutes les heures (prolongation des baux, retards,
// factures envoyées sur WhatsApp à partir de l'heure choisie, relances, reçus en échec)
cron.schedule('5 * * * *', async () => {
  try {
    const r = await runImmoAutomation();
    if (r && (r.invoices?.sent || r.reminders?.sent || r.receipts_retried)) console.log('[Immo] Automatisation :', JSON.stringify(r));
  } catch (err) {
    // Tables absentes tant que la migration 20261206_immobilier.sql n'est pas passée
    if (err.code !== '42P01') console.error('[Immo] Automatisation :', err.message);
  }
}, { timezone: 'Africa/Dakar' });

// RH : chaque matin à 6 h, contrats arrivés à échéance et alertes de fin de contrat
cron.schedule('0 6 * * *', async () => {
  const r = await runDailyHr();
  if (r && (r.ended || r.alerted)) console.log('[RH] Tâche quotidienne :', JSON.stringify(r));
}, { timezone: 'Africa/Dakar' });

// Achats : chaque matin à 8 h, livraisons en retard, échéances fournisseurs, ruptures
cron.schedule('0 8 * * *', async () => {
  const r = await runAchatsAlerts();
  if (r && (r.late || r.due || r.stock)) console.log('[Achats] Alertes :', JSON.stringify(r));
}, { timezone: 'Africa/Dakar' });

app.use((err, req, res, next) => {
  if (err.message === 'CORS_NOT_ALLOWED') {
    console.error(`[CORS] Origine refusée: ${err.origin} (autorisées: ${(err.allowed || []).join(', ')})`);
    return res.status(403).json({ error: `Origine non autorisée par CORS: ${err.origin}` });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  // Reprend la session WhatsApp déjà appairée (rapport de 22 h)
  if (process.env.WHATSAPP_DISABLED !== '1') whatsappService.autoStart();
});
