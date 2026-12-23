import crypto from 'node:crypto';
import express from 'express';
import type { Response } from 'express';
import { requireAuth, requireRole } from '../auth.ts';
import type { AuthenticatedRequest } from '../auth.ts';
import {
  addChatMessagesForFarmer,
  addFarmerMyCrop,
  addNotificationIfNotDuplicate,
  addScanHistoryRecord,
  addSellProfitHistoryRecord,
  clearChatHistoryForFarmer,
  deleteFarmerMyCrop,
  findFarmerMyCropById,
  findUserById,
  getChatHistoryForFarmer,
  getCropCatalogById,
  getFarmerDashboardCollections,
  getNotificationsForFarmer,
  getScanHistoryForFarmer,
  getSellProfitHistoryForFarmer,
  getUnreadNotificationCount,
  listCropCatalog,
  listMyCropsForFarmer,
  markAllNotificationsRead,
  markNotificationRead,
  toPublicUser,
  updateFarmerMyCrop,
  updateUserCoordinates,
  upsertPushSubscription,
} from '../db.ts';
import {
  analyzePlantImage,
  askFarmingAssistant,
  extractWeatherPlace,
  detectFarmerQuestionLanguage,
  generateSpeechAudio,
  getBestTimeToSowAdvice,
  getSellingAndProfitAdvice,
  getSpaceGrowingPlan,
  transcribeAndDetectLanguage,
} from '../gemini.ts';
import {
  checkForecastAlertsForFarmer,
  ensureVapidConfigured,
  sendPushToFarmer,
} from '../notifications.ts';
import {
  getDetailedMandiPricesForFarmer,
  getSavedLatestPricesSummary,
} from '../prices.ts';
import { getRealWeatherForFarmer, getWeatherForPlace } from '../weather.ts';
import { listFertilizers } from '../db.ts';
import { suggestFertilizers } from '../fertilizerCatalog.ts';
import { storeImage } from '../cloudinary.ts';
import { speakWithLive } from '../liveSpeech.ts';
import type { CropSeason, CropVarietyEntry, LanguageCode, SellProfitCosts, SpaceType, WeatherSnapshot } from '../types.ts';

function parseDataUrlImage(dataUrl: unknown): { mimeType: string; base64: string; cleanUrl: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64 = match[2];
  // Cap decoded payload to ~6MB
  if (base64.length > 8_500_000) return null;
  return {
    mimeType,
    base64,
    cleanUrl: `data:${mimeType};base64,${base64}`,
  };
}

function resolveLanguage(value: unknown, fallback: LanguageCode): LanguageCode {
  if (value === 'te' || value === 'en' || value === 'hi') {
    return value;
  }
  return fallback;
}

