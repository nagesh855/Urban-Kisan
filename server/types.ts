export type LanguageCode = 'te' | 'en' | 'hi';

/** buyer = crop buyer, agriculture trader or middleman (see BuyerType). */
export type UserRole = 'farmer' | 'admin' | 'buyer';

export type BuyerType = 'buyer' | 'trader' | 'middleman';

export interface UserRecord {
  id: string;
  role: UserRole;
  name: string;
  identifier: string; // normalized phone or email
  displayIdentifier: string;
  location: string;
  latitude?: number;
  longitude?: number;
  preferredLanguage: LanguageCode;
  passwordHash: string;
  isPlaceholder?: boolean;
  isBlocked?: boolean;
  createdAt: string;
  /** Buyers only: shop / company name. */
  businessName?: string;
  /** Buyers only. */
  buyerType?: BuyerType;
}

export interface PublicUser {
  id: string;
  role: UserRole;
  name: string;
  identifier: string;
  location: string;
  latitude?: number;
  longitude?: number;
  preferredLanguage: LanguageCode;
  isBlocked?: boolean;
  createdAt: string;
  businessName?: string;
  buyerType?: BuyerType;
}

export type QuantityUnit = 'kg' | 'quintal' | 'ton';

/** One variety of a tracked crop, with the land and quantity the farmer has for it. */
export interface CropVarietyEntry {
  id: string;
  /** e.g. "Arka Vikas"; empty when the farmer did not name it. */
  name: string;
  landAcres?: number;
  quantity?: number;
  unit: QuantityUnit;
}

/** A farmer crop as buyers see it. */
export interface MarketCropEntry {
  myCropId: string;
  cropGuideId: string;
  cropName: LocalizedString;
  iconKey: string;
  imageUrl?: string;
  daysLeftToHarvest: number;
  /** YYYY-MM-DD */
  expectedHarvestDate: string;
  varieties: CropVarietyEntry[];
}

/** One farmer and the crops (with varieties and quantities) they show to buyers. */
export interface MarketFarmerListing {
  farmerId: string;
  farmerName: string;
  farmerLocation: string;
  latitude?: number;
  longitude?: number;
  crops: MarketCropEntry[];
}

/** A buyer-farmer chat. Only a buyer starts one (from a farmer card). */
export interface ConversationRecord {
  id: string;
  buyerId: string;
  farmerId: string;
  createdAt: string;
  lastMessageAt: string;
  buyerLastReadAt?: string;
  farmerLastReadAt?: string;
}

export type DirectMessageKind = 'text' | 'location' | 'call';

export interface DirectMessageRecord {
  id: string;
  conversationId: string;
  senderId: string;
  kind: DirectMessageKind;
  text?: string;
  /** kind 'location' */
  latitude?: number;
  longitude?: number;
  /** kind 'call' */
  callStatus?: 'completed' | 'missed' | 'declined' | 'failed';
  callDurationSec?: number;
  createdAt: string;
}

export interface CropRecord {
  id: string;
  farmerId: string;
  farmerName: string;
  nameKey: string;
  variety: string;
  containerType: string;
  plantedDaysAgo: number;
  stageKey: 'seedling' | 'growing' | 'flowering' | 'harvest';
  healthStatus: 'healthy' | 'attention';
  nextActionKey: string;
  imageUrl?: string;
}

export interface AlertRecord {
  id: string;
  severity: 'warning' | 'info' | 'urgent';
  titleKey: string;
  messageKey: string;
  timeAgoKey: string;
}

export interface AdminPriceEntry {
  id: string;
  crop: string;
  cropSlug: string;
  cropKey?: string;
  market: string;
  minPricePerKg: number;
  maxPricePerKg: number;
  modalPricePerKg: number;
  date: string; // YYYY-MM-DD
  isSampleData?: boolean;
  updatedAt: string;
}

export interface MarketPriceRecord {
  id: string;
  cropId: string;
  cropName: string;
  cropKey?: string;
  marketName: string;
  minPricePerKg: number;
  maxPricePerKg: number;
  pricePerKg: number;
  priceDate: string;
  unitKey: string;
  trend: 'up' | 'down' | 'flat';
  changePercent: number;
  isSampleData?: boolean;
}

export interface PriceHistoryPoint {
  date: string;
  minPricePerKg: number;
  maxPricePerKg: number;
  modalPricePerKg: number;
}

