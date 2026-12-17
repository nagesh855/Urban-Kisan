import express from 'express';
import type { Response } from 'express';
import { requireAuth, requireRole } from '../auth.ts';
import type { AuthenticatedRequest } from '../auth.ts';
import {
  bulkUpsertAdminPriceEntries,
  deleteAdminCropCatalogItem,
  deleteAdminPriceEntry,
  getAdminAnalyticsData,
  getAdminFarmersWithDetails,
  getAdminOverviewData,
  listAllPriceEntries,
  listCropCatalog,
  setFarmerBlockedStatus,
  upsertAdminCropCatalogItem,
  upsertAdminPriceEntry,
} from '../db.ts';
import { broadcastAdminAnnouncement } from '../notifications.ts';
import type { CropSeason, LocalizedString } from '../types.ts';

function normalizePriceDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(trimmed);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

function validatePriceFields(body: Record<string, unknown>):
  | {
      ok: true;
      data: {
        crop: string;
        market: string;
        minPricePerKg: number;
        maxPricePerKg: number;
        modalPricePerKg: number;
        date: string;
      };
    }
  | { ok: false; error: string } {
  const crop = typeof body.crop === 'string' ? body.crop.trim() : '';
  const market = typeof body.market === 'string' ? body.market.trim() : '';
  const minPricePerKg = Number(body.minPricePerKg);
  const maxPricePerKg = Number(body.maxPricePerKg);
  const modalPricePerKg = Number(body.modalPricePerKg);
  const date = normalizePriceDate(body.date);

  if (crop.length < 2 || crop.length > 60) {
    return { ok: false, error: 'Crop name must be 2–60 characters.' };
  }
  if (market.length < 2 || market.length > 80) {
    return { ok: false, error: 'Market name must be 2–80 characters.' };
  }
  if (
    !Number.isFinite(minPricePerKg) ||
    !Number.isFinite(maxPricePerKg) ||
    !Number.isFinite(modalPricePerKg) ||
    minPricePerKg <= 0 ||
    maxPricePerKg <= 0 ||
    modalPricePerKg <= 0 ||
    maxPricePerKg > 50_000
  ) {
    return { ok: false, error: 'Min, max, and modal prices per kg must be valid positive numbers.' };
  }
  if (minPricePerKg > maxPricePerKg) {
    return { ok: false, error: 'Min price cannot be greater than max price.' };
  }
  if (modalPricePerKg < minPricePerKg || modalPricePerKg > maxPricePerKg) {
    return { ok: false, error: 'Modal price must be between min price and max price.' };
  }
  if (!date) {
    return { ok: false, error: 'Please provide a valid date (YYYY-MM-DD).' };
  }

  return {
    ok: true,
    data: {
      crop,
      market,
      minPricePerKg: Math.round(minPricePerKg * 100) / 100,
      maxPricePerKg: Math.round(maxPricePerKg * 100) / 100,
      modalPricePerKg: Math.round(modalPricePerKg * 100) / 100,
      date,
    },
  };
}

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function createAdminRouter(): express.Router {
  const router = express.Router();

  router.use(requireAuth, requireRole('admin'));

  router.get('/overview', (_req: AuthenticatedRequest, res: Response) => {
    const overview = getAdminOverviewData();
    res.json(overview);
  });

  // Farmers Management (list + block/unblock)
  router.get('/farmers', (_req: AuthenticatedRequest, res: Response) => {
    res.json({ farmers: getAdminFarmersWithDetails() });
  });

  router.patch('/farmers/:id/block', async (req: AuthenticatedRequest, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const body = (req.body || {}) as Record<string, unknown>;
    if (!id || typeof body.blocked !== 'boolean') {
      res.status(400).json({ error: 'Valid farmer ID and boolean blocked flag are required.' });
      return;
    }
    const updated = await setFarmerBlockedStatus(id, body.blocked);
    if (!updated) {
      res.status(404).json({ error: 'Farmer account not found.' });
      return;
    }
    res.json({ farmer: updated });
  });

  // Admin Crop Catalog CRUD (3 languages)
  router.get('/crops-catalog', (_req: AuthenticatedRequest, res: Response) => {
    res.json({ crops: listCropCatalog() });
  });

  router.post('/crops-catalog', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = validateCropCatalogPayload((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const crop = await upsertAdminCropCatalogItem(parsed.data);
    res.status(201).json({ crop });
  });

  router.put('/crops-catalog/:id', async (req: AuthenticatedRequest, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const parsed = validateCropCatalogPayload((req.body || {}) as Record<string, unknown>);
    if (!id || !parsed.ok) {
      res.status(400).json({ error: parsed.ok ? 'Crop ID is required.' : parsed.error });
      return;
    }
    const crop = await upsertAdminCropCatalogItem({ id, ...parsed.data });
    res.json({ crop });
  });

  router.delete('/crops-catalog/:id', async (req: AuthenticatedRequest, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const deleted = await deleteAdminCropCatalogItem(id);
    if (!deleted) {
      res.status(404).json({ error: 'Catalog crop not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Admin Analytics
  router.get('/analytics', (_req: AuthenticatedRequest, res: Response) => {
    res.json(getAdminAnalyticsData());
  });

  router.post('/announcements', async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (title.length < 2 || title.length > 120) {
      res.status(400).json({ error: 'Announcement title must be 2-120 characters.' });
      return;
    }
    if (message.length < 4 || message.length > 500) {
      res.status(400).json({ error: 'Announcement message must be 4-500 characters.' });
      return;
    }

    const sentCount = await broadcastAdminAnnouncement({ title, message });
    res.status(201).json({ sentCount });
  });

  // Manage Prices (CRUD + CSV upload)
  router.get('/prices', (_req: AuthenticatedRequest, res: Response) => {
    res.json({ prices: listAllPriceEntries() });
  });

  router.post('/prices', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = validatePriceFields((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const entry = await upsertAdminPriceEntry(parsed.data);
    res.status(201).json({ entry });
  });

  router.put('/prices/:id', async (req: AuthenticatedRequest, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const parsed = validatePriceFields((req.body || {}) as Record<string, unknown>);
    if (!id || !parsed.ok) {
      res.status(400).json({ error: parsed.ok ? 'Price ID is required.' : parsed.error });
      return;
    }
    const entry = await upsertAdminPriceEntry({ id, ...parsed.data });
    res.json({ entry });
  });

  router.post('/prices/csv', async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const csvText = typeof body.csvText === 'string' ? body.csvText : '';
    if (!csvText.trim()) {
      res.status(400).json({ error: 'CSV content is empty.' });
      return;
    }

    const rawLines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (rawLines.length === 0) {
      res.status(400).json({ error: 'No data rows found in CSV.' });
      return;
    }

    // Detect header columns or default to crop,market,min,max,modal,date
    const firstCols = splitCsvLine(rawLines[0]).map((c) => c.toLowerCase());
    const hasHeader =
      firstCols.some((c) => c.includes('crop')) &&
      firstCols.some((c) => c.includes('market'));

    let idxCrop = 0;
    let idxMarket = 1;
    let idxMin = 2;
    let idxMax = 3;
    let idxModal = 4;
    let idxDate = 5;
    let startRow = 0;

    if (hasHeader) {
      startRow = 1;
      const findCol = (preds: string[], fallback: number) => {
        const found = firstCols.findIndex((c) => preds.some((p) => c.includes(p)));
        return found >= 0 ? found : fallback;
      };
      idxCrop = findCol(['crop', 'commodity', 'vegetable'], 0);
      idxMarket = findCol(['market', 'mandi'], 1);
      idxMin = findCol(['min'], 2);
      idxMax = findCol(['max'], 3);
      idxModal = findCol(['modal', 'price'], 4);
      idxDate = findCol(['date'], 5);
    }

    const validRows: Array<{
      crop: string;
      market: string;
      minPricePerKg: number;
      maxPricePerKg: number;
      modalPricePerKg: number;
      date: string;
    }> = [];
    const rowErrors: string[] = [];

    for (let i = startRow; i < rawLines.length; i += 1) {
      const cols = splitCsvLine(rawLines[i]);
      const candidate = validatePriceFields({
        crop: cols[idxCrop],
        market: cols[idxMarket],
        minPricePerKg: cols[idxMin],
        maxPricePerKg: cols[idxMax],
        modalPricePerKg: cols[idxModal],
        date: cols[idxDate] || new Date().toISOString().slice(0, 10),
      });
      if (candidate.ok) {
        validRows.push(candidate.data);
      } else {
        rowErrors.push(`Row ${i + 1}: ${candidate.error}`);
      }
    }

    if (validRows.length === 0) {
      res.status(400).json({
        error: rowErrors[0] || 'No valid rows found in CSV.',
        rowErrors: rowErrors.slice(0, 5),
      });
      return;
    }

    const result = await bulkUpsertAdminPriceEntries(validRows);
    res.status(201).json({
      addedOrUpdated: result.addedOrUpdated,
      skippedCount: rowErrors.length,
      rowErrors: rowErrors.slice(0, 5),
      prices: listAllPriceEntries(),
    });
  });

  router.delete('/prices/:id', async (req: AuthenticatedRequest, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const deleted = await deleteAdminPriceEntry(id);
    if (!deleted) {
      res.status(404).json({ error: 'Price entry not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  return router;
}

function parseLocalizedField(raw: unknown, fieldName: string): { ok: true; value: LocalizedString } | { ok: false; error: string } {
  const obj = (raw || {}) as Record<string, unknown>;
  const en = typeof obj.en === 'string' ? obj.en.trim() : '';
  const te = typeof obj.te === 'string' ? obj.te.trim() : '';
  const hi = typeof obj.hi === 'string' ? obj.hi.trim() : '';
  if (!en || !te || !hi) {
    return {
      ok: false,
      error: `Please provide ${fieldName} in English, Telugu, and Hindi.`,
    };
  }
  return { ok: true, value: { en, te, hi } };
}

function validateCropCatalogPayload(body: Record<string, unknown>):
  | {
      ok: true;
      data: {
        season: CropSeason;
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
      };
    }
  | { ok: false; error: string } {
  const season: CropSeason | null =
    body.season === 'summer' || body.season === 'monsoon' || body.season === 'winter'
      ? body.season
      : null;
  if (!season) {
    return { ok: false, error: 'Please select a valid season (summer, monsoon, winter).' };
  }

  const daysToHarvest = Number(body.daysToHarvest);
  if (!Number.isFinite(daysToHarvest) || daysToHarvest < 10 || daysToHarvest > 365) {
    return { ok: false, error: 'Days to harvest must be between 10 and 365.' };
  }

  const name = parseLocalizedField(body.name, 'Crop Name');
  if (!name.ok) return name;
  const sowingMonths = parseLocalizedField(body.sowingMonths, 'Sowing Months');
  if (!sowingMonths.ok) return sowingMonths;
  const spacing = parseLocalizedField(body.spacing, 'Spacing');
  if (!spacing.ok) return spacing;
  const containerTips = parseLocalizedField(body.containerTips, 'Container / Terrace Tips');
  if (!containerTips.ok) return containerTips;
  const soil = parseLocalizedField(body.soil, 'Soil');
  if (!soil.ok) return soil;
  const watering = parseLocalizedField(body.watering, 'Watering');
  if (!watering.ok) return watering;
  const fertilizer = parseLocalizedField(body.fertilizer, 'Fertilizer');
  if (!fertilizer.ok) return fertilizer;
  const pestsAndPrevention = parseLocalizedField(body.pestsAndPrevention, 'Pests & Prevention');
  if (!pestsAndPrevention.ok) return pestsAndPrevention;

  const iconKey =
    typeof body.iconKey === 'string' && body.iconKey.trim() ? body.iconKey.trim() : 'leafy';
  const imageUrl =
    typeof body.imageUrl === 'string' && body.imageUrl.trim() ? body.imageUrl.trim() : undefined;

  return {
    ok: true,
    data: {
      season,
      iconKey,
      imageUrl,
      daysToHarvest: Math.round(daysToHarvest),
      name: name.value,
      sowingMonths: sowingMonths.value,
      spacing: spacing.value,
      containerTips: containerTips.value,
      soil: soil.value,
      watering: watering.value,
      fertilizer: fertilizer.value,
      pestsAndPrevention: pestsAndPrevention.value,
    },
  };
}