export function createFarmerRouter(): express.Router {
  const router = express.Router();

  router.use(requireAuth, requireRole('farmer'));

  router.get('/dashboard', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const lang = resolveLanguage(req.query.lang, user.preferredLanguage);
    const collections = getFarmerDashboardCollections(user);

    try {
      const weather = await getRealWeatherForFarmer(user, lang);
      const priceSummary = getSavedLatestPricesSummary();
      if (getNotificationsForFarmer(user.id).length === 0) {
        await checkForecastAlertsForFarmer(user);
      }
      const unreadCount = getUnreadNotificationCount(user.id);
      res.json({
        weather,
        crops: collections.crops,
        myCrops: listMyCropsForFarmer(user.id),
        alerts: collections.alerts,
        marketPrices: priceSummary.marketPrices,
        pricesAreSampleData: priceSummary.isSampleData,
        unreadCount,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not fetch live weather forecast.';
      res.status(502).json({ error: message });
    }
  });

  router.get('/crops', (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const data = getFarmerDashboardCollections(user);
    res.json({ crops: data.crops });
  });

  // Fertilizer & plant-care catalog (name, price, photo) - cached by the app for offline use
  router.get('/fertilizers', (_req: AuthenticatedRequest, res: Response) => {
    res.json({ fertilizers: listFertilizers() });
  });

  // Crop Guide Catalog
  router.get('/crop-guide', (req: AuthenticatedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const seasonRaw = typeof req.query.season === 'string' ? req.query.season.trim() : 'all';
    const seasonFilter: CropSeason | null =
      seasonRaw === 'summer' || seasonRaw === 'monsoon' || seasonRaw === 'winter'
        ? seasonRaw
        : null;

    let items = listCropCatalog();
    if (seasonFilter) {
      items = items.filter(
        (item) =>
          item.season === seasonFilter ||
          (Array.isArray(item.seasons) && item.seasons.includes(seasonFilter))
      );
    }
    if (q) {
      items = items.filter(
        (item) =>
          item.name.en.toLowerCase().includes(q) ||
          item.name.te.toLowerCase().includes(q) ||
          item.name.hi.toLowerCase().includes(q) ||
          item.slug.includes(q)
      );
    }
    res.json({ crops: items });
  });

  router.get('/crop-guide/:id', (req: AuthenticatedRequest, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const crop = getCropCatalogById(id);
    if (!crop) {
      res.status(404).json({ error: 'Crop guide not found.' });
      return;
    }
    res.json({ crop });
  });

  // Gemini "How to grow in my space" step-by-step plan
  router.post('/ai/space-plan', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const cropId = typeof body.cropId === 'string' ? body.cropId.trim() : '';
    const rawSpace = typeof body.spaceType === 'string' ? body.spaceType.trim() : '';
    const spaceType: SpaceType | null =
      rawSpace === 'terrace' || rawSpace === 'balcony' || rawSpace === 'small_field'
        ? rawSpace
        : null;

    if (!cropId || !spaceType) {
      res.status(400).json({ error: 'Valid cropId and spaceType are required.' });
      return;
    }

    const crop = getCropCatalogById(cropId);
    if (!crop) {
      res.status(404).json({ error: 'Crop guide not found.' });
      return;
    }

    const language = resolveLanguage(body.language, user.preferredLanguage);
    try {
      const plan = await getSpaceGrowingPlan({
        crop,
        spaceType,
        location: user.location || 'India',
        language,
      });
      const fertilizers = suggestFertilizers(listFertilizers(), { cropSlug: crop.slug, text: `${plan.fertilizer} ${crop.fertilizer.en}`, stage: 'growing' }, language);
      res.json({ plan, fertilizers });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not generate growing plan right now.';
      res.status(502).json({ error: message });
    }
  });

  // Farmer My Crops Tracker & Reminders
  router.get('/my-crops', (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    res.json({ myCrops: listMyCropsForFarmer(req.authUser.id) });
  });

  router.post('/my-crops', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const cropGuideId = typeof body.cropGuideId === 'string' ? body.cropGuideId.trim() : '';
    const sowingDateRaw = typeof body.sowingDate === 'string' ? body.sowingDate.trim() : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    const sowingDate = /^\d{4}-\d{2}-\d{2}$/.test(sowingDateRaw)
      ? sowingDateRaw
      : new Date().toISOString().slice(0, 10);

    const guideItem = getCropCatalogById(cropGuideId);
    if (!guideItem) {
      res.status(404).json({ error: 'Selected crop not found in catalog.' });
      return;
    }

    const record = await addFarmerMyCrop({
      farmerId: user.id,
      guideItem,
      sowingDate,
      notes,
    });
    res.status(201).json({ myCrop: record });
  });

  router.patch('/my-crops/:id', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const existing = findFarmerMyCropById(user.id, id);
    if (!existing) {
      res.status(404).json({ error: 'Tracked crop not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const lang = resolveLanguage(body.language, user.preferredLanguage);
    const nextWatering =
      typeof body.wateringReminderEnabled === 'boolean' ? body.wateringReminderEnabled : undefined;
    const nextFertilizer =
      typeof body.fertilizerReminderEnabled === 'boolean'
        ? body.fertilizerReminderEnabled
        : undefined;

    // Varieties shown to buyers: [{ id?, name, landAcres?, quantity?, unit }]
    let varieties: CropVarietyEntry[] | undefined;
    if (body.varieties !== undefined) {
      if (!Array.isArray(body.varieties) || body.varieties.length > 20) {
        res.status(400).json({ error: 'Too many varieties.' });
        return;
      }
      const amount = (value: unknown, max: number): number | undefined | 'invalid' => {
        if (value === undefined || value === null || value === '') return undefined;
        const n = typeof value === 'string' ? Number(value) : value;
        if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > max) return 'invalid';
        return Math.round(n * 100) / 100;
      };
      varieties = [];
      for (const raw of body.varieties as Array<Record<string, unknown>>) {
        const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 60) : '';
        const landAcres = amount(raw?.landAcres, 100_000);
        const quantity = amount(raw?.quantity, 10_000_000);
        if (landAcres === 'invalid' || quantity === 'invalid') {
          res.status(400).json({ error: 'Enter a valid land size and quantity.' });
          return;
        }
        // A row with nothing in it is dropped.
        if (!name && landAcres === undefined && quantity === undefined) continue;
        const unit = raw?.unit === 'kg' || raw?.unit === 'ton' ? raw.unit : 'quintal';
        varieties.push({
          id: typeof raw?.id === 'string' && raw.id.startsWith('variety-') ? raw.id : `variety-${crypto.randomUUID()}`,
          name,
          ...(landAcres !== undefined ? { landAcres } : {}),
          ...(quantity !== undefined ? { quantity } : {}),
          unit,
        });
      }
    }

    const updated = await updateFarmerMyCrop({
      farmerId: user.id,
      id,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
      sowingDate: typeof body.sowingDate === 'string' ? body.sowingDate : undefined,
      wateringReminderEnabled: nextWatering,
      fertilizerReminderEnabled: nextFertilizer,
      varieties,
      availableForSale: typeof body.availableForSale === 'boolean' ? body.availableForSale : undefined,
    });

    if (!updated) {
      res.status(404).json({ error: 'Tracked crop not found.' });
      return;
    }

    let notificationCreated = false;
    if (nextWatering === true && !existing.wateringReminderEnabled) {
      await createCropCareNotification(user.id, updated.cropName[lang] || updated.cropName.en, 'watering', lang);
      notificationCreated = true;
    }
    if (nextFertilizer === true && !existing.fertilizerReminderEnabled) {
      await createCropCareNotification(user.id, updated.cropName[lang] || updated.cropName.en, 'fertilizer', lang);
      notificationCreated = true;
    }

    res.json({ myCrop: updated, notificationCreated });
  });

  router.post('/my-crops/:id/remind', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const existing = findFarmerMyCropById(user.id, id);
    if (!existing) {
      res.status(404).json({ error: 'Tracked crop not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const kind = body.kind === 'fertilizer' ? 'fertilizer' : 'watering';
    const lang = resolveLanguage(body.language, user.preferredLanguage);
    const cropLabel = existing.cropName[lang] || existing.cropName.en;

    const notif = await createCropCareNotification(user.id, cropLabel, kind, lang);
    const now = new Date().toISOString();
    const updated = await updateFarmerMyCrop({
      farmerId: user.id,
      id,
      wateringReminderEnabled: kind === 'watering' ? true : existing.wateringReminderEnabled,
      fertilizerReminderEnabled: kind === 'fertilizer' ? true : existing.fertilizerReminderEnabled,
      lastWateringRemindedAt: kind === 'watering' ? now : undefined,
      lastFertilizerRemindedAt: kind === 'fertilizer' ? now : undefined,
    });

    res.status(201).json({
      myCrop: updated,
      notification: notif,
      unreadCount: getUnreadNotificationCount(user.id),
    });
  });

  router.delete('/my-crops/:id', async (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const deleted = await deleteFarmerMyCrop(req.authUser.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Tracked crop not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/prices', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const lang = resolveLanguage(req.query.lang, user.preferredLanguage);
    const cropQuery = typeof req.query.crop === 'string' ? req.query.crop.trim() : undefined;
    const marketName = typeof req.query.market === 'string' ? req.query.market.trim() : undefined;

    try {
      const detail = await getDetailedMandiPricesForFarmer(user, {
        cropQuery,
        marketName,
        language: lang,
      });
      const summary = getSavedLatestPricesSummary();
      res.json({
        detail,
        marketPrices: summary.marketPrices,
        isSampleData: detail.isSampleData,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not fetch market prices.';
      res.status(502).json({ error: message });
    }
  });

  router.get('/weather', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const lang = resolveLanguage(req.query.lang, user.preferredLanguage);
    const queryText = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 80) : '');
    // ?place=Guntur&district=&state=Andhra Pradesh: weather for a place the farmer named.
    const place = queryText(req.query.place);
    try {
      if (place) {
        const weather = await getWeatherForPlace(
          { place, district: queryText(req.query.district) || undefined, state: queryText(req.query.state) || undefined },
          lang
        );
        if (!weather) {
          res.status(404).json({ error: `place_not_found: could not find "${place}". Ask the farmer for the nearest town or district.` });
          return;
        }
        res.json({ weather });
        return;
      }
      const weather = await getRealWeatherForFarmer(user, lang);
      res.json({ weather });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not fetch live weather forecast.';
      res.status(502).json({ error: message });
    }
  });

  router.patch('/location', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const lat = Number(body.latitude);
    const lon = Number(body.longitude);
    const label = typeof body.location === 'string' ? body.location.trim() : undefined;

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
      return;
    }

    const updated = await updateUserCoordinates(user.id, lat, lon, label);
    if (!updated) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const lang = resolveLanguage(body.language, updated.preferredLanguage);
    try {
      const weather = await getRealWeatherForFarmer(updated, lang);
      res.json({ user: toPublicUser(updated), weather });
    } catch {
      res.json({ user: toPublicUser(updated) });
    }
  });

  // Best Time to Sow (Gemini + real 7-day Open-Meteo forecast)
  router.post('/ai/sow-advice', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const crop = typeof body.crop === 'string' ? body.crop.trim() : '';
    if (crop.length < 2 || crop.length > 60) {
      res.status(400).json({ error: 'Please select or enter a valid crop name.' });
      return;
    }

    const lang = resolveLanguage(body.language, user.preferredLanguage);
    const currentMonth = new Date().toLocaleString('en-US', {
      month: 'long',
      year: 'numeric',
    });

    try {
      const weather = await getRealWeatherForFarmer(user, lang);
      const advice = await getBestTimeToSowAdvice({
        crop,
        location: weather.location,
        currentMonth,
        forecast: weather.dailyForecast,
        language: lang,
      });
      const fertilizers = suggestFertilizers(listFertilizers(), { text: `${crop} ${advice.risks.join(' ')}`, cropSlug: crop.toLowerCase(), stage: 'sowing' }, lang);
      res.json({ advice, weather, fertilizers });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not generate sowing advice right now.';
      res.status(502).json({ error: message });
    }
  });

  // Notifications
  router.get('/notifications', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    let notifications = getNotificationsForFarmer(user.id);
    if (notifications.length === 0) {
      try {
        await checkForecastAlertsForFarmer(user);
        notifications = getNotificationsForFarmer(user.id);
      } catch {
        // Return whatever notifications exist
      }
    }

    res.json({
      notifications,
      unreadCount: getUnreadNotificationCount(user.id),
    });
  });

  router.get('/notifications/unread-count', (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    res.json({ unreadCount: getUnreadNotificationCount(req.authUser.id) });
  });

  router.patch('/notifications/:id/read', async (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const updated = await markNotificationRead(req.authUser.id, id);
    if (!updated) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({
      read: true,
      unreadCount: getUnreadNotificationCount(req.authUser.id),
    });
  });

  router.post('/notifications/read-all', async (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    await markAllNotificationsRead(req.authUser.id);
    res.json({ unreadCount: 0 });
  });

  // Web Push endpoints
  router.get('/push/vapid-key', async (_req: AuthenticatedRequest, res: Response) => {
    const publicKey = await ensureVapidConfigured();
    res.json({ publicKey });
  });

  router.post('/push/subscribe', async (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const keys = body.keys as Record<string, unknown> | undefined;
    const p256dh = typeof keys?.p256dh === 'string' ? keys.p256dh.trim() : '';
    const auth = typeof keys?.auth === 'string' ? keys.auth.trim() : '';

    let validUrl = false;
    try {
      const parsed = new URL(endpoint);
      validUrl = parsed.protocol === 'https:';
    } catch {
      validUrl = false;
    }

    if (!validUrl || !p256dh || !auth) {
      res.status(400).json({ error: 'Invalid push subscription payload.' });
      return;
    }

    await upsertPushSubscription({
      farmerId: req.authUser.id,
      endpoint,
      keys: { p256dh, auth },
    });
    res.status(201).json({ subscribed: true });
  });

  // Scan history list
  router.get('/scans', (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const scans = getScanHistoryForFarmer(req.authUser.id);
    res.json({ scans });
  });

  // Server-side Gemini Vision Plant Scan
  router.post('/ai/scan', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const parsedImage = parseDataUrlImage(body.imageDataUrl);
    if (!parsedImage) {
      res.status(400).json({
        error: 'Please upload a valid JPEG, PNG, or WebP plant photo under 6MB.',
      });
      return;
    }

    const language = resolveLanguage(body.language, user.preferredLanguage);

    // Photo upload (Cloudinary) runs while the AI looks at the plant: no extra waiting.
    const storedImage = storeImage(parsedImage.cleanUrl, 'scans');
    try {
      const result = await analyzePlantImage({
        imageBase64: parsedImage.base64,
        mimeType: parsedImage.mimeType,
        language,
      });

      let savedRecord = null;
      if (result.isPlantClear) {
        savedRecord = await addScanHistoryRecord({
          farmerId: user.id,
          language,
          imageDataUrl: await storedImage,
          result,
        });
      }

      const fertilizers = result.isPlantClear
        ? suggestFertilizers(
            listFertilizers(),
            {
              text: [result.problem, result.cause, ...result.organic_treatment].join(' '),
              problemCategory: result.problemCategory,
              cropSlug: result.crop.toLowerCase().trim(),
            },
            language
          )
        : [];
      res.json({ result, savedRecord, fertilizers });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to analyze plant image with Gemini AI.';
      res.status(502).json({ error: message });
    }
  });

  // Chat history list & clear
  router.get('/chat', (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const messages = getChatHistoryForFarmer(req.authUser.id);
    res.json({ messages });
  });

  router.delete('/chat', async (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    await clearChatHistoryForFarmer(req.authUser.id);
    res.json({ cleared: true });
  });

  // Server-side Gemini Text Assistant
  router.post('/ai/transcribe', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
    if (!audioBase64 || !mimeType) {
      res.status(400).json({ error: 'Recorded audio and MIME type are required.' });
      return;
    }
    if (audioBase64.length > 13_000_000) {
      res.status(413).json({ error: 'Recorded audio is too large.' });
      return;
    }

    try {
      const result = await transcribeAndDetectLanguage({ audioBase64, mimeType });
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not transcribe the recorded speech.';
      res.status(502).json({ error: message });
    }
  });

  router.post('/ai/ask', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > 2000) {
      res.status(400).json({ error: 'Please enter a valid question under 2000 characters.' });
      return;
    }

    const language = resolveLanguage(body.language, detectFarmerQuestionLanguage(question));
    const recentChat = getChatHistoryForFarmer(user.id);
    const parsedImage =
      typeof body.imageDataUrl === 'string' ? parseDataUrlImage(body.imageDataUrl) : null;
    // A weather question about a named place ("Guntur lo repu vana padutunda?") is
    // answered for that place; otherwise the farmer's own location is used.
    const [askedPlace, farmWeather] = await Promise.all([
      extractWeatherPlace({ question, recentChat }),
      getRealWeatherForFarmer(user, language).catch((weatherError) => {
        console.warn('[KISAN WEATHER CONTEXT]', weatherError);
        return undefined;
      }),
    ]);
    let currentWeather: WeatherSnapshot | undefined = farmWeather;
    let weatherIsForAskedPlace = false;
    let weatherPlaceNotFound: string | undefined;
    if (askedPlace) {
      try {
        const placeWeather = await getWeatherForPlace(askedPlace, language);
        if (placeWeather) {
          currentWeather = placeWeather;
          weatherIsForAskedPlace = true;
        } else {
          weatherPlaceNotFound = askedPlace.place;
        }
      } catch (weatherError) {
        console.warn('[KISAN PLACE WEATHER]', weatherError);
        weatherPlaceNotFound = askedPlace.place;
      }
    }

    try {
      const answer = await askFarmingAssistant({
        question,
        language,
        farmerName: user.name,
        farmerLocation: user.location || 'India',
        farmerCrops: [],
        recentChat,
        imageBase64: parsedImage?.base64,
        mimeType: parsedImage?.mimeType,
        weather: currentWeather,
        weatherIsForAskedPlace,
        weatherPlaceNotFound,
      });

      const messages = await addChatMessagesForFarmer(user.id, [
        {
          role: 'user',
          text: question,
          language,
          imageDataUrl: parsedImage?.cleanUrl,
        },
        {
          role: 'assistant',
          text: answer,
          language,
        },
      ]);

      res.json({
        userMessage: messages[0],
        assistantMessage: messages[1],
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not generate an answer right now.';
      res.status(502).json({ error: message });
    }
  });

  // Spoken weather alert / notification (Gemini Live voice, cached per text).
  router.post('/ai/alert-voice', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 2000) {
      res.status(400).json({ error: 'Alert text is required (max 2000 characters).' });
      return;
    }
    try {
      res.json(await speakWithLive(text, resolveLanguage(body.language, user.preferredLanguage)));
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Could not generate the voice alert.' });
    }
  });

  // Gemini Text-to-Speech API
  router.post('/ai/speech', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;

    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const text = typeof body.text === 'string' ? body.text.trim() : '';

    if (!text) {
      res.status(400).json({ error: 'Text is required for speech generation.' });
      return;
    }

    if (text.length > 5000) {
      res.status(400).json({ error: 'Text is too long for speech generation.' });
      return;
    }

    const language = resolveLanguage(body.language, user.preferredLanguage);
    console.info('[UrbanKisan TTS] Route request', {
      authenticatedRole: req.authUser?.role,
      requestedLanguage: language,
      textLength: text.length,
    });

    try {
      const audio = await generateSpeechAudio(text, language);
      res.json(audio);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate speech audio.';
      if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(message)) {
        // TTS quota used up: read it with the Gemini Live voice instead.
        try {
          res.json(await speakWithLive(text, language));
          return;
        } catch (liveErr) {
          console.error('[UrbanKisan TTS] Live voice fallback failed:', liveErr);
        }
        res.status(429).json({
          error: 'Gemini Telugu/Hindi/English voice quota is exhausted. The answer is still available as text. Enable billing or wait for the Gemini quota to reset, then use Play again.',
        });
        return;
      }
      res.status(502).json({ error: message });
    }
  });

  // Sell & Profit Calculation History
  router.get('/sell-profit/history', (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const history = getSellProfitHistoryForFarmer(req.authUser.id);
    res.json({ history });
  });

  router.post('/sell-profit/history', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const parsed = parseSellProfitPayload(req.body, user.preferredLanguage, user.location);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const saved = await addSellProfitHistoryRecord({
      farmerId: user.id,
      ...parsed.data,
    });
    res.status(201).json({ record: saved });
  });

  // Server-side Gemini Selling & Profit Advice
  router.post('/ai/sell-advice', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Farmer profile not found' });
      return;
    }
    const parsed = parseSellProfitPayload(req.body, user.preferredLanguage, user.location);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    try {
      const advice = await getSellingAndProfitAdvice(parsed.data);
      const saved = await addSellProfitHistoryRecord({
        farmerId: user.id,
        ...parsed.data,
        advice,
      });
      res.json({ advice, savedRecord: saved });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not generate selling advice.';
      res.status(502).json({ error: message });
    }
  });

  return router;
}