export interface DetailedMarketPriceResult {
  cropId: string;
  cropKey?: string;
  cropLabel: string;
  selectedMarket: string;
  availableMarkets: string[];
  availableCrops: Array<{ id: string; cropName: string; cropKey?: string }>;
  minPricePerKg: number;
  maxPricePerKg: number;
  modalPricePerKg: number;
  priceDate: string;
  trend: 'rising' | 'falling' | 'stable';
  changePercent: number;
  sellSuggestion: 'sell_now' | 'wait';
  sellReason: string;
  historyPoints: PriceHistoryPoint[];
  isSampleData: boolean;
  isAiEstimate: boolean;
  aiEstimateNote?: string;
}

export interface SellProfitCosts {
  seed: number;
  fertilizer: number;
  labour: number;
  transport: number;
  other: number;
}

export interface SellingChannelAdvice {
  channel: string;
  why: string;
  expectedPriceTip: string;
}

export interface SellAdviceResult {
  whereToSell: SellingChannelAdvice[];
  howToGetBetterPrice: string[];
  howToIncreaseProfit: string[];
  summary: string;
}

export interface SellProfitHistoryRecord {
  id: string;
  farmerId: string;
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
  advice?: SellAdviceResult;
  language: LanguageCode;
  createdAt: string;
}

export interface HourlyRainPoint {
  hourLabel: string;
  rainChancePercent: number;
  tempC: number;
  weatherCode: number;
}

export interface DailyForecastItem {
  date: string;
  weatherCode: number;
  conditionKey: 'partlyCloudy' | 'sunny' | 'lightRain' | 'rain';
  maxTempC: number;
  minTempC: number;
  rainMm: number;
  rainChancePercent: number;
  sunshineHours: number;
}

export interface WeatherSnapshot {
  location: string;
  latitude: number;
  longitude: number;
  tempC: number;
  feelsLikeC: number;
  humidityPercent: number;
  windKmh: number;
  rainChancePercent: number;
  weatherCode: number;
  conditionKey: 'partlyCloudy' | 'sunny' | 'lightRain' | 'rain';
  todayAdvice: string;
  hourlyToday: HourlyRainPoint[];
  dailyForecast: DailyForecastItem[];
  fetchedAt: string;
  /** Rain / heat / wind / lightning risks in the next 48 hours, with advice in the requested language. */
  risks: FarmRisk[];
  environment: WeatherEnvironment;
  /** Which service gave this forecast. */
  source: 'open-meteo' | 'weatherapi' | 'openweather';
  /** Official government weather warnings (via WeatherAPI.com, when its key is set). */
  officialAlerts: OfficialWeatherAlert[];
}

export interface SowAdviceResult {
  crop: string;
  verdict: 'sow_now' | 'wait' | 'avoid';
  reason: string;
  wateringPlan: string;
  risks: string[];
}

export type FarmRiskType = 'rain' | 'heat' | 'wind' | 'lightning';

export interface FarmRisk {
  type: FarmRiskType;
  level: 'warning' | 'severe';
  /** Local date (YYYY-MM-DD) of the risk. */
  date: string;
  /** 0 = today, 1 = tomorrow, 2 = day after. */
  dayOffset: number;
  /** Local hour it starts / peaks, or null for the whole day. */
  hour: number | null;
  /** mm of rain, °C, km/h gust, or CAPE J/kg (lightning). */
  value: number;
  rainChancePercent?: number;
  title: string;
  message: string;
}

export interface OfficialWeatherAlert {
  headline: string;
  event: string;
  severity: string;
  description: string;
  effective: string;
  expires: string;
  source: string;
}

export interface WeatherEnvironment {
  uvIndexMax: number;
  maxGustKmh: number;
  /** US AQI, null when the air-quality service is unavailable. */
  aqi: number | null;
  pm25: number | null;
}

export type NotificationType =
  | 'rain'
  | 'heat'
  | 'wind'
  | 'lightning'
  | 'daily'
  | 'sowing'
  | 'watering'
  | 'fertilizer'
  | 'announcement'
  | 'chat';

export interface NotificationRecord {
  id: string;
  farmerId: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
  dedupeKey?: string;
}

export interface PushSubscriptionRecord {
  id: string;
  farmerId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  createdAt: string;
}

export interface VapidKeysRecord {
  publicKey: string;
  privateKey: string;
}

export interface ChemicalTreatment {
  name: string;
  usage: string;
  precautions: string;
}

export interface PlantScanResult {
  isPlantClear: boolean;
  clarificationMessage?: string;
  crop: string;
  problem: string;
  problemCategory: 'pest' | 'disease' | 'nutrient_deficiency' | 'healthy' | 'unclear';
  cause: string;
  severity: 'low' | 'medium' | 'high';
  organic_treatment: string[];
  chemical_treatment: ChemicalTreatment[];
  prevention: string[];
}

