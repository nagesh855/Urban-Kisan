import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AdminAnalyticsData,
  AdminFarmerDetailRow,
  AdminPriceEntry,
  AlertRecord,
  ChatMessageRecord,
  CropGuideItem,
  CropRecord,
  CropSeason,
  DatabaseSchema,
  FarmerMyCropRecord,
  LanguageCode,
  LocalizedString,
  NotificationRecord,
  NotificationType,
  PublicUser,
  PushSubscriptionRecord,
  ScanHistoryRecord,
  SellProfitHistoryRecord,
  UserRecord,
  UserRole,
  VapidKeysRecord,
  BuyerType,
  ConversationRecord,
  CropVarietyEntry,
  DirectMessageRecord,
  MarketFarmerListing,
} from './types.ts';
import { createSeedCropCatalog } from './cropCatalogSeed.ts';
import { createSeedFertilizers } from './fertilizerCatalog.ts';
import type { FertilizerProduct } from './types.ts';

// DATA_DIR lets hosting put the database on a persistent disk (and tests use a copy).
const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR?.trim() || 'data');
const DB_FILE = path.join(DATA_DIR, 'urbankisan.json');

let memoryDb: DatabaseSchema | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function toCropSlug(crop: string): string {
  return crop
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const KNOWN_CROP_KEYS: Record<string, string> = {
  tomato: 'cropTomato',
  spinach: 'cropSpinach',
  palak: 'cropSpinach',
  'green-chilli': 'cropChilli',
  chilli: 'cropChilli',
  coriander: 'cropCoriander',
  okra: 'cropOkra',
  bhindi: 'cropOkra',
  onion: 'cropOnion',
  brinjal: 'sowCropBrinjal',
  mint: 'sowCropMint',
  fenugreek: 'sowCropMethi',
  methi: 'sowCropMethi',
  'ridge-gourd': 'sowCropRidgeGourd',
};

function resolveKnownCropKey(crop: string): string | undefined {
  const slug = toCropSlug(crop);
  if (KNOWN_CROP_KEYS[slug]) return KNOWN_CROP_KEYS[slug];
  for (const [k, key] of Object.entries(KNOWN_CROP_KEYS)) {
    if (slug.includes(k)) return key;
  }
  return undefined;
}

function createSeedVegetablePrices(): AdminPriceEntry[] {
  const today = new Date().toISOString().slice(0, 10);
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);
  const now = new Date().toISOString();

  const rows: Array<{
    crop: string;
    cropKey?: string;
    market: string;
    min: number;
    max: number;
    modal: number;
    date: string;
  }> = [
    { crop: 'Tomato', cropKey: 'cropTomato', market: 'Bowenpally Mandi', min: 36, max: 48, modal: 42, date: today },
    { crop: 'Onion', cropKey: 'cropOnion', market: 'Gudimalkapur Mandi', min: 30, max: 40, modal: 35, date: today },
    { crop: 'Potato', market: 'Bowenpally Mandi', min: 26, max: 34, modal: 30, date: today },
    { crop: 'Spinach (Palak)', cropKey: 'cropSpinach', market: 'Erragadda Rythu Bazaar', min: 28, max: 40, modal: 34, date: today },
    { crop: 'Green Chilli', cropKey: 'cropChilli', market: 'Gudimalkapur Mandi', min: 76, max: 96, modal: 88, date: today },
    { crop: 'Coriander', cropKey: 'cropCoriander', market: 'Erragadda Rythu Bazaar', min: 52, max: 72, modal: 60, date: today },
    { crop: 'Okra (Bhindi)', cropKey: 'cropOkra', market: 'Bowenpally Mandi', min: 44, max: 58, modal: 52, date: today },
    { crop: 'Brinjal', cropKey: 'sowCropBrinjal', market: 'Gudimalkapur Mandi', min: 32, max: 44, modal: 38, date: today },
    { crop: 'Cauliflower', market: 'Azadpur Mandi', min: 35, max: 50, modal: 42, date: today },
    { crop: 'Cabbage', market: 'Bowenpally Mandi', min: 22, max: 32, modal: 28, date: today },
    { crop: 'Carrot', market: 'Koyambedu Market', min: 42, max: 58, modal: 50, date: today },
    { crop: 'French Beans', market: 'KR Market', min: 58, max: 78, modal: 68, date: today },
    { crop: 'Bottle Gourd', market: 'Erragadda Rythu Bazaar', min: 24, max: 34, modal: 28, date: yesterday },
    { crop: 'Ridge Gourd', cropKey: 'sowCropRidgeGourd', market: 'Bowenpally Mandi', min: 36, max: 48, modal: 42, date: today },
    { crop: 'Bitter Gourd', market: 'Gudimalkapur Mandi', min: 45, max: 60, modal: 52, date: today },
    { crop: 'Cucumber', market: 'Gultekdi Market Yard', min: 26, max: 38, modal: 32, date: today },
    { crop: 'Capsicum', market: 'KR Market', min: 56, max: 76, modal: 66, date: today },
    { crop: 'Fenugreek (Methi)', cropKey: 'sowCropMethi', market: 'Gultekdi Market Yard', min: 38, max: 52, modal: 45, date: yesterday },
    { crop: 'Radish', market: 'Azadpur Mandi', min: 20, max: 30, modal: 25, date: today },
    { crop: 'Mint (Pudina)', cropKey: 'sowCropMint', market: 'Erragadda Rythu Bazaar', min: 45, max: 65, modal: 55, date: today },
  ];

  return rows.map((row, idx) => ({
    id: `price-seed-${idx + 1}`,
    crop: row.crop,
    cropSlug: toCropSlug(row.crop),
    cropKey: row.cropKey,
    market: row.market,
    minPricePerKg: row.min,
    maxPricePerKg: row.max,
    modalPricePerKg: row.modal,
    date: row.date,
    isSampleData: true,
    updatedAt: now,
  }));
}