function toSafeMoney(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(10_000_000, Math.round(n * 100) / 100);
}

function parseSellProfitPayload(
  rawBody: unknown,
  fallbackLang: LanguageCode,
  fallbackLocation: string
):
  | {
      ok: true;
      data: {
        crop: string;
        quantityKg: number;
        pricePerKg: number;
        costs: SellProfitCosts;
        totalCost: number;
        expectedIncome: number;
        netProfit: number;
        location: string;
        marketName: string;
        priceTrend: 'rising' | 'falling' | 'stable';
        language: LanguageCode;
      };
    }
  | { ok: false; error: string } {
  const body = (rawBody || {}) as Record<string, unknown>;
  const crop = typeof body.crop === 'string' ? body.crop.trim() : '';
  const quantityKg = Number(body.quantityKg);
  const pricePerKg = Number(body.pricePerKg);

  if (crop.length < 2 || crop.length > 60) {
    return { ok: false, error: 'Please select or enter a valid crop name.' };
  }
  if (!Number.isFinite(quantityKg) || quantityKg <= 0 || quantityKg > 100_000) {
    return { ok: false, error: 'Please enter a harvest quantity greater than 0 kg.' };
  }
  if (!Number.isFinite(pricePerKg) || pricePerKg <= 0 || pricePerKg > 50_000) {
    return { ok: false, error: 'Please enter a valid market price per kg.' };
  }

  const rawCosts = (body.costs || {}) as Record<string, unknown>;
  const costs: SellProfitCosts = {
    seed: toSafeMoney(rawCosts.seed),
    fertilizer: toSafeMoney(rawCosts.fertilizer),
    labour: toSafeMoney(rawCosts.labour),
    transport: toSafeMoney(rawCosts.transport),
    other: toSafeMoney(rawCosts.other),
  };

  const totalCost = Math.round(
    (costs.seed + costs.fertilizer + costs.labour + costs.transport + costs.other) * 100
  ) / 100;
  const expectedIncome = Math.round(quantityKg * pricePerKg * 100) / 100;
  const netProfit = Math.round((expectedIncome - totalCost) * 100) / 100;

  const marketName =
    typeof body.marketName === 'string' && body.marketName.trim()
      ? body.marketName.trim().slice(0, 80)
      : 'Local Mandi';

  const priceTrend =
    body.priceTrend === 'rising' || body.priceTrend === 'falling' || body.priceTrend === 'stable'
      ? body.priceTrend
      : 'stable';

  const language = resolveLanguage(body.language, fallbackLang);

  return {
    ok: true,
    data: {
      crop,
      quantityKg,
      pricePerKg,
      costs,
      totalCost,
      expectedIncome,
      netProfit,
      location: fallbackLocation || 'India',
      marketName,
      priceTrend,
      language,
    },
  };
}