export interface ScanHistoryRecord {
  id: string;
  farmerId: string;
  createdAt: string;
  language: LanguageCode;
  imageDataUrl: string;
  result: PlantScanResult;
}

export interface ChatMessageRecord {
  id: string;
  farmerId: string;
  role: 'user' | 'assistant';
  text: string;
  language: LanguageCode;
  imageDataUrl?: string;
  createdAt: string;
}

export type CropSeason = 'summer' | 'monsoon' | 'winter';

export interface LocalizedString {
  en: string;
  te: string;
  hi: string;
}

export interface CropGuideItem {
  id: string;
  slug: string;
  season: CropSeason;
  seasons?: CropSeason[];
  iconKey: string;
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
  updatedAt: string;
}

export type SpaceType = 'terrace' | 'balcony' | 'small_field';

export interface SpaceGrowingPlan {
  cropName: string;
  spaceType: SpaceType;
  spaceLabel: string;
  containerSize: string;
  soilMix: string;
  watering: string;
  fertilizer: string;
  expectedHarvestDate: string;
  steps: string[];
}

export interface FarmerMyCropRecord {
  id: string;
  farmerId: string;
  cropGuideId: string;
  cropName: LocalizedString;
  season: CropSeason;
  imageUrl?: string;
  iconKey: string;
  sowingDate: string; // YYYY-MM-DD
  daysToHarvest: number;
  notes: string;
  wateringReminderEnabled: boolean;
  fertilizerReminderEnabled: boolean;
  lastWateringRemindedAt?: string;
  lastFertilizerRemindedAt?: string;
  /** Varieties with land and quantity (shown to buyers). */
  varieties?: CropVarietyEntry[];
  /** Shown to buyers and traders; unset means shown. */
  availableForSale?: boolean;
  /** Older single-quantity fields, moved into `varieties` when the data is loaded. */
  landAcres?: number;
  quantity?: number;
  quantityUnit?: QuantityUnit;
  createdAt: string;
  updatedAt: string;
}

export interface AdminFarmerDetailRow extends PublicUser {
  cropCount: number;
  myCropsCount: number;
  scanCount: number;
  chatCount: number;
  isPlaceholder: boolean;
  isBlocked: boolean;
}

export interface AdminAnalyticsData {
  totalFarmers: number;
  totalScans: number;
  commonProblems: Array<{ label: string; count: number }>;
  mostGrownCrops: Array<{ label: string; count: number }>;
  mostAskedQuestions: Array<{ question: string; count: number }>;
  scansLast30Days: Array<{ date: string; count: number }>;
}

export interface DatabaseSchema {
  users: UserRecord[];
  crops: CropRecord[];
  cropCatalog: CropGuideItem[];
  myCrops: FarmerMyCropRecord[];
  alerts: AlertRecord[];
  priceEntries: AdminPriceEntry[];
  scanHistory: ScanHistoryRecord[];
  chatHistory: ChatMessageRecord[];
  notifications: NotificationRecord[];
  pushSubscriptions: PushSubscriptionRecord[];
  sellProfitHistory: SellProfitHistoryRecord[];
  fertilizers: FertilizerProduct[];
  conversations: ConversationRecord[];
  directMessages: DirectMessageRecord[];
  vapidKeys?: VapidKeysRecord;
}

export type FertilizerCategory = 'organic' | 'bio' | 'chemical' | 'micronutrient' | 'pest_control';

/** A fertilizer / plant-care product farmers can buy at a shop (admin-managed catalog). */
export interface FertilizerProduct {
  id: string;
  slug: string;
  name: LocalizedString;
  category: FertilizerCategory;
  /** e.g. "46-0-0" or "" for organic inputs. */
  npk: string;
  /** What it does, in simple words. */
  description: LocalizedString;
  /** General use for home growers; exact dose always from the product label. */
  usage: LocalizedString;
  /** Tags: problems (nitrogen, phosphorus, potassium, calcium, magnesium, pest, fungal, soil_health, flowering, seedling) and crop slugs or "all". */
  goodFor: string[];
  packSize: string;
  priceMin: number;
  priceMax: number;
  /** e.g. "Government fixed MRP" or "Approximate shop price". */
  priceNote: string;
  imageUrl?: string;
  safety?: LocalizedString;
  active: boolean;
  updatedAt: string;
}

export interface FertilizerSuggestion {
  product: FertilizerProduct;
  /** Why this product fits, in the farmer's language. */
  reason: string;
}