function createInitialSeedData(): DatabaseSchema {
  const now = new Date().toISOString();
  return {
    users: [
      {
        id: 'farmer-seed-1',
        role: 'farmer',
        name: 'Lakshmi Devi',
        identifier: '9848011223',
        displayIdentifier: '+91 98480 11223',
        location: 'Madhapur, Hyderabad',
        preferredLanguage: 'te',
        passwordHash: '',
        isPlaceholder: true,
        createdAt: now,
      },
      {
        id: 'farmer-seed-2',
        role: 'farmer',
        name: 'Rajesh Sharma',
        identifier: '9811244556',
        displayIdentifier: '+91 98112 44556',
        location: 'Dwarka, New Delhi',
        preferredLanguage: 'hi',
        passwordHash: '',
        isPlaceholder: true,
        createdAt: now,
      },
      {
        id: 'farmer-seed-3',
        role: 'farmer',
        name: 'Anitha Reddy',
        identifier: 'anitha.terrace@example.in',
        displayIdentifier: 'anitha.terrace@example.in',
        location: 'Jubilee Hills, Hyderabad',
        preferredLanguage: 'en',
        passwordHash: '',
        isPlaceholder: true,
        createdAt: now,
      },
      {
        id: 'farmer-seed-4',
        role: 'farmer',
        name: 'Suresh Kulkarni',
        identifier: '9765088321',
        displayIdentifier: '+91 97650 88321',
        location: 'Kothrud, Pune',
        preferredLanguage: 'hi',
        passwordHash: '',
        isPlaceholder: true,
        createdAt: now,
      },
    ],
    crops: [
      {
        id: 'crop-1',
        farmerId: 'farmer-seed-1',
        farmerName: 'Lakshmi Devi',
        nameKey: 'cropTomato',
        variety: 'Arka Vikas',
        containerType: '12-inch Terracotta Pot',
        plantedDaysAgo: 38,
        stageKey: 'flowering',
        healthStatus: 'healthy',
        nextActionKey: 'actionWaterMorning',
        imageUrl: '/src/assets/images/crop_tomato_vine_1796722817961.jpg',
      },
      {
        id: 'crop-2',
        farmerId: 'farmer-seed-1',
        farmerName: 'Lakshmi Devi',
        nameKey: 'cropSpinach',
        variety: 'All Green Palak',
        containerType: 'Cocopeat Grow Bag',
        plantedDaysAgo: 22,
        stageKey: 'harvest',
        healthStatus: 'healthy',
        nextActionKey: 'actionHarvestLeaves',
        imageUrl: '/src/assets/images/crop_leafy_greens_1796722820764.jpg',
      },
      {
        id: 'crop-3',
        farmerId: 'farmer-seed-2',
        farmerName: 'Rajesh Sharma',
        nameKey: 'cropChilli',
        variety: 'Guntur Sannam',
        containerType: '14-inch HDPE Bag',
        plantedDaysAgo: 45,
        stageKey: 'growing',
        healthStatus: 'attention',
        nextActionKey: 'actionNeemSpray',
      },
      {
        id: 'crop-4',
        farmerId: 'farmer-seed-3',
        farmerName: 'Anitha Reddy',
        nameKey: 'cropCoriander',
        variety: 'Hybrid Dhania',
        containerType: 'Balcony Planter Box',
        plantedDaysAgo: 16,
        stageKey: 'growing',
        healthStatus: 'healthy',
        nextActionKey: 'actionKeepShade',
        imageUrl: '/src/assets/images/crop_leafy_greens_1796722820764.jpg',
      },
      {
        id: 'crop-5',
        farmerId: 'farmer-seed-4',
        farmerName: 'Suresh Kulkarni',
        nameKey: 'cropOkra',
        variety: 'Arka Anamika',
        containerType: '15-inch Drum Pot',
        plantedDaysAgo: 29,
        stageKey: 'flowering',
        healthStatus: 'healthy',
        nextActionKey: 'actionAddCompost',
      },
    ],
    cropCatalog: createSeedCropCatalog(),
    myCrops: [],
    alerts: [
      {
        id: 'alert-1',
        severity: 'warning',
        titleKey: 'alertAphidsTitle',
        messageKey: 'alertAphidsMsg',
        timeAgoKey: 'timeTwoHoursAgo',
      },
      {
        id: 'alert-2',
        severity: 'urgent',
        titleKey: 'alertHeatTitle',
        messageKey: 'alertHeatMsg',
        timeAgoKey: 'timeTodayMorning',
      },
      {
        id: 'alert-3',
        severity: 'info',
        titleKey: 'alertPriceTitle',
        messageKey: 'alertPriceMsg',
        timeAgoKey: 'timeYesterday',
      },
    ],
    priceEntries: createSeedVegetablePrices(),
    scanHistory: [],
    chatHistory: [],
    notifications: [],
    pushSubscriptions: [],
    sellProfitHistory: [],
    fertilizers: createSeedFertilizers(),
    conversations: [],
    directMessages: [],
  };
}

/** Older crops kept one land / quantity value: it becomes the crop's first variety. */
function migrateMyCropVarieties(crop: FarmerMyCropRecord): FarmerMyCropRecord {
  if (crop.varieties || (crop.quantity === undefined && crop.landAcres === undefined)) return crop;
  const { landAcres, quantity, quantityUnit, ...rest } = crop;
  return {
    ...rest,
    varieties: [{ id: `variety-${crypto.randomUUID()}`, name: '', landAcres, quantity, unit: quantityUnit || 'quintal' }],
  };
}

function loadDbFromDisk(): DatabaseSchema {
  if (memoryDb) return memoryDb;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const seed = createInitialSeedData();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    memoryDb = seed;
    return memoryDb;
  }

  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const seed = createInitialSeedData();
    const needsCatalogSeed =
      !Array.isArray(parsed.cropCatalog) || parsed.cropCatalog.length === 0;
    memoryDb = {
      users: Array.isArray(parsed.users) ? parsed.users : seed.users,
      crops: Array.isArray(parsed.crops) ? parsed.crops : seed.crops,
      cropCatalog: needsCatalogSeed ? seed.cropCatalog : (parsed.cropCatalog as CropGuideItem[]),
      myCrops: Array.isArray(parsed.myCrops) ? parsed.myCrops.map(migrateMyCropVarieties) : [],
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : seed.alerts,
      priceEntries:
        Array.isArray(parsed.priceEntries) && parsed.priceEntries.length > 0
          ? parsed.priceEntries
          : seed.priceEntries,
      scanHistory: Array.isArray(parsed.scanHistory) ? parsed.scanHistory : [],
      chatHistory: Array.isArray(parsed.chatHistory) ? parsed.chatHistory : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      pushSubscriptions: Array.isArray(parsed.pushSubscriptions)
        ? parsed.pushSubscriptions
        : [],
      sellProfitHistory: Array.isArray(parsed.sellProfitHistory)
        ? parsed.sellProfitHistory
        : [],
      fertilizers:
        Array.isArray(parsed.fertilizers) && parsed.fertilizers.length > 0
          ? parsed.fertilizers
          : seed.fertilizers,
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      directMessages: Array.isArray(parsed.directMessages) ? parsed.directMessages : [],
      vapidKeys: parsed.vapidKeys,
    };
    if (needsCatalogSeed || !Array.isArray(parsed.fertilizers) || parsed.fertilizers.length === 0) {
      fs.writeFileSync(DB_FILE, JSON.stringify(memoryDb, null, 2), 'utf-8');
    }
    return memoryDb;
  } catch {
    const seed = createInitialSeedData();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    memoryDb = seed;
    return memoryDb;
  }
}

