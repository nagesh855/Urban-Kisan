export type LanguageCode = 'te' | 'en' | 'hi';

/** buyer = crop buyer, agriculture trader or middleman (see BuyerType). */
export type UserRole = 'farmer' | 'admin' | 'buyer';

export type BuyerType = 'buyer' | 'trader' | 'middleman';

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

/** One variety of a tracked crop, with land and quantity. */
export interface CropVarietyEntry {
  id: string;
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
  expectedHarvestDate: string;
  varieties: CropVarietyEntry[];
}

/** One farmer and the crops they show to buyers. */
export interface MarketFarmerListing {
  farmerId: string;
  farmerName: string;
  farmerLocation: string;
  latitude?: number;
  longitude?: number;
  crops: MarketCropEntry[];
}

/** The other person in a chat. */
export interface ChatPerson extends PublicUser {
  online?: boolean;
}

export interface DirectMessage {
  id: string;
  conversationId: string;
  senderId: string;
  kind: 'text' | 'location' | 'call';
  text?: string;
  latitude?: number;
  longitude?: number;
  callStatus?: 'completed' | 'missed' | 'declined' | 'failed';
  callDurationSec?: number;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  other?: ChatPerson;
  lastMessage?: DirectMessage;
  unread: number;
  lastMessageAt: string;
}

export interface CropItem {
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

export interface AlertItem {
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
  date: string;
  isSampleData?: boolean;
  updatedAt: string;
}

export interface MarketPriceItem {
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

export interface SellProfitHistoryItem {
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
  risks?: FarmRisk[];
  environment?: WeatherEnvironment;
  source?: 'open-meteo' | 'weatherapi' | 'openweather';
  officialAlerts?: OfficialWeatherAlert[];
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

export type FarmRiskType = 'rain' | 'heat' | 'wind' | 'lightning';

export interface FarmRisk {
  type: FarmRiskType;
  level: 'warning' | 'severe';
  date: string;
  dayOffset: number;
  hour: number | null;
  value: number;
  rainChancePercent?: number;
  title: string;
  message: string;
}

export interface WeatherEnvironment {
  uvIndexMax: number;
  maxGustKmh: number;
  aqi: number | null;
  pm25: number | null;
}

export interface FarmerDashboardData {
  weather: WeatherSnapshot;
  crops: CropItem[];
  alerts: AlertItem[];
  marketPrices: MarketPriceItem[];
  pricesAreSampleData?: boolean;
  unreadCount?: number;
}

export interface SowAdviceResult {
  crop: string;
  verdict: 'sow_now' | 'wait' | 'avoid';
  reason: string;
  wateringPlan: string;
  risks: string[];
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

export interface NotificationItem {
  id: string;
  farmerId: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AdminFarmerRow extends PublicUser {
  cropCount: number;
  myCropsCount?: number;
  scanCount?: number;
  chatCount?: number;
  isPlaceholder: boolean;
  isBlocked?: boolean;
}

export interface AdminOverviewData {
  farmers: AdminFarmerRow[];
  crops: CropItem[];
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

export interface ScanHistoryItem {
  id: string;
  farmerId: string;
  createdAt: string;
  language: LanguageCode;
  imageDataUrl: string;
  result: PlantScanResult;
}

export interface ChatMessageItem {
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

export interface FarmerMyCropItem {
  id: string;
  farmerId: string;
  cropGuideId: string;
  cropName: LocalizedString;
  season: CropSeason;
  imageUrl?: string;
  iconKey: string;
  sowingDate: string;
  daysToHarvest: number;
  daysLeftToHarvest: number;
  notes: string;
  wateringReminderEnabled: boolean;
  fertilizerReminderEnabled: boolean;
  lastWateringRemindedAt?: string;
  lastFertilizerRemindedAt?: string;
  /** Varieties with land and quantity, shown to buyers. */
  varieties?: CropVarietyEntry[];
  /** Unset means shown to buyers. */
  availableForSale?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAnalyticsData {
  totalFarmers: number;
  totalScans: number;
  commonProblems: Array<{ label: string; count: number }>;
  mostGrownCrops: Array<{ label: string; count: number }>;
  mostAskedQuestions: Array<{ question: string; count: number }>;
  scansLast30Days: Array<{ date: string; count: number }>;
}

export type AppRoute =
  | '/'
  | '/login'
  | '/register'
  | '/admin/login'
  | '/dashboard'
  | '/scan'
  | '/ask-ai'
  | '/offline-ai'
  | '/prices'
  | '/sell-profit'
  | '/crops'
  | `/crops/${string}`
  | '/sow'
  | '/weather'
  | '/notifications'
  | '/buyer'
  | '/messages'
  | `/messages/${string}`
  | '/admin'
  | '/admin/farmers'
  | '/admin/crops'
  | '/admin/fertilizers'
  | '/admin/prices'
  | '/admin/announcements'
  | '/admin/analytics';

export type FertilizerCategory = 'organic' | 'bio' | 'chemical' | 'micronutrient' | 'pest_control';

export interface FertilizerProduct {
  id: string;
  slug: string;
  name: LocalizedString;
  category: FertilizerCategory;
  npk: string;
  description: LocalizedString;
  usage: LocalizedString;
  goodFor: string[];
  packSize: string;
  priceMin: number;
  priceMax: number;
  priceNote: string;
  imageUrl?: string;
  safety?: LocalizedString;
  active: boolean;
  updatedAt: string;
}

export interface FertilizerSuggestion {
  product: FertilizerProduct;
  reason: string;
}