async function createCropCareNotification(
  farmerId: string,
  cropLabel: string,
  kind: 'watering' | 'fertilizer',
  lang: LanguageCode
) {
  let title = '';
  let message = '';

  if (kind === 'watering') {
    if (lang === 'te') {
      title = `${cropLabel} – నీరు పోసే రిమైండర్`;
      message = `మీ ${cropLabel} పంటకు ఉదయం నీరు పోసి, కుండీ డ్రైనేజీ సరిగా ఉందో చూడండి.`;
    } else if (lang === 'hi') {
      title = `${cropLabel} – पानी देने की याद`;
      message = `अपनी ${cropLabel} फसल को सुबह पानी दें और गमले की जल निकासी जांचें।`;
    } else {
      title = `${cropLabel} – Watering Reminder`;
      message = `Water your ${cropLabel} gently at the root zone this morning and check pot drainage.`;
    }
  } else {
    if (lang === 'te') {
      title = `${cropLabel} – ఎరువు వేసే రిమైండర్`;
      message = `మీ ${cropLabel} పంటకు వర్మీకంపోస్ట్ లేదా సేంద్రీయ ఎరువు వేసే సమయం అయింది.`;
    } else if (lang === 'hi') {
      title = `${cropLabel} – खाद डालने की याद`;
      message = `आपकी ${cropLabel} फसल को वर्मीकम्पोस्ट या जैविक खाद देने का समय है।`;
    } else {
      title = `${cropLabel} – Fertilizer Reminder`;
      message = `Feed your ${cropLabel} with 2 handfuls of vermicompost or organic compost tea today.`;
    }
  }

  const created = await addNotificationIfNotDuplicate({
    farmerId,
    type: kind,
    title,
    message,
  });

  if (created) {
    await sendPushToFarmer(farmerId, {
      title: created.title,
      body: created.message,
      url: '/notifications',
    });
  }

  return created;
}