async function persistDb(db: DatabaseSchema): Promise<void> {
  memoryDb = db;
  writeQueue = writeQueue.then(async () => {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tempPath = `${DB_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(db), 'utf-8');
    await fs.promises.rename(tempPath, DB_FILE);
  });
  return writeQueue;
}

export function normalizeIdentifier(input: string): string {
  const trimmed = input.trim();
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return trimmed.toLowerCase();
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    role: user.role,
    name: user.name,
    identifier: user.displayIdentifier || user.identifier,
    location: user.location,
    latitude: user.latitude,
    longitude: user.longitude,
    preferredLanguage: user.preferredLanguage,
    isBlocked: Boolean(user.isBlocked),
    createdAt: user.createdAt,
    ...(user.role === 'buyer' ? { businessName: user.businessName || '', buyerType: user.buyerType || 'buyer' } : {}),
  };
}

export function initDatabase(): void {
  loadDbFromDisk();
}

export function findUserByIdentifier(identifier: string, role?: UserRole): UserRecord | undefined {
  const db = loadDbFromDisk();
  const normalized = normalizeIdentifier(identifier);
  return db.users.find((u) => {
    const matchesId = u.identifier === normalized;
    const matchesRole = role ? u.role === role : true;
    return matchesId && matchesRole;
  });
}

export function findUserById(id: string): UserRecord | undefined {
  const db = loadDbFromDisk();
  return db.users.find((u) => u.id === id);
}

export function getAdminRecord(): UserRecord | undefined {
  const db = loadDbFromDisk();
  return db.users.find((u) => u.role === 'admin');
}

export async function upsertAdminRecord(params: {
  name: string;
  email: string;
  passwordHash: string;
}): Promise<UserRecord> {
  const db = loadDbFromDisk();
  const normalized = normalizeIdentifier(params.email);
  const existingIndex = db.users.findIndex((u) => u.role === 'admin');
  const record: UserRecord = {
    id: existingIndex >= 0 ? db.users[existingIndex].id : 'admin-root',
    role: 'admin',
    name: params.name,
    identifier: normalized,
    displayIdentifier: params.email.trim(),
    location: 'UrbanKisan HQ',
    preferredLanguage: existingIndex >= 0 ? db.users[existingIndex].preferredLanguage : 'en',
    passwordHash: params.passwordHash,
    isPlaceholder: false,
    createdAt: existingIndex >= 0 ? db.users[existingIndex].createdAt : new Date().toISOString(),
  };

  if (existingIndex >= 0) {
    db.users[existingIndex] = record;
  } else {
    db.users.push(record);
  }

  await persistDb(db);
  return record;
}

export async function createFarmer(params: {
  name: string;
  identifier: string;
  passwordHash: string;
  location: string;
  preferredLanguage: LanguageCode;
  latitude?: number;
  longitude?: number;
}): Promise<UserRecord> {
  const db = loadDbFromDisk();
  const normalized = normalizeIdentifier(params.identifier);
  const newUser: UserRecord = {
    id: `farmer-${crypto.randomUUID()}`,
    role: 'farmer',
    name: params.name.trim(),
    identifier: normalized,
    displayIdentifier: params.identifier.trim(),
    location: params.location.trim(),
    ...(params.latitude !== undefined && params.longitude !== undefined
      ? { latitude: params.latitude, longitude: params.longitude }
      : {}),
    preferredLanguage: params.preferredLanguage,
    passwordHash: params.passwordHash,
    isPlaceholder: false,
    createdAt: new Date().toISOString(),
  };

  db.users.unshift(newUser);

  // Add 2 starter balcony crops so a newly registered farmer immediately sees rich My Crops data
  db.crops.unshift(
    {
      id: `crop-${crypto.randomUUID()}`,
      farmerId: newUser.id,
      farmerName: newUser.name,
      nameKey: 'cropTomato',
      variety: 'Arka Vikas',
      containerType: '12-inch Terracotta Pot',
      plantedDaysAgo: 28,
      stageKey: 'flowering',
      healthStatus: 'healthy',
      nextActionKey: 'actionWaterMorning',
      imageUrl: '/src/assets/images/crop_tomato_vine_1796722817961.jpg',
    },
    {
      id: `crop-${crypto.randomUUID()}`,
      farmerId: newUser.id,
      farmerName: newUser.name,
      nameKey: 'cropSpinach',
      variety: 'All Green Palak',
      containerType: 'Cocopeat Grow Bag',
      plantedDaysAgo: 18,
      stageKey: 'growing',
      healthStatus: 'healthy',
      nextActionKey: 'actionHarvestLeaves',
      imageUrl: '/src/assets/images/crop_leafy_greens_1796722820764.jpg',
    }
  );

  await persistDb(db);
  return newUser;
}

/** A crop buyer, agriculture trader or middleman account (phone + OTP login, like farmers). */
export async function createBuyer(params: {
  name: string;
  identifier: string;
  location: string;
  preferredLanguage: LanguageCode;
  businessName: string;
  buyerType: BuyerType;
  latitude?: number;
  longitude?: number;
}): Promise<UserRecord> {
  const db = loadDbFromDisk();
  const newUser: UserRecord = {
    id: `buyer-${crypto.randomUUID()}`,
    role: 'buyer',
    name: params.name.trim(),
    identifier: normalizeIdentifier(params.identifier),
    displayIdentifier: params.identifier.trim(),
    location: params.location.trim(),
    ...(params.latitude !== undefined && params.longitude !== undefined
      ? { latitude: params.latitude, longitude: params.longitude }
      : {}),
    preferredLanguage: params.preferredLanguage,
    passwordHash: '',
    isPlaceholder: false,
    createdAt: new Date().toISOString(),
    businessName: params.businessName.trim(),
    buyerType: params.buyerType,
  };
  db.users.unshift(newUser);
  await persistDb(db);
  return newUser;
}

/**
 * Puts a farmer back after the server lost its data file (Render's free plan wipes the
 * disk on every restart), using the profile saved inside their login token. Keeps the
 * same id so the farmer stays logged in. Returns the existing record if there is one.
 */
export function restoreFarmerFromToken(profile: {
  id: string;
  name: string;
  identifier: string;
  location: string;
  preferredLanguage: LanguageCode;
  /** 'buyer' for buyer / trader accounts; farmer when missing (older tokens). */
  role?: 'farmer' | 'buyer';
  businessName?: string;
  buyerType?: BuyerType;
}): UserRecord {
  const db = loadDbFromDisk();
  const role = profile.role === 'buyer' ? 'buyer' : 'farmer';
  const normalized = normalizeIdentifier(profile.identifier);
  const existing = db.users.find((u) => u.id === profile.id) || db.users.find((u) => u.role === role && u.identifier === normalized);
  if (existing) return existing;
  const restored: UserRecord = {
    id: profile.id,
    role,
    name: profile.name,
    identifier: normalized,
    displayIdentifier: profile.identifier,
    location: profile.location,
    preferredLanguage: profile.preferredLanguage,
    passwordHash: '',
    isPlaceholder: false,
    createdAt: new Date().toISOString(),
    ...(role === 'buyer' ? { businessName: profile.businessName || '', buyerType: profile.buyerType || 'buyer' } : {}),
  };
  db.users.unshift(restored);
  void persistDb(db);
  return restored;
}

export async function updateUserLanguage(userId: string, language: LanguageCode): Promise<UserRecord | undefined> {
  const db = loadDbFromDisk();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return undefined;
  user.preferredLanguage = language;
  await persistDb(db);
  return user;
}

export async function updateUserCoordinates(
  userId: string,
  latitude: number,
  longitude: number,
  locationLabel?: string
): Promise<UserRecord | undefined> {
  const db = loadDbFromDisk();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return undefined;
  user.latitude = latitude;
  user.longitude = longitude;
  if (locationLabel && locationLabel.trim()) {
    user.location = locationLabel.trim();
  }
  await persistDb(db);
  return user;
}

export function listAllFarmerUsers(): UserRecord[] {
  const db = loadDbFromDisk();
  return db.users.filter((u) => u.role === 'farmer');
}

export function getFarmerDashboardCollections(user: UserRecord): {
  crops: CropRecord[];
  alerts: AlertRecord[];
} {
  const db = loadDbFromDisk();
  const userCrops = db.crops.filter((c) => c.farmerId === user.id);
  const crops = userCrops.length > 0 ? userCrops : db.crops.slice(0, 3);

  return {
    crops,
    alerts: db.alerts,
  };
}

export function getAdminOverviewData(): {
  farmers: Array<PublicUser & { cropCount: number; isPlaceholder: boolean; isBlocked: boolean }>;
  crops: CropRecord[];
  catalogCount: number;
} {
  const db = loadDbFromDisk();
  const farmers = db.users
    .filter((u) => u.role === 'farmer')
    .map((u) => ({
      ...toPublicUser(u),
      cropCount:
        db.crops.filter((c) => c.farmerId === u.id).length +
        db.myCrops.filter((m) => m.farmerId === u.id).length,
      isPlaceholder: Boolean(u.isPlaceholder),
      isBlocked: Boolean(u.isBlocked),
    }));

  return {
    farmers,
    crops: db.crops,
    catalogCount: db.cropCatalog.length,
  };
}

export function getScanHistoryForFarmer(farmerId: string): ScanHistoryRecord[] {
  const db = loadDbFromDisk();
  return db.scanHistory
    .filter((item) => item.farmerId === farmerId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function addScanHistoryRecord(
  record: Omit<ScanHistoryRecord, 'id' | 'createdAt'>
): Promise<ScanHistoryRecord> {
  const db = loadDbFromDisk();
  const entry: ScanHistoryRecord = {
    id: `scan-${crypto.randomUUID()}`,
    createdAt: new Date().toISOString(),
    ...record,
  };
  db.scanHistory.unshift(entry);

  // Keep up to 20 most recent scans per farmer to keep JSON store compact
  let farmerCount = 0;
  db.scanHistory = db.scanHistory.filter((item) => {
    if (item.farmerId !== record.farmerId) return true;
    farmerCount += 1;
    return farmerCount <= 20;
  });

  await persistDb(db);
  return entry;
}

export function getChatHistoryForFarmer(farmerId: string): ChatMessageRecord[] {
  const db = loadDbFromDisk();
  return db.chatHistory
    .filter((item) => item.farmerId === farmerId)
    .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
}

export async function addChatMessagesForFarmer(
  farmerId: string,
  items: Array<Omit<ChatMessageRecord, 'id' | 'farmerId' | 'createdAt'>>
): Promise<ChatMessageRecord[]> {
  const db = loadDbFromDisk();
  const baseTime = Date.now();
  const created: ChatMessageRecord[] = items.map((item, idx) => ({
    id: `msg-${crypto.randomUUID()}`,
    farmerId,
    createdAt: new Date(baseTime + idx).toISOString(),
    ...item,
  }));

  db.chatHistory.push(...created);

  // Keep latest 60 messages per farmer
  const farmerMsgs = db.chatHistory.filter((m) => m.farmerId === farmerId);
  if (farmerMsgs.length > 60) {
    const removeIds = new Set(farmerMsgs.slice(0, farmerMsgs.length - 60).map((m) => m.id));
    db.chatHistory = db.chatHistory.filter((m) => !removeIds.has(m.id));
  }

  await persistDb(db);
  return created;
}

export async function clearChatHistoryForFarmer(farmerId: string): Promise<void> {
  const db = loadDbFromDisk();
  db.chatHistory = db.chatHistory.filter((m) => m.farmerId !== farmerId);
  await persistDb(db);
}

export function getNotificationsForFarmer(farmerId: string): NotificationRecord[] {
  const db = loadDbFromDisk();
  return db.notifications
    .filter((n) => n.farmerId === farmerId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function getUnreadNotificationCount(farmerId: string): number {
  const db = loadDbFromDisk();
  return db.notifications.filter((n) => n.farmerId === farmerId && !n.read).length;
}

export async function addNotificationIfNotDuplicate(params: {
  farmerId: string;
  type: NotificationType;
  title: string;
  message: string;
  dedupeKey?: string;
}): Promise<NotificationRecord | null> {
  const db = loadDbFromDisk();
  if (
    params.dedupeKey &&
    db.notifications.some((n) => n.dedupeKey === params.dedupeKey)
  ) {
    return null;
  }

  const entry: NotificationRecord = {
    id: `notif-${crypto.randomUUID()}`,
    farmerId: params.farmerId,
    type: params.type,
    title: params.title,
    message: params.message,
    read: false,
    createdAt: new Date().toISOString(),
    dedupeKey: params.dedupeKey,
  };
  db.notifications.unshift(entry);

  // Keep latest 50 notifications per farmer
  let count = 0;
  db.notifications = db.notifications.filter((n) => {
    if (n.farmerId !== params.farmerId) return true;
    count += 1;
    return count <= 50;
  });

  await persistDb(db);
  return entry;
}

export async function markNotificationRead(
  farmerId: string,
  notificationId: string
): Promise<boolean> {
  const db = loadDbFromDisk();
  const target = db.notifications.find(
    (n) => n.id === notificationId && n.farmerId === farmerId
  );
  if (!target) return false;
  target.read = true;
  await persistDb(db);
  return true;
}

export async function markAllNotificationsRead(farmerId: string): Promise<void> {
  const db = loadDbFromDisk();
  let changed = false;
  for (const item of db.notifications) {
    if (item.farmerId === farmerId && !item.read) {
      item.read = true;
      changed = true;
    }
  }
  if (changed) {
    await persistDb(db);
  }
}

export function getStoredVapidKeys(): VapidKeysRecord | undefined {
  const db = loadDbFromDisk();
  return db.vapidKeys;
}

export async function saveVapidKeys(keys: VapidKeysRecord): Promise<void> {
  const db = loadDbFromDisk();
  db.vapidKeys = keys;
  await persistDb(db);
}

export function getPushSubscriptionsForFarmer(
  farmerId: string
): PushSubscriptionRecord[] {
  const db = loadDbFromDisk();
  return db.pushSubscriptions.filter((s) => s.farmerId === farmerId);
}

export async function upsertPushSubscription(params: {
  farmerId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): Promise<PushSubscriptionRecord> {
  const db = loadDbFromDisk();
  const existing = db.pushSubscriptions.find(
    (s) => s.farmerId === params.farmerId && s.endpoint === params.endpoint
  );
  if (existing) {
    existing.keys = params.keys;
    await persistDb(db);
    return existing;
  }
  const created: PushSubscriptionRecord = {
    id: `push-${crypto.randomUUID()}`,
    farmerId: params.farmerId,
    endpoint: params.endpoint,
    keys: params.keys,
    createdAt: new Date().toISOString(),
  };
  db.pushSubscriptions.push(created);
  await persistDb(db);
  return created;
}

export async function removePushSubscriptionByEndpoint(endpoint: string): Promise<void> {
  const db = loadDbFromDisk();
  const before = db.pushSubscriptions.length;
  db.pushSubscriptions = db.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
  if (db.pushSubscriptions.length !== before) {
    await persistDb(db);
  }
}

export function getSellProfitHistoryForFarmer(farmerId: string): SellProfitHistoryRecord[] {
  const db = loadDbFromDisk();
  return db.sellProfitHistory
    .filter((item) => item.farmerId === farmerId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function addSellProfitHistoryRecord(
  record: Omit<SellProfitHistoryRecord, 'id' | 'createdAt'>
): Promise<SellProfitHistoryRecord> {
  const db = loadDbFromDisk();
  const entry: SellProfitHistoryRecord = {
    id: `sell-${crypto.randomUUID()}`,
    createdAt: new Date().toISOString(),
    ...record,
  };
  db.sellProfitHistory.unshift(entry);

  // Keep latest 30 calculations per farmer
  let farmerCount = 0;
  db.sellProfitHistory = db.sellProfitHistory.filter((item) => {
    if (item.farmerId !== record.farmerId) return true;
    farmerCount += 1;
    return farmerCount <= 30;
  });

  await persistDb(db);
  return entry;
}

export function listAllPriceEntries(): AdminPriceEntry[] {
  const db = loadDbFromDisk();
  return [...db.priceEntries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.crop.localeCompare(b.crop);
  });
}

export async function upsertAdminPriceEntry(params: {
  id?: string;
  crop: string;
  market: string;
  minPricePerKg: number;
  maxPricePerKg: number;
  modalPricePerKg: number;
  date: string;
}): Promise<AdminPriceEntry> {
  const db = loadDbFromDisk();
  const cleanCrop = params.crop.trim();
  const cleanMarket = params.market.trim();
  const cropSlug = toCropSlug(cleanCrop);
  const cropKey = resolveKnownCropKey(cleanCrop);
  const now = new Date().toISOString();

  const existingIndex = params.id
    ? db.priceEntries.findIndex((p) => p.id === params.id)
    : db.priceEntries.findIndex(
        (p) =>
          p.cropSlug === cropSlug &&
          p.market.toLowerCase() === cleanMarket.toLowerCase() &&
          p.date === params.date
      );

  const entry: AdminPriceEntry = {
    id: existingIndex >= 0 ? db.priceEntries[existingIndex].id : `price-${crypto.randomUUID()}`,
    crop: cleanCrop,
    cropSlug,
    cropKey,
    market: cleanMarket,
    minPricePerKg: params.minPricePerKg,
    maxPricePerKg: params.maxPricePerKg,
    modalPricePerKg: params.modalPricePerKg,
    date: params.date,
    isSampleData: false,
    updatedAt: now,
  };

  if (existingIndex >= 0) {
    db.priceEntries[existingIndex] = entry;
  } else {
    db.priceEntries.unshift(entry);
  }

  await persistDb(db);
  return entry;
}

export async function bulkUpsertAdminPriceEntries(
  items: Array<{
    crop: string;
    market: string;
    minPricePerKg: number;
    maxPricePerKg: number;
    modalPricePerKg: number;
    date: string;
  }>
): Promise<{ addedOrUpdated: number; entries: AdminPriceEntry[] }> {
  const db = loadDbFromDisk();
  const now = new Date().toISOString();
  const updatedList: AdminPriceEntry[] = [];

  for (const item of items) {
    const cleanCrop = item.crop.trim();
    const cleanMarket = item.market.trim();
    const cropSlug = toCropSlug(cleanCrop);
    const cropKey = resolveKnownCropKey(cleanCrop);

    const existingIndex = db.priceEntries.findIndex(
      (p) =>
        p.cropSlug === cropSlug &&
        p.market.toLowerCase() === cleanMarket.toLowerCase() &&
        p.date === item.date
    );

    const entry: AdminPriceEntry = {
      id: existingIndex >= 0 ? db.priceEntries[existingIndex].id : `price-${crypto.randomUUID()}`,
      crop: cleanCrop,
      cropSlug,
      cropKey,
      market: cleanMarket,
      minPricePerKg: item.minPricePerKg,
      maxPricePerKg: item.maxPricePerKg,
      modalPricePerKg: item.modalPricePerKg,
      date: item.date,
      isSampleData: false,
      updatedAt: now,
    };

    if (existingIndex >= 0) {
      db.priceEntries[existingIndex] = entry;
    } else {
      db.priceEntries.unshift(entry);
    }
    updatedList.push(entry);
  }

  await persistDb(db);
  return { addedOrUpdated: updatedList.length, entries: updatedList };
}

export async function deleteAdminPriceEntry(id: string): Promise<boolean> {
  const db = loadDbFromDisk();
  const before = db.priceEntries.length;
  db.priceEntries = db.priceEntries.filter((p) => p.id !== id);
  if (db.priceEntries.length === before) return false;
  await persistDb(db);
  return true;
}

// ---------- Crop Guide Catalog ----------

export function listCropCatalog(): CropGuideItem[] {
  const db = loadDbFromDisk();
  return [...db.cropCatalog];
}

export function getCropCatalogById(id: string): CropGuideItem | undefined {
  const db = loadDbFromDisk();
  return db.cropCatalog.find((item) => item.id === id || item.slug === id);
}

export async function upsertAdminCropCatalogItem(params: {
  id?: string;
  season: CropSeason;
  seasons?: CropSeason[];
  iconKey?: string;
  imageUrl?: string;
  daysToHarvest: number;
  name: LocalizedString;
  sowingMonths: LocalizedString;
  spacing: LocalizedString;
  containerTips: LocalizedString;
  soil: LocalizedString;
  watering: LocalizedString;
  fertilizer: LocalizedString;
  pestsAndPrevention: LocalizedString;
}): Promise<CropGuideItem> {
  const db = loadDbFromDisk();
  const now = new Date().toISOString();
  const slug = toCropSlug(params.name.en) || `crop-${Date.now()}`;
  const existingIdx = params.id
    ? db.cropCatalog.findIndex((c) => c.id === params.id)
    : -1;

  const entry: CropGuideItem = {
    id: existingIdx >= 0 ? db.cropCatalog[existingIdx].id : `guide-${crypto.randomUUID()}`,
    slug,
    season: params.season,
    seasons:
      Array.isArray(params.seasons) && params.seasons.length > 0
        ? params.seasons
        : [params.season],
    iconKey: params.iconKey?.trim() || 'leafy',
    imageUrl: params.imageUrl?.trim() || undefined,
    daysToHarvest: Math.max(10, Math.min(365, Math.round(params.daysToHarvest))),
    name: params.name,
    sowingMonths: params.sowingMonths,
    spacing: params.spacing,
    containerTips: params.containerTips,
    soil: params.soil,
    watering: params.watering,
    fertilizer: params.fertilizer,
    pestsAndPrevention: params.pestsAndPrevention,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    db.cropCatalog[existingIdx] = entry;
  } else {
    db.cropCatalog.unshift(entry);
  }

  await persistDb(db);
  return entry;
}

export async function deleteAdminCropCatalogItem(id: string): Promise<boolean> {
  const db = loadDbFromDisk();
  const before = db.cropCatalog.length;
  db.cropCatalog = db.cropCatalog.filter((c) => c.id !== id);
  if (db.cropCatalog.length === before) return false;
  await persistDb(db);
  return true;
}

// ---------- Farmer My Crops Tracker ----------

export function computeDaysLeftToHarvest(sowingDate: string, daysToHarvest: number): number {
  const sownMs = Date.parse(`${sowingDate}T00:00:00Z`);
  if (!Number.isFinite(sownMs)) return daysToHarvest;
  const nowDay = new Date();
  const todayUtcMs = Date.UTC(
    nowDay.getUTCFullYear(),
    nowDay.getUTCMonth(),
    nowDay.getUTCDate()
  );
  const elapsedDays = Math.max(0, Math.floor((todayUtcMs - sownMs) / (24 * 60 * 60 * 1000)));
  return Math.max(0, daysToHarvest - elapsedDays);
}

export function listMyCropsForFarmer(farmerId: string): Array<
  FarmerMyCropRecord & { daysLeftToHarvest: number }
> {
  const db = loadDbFromDisk();
  return db.myCrops
    .filter((item) => item.farmerId === farmerId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((item) => ({
      ...item,
      daysLeftToHarvest: computeDaysLeftToHarvest(item.sowingDate, item.daysToHarvest),
    }));
}

export function findFarmerMyCropById(
  farmerId: string,
  id: string
): (FarmerMyCropRecord & { daysLeftToHarvest: number }) | undefined {
  const db = loadDbFromDisk();
  const item = db.myCrops.find((m) => m.id === id && m.farmerId === farmerId);
  if (!item) return undefined;
  return {
    ...item,
    daysLeftToHarvest: computeDaysLeftToHarvest(item.sowingDate, item.daysToHarvest),
  };
}

export async function addFarmerMyCrop(params: {
  farmerId: string;
  guideItem: CropGuideItem;
  sowingDate: string;
  notes?: string;
}): Promise<FarmerMyCropRecord & { daysLeftToHarvest: number }> {
  const db = loadDbFromDisk();
  const now = new Date().toISOString();
  const entry: FarmerMyCropRecord = {
    id: `mycrop-${crypto.randomUUID()}`,
    farmerId: params.farmerId,
    cropGuideId: params.guideItem.id,
    cropName: params.guideItem.name,
    season: params.guideItem.season,
    imageUrl: params.guideItem.imageUrl,
    iconKey: params.guideItem.iconKey,
    sowingDate: params.sowingDate,
    daysToHarvest: params.guideItem.daysToHarvest,
    notes: (params.notes || '').trim(),
    wateringReminderEnabled: true,
    fertilizerReminderEnabled: false,
    createdAt: now,
    updatedAt: now,
  };

  db.myCrops.unshift(entry);
  await persistDb(db);
  return {
    ...entry,
    daysLeftToHarvest: computeDaysLeftToHarvest(entry.sowingDate, entry.daysToHarvest),
  };
}

export async function updateFarmerMyCrop(params: {
  farmerId: string;
  id: string;
  notes?: string;
  sowingDate?: string;
  wateringReminderEnabled?: boolean;
  fertilizerReminderEnabled?: boolean;
  lastWateringRemindedAt?: string;
  lastFertilizerRemindedAt?: string;
  /** Replaces the whole variety list (shown to buyers). */
  varieties?: CropVarietyEntry[];
  availableForSale?: boolean;
}): Promise<(FarmerMyCropRecord & { daysLeftToHarvest: number }) | undefined> {
  const db = loadDbFromDisk();
  const target = db.myCrops.find((m) => m.id === params.id && m.farmerId === params.farmerId);
  if (!target) return undefined;

  if (typeof params.notes === 'string') {
    target.notes = params.notes.slice(0, 600);
  }
  if (typeof params.sowingDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.sowingDate)) {
    target.sowingDate = params.sowingDate;
  }
  if (typeof params.wateringReminderEnabled === 'boolean') {
    target.wateringReminderEnabled = params.wateringReminderEnabled;
  }
  if (typeof params.fertilizerReminderEnabled === 'boolean') {
    target.fertilizerReminderEnabled = params.fertilizerReminderEnabled;
  }
  if (typeof params.lastWateringRemindedAt === 'string') {
    target.lastWateringRemindedAt = params.lastWateringRemindedAt;
  }
  if (typeof params.lastFertilizerRemindedAt === 'string') {
    target.lastFertilizerRemindedAt = params.lastFertilizerRemindedAt;
  }
  if (params.varieties) target.varieties = params.varieties;
  if (typeof params.availableForSale === 'boolean') target.availableForSale = params.availableForSale;
  target.updatedAt = new Date().toISOString();

  await persistDb(db);
  return {
    ...target,
    daysLeftToHarvest: computeDaysLeftToHarvest(target.sowingDate, target.daysToHarvest),
  };
}

export async function deleteFarmerMyCrop(farmerId: string, id: string): Promise<boolean> {
  const db = loadDbFromDisk();
  const before = db.myCrops.length;
  db.myCrops = db.myCrops.filter((m) => !(m.id === id && m.farmerId === farmerId));
  if (db.myCrops.length === before) return false;
  await persistDb(db);
  return true;
}

// ---------- Buyer marketplace (crop buyers, traders, middlemen) ----------

const addDaysIso = (isoDate: string, days: number): string => {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
};

/**
 * Farmers and the crops they show to buyers (active farmers, crops not hidden), each crop
 * with its varieties and quantities. Farmers with quantities entered come first.
 */
export function listMarketFarmers(): MarketFarmerListing[] {
  const db = loadDbFromDisk();
  const byFarmer = new Map<string, MarketFarmerListing>();
  const farmers = new Map(
    db.users.filter((u) => u.role === 'farmer' && !u.isBlocked && !u.isPlaceholder).map((u) => [u.id, u])
  );
  for (const crop of db.myCrops) {
    const farmer = farmers.get(crop.farmerId);
    if (!farmer || crop.availableForSale === false) continue;
    const listing =
      byFarmer.get(farmer.id) ??
      byFarmer
        .set(farmer.id, {
          farmerId: farmer.id,
          farmerName: farmer.name,
          farmerLocation: farmer.location,
          latitude: farmer.latitude,
          longitude: farmer.longitude,
          crops: [],
        })
        .get(farmer.id)!;
    listing.crops.push({
      myCropId: crop.id,
      cropGuideId: crop.cropGuideId,
      cropName: crop.cropName,
      iconKey: crop.iconKey,
      imageUrl: crop.imageUrl,
      daysLeftToHarvest: computeDaysLeftToHarvest(crop.sowingDate, crop.daysToHarvest),
      expectedHarvestDate: addDaysIso(crop.sowingDate, crop.daysToHarvest),
      varieties: crop.varieties || [],
    });
  }
  const hasQuantity = (l: MarketFarmerListing) => l.crops.some((c) => c.varieties.some((v) => v.quantity !== undefined));
  return [...byFarmer.values()].sort((a, b) => Number(hasQuantity(b)) - Number(hasQuantity(a)));
}

// ---------- Buyer <-> farmer chat ----------

export function findConversationById(id: string): ConversationRecord | undefined {
  return loadDbFromDisk().conversations.find((c) => c.id === id);
}

/** The buyer's chat with this farmer, created on first use. */
export async function getOrCreateConversation(buyerId: string, farmerId: string): Promise<ConversationRecord> {
  const db = loadDbFromDisk();
  const existing = db.conversations.find((c) => c.buyerId === buyerId && c.farmerId === farmerId);
  if (existing) return existing;
  const now = new Date().toISOString();
  const record: ConversationRecord = { id: `conv-${crypto.randomUUID()}`, buyerId, farmerId, createdAt: now, lastMessageAt: now };
  db.conversations.unshift(record);
  await persistDb(db);
  return record;
}

const lastReadFor = (conversation: ConversationRecord, userId: string) =>
  (userId === conversation.buyerId ? conversation.buyerLastReadAt : conversation.farmerLastReadAt) || '';

function unreadIn(db: DatabaseSchema, conversation: ConversationRecord, userId: string): number {
  const lastRead = lastReadFor(conversation, userId);
  return db.directMessages.filter((m) => m.conversationId === conversation.id && m.senderId !== userId && m.createdAt > lastRead).length;
}

/** A user's chats, newest first, with the other person, last message and unread count. */
export function listConversationsForUser(userId: string): Array<{
  conversation: ConversationRecord;
  other: PublicUser | undefined;
  lastMessage: DirectMessageRecord | undefined;
  unread: number;
}> {
  const db = loadDbFromDisk();
  return db.conversations
    .filter((c) => c.buyerId === userId || c.farmerId === userId)
    .sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1))
    .map((conversation) => {
      const otherId = conversation.buyerId === userId ? conversation.farmerId : conversation.buyerId;
      const other = db.users.find((u) => u.id === otherId);
      let lastMessage: DirectMessageRecord | undefined;
      for (const m of db.directMessages) {
        if (m.conversationId === conversation.id && (!lastMessage || m.createdAt > lastMessage.createdAt)) lastMessage = m;
      }
      return { conversation, other: other ? toPublicUser(other) : undefined, lastMessage, unread: unreadIn(db, conversation, userId) };
    })
    // A chat opened but never used is not listed.
    .filter((row) => row.lastMessage);
}

export function getUnreadDirectMessageCount(userId: string): number {
  const db = loadDbFromDisk();
  return db.conversations
    .filter((c) => c.buyerId === userId || c.farmerId === userId)
    .reduce((sum, c) => sum + unreadIn(db, c, userId), 0);
}

export function listDirectMessages(conversationId: string, limit = 200): DirectMessageRecord[] {
  const messages = loadDbFromDisk().directMessages.filter((m) => m.conversationId === conversationId);
  messages.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  return messages.slice(-limit);
}

export async function addDirectMessage(
  message: Omit<DirectMessageRecord, 'id' | 'createdAt'>
): Promise<DirectMessageRecord> {
  const db = loadDbFromDisk();
  const record: DirectMessageRecord = { ...message, id: `dm-${crypto.randomUUID()}`, createdAt: new Date().toISOString() };
  db.directMessages.push(record);
  const conversation = db.conversations.find((c) => c.id === message.conversationId);
  if (conversation) {
    conversation.lastMessageAt = record.createdAt;
    // The sender has read everything up to their own message.
    if (message.senderId === conversation.buyerId) conversation.buyerLastReadAt = record.createdAt;
    if (message.senderId === conversation.farmerId) conversation.farmerLastReadAt = record.createdAt;
  }
  await persistDb(db);
  return record;
}

export async function markConversationRead(conversationId: string, userId: string): Promise<void> {
  const db = loadDbFromDisk();
  const conversation = db.conversations.find((c) => c.id === conversationId);
  if (!conversation) return;
  const now = new Date().toISOString();
  if (userId === conversation.buyerId) conversation.buyerLastReadAt = now;
  else if (userId === conversation.farmerId) conversation.farmerLastReadAt = now;
  else return;
  await persistDb(db);
}

// ---------- Admin Farmers Management & Block/Unblock ----------

export function getAdminFarmersWithDetails(): AdminFarmerDetailRow[] {
  const db = loadDbFromDisk();
  return db.users
    .filter((u) => u.role === 'farmer')
    .map((u) => {
      const legacyCropCount = db.crops.filter((c) => c.farmerId === u.id).length;
      const myCropsCount = db.myCrops.filter((m) => m.farmerId === u.id).length;
      const scanCount = db.scanHistory.filter((s) => s.farmerId === u.id).length;
      const chatCount = db.chatHistory.filter((c) => c.farmerId === u.id && c.role === 'user').length;
      return {
        ...toPublicUser(u),
        cropCount: legacyCropCount + myCropsCount,
        myCropsCount,
        scanCount,
        chatCount,
        isPlaceholder: Boolean(u.isPlaceholder),
        isBlocked: Boolean(u.isBlocked),
      };
    });
}

export async function setFarmerBlockedStatus(
  farmerId: string,
  blocked: boolean
): Promise<AdminFarmerDetailRow | undefined> {
  const db = loadDbFromDisk();
  const target = db.users.find((u) => u.id === farmerId && u.role === 'farmer');
  if (!target) return undefined;
  target.isBlocked = blocked;
  await persistDb(db);
  return getAdminFarmersWithDetails().find((f) => f.id === farmerId);
}

// ---------- Admin Analytics ----------

const NAME_KEY_TO_LABEL: Record<string, string> = {
  cropTomato: 'Tomato',
  cropSpinach: 'Spinach (Palak)',
  cropChilli: 'Green Chilli',
  cropCoriander: 'Coriander',
  cropOkra: 'Okra (Bhindi)',
  cropOnion: 'Onion',
};

export function getAdminAnalyticsData(): AdminAnalyticsData {
  const db = loadDbFromDisk();
  const farmers = db.users.filter((u) => u.role === 'farmer');
  const totalFarmers = farmers.length;
  const totalScans = db.scanHistory.length;

  // 1. Most common pest/disease problems from plant scans
  const problemCounts = new Map<string, number>();
  for (const scan of db.scanHistory) {
    if (!scan.result.isPlantClear || scan.result.problemCategory === 'healthy') continue;
    const label = (scan.result.problem || scan.result.problemCategory || 'Unknown').trim();
    if (!label) continue;
    problemCounts.set(label, (problemCounts.get(label) || 0) + 1);
  }
  const commonProblems = Array.from(problemCounts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  // 2. Most grown crops across farmer tracker + starter crops
  const cropCounts = new Map<string, number>();
  for (const c of db.crops) {
    const label = NAME_KEY_TO_LABEL[c.nameKey] || c.nameKey.replace(/^crop/, '') || 'Vegetable';
    cropCounts.set(label, (cropCounts.get(label) || 0) + 1);
  }
  for (const m of db.myCrops) {
    const label = (m.cropName?.en || 'Vegetable').trim();
    cropCounts.set(label, (cropCounts.get(label) || 0) + 1);
  }
  const mostGrownCrops = Array.from(cropCounts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  // 3. Most asked questions from Ask AI chat logs
  const questionCounts = new Map<string, { display: string; count: number }>();
  for (const msg of db.chatHistory) {
    if (msg.role !== 'user') continue;
    const raw = msg.text.trim();
    if (!raw) continue;
    const norm = raw.toLowerCase().replace(/[?.!।]+$/g, '').trim();
    const existing = questionCounts.get(norm);
    if (existing) {
      existing.count += 1;
    } else {
      questionCounts.set(norm, {
        display: raw.length > 72 ? `${raw.slice(0, 69)}...` : raw,
        count: 1,
      });
    }
  }
  const mostAskedQuestions = Array.from(questionCounts.values())
    .map((v) => ({ question: v.display, count: v.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  // 4. Scans per day for last 30 days
  const dailyScanMap = new Map<string, number>();
  for (const scan of db.scanHistory) {
    const day = scan.createdAt.slice(0, 10);
    dailyScanMap.set(day, (dailyScanMap.get(day) || 0) + 1);
  }

  const scansLast30Days: Array<{ date: string; count: number }> = [];
  const today = new Date();
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - i);
    const iso = d.toISOString().slice(0, 10);
    scansLast30Days.push({
      date: iso,
      count: dailyScanMap.get(iso) || 0,
    });
  }

  return {
    totalFarmers,
    totalScans,
    commonProblems,
    mostGrownCrops,
    mostAskedQuestions,
    scansLast30Days,
  };
}

// ---------- Fertilizer & plant-care catalog ----------

export function listFertilizers(includeInactive = false): FertilizerProduct[] {
  const db = loadDbFromDisk();
  return includeInactive ? [...db.fertilizers] : db.fertilizers.filter((item) => item.active !== false);
}

export async function upsertFertilizer(
  params: Omit<FertilizerProduct, 'id' | 'slug' | 'updatedAt'> & { id?: string }
): Promise<FertilizerProduct> {
  const db = loadDbFromDisk();
  const index = params.id ? db.fertilizers.findIndex((item) => item.id === params.id) : -1;
  const slug = toCropSlug(params.name.en) || `fertilizer-${Date.now()}`;
  const entry: FertilizerProduct = {
    ...params,
    id: index >= 0 ? db.fertilizers[index].id : `fert-${crypto.randomUUID()}`,
    slug,
    updatedAt: new Date().toISOString(),
  };
  if (index >= 0) db.fertilizers[index] = entry;
  else db.fertilizers.unshift(entry);
  await persistDb(db);
  return entry;
}

export async function deleteFertilizer(id: string): Promise<boolean> {
  const db = loadDbFromDisk();
  const before = db.fertilizers.length;
  db.fertilizers = db.fertilizers.filter((item) => item.id !== id);
  if (db.fertilizers.length === before) return false;
  await persistDb(db);
  return true;
}
